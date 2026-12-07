"""Creates the tables, accounts and sample data in a hosted Postgres database.

    DATABASE_URL=postgres://...  SEED_FILE=server/seed_users.hosted.json  python server/setup_database.py

Reads DATABASE_URL from the environment, or from .env.local (made by `vercel env pull`).
"""
import os

from server import ROOT, Store


def database_url():
    if os.environ.get("DATABASE_URL"):
        return os.environ["DATABASE_URL"]
    env_file = ROOT / ".env.local"
    if env_file.exists():
        for line in env_file.read_text(encoding="utf-8").splitlines():
            name, _, value = line.partition("=")
            if name == "DATABASE_URL":
                return value.strip().strip('"')
    raise SystemExit("DATABASE_URL is not set.")


if __name__ == "__main__":
    Store(database_url())
    print("Database ready.")
