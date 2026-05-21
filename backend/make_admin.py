"""
make_admin.py
-------------
One-time script to promote a user to admin by username.

Usage (on the VM):
    cd /opt/vpn-app
    sudo venv/bin/python make_admin.py <username>

Example:
    sudo venv/bin/python make_admin.py harsh
"""

import sys
from app import create_app
from extensions import db
from models import User

def make_admin(username: str):
    app = create_app()
    with app.app_context():
        user = User.query.filter_by(username=username).first()
        if not user:
            print(f"[ERROR] User '{username}' not found.")
            print("Registered users:")
            for u in User.query.all():
                print(f"  - {u.username} ({u.email})")
            sys.exit(1)

        if user.is_admin:
            print(f"[INFO] '{username}' is already an admin.")
            sys.exit(0)

        user.is_admin = True
        db.session.commit()
        print(f"[OK] '{username}' has been promoted to admin.")
        print("They will see the Admin tab on their next login.")

if __name__ == "__main__":
    if len(sys.argv) != 2:
        print("Usage: python make_admin.py <username>")
        sys.exit(1)
    make_admin(sys.argv[1])
