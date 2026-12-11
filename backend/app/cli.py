"""Administrative commands.

    python -m app.cli set-password --email you@example.com [--temporary]
    python -m app.cli bootstrap
"""

import argparse
import getpass
import sys

from sqlalchemy import select

from app.auth.bootstrap import bootstrap, ensure_roles
from app.auth.permissions import SUPER_ADMIN_ROLE
from app.core.config import settings
from app.core.security import hash_password, validate_password_strength
from app.database.base import utcnow
from app.database.session import SessionLocal
from app.models.user import User


def set_password(email: str, temporary: bool) -> int:
    email = email.strip().lower()
    with SessionLocal() as db:
        user = db.scalar(select(User).where(User.email == email))
        if user is None:
            if email != settings.admin_email.strip().lower():
                print(f"No user with email {email}.", file=sys.stderr)
                return 1
            roles = ensure_roles(db)
            user = User(email=email, name=settings.admin_name, role_id=roles[SUPER_ADMIN_ROLE].id, preferences={})
            db.add(user)
        pw = getpass.getpass("New password: ")
        if pw != getpass.getpass("Repeat password: "):
            print("Passwords do not match.", file=sys.stderr)
            return 1
        problem = validate_password_strength(pw)
        if problem:
            print(problem, file=sys.stderr)
            return 1
        user.password_hash = hash_password(pw)
        user.password_changed_at = utcnow()
        user.must_change_password = temporary
        db.commit()
    print(f"Password set for {email}" + (" (must be changed at next sign-in)." if temporary else "."))
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(prog="python -m app.cli")
    sub = parser.add_subparsers(dest="command", required=True)
    sp = sub.add_parser("set-password", help="Set a user's password (prompted, never echoed).")
    sp.add_argument("--email", required=True)
    sp.add_argument("--temporary", action="store_true", help="Require a change at next sign-in.")
    sub.add_parser("bootstrap", help="Create default roles and the ADMIN_EMAIL account.")
    args = parser.parse_args()
    if args.command == "set-password":
        return set_password(args.email, args.temporary)
    bootstrap()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
