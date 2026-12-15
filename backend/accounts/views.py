"""Accounts: email + password sign-up and sign-in with API tokens.

POST  /api/auth/register/   {name, email, password}           -> 201 {token, user}
POST  /api/auth/login/      {email, password}                 -> {token, user}
POST  /api/auth/logout/                                        -> 204 (token revoked)
GET   /api/auth/me/                                            -> {user}
PATCH /api/auth/me/         {name}                            -> {user}
POST  /api/auth/password/   {current_password, new_password}  -> {token, user} (old token revoked)
"""
from django.contrib.auth import authenticate
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import status
from rest_framework.decorators import api_view, authentication_classes, permission_classes, throttle_classes
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import SimpleRateThrottle

from core.exceptions import WeatherRouteError

from .models import AuthToken
from .serializers import (LoginSerializer, PasswordChangeSerializer, ProfileSerializer, RegisterSerializer,
                          user_payload)


class AuthThrottle(SimpleRateThrottle):
    """Per-IP limit on sign-up / sign-in / password attempts (AUTH_RATE_LIMIT)."""
    scope = "auth"

    def get_cache_key(self, request, view):
        return self.cache_format % {"scope": self.scope, "ident": self.get_ident(request)}


def _session(user, code=status.HTTP_200_OK):
    token = AuthToken.issue(user)  # a new token per sign-in: each device signs out on its own
    return Response({"token": token.key, "user": user_payload(user)}, status=code)


@api_view(["POST"])
@authentication_classes([])
@permission_classes([AllowAny])
@throttle_classes([AuthThrottle])
def register(request):
    s = RegisterSerializer(data=request.data)
    s.is_valid(raise_exception=True)
    return _session(s.save(), status.HTTP_201_CREATED)


@api_view(["POST"])
@authentication_classes([])
@permission_classes([AllowAny])
@throttle_classes([AuthThrottle])
def login(request):
    s = LoginSerializer(data=request.data)
    s.is_valid(raise_exception=True)
    user = authenticate(request, username=s.validated_data["email"].strip().lower(),
                        password=s.validated_data["password"])
    if user is None:
        raise WeatherRouteError("Email or password is incorrect.", code="invalid_credentials", status_code=401)
    return _session(user)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def logout(request):
    AuthToken.objects.filter(key=getattr(request.auth, "key", None)).delete()  # this device only
    return Response(status=status.HTTP_204_NO_CONTENT)


@api_view(["GET", "PATCH"])
@permission_classes([IsAuthenticated])
def me(request):
    if request.method == "PATCH":
        s = ProfileSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        request.user.first_name = s.validated_data["name"]
        request.user.save(update_fields=["first_name"])
    return Response({"user": user_payload(request.user)})


@api_view(["POST"])
@permission_classes([IsAuthenticated])
@throttle_classes([AuthThrottle])
def change_password(request):
    s = PasswordChangeSerializer(data=request.data)
    s.is_valid(raise_exception=True)
    user = request.user
    if not user.check_password(s.validated_data["current_password"]):
        raise WeatherRouteError("Current password is incorrect.", code="invalid_credentials", status_code=400)
    try:
        validate_password(s.validated_data["new_password"], user=user)
    except DjangoValidationError as exc:
        raise ValidationError({"new_password": exc.messages})
    user.set_password(s.validated_data["new_password"])
    user.save(update_fields=["password"])
    AuthToken.objects.filter(user=user).delete()  # sign out every device, then issue this one a new token
    return _session(user)
