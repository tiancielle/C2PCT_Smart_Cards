import sys
import argparse
from sqlalchemy.orm import Session
from app.db.database import get_session_local
from app.db.models import User

def make_teacher(email: str):
    SessionLocal = get_session_local()
    db: Session = SessionLocal()
    try:
        user = db.query(User).filter(User.email == email).first()
        if not user:
            print(f"User with email '{email}' not found.")
            return

        if user.role == "teacher":
            print(f"User {email} is already a teacher. No change made.")
            return

        previous_role = user.role
        user.role = "teacher"
        db.commit()
        print(f"Success: User {email} has been upgraded from '{previous_role}' to 'teacher'.")
    finally:
        db.close()

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Promote a user to teacher.")
    parser.add_argument("email", help="The email address of the user to promote.")
    args = parser.parse_args()
    make_teacher(args.email)
