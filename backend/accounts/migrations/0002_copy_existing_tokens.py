"""Keep everyone who is signed in today signed in: copy the old one-per-user tokens into AuthToken."""
from django.db import migrations


def copy_tokens(apps, schema_editor):
    Token = apps.get_model("authtoken", "Token")
    AuthToken = apps.get_model("accounts", "AuthToken")
    AuthToken.objects.bulk_create(
        [AuthToken(key=t.key, user_id=t.user_id) for t in Token.objects.all()], ignore_conflicts=True)


class Migration(migrations.Migration):
    dependencies = [("accounts", "0001_auth_token"), ("authtoken", "0004_alter_tokenproxy_options")]
    operations = [migrations.RunPython(copy_tokens, migrations.RunPython.noop)]
