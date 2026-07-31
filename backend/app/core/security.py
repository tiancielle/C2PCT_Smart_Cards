"""
JWT security utilities for C2PCT authentication.

Uses python-jose for token creation/verification and bcrypt directly
for password hashing. passlib 1.7.4 is incompatible with Python 3.13,
so we call the bcrypt library directly.

Typing: Python 3.11+ built-in union syntax (X | None).
"""

from datetime import datetime, timedelta, timezone

import bcrypt
from jose import JWTError, jwt

from app.core.config import settings


# ─── Password hashing ─────────────────────────────────────────────────────────

def get_password_hash(plain: str) -> str:
    """Return the bcrypt hash of *plain*."""
    salt = bcrypt.gensalt()
    return bcrypt.hashpw(plain.encode("utf-8"), salt).decode("utf-8")


def verify_password(plain: str, hashed: str) -> bool:
    """Return True if *plain* matches *hashed*."""
    try:
        return bcrypt.checkpw(plain.encode("utf-8"), hashed.encode("utf-8"))
    except Exception:
        return False


# ─── JWT tokens ───────────────────────────────────────────────────────────────

def create_access_token(subject: str, role: str) -> str:
    """
    Create a signed JWT access token.

    Args:
        subject: The unique user identifier (UUID as string).
        role:    The user's role ('participant' or 'admin').

    Returns:
        Encoded JWT string.
    """
    expire = datetime.now(timezone.utc) + timedelta(
        minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES
    )
    payload = {
        "sub": subject,
        "role": role,
        "exp": expire,
        "iat": datetime.now(timezone.utc),
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.JWT_ALGORITHM)


def decode_access_token(token: str) -> dict[str, str]:
    """
    Decode and validate a JWT access token.

    Returns:
        The decoded payload dict (contains 'sub' and 'role').

    Raises:
        JWTError: If the token is invalid or expired.
    """
    return jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.JWT_ALGORITHM])


def verify_access_token(token: str) -> dict[str, str] | None:
    """
    Safe wrapper around decode_access_token — returns None on failure
    instead of raising, useful for optional auth.
    """
    try:
        return decode_access_token(token)
    except JWTError:
        return None
