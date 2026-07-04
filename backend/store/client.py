"""
store/client.py
Thin async client over Supabase's PostgREST (data) and Auth (token verify)
endpoints. No SDK — just httpx.

Config (all via env; nothing is committed):
    SUPABASE_URL           e.g. https://abcxyz.supabase.co
    SUPABASE_SERVICE_KEY   the service_role key (server-only; bypasses RLS)
    SUPABASE_ANON_KEY      the anon/public key (used to introspect user tokens)

If SUPABASE_URL or SUPABASE_SERVICE_KEY is missing, is_enabled() is False and
the whole data layer runs in dev/no-op mode.
"""
import logging
import os
from typing import Any, Optional

import httpx

logger = logging.getLogger(__name__)

SUPABASE_URL = os.getenv("SUPABASE_URL", "").rstrip("/")
SUPABASE_SERVICE_KEY = os.getenv("SUPABASE_SERVICE_KEY", "")
SUPABASE_ANON_KEY = os.getenv("SUPABASE_ANON_KEY", "")

_TIMEOUT = 15


def is_enabled() -> bool:
    """True when the backend has enough config to talk to Supabase."""
    return bool(SUPABASE_URL and SUPABASE_SERVICE_KEY)


def _rest_url(table: str) -> str:
    return f"{SUPABASE_URL}/rest/v1/{table}"


def _service_headers(extra: Optional[dict] = None) -> dict:
    h = {
        "apikey": SUPABASE_SERVICE_KEY,
        "Authorization": f"Bearer {SUPABASE_SERVICE_KEY}",
        "Content-Type": "application/json",
    }
    if extra:
        h.update(extra)
    return h


# ── Data (PostgREST) ──────────────────────────────────────────
async def select(table: str, params: dict) -> list[dict]:
    """GET rows. params are PostgREST filters, e.g. {'user_id': 'eq.<id>'}."""
    if not is_enabled():
        return []
    async with httpx.AsyncClient() as c:
        r = await c.get(_rest_url(table), headers=_service_headers(),
                        params=params, timeout=_TIMEOUT)
        r.raise_for_status()
        return r.json()


async def insert(table: str, row: dict, *, upsert: bool = False) -> Optional[dict]:
    """INSERT (or upsert) one row; returns the stored row or None."""
    if not is_enabled():
        return None
    prefer = "resolution=merge-duplicates,return=representation" if upsert else "return=representation"
    async with httpx.AsyncClient() as c:
        r = await c.post(_rest_url(table), headers=_service_headers({"Prefer": prefer}),
                        json=row, timeout=_TIMEOUT)
        r.raise_for_status()
        data = r.json()
        return data[0] if isinstance(data, list) and data else None


async def update(table: str, params: dict, patch: dict) -> list[dict]:
    """PATCH rows matching params. Returns updated rows."""
    if not is_enabled():
        return []
    async with httpx.AsyncClient() as c:
        r = await c.patch(_rest_url(table), headers=_service_headers({"Prefer": "return=representation"}),
                         params=params, json=patch, timeout=_TIMEOUT)
        r.raise_for_status()
        return r.json()


async def count(table: str, params: dict) -> int:
    """Exact row count for params, via PostgREST's count header."""
    if not is_enabled():
        return 0
    headers = _service_headers({"Prefer": "count=exact", "Range-Unit": "items", "Range": "0-0"})
    async with httpx.AsyncClient() as c:
        r = await c.get(_rest_url(table), headers=headers, params=params, timeout=_TIMEOUT)
        r.raise_for_status()
        # Content-Range looks like "0-0/42" — the total is after the slash.
        cr = r.headers.get("content-range", "")
        if "/" in cr:
            tail = cr.split("/")[-1]
            return int(tail) if tail.isdigit() else 0
        return len(r.json())


# ── Auth (token introspection) ────────────────────────────────
async def verify_token(token: str) -> Optional[dict]:
    """
    Verify a Supabase access token by asking Supabase who it belongs to.
    Works regardless of signing algorithm (HS256 or asymmetric). Returns the
    user dict ({id, email, ...}) or None if invalid/expired.
    """
    if not SUPABASE_URL or not SUPABASE_ANON_KEY:
        return None
    async with httpx.AsyncClient() as c:
        try:
            r = await c.get(
                f"{SUPABASE_URL}/auth/v1/user",
                headers={"apikey": SUPABASE_ANON_KEY, "Authorization": f"Bearer {token}"},
                timeout=_TIMEOUT,
            )
        except Exception as e:
            logger.warning("[store] token verify request failed: %s", e)
            return None
    if r.status_code != 200:
        return None
    return r.json()
