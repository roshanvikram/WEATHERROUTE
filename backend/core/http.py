"""Shared HTTP client: timeouts, bounded retries with backoff, and error translation."""
from __future__ import annotations

import logging
import time

import requests
from django.conf import settings
from requests.adapters import HTTPAdapter
from urllib3.exceptions import MaxRetryError, NameResolutionError
from urllib3.util.retry import Retry

from .exceptions import ExternalServiceError, ServiceUnavailable

logger = logging.getLogger("weatherroute.http")

_session: requests.Session | None = None


class _Retry(Retry):
    """Retry, except when the host name cannot be looked up: that means the network or DNS is down, a retry a
    moment later fails the same way, and each failed lookup can hang for ~30 s."""

    def increment(self, method=None, url=None, response=None, error=None, _pool=None, _stacktrace=None):
        if isinstance(error, NameResolutionError):
            raise MaxRetryError(_pool, url, error) from error
        return super().increment(method, url, response, error, _pool, _stacktrace)

    def parse_retry_after(self, retry_after: str) -> float:
        # A server can ask for hours (Open-Meteo's daily limit sends ~17 h). Never block a request on that.
        return min(super().parse_retry_after(retry_after), MAX_RETRY_AFTER_SECONDS)


MAX_RETRY_AFTER_SECONDS = 5.0


def get_session() -> requests.Session:
    global _session
    if _session is None:
        retry = _Retry(
            total=settings.HTTP_MAX_RETRIES, connect=settings.HTTP_MAX_RETRIES, read=settings.HTTP_MAX_RETRIES,
            backoff_factor=0.5, status_forcelist=(500, 502, 503, 504),  # 429 is reported, never retried allowed_methods=frozenset({"GET"}),
            respect_retry_after_header=True, raise_on_status=False,
        )
        s = requests.Session()
        s.mount("https://", HTTPAdapter(max_retries=retry, pool_maxsize=10))
        s.mount("http://", HTTPAdapter(max_retries=retry, pool_maxsize=10))
        s.headers["User-Agent"] = "WeatherRoute/1.0"
        _session = s
    return _session


def get_json(service: str, url: str, params: dict | None = None, *, redact: tuple[str, ...] = ("access_token", "apikey"),
             read_timeout: float | None = None, headers: dict | None = None):
    """GET a JSON document. Raises ExternalServiceError / ServiceUnavailable with a user-facing message."""
    started = time.monotonic()
    safe_params = {k: ("***" if k in redact else v) for k, v in (params or {}).items()}
    try:
        resp = get_session().get(url, params=params, headers=headers,
                                 timeout=(settings.HTTP_CONNECT_TIMEOUT, read_timeout or settings.HTTP_READ_TIMEOUT))
    except requests.Timeout as exc:
        logger.warning("%s timeout url=%s", service, url)
        raise ServiceUnavailable(f"{service} did not respond in time. Please try again shortly.",
                                 code=f"{_slug(service)}_timeout") from exc
    except requests.RequestException as exc:
        logger.warning("%s connection error url=%s err=%s", service, url, exc.__class__.__name__)
        raise ServiceUnavailable(f"Could not reach {service}. Check the network connection and try again.",
                                 code=f"{_slug(service)}_unreachable") from exc
    elapsed = (time.monotonic() - started) * 1000
    logger.info("%s GET %s status=%s ms=%.0f params=%s", service, url.split("?")[0], resp.status_code, elapsed,
                {k: v for k, v in safe_params.items() if k not in ("latitude", "longitude")})
    try:
        payload = resp.json()
    except ValueError:
        payload = None
    if resp.status_code >= 400:
        reason = None
        if isinstance(payload, dict):
            reason = payload.get("reason") or payload.get("message") or payload.get("error")
        if resp.status_code in (401, 403):
            raise ExternalServiceError(f"{service} rejected the credentials ({resp.status_code}). "
                                       "Check the configured access token.", code=f"{_slug(service)}_auth",
                                       details={"status": resp.status_code, "reason": reason})
        if resp.status_code == 429:
            daily = "daily" in str(reason or "").lower()
            raise ServiceUnavailable(
                f"{service} daily request limit is used up for this internet connection; it resets within 24 hours. "
                "Try another network, or use the deployed site." if daily else
                f"{service} rate limit reached. Please wait a minute and retry.",
                code=f"{_slug(service)}_{'daily_limit' if daily else 'rate_limited'}",
                details={"status": 429, "reason": reason})
        exc_cls = ServiceUnavailable if resp.status_code >= 500 else ExternalServiceError
        raise exc_cls(f"{service} returned an error ({resp.status_code}){': ' + str(reason) if reason else ''}.",
                      code=f"{_slug(service)}_error", details={"status": resp.status_code, "reason": reason})
    if payload is None:
        raise ExternalServiceError(f"{service} returned an unreadable response.", code=f"{_slug(service)}_bad_response")
    return payload


def _slug(service: str) -> str:
    return service.lower().replace(" ", "_").replace("-", "_")
