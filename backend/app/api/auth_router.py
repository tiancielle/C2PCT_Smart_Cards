"""
Auth API Router — registration and login.

Endpoints:
  POST /auth/register   → Create account + return JWT
  POST /auth/login      → Verify credentials + return JWT
  GET  /auth/me         → Return current user profile (requires token)
"""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session as DBSession

from app.core.config import settings
from app.core.rate_limit import (
    client_ip,
    login_failures_per_email,
    login_failures_per_ip,
    raise_if_limited,
    registrations_per_ip,
)
from app.core.security import create_access_token, verify_password
from app.db.database import get_db
from app.db.crud_auth import create_user, get_user_by_email
from app.schemas.auth import LoginRequest, RegisterRequest, TokenResponse, UserOut
from app.api.deps import CurrentUser

router = APIRouter(prefix="/auth", tags=["Auth"])

DbDep = Annotated[DBSession, Depends(get_db)]


# ─── POST /auth/register ───────────────────────────────────────────────────────

@router.post(
    "/register",
    response_model=TokenResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Register a new user account",
    description=(
        "Creates a new user with demographic profile data. "
        "Returns a signed JWT access token immediately so the user "
        "does not need to log in separately after registration."
    ),
)
def register(payload: RegisterRequest, db: DbDep, request: Request) -> TokenResponse:
    ip = client_ip(request)
    raise_if_limited((registrations_per_ip, ip))
    registrations_per_ip.hit(ip)
    try:
        user = create_user(db, payload)
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email address already exists.",
        )

    token = create_access_token(subject=str(user.id), role=user.role)
    return TokenResponse(
        access_token=token,
        expires_in=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
    )


# ─── POST /auth/login ──────────────────────────────────────────────────────────

@router.post(
    "/login",
    response_model=TokenResponse,
    status_code=status.HTTP_200_OK,
    summary="Login and receive a JWT access token",
    description="Validates email/password and returns a signed JWT on success.",
)
def login(payload: LoginRequest, db: DbDep, request: Request) -> TokenResponse:
    ip = client_ip(request)
    email_key = payload.email.strip().lower()
    # Checked before the password: a blocked caller learns nothing, even with the right one
    raise_if_limited((login_failures_per_email, email_key), (login_failures_per_ip, ip))

    user = get_user_by_email(db, payload.email)

    # Use a constant-time comparison to prevent timing attacks:
    # always call verify_password even when user is None.
    password_ok = verify_password(
        payload.password, user.hashed_password if user else "dummy_hash"
    )

    if user is None or not password_ok:
        login_failures_per_email.hit(email_key)
        login_failures_per_ip.hit(ip)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # A successful login clears the address's failures (not the IP's: other accounts)
    login_failures_per_email.reset(email_key)
    token = create_access_token(subject=str(user.id), role=user.role)
    return TokenResponse(
        access_token=token,
        expires_in=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
    )


# ─── GET /auth/me ──────────────────────────────────────────────────────────────

@router.get(
    "/me",
    response_model=UserOut,
    status_code=status.HTTP_200_OK,
    summary="Get current authenticated user profile",
    description="Returns the profile of the user identified by the Bearer token.",
)
def me(current_user: CurrentUser) -> UserOut:
    return UserOut.model_validate(current_user)
