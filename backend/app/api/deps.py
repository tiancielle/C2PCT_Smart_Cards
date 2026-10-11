"""
Auth dependency helpers — reusable FastAPI dependencies for protected routes.

Usage:
    from app.api.deps import get_current_user, require_admin

    @router.get("/protected")
    def my_route(current_user: User = Depends(get_current_user)):
        ...
"""

import uuid
from typing import Annotated

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session as DBSession

from app.core.security import verify_access_token
from app.db.database import get_db
from app.db.crud_auth import get_user_by_id
from app.db.models import User

_bearer = HTTPBearer(auto_error=True)

DbDep = Annotated[DBSession, Depends(get_db)]


def get_current_user(
    db: DbDep,
    credentials: Annotated[HTTPAuthorizationCredentials, Depends(_bearer)],
) -> User:
    """
    Decode the Bearer JWT and return the corresponding User.
    Raises 401 if the token is missing, invalid, or expired.
    Raises 404 if the user no longer exists.
    """
    payload = verify_access_token(credentials.credentials)
    if payload is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired access token.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    try:
        user_id = uuid.UUID(payload["sub"])
    except (KeyError, ValueError):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Malformed token payload.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    user = get_user_by_id(db, user_id)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found.",
        )
    return user


def require_admin(current_user: Annotated[User, Depends(get_current_user)]) -> User:
    """Raise 403 if the authenticated user is not an admin."""
    if current_user.role != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin access required.",
        )
    return current_user


def require_admin_or_teacher(current_user: Annotated[User, Depends(get_current_user)]) -> User:
    """Allow access for both admins and teachers. Routes using this dep must scope data accordingly."""
    if current_user.role not in ("admin", "teacher"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin or Teacher access required.",
        )
    return current_user


# Convenience type aliases for route signatures
CurrentUser = Annotated[User, Depends(get_current_user)]
AdminUser = Annotated[User, Depends(require_admin)]
TeacherOrAdminUser = Annotated[User, Depends(require_admin_or_teacher)]
