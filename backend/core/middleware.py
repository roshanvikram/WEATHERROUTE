import logging
import time
import uuid

logger = logging.getLogger("weatherroute.api")


class RequestLoggingMiddleware:
    """Logs one line per API request with status and latency, and tags responses with a request id."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        request_id = request.headers.get("X-Request-ID") or uuid.uuid4().hex[:12]
        started = time.monotonic()
        response = self.get_response(request)
        elapsed = (time.monotonic() - started) * 1000
        if request.path.startswith("/api/"):
            logger.info("request id=%s %s %s status=%s ms=%.0f", request_id, request.method, request.path,
                        response.status_code, elapsed)
        response["X-Request-ID"] = request_id
        return response
