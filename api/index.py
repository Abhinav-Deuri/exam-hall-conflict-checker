"""Vercel entry point. Every /api/... request is handled by server/server.py."""
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "server"))

from server import Handler, Store  # noqa: E402


class handler(Handler):  # Vercel looks for this exact name
    # Tables and accounts are created once by server/setup_database.py, not here.
    store = Store(os.environ.get("DATABASE_URL", ""), setup=False)
