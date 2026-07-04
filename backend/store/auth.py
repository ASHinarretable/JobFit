"""
store/auth.py
FastAPI auth dependency backed by Supabase token introspection.

Behaviour:
  - Supabase configured  → require a valid 'Authorization: Bearer <token>';
    401 if missing/invalid. Verified users are cached briefly to avoid a
    network round-trip on every request.
  - Supabase NOT configured (dev) → return a stable dev user so the app runs
    locally exactly as before, no login needed.
"""
import time
from typing import Optional

from fastapi import Depends, Header, HTTPException

from store import client

# id must be a valid uuid shape so it can stand in for a real auth.users id in dev.
DEV_USER = {"id": "00000000-0000-0000-0000-000000000000",
            "email": "dev@jobfit.local", "plan": "pro", "_dev": True}

# token -> (user, expires_at). Short TTL: revocations propagate within a minute.
_CACHE: dict[str, tuple[dict, float]] = {}
_CACHE_TTL = 60


def _cache_get(token: str) -> Optional[dict]:
    hit = _CACHE.get(token)
    if not hit:
        return None
    user, exp = hit
    if time.time() > exp:
        _CACHE.pop(token, None)
        return None
    return user


def _cache_put(token: str, user: dict) -> None:
    _CACHE[token] = (user, time.time() + _CACHE_TTL)


async def get_current_user(authorization: str = Header(default="")) -> dict:
    """
    Resolve the current user from the Authorization header.
    Raises 401 when Supabase is enabled and the token is missing/invalid.
    """
    if not client.is_enabled():
        return DEV_USER

    if not authorization.lower().startswith("bearer "):
        raise HTTPException(401, "Missing bearer token. Please sign in.")
    token = authorization.split(" ", 1)[1].strip()

    cached = _cache_get(token)
    if cached:
        return cached

    user = await client.verify_token(token)
    if not user or not user.get("id"):
        raise HTTPException(401, "Invalid or expired session. Please sign in again.")
    _cache_put(token, user)
    return user


async def get_optional_user(authorization: str = Header(default="")) -> Optional[dict]:
    """Like get_current_user but returns None instead of 401 (for mixed routes)."""
    try:
        return await get_current_user(authorization)
    except HTTPException:
        return None
