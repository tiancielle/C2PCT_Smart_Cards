import sys
import argparse
from sqlalchemy.orm import Session
from app.db.database import get_session_local
from app.db.models import User

def make_admin(email: str):
    SessionLocal = get_session_local()
    db: Session = SessionLocal()
    try:
        user = db.query(User).filter(User.email == email).first()
        if not user:
            print(f"User with email '{email}' not found.")
            return
        
        user.role = "admin"
        db.commit()
        print(f"Success: User {email} has been upgraded to admin.")
    finally:
        db.close()

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Promote a user to admin.")
    parser.add_argument("email", help="The email address of the user to promote.")
    args = parser.parse_args()
    make_admin(args.email)
