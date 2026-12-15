"""Who is asking: shared by DRF views and the plain Django (SSE) views."""
from __future__ import annotations

from django.contrib.auth.models import AnonymousUser
from rest_framework.authtoken.models import Token


def user_from_request(request):
    """Resolve `Authorization: Token <key>` to a user; AnonymousUser if absent or invalid."""
    header = request.META.get("HTTP_AUTHORIZATION", "")
    parts = header.split()
    if len(parts) == 2 and parts[0].lower() == "token":
        tok = Token.objects.select_related("user").filter(key=parts[1]).first()
        if tok and tok.user.is_active:
            return tok.user
    return AnonymousUser()


def visible_trips(user, qs=None):
    """Signed-in users see only their own trips; anonymous API callers see only unowned trips."""
    from trips.models import Trip

    qs = Trip.objects.all() if qs is None else qs
    if user is not None and getattr(user, "is_authenticated", False):
        return qs.filter(owner=user)
    return qs.filter(owner__isnull=True)
