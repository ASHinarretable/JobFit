"""
store/repo.py
Domain-level data operations. Everything degrades gracefully when Supabase is
disabled: reads return safe empties, writes are no-ops, quota is unlimited.
"""
import logging
import os
from datetime import datetime, timezone
from typing import Optional

from store import client

logger = logging.getLogger(__name__)

# Freemium: metered actions allowed per calendar month on the free plan.
FREE_MONTHLY_QUOTA = int(os.getenv("FREE_MONTHLY_QUOTA", "5"))

# ⚠ TESTING TOGGLE: when True, the monthly cap is bypassed (everyone unlimited).
# Defaults to True so you can test freely right now. Set DISABLE_QUOTA=false
# (or flip this default) BEFORE launch to turn the freemium cap back on.
DISABLE_QUOTA = os.getenv("DISABLE_QUOTA", "true").lower() == "true"


def _eq(value: str) -> str:
    return f"eq.{value}"


def _month_start_iso() -> str:
    now = datetime.now(timezone.utc)
    return now.replace(day=1, hour=0, minute=0, second=0, microsecond=0).isoformat()


# ── Profiles ──────────────────────────────────────────────────
async def upsert_profile(user: dict) -> None:
    """Mirror the auth user into public.profiles (id, email, name)."""
    if not client.is_enabled() or user.get("_dev"):
        return
    meta = user.get("user_metadata") or {}
    try:
        await client.insert("profiles", {
            "id": user["id"],
            "email": user.get("email"),
            "full_name": meta.get("full_name") or meta.get("name"),
        }, upsert=True)
    except Exception as e:
        logger.warning("[repo] upsert_profile failed: %s", e)


async def get_plan(user: dict) -> str:
    """Return the user's plan ('free' | 'pro'). Dev user is 'pro' (unlimited)."""
    if not client.is_enabled():
        return "pro"
    if user.get("plan"):
        return user["plan"]
    try:
        rows = await client.select("profiles", {"id": _eq(user["id"]), "select": "plan"})
        return rows[0]["plan"] if rows else "free"
    except Exception:
        return "free"


# ── Resumes ───────────────────────────────────────────────────
async def save_primary_resume(user_id: str, raw_text: str, parsed: Optional[dict]) -> None:
    if not client.is_enabled():
        return
    try:
        # Clear any existing primary, then insert the new one as primary.
        await client.update("resumes", {"user_id": _eq(user_id), "is_primary": _eq("true")},
                            {"is_primary": False})
        await client.insert("resumes", {
            "user_id": user_id, "raw_text": raw_text, "parsed": parsed, "is_primary": True,
        })
    except Exception as e:
        logger.warning("[repo] save_primary_resume failed: %s", e)


async def get_primary_resume(user_id: str) -> Optional[dict]:
    if not client.is_enabled():
        return None
    try:
        rows = await client.select("resumes", {
            "user_id": _eq(user_id), "is_primary": _eq("true"),
            "select": "raw_text,parsed", "limit": "1",
        })
        return rows[0] if rows else None
    except Exception as e:
        logger.warning("[repo] get_primary_resume failed: %s", e)
        return None


# ── Usage metering (freemium) ─────────────────────────────────
async def usage_this_month(user_id: str, action: str) -> int:
    if not client.is_enabled():
        return 0
    try:
        return await client.count("usage_events", {
            "user_id": _eq(user_id), "action": _eq(action),
            "created_at": f"gte.{_month_start_iso()}",
        })
    except Exception as e:
        logger.warning("[repo] usage_this_month failed: %s", e)
        return 0


async def log_usage(user_id: str, action: str) -> None:
    if not client.is_enabled():
        return
    try:
        await client.insert("usage_events", {"user_id": user_id, "action": action})
    except Exception as e:
        logger.warning("[repo] log_usage failed: %s", e)


async def check_quota(user: dict, action: str) -> dict:
    """
    Report remaining quota for a metered action WITHOUT consuming it.
    Returns {allowed, used, limit, plan, remaining}. Pro/dev = unlimited.
    """
    plan = await get_plan(user)
    if DISABLE_QUOTA or plan == "pro" or user.get("_dev") or not client.is_enabled():
        return {"allowed": True, "used": 0, "limit": None, "plan": plan, "remaining": None}
    used = await usage_this_month(user["id"], action)
    limit = FREE_MONTHLY_QUOTA
    return {
        "allowed": used < limit,
        "used": used,
        "limit": limit,
        "plan": plan,
        "remaining": max(0, limit - used),
    }


# ── Interactions (personalisation / autopsy asset) ────────────
async def log_interaction(user_id: str, event: str, **fields) -> None:
    if not client.is_enabled():
        return
    row = {"user_id": user_id, "event": event}
    for k in ("job_id", "company", "title", "match_score", "meta"):
        if k in fields and fields[k] is not None:
            row[k] = fields[k]
    try:
        await client.insert("interactions", row)
    except Exception as e:
        logger.warning("[repo] log_interaction failed: %s", e)


# ── Applications (feeds autopsy) ──────────────────────────────
async def list_applications(user_id: str) -> list[dict]:
    if not client.is_enabled():
        return []
    try:
        return await client.select("applications", {
            "user_id": _eq(user_id), "select": "*", "order": "applied_at.desc",
        })
    except Exception as e:
        logger.warning("[repo] list_applications failed: %s", e)
        return []


async def add_application(user_id: str, app: dict) -> Optional[dict]:
    if not client.is_enabled():
        return None
    row = {"user_id": user_id, **{k: app[k] for k in (
        "company", "title", "job_id", "match_score", "tailored", "outreach_sent", "status"
    ) if k in app}}
    try:
        return await client.insert("applications", row)
    except Exception as e:
        logger.warning("[repo] add_application failed: %s", e)
        return None


async def save_tailored(user_id: str, record: dict) -> Optional[dict]:
    """Persist a tailored-resume run so the user can revisit it. Returns the row."""
    if not client.is_enabled():
        return None
    row = {"user_id": user_id, **{k: record[k] for k in (
        "job_title", "company", "jd_text", "original_text", "tailored_text",
        "original_score", "tailored_score", "changes",
    ) if k in record}}
    try:
        return await client.insert("tailored_resumes", row)
    except Exception as e:
        logger.warning("[repo] save_tailored failed: %s", e)
        return None


async def list_tailored(user_id: str) -> list[dict]:
    if not client.is_enabled():
        return []
    try:
        return await client.select("tailored_resumes", {
            "user_id": _eq(user_id),
            "select": "id,job_title,company,original_score,tailored_score,created_at",
            "order": "created_at.desc",
        })
    except Exception as e:
        logger.warning("[repo] list_tailored failed: %s", e)
        return []


async def get_tailored(user_id: str, tid: int) -> Optional[dict]:
    if not client.is_enabled():
        return None
    try:
        rows = await client.select("tailored_resumes", {
            "id": _eq(str(tid)), "user_id": _eq(user_id), "select": "*", "limit": "1",
        })
        return rows[0] if rows else None
    except Exception as e:
        logger.warning("[repo] get_tailored failed: %s", e)
        return None


async def update_application_status(user_id: str, app_id: int, status: str) -> None:
    if not client.is_enabled():
        return
    try:
        await client.update("applications",
                           {"id": _eq(str(app_id)), "user_id": _eq(user_id)},
                           {"status": status, "updated_at": datetime.now(timezone.utc).isoformat()})
    except Exception as e:
        logger.warning("[repo] update_application_status failed: %s", e)
