"""
store — JobFit's data layer over Supabase (Postgres + Auth).

Design rule: every function here works with Supabase DISABLED. If the env vars
aren't set (local dev, or before you've created a project), auth returns a
dev user, quota is unlimited, and writes are safe no-ops. Enforcement switches
on automatically once SUPABASE_URL + SUPABASE_SERVICE_KEY are configured.

No heavy SDK — we talk to Supabase's REST (PostgREST) and Auth endpoints with
httpx, which the project already depends on.
"""
from store.client import is_enabled  # noqa: F401
