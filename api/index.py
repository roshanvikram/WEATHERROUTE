"""Vercel serverless entry point: the Django API (backend/) as one WSGI function.

vercel.json sends every /api/* request here; Django sees the original path and routes it as usual.
"""
import os
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parent.parent / "backend"
sys.path.insert(0, str(BACKEND))
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")

from config.wsgi import application  # noqa: E402

app = application
