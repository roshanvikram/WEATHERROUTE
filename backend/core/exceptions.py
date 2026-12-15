"""Domain exceptions and a uniform JSON error envelope for the API.

Every error response has the shape:
    {"error": {"code": "...", "message": "human readable", "details": {...}}}
"""
from __future__ import annotations

import logging

from rest_framework import status
from rest_framework.exceptions import APIException, ValidationError
from rest_framework.response import Response
from rest_framework.views import exception_handler

logger = logging.getLogger("weatherroute.api")


class WeatherRouteError(APIException):
    status_code = status.HTTP_400_BAD_REQUEST
    default_code = "error"
    default_detail = "Request failed."

    def __init__(self, message: str | None = None, *, code: str | None = None, details: dict | None = None,
                 status_code: int | None = None):
        super().__init__(message or self.default_detail, code or self.default_code)
        self.message = message or self.default_detail
        self.error_code = code or self.default_code
        self.details = details or {}
        if status_code:
            self.status_code = status_code


class ExternalServiceError(WeatherRouteError):
    status_code = status.HTTP_502_BAD_GATEWAY
    default_code = "external_service_error"
    default_detail = "An external service failed."


class ServiceUnavailable(ExternalServiceError):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    default_code = "service_unavailable"


class RouteNotFound(WeatherRouteError):
    status_code = status.HTTP_422_UNPROCESSABLE_ENTITY
    default_code = "route_not_found"
    default_detail = "No drivable route was found between these locations."


def api_exception_handler(exc, context):
    if isinstance(exc, WeatherRouteError):
        logger.warning("api_error code=%s status=%s message=%s", exc.error_code, exc.status_code, exc.message)
        return Response({"error": {"code": exc.error_code, "message": exc.message, "details": exc.details}},
                        status=exc.status_code)
    response = exception_handler(exc, context)
    if response is None:
        logger.exception("unhandled_error", exc_info=exc)
        return Response({"error": {"code": "internal_error",
                                   "message": "Something went wrong on our side. Please try again."}},
                        status=status.HTTP_500_INTERNAL_SERVER_ERROR)
    if isinstance(exc, ValidationError):
        return Response({"error": {"code": "validation_error", "message": _first_message(response.data),
                                   "details": response.data}}, status=response.status_code)
    detail = response.data.get("detail", "Request failed.") if isinstance(response.data, dict) else response.data
    return Response({"error": {"code": getattr(exc, "default_code", "error"), "message": str(detail)}},
                    status=response.status_code)


def _first_message(data) -> str:
    """Pull a readable first message out of a DRF validation error structure."""
    if isinstance(data, dict):
        for key, value in data.items():
            msg = _first_message(value)
            if msg:
                return msg if key in ("non_field_errors", "detail") else f"{key.replace('_', ' ').capitalize()}: {msg}"
    if isinstance(data, list) and data:
        return _first_message(data[0])
    if isinstance(data, str):
        return data
    return "Invalid input."
