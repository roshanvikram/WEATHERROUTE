"""One API token per sign-in, so signing out on one device leaves the others signed in."""
import secrets

from django.conf import settings
from django.db import models


class AuthToken(models.Model):
    key = models.CharField(max_length=40, primary_key=True)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, related_name="auth_tokens", on_delete=models.CASCADE)
    created = models.DateTimeField(auto_now_add=True)

    @classmethod
    def issue(cls, user) -> "AuthToken":
        return cls.objects.create(key=secrets.token_hex(20), user=user)

    def __str__(self) -> str:
        return f"token for {self.user_id}"
