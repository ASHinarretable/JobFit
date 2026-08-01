"""
JobFit — FastAPI Backend
Entry point. Runs the multi-agent analysis pipeline.
"""
from fastapi import FastAPI, UploadFile, File, Form, HTTPException, Request, Depends
from fastapi.middleware.cors import CORSMiddleware
from agents.graph import run_analysis
from agents.resume_parser import parse_resume
from agents.jd_parser import parse_jd
from agents.gap_analyzer import analyze_gaps
from agents.tailor import tailor_resume
from agents.outreach import draft_outreach, draft_follow_up
from agents.interview_prep import prep_interview
from scraper.search import search_jobs, JobFilters
from scraper.registry import all_companies
from scraper.contacts import discover_contacts
from scraper.recruiter_search import find_recruiters
from analytics.autopsy import run_autopsy
from store import client as store_client, repo
from store.auth import get_current_user
from integrations.gmail import create_draft, GmailError
from utils.llm_client import LLMUnavailable
from utils.pdf_extractor import extract_text
import uvicorn, os, time
from collections import deque

app = FastAPI(title="JobFit API", version="1.0.0")

# Comma-separated list of allowed origins, e.g.
#   ALLOWED_ORIGINS=https://jobfit.vercel.app,http://localhost:5173
_origins = os.getenv(
    "ALLOWED_ORIGINS",
    "http://localhost:5173,http://localhost:3000",
).split(",")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in _origins if o.strip()],
    # Allow ANY localhost port in dev — Vite bumps to 5174/5175 when a port is
    # taken, and we don't want that to break the app with a CORS 400.
    allow_origin_regex=r"http://localhost:\d+",
    allow_methods=["POST", "GET", "OPTIONS", "PATCH"],
    allow_headers=["*"],
)

# ── Input limits (guard against abuse / cost runaway) ────────
MAX_FILE_BYTES = int(os.getenv("MAX_FILE_BYTES", str(5 * 1024 * 1024)))  # 5 MB
MAX_JD_CHARS   = int(os.getenv("MAX_JD_CHARS", "20000"))
MAX_RESUME_CHARS = int(os.getenv("MAX_RESUME_CHARS", "20000"))

RATE_LIMIT_MSG = (
    "JobFit's AI is temporarily rate-limited (the free Groq + Gemini daily "
    "limits are exhausted). Please try again later — capacity resets daily."
)

# ── Lightweight in-memory per-IP rate limit (single-instance) ─
# Each /analyze call fans out to 4 LLM requests, so cap how often one
# client can trigger it. For multi-instance deploys, move this to Redis.
RATE_LIMIT_MAX = int(os.getenv("RATE_LIMIT_MAX", "10"))      # requests
RATE_LIMIT_WINDOW = int(os.getenv("RATE_LIMIT_WINDOW", "60"))  # seconds
_hits: dict[str, deque] = {}

def _check_rate_limit(ip: str) -> None:
    now = time.time()
    q = _hits.setdefault(ip, deque())
    while q and now - q[0] > RATE_LIMIT_WINDOW:
        q.popleft()
    if len(q) >= RATE_LIMIT_MAX:
        raise HTTPException(429, "Too many requests. Please wait a moment and try again.")
    q.append(now)

@app.get("/")
def root():
    return {"status": "ok", "app": "JobFit", "version": "1.0.0"}

@app.get("/health")
def health():
    # Koyeb uses this for health checks
    return {"status": "healthy"}

async def _resolve_resume(resume_file: UploadFile, resume_text: str) -> str:
    """Pull resume text from an uploaded file or pasted text, with size guards."""
    if resume_file and resume_file.filename:
        file_bytes = await resume_file.read()
        if len(file_bytes) > MAX_FILE_BYTES:
            raise HTTPException(413, f"File too large (max {MAX_FILE_BYTES // (1024*1024)} MB).")
        # Never let a bad file crash the request — surface a clean, helpful 400.
        try:
            raw = extract_text(file_bytes, resume_file.filename)
        except Exception:
            raise HTTPException(
                422,
                "Couldn't read text from that file. If it's a scanned/image PDF, "
                "paste your resume text instead.",
            )
    elif resume_text and resume_text.strip():
        raw = resume_text.strip()[:MAX_RESUME_CHARS]
    else:
        raise HTTPException(400, "Provide a resume file or paste resume text.")

    if not raw.strip():
        raise HTTPException(400, "Could not read any text from the resume.")
    return raw


@app.post("/analyze")
async def analyze(
    request: Request,
    resume_file: UploadFile = File(None),
    resume_text: str = Form(None),
    job_description: str = Form(...),
    company: str = Form(""),          # optional — for the interaction log
    user: dict = Depends(get_current_user),
):
    _check_rate_limit(request.client.host if request.client else "unknown")

    # Analysis (scoring + gaps) is FREE — it's the hook. The metered "tailor"
    # action is the full resume rewrite in /tailor.
    raw_resume = await _resolve_resume(resume_file, resume_text)

    if not job_description.strip():
        raise HTTPException(400, "Job description cannot be empty.")
    if len(job_description) > MAX_JD_CHARS:
        raise HTTPException(413, f"Job description too long (max {MAX_JD_CHARS} chars).")

    try:
        result = await run_analysis(raw_resume, job_description)
    except LLMUnavailable:
        raise HTTPException(503, RATE_LIMIT_MSG)

    await repo.log_interaction(
        user["id"], "view",
        company=company or None,
        match_score=result.get("match_score"),
    )

    # Informational quota for the header counter (does NOT consume a tailor).
    result["_quota"] = await repo.check_quota(user, "tailor")
    return result


@app.post("/tailor")
async def tailor(
    request: Request,
    resume_file: UploadFile = File(None),
    resume_text: str = Form(None),
    job_description: str = Form(...),
    job_title: str = Form(""),
    company: str = Form(""),
    user: dict = Depends(get_current_user),
):
    """
    The metered "tailor" action: score the original resume, produce a full
    tailored version, then RE-SCORE the tailored document so the before/after
    ATS numbers are both real. Saves the result to the user's history.
    """
    _check_rate_limit(request.client.host if request.client else "unknown")

    quota = await repo.check_quota(user, "tailor")
    if not quota["allowed"]:
        raise HTTPException(
            402,
            f"You've used all {quota['limit']} free tailors this month. "
            "Upgrade to Pro for unlimited tailoring.",
        )

    original_text = await _resolve_resume(resume_file, resume_text)
    if not job_description.strip():
        raise HTTPException(400, "Job description cannot be empty.")
    if len(job_description) > MAX_JD_CHARS:
        raise HTTPException(413, f"Job description too long (max {MAX_JD_CHARS} chars).")

    try:
        # Parse once; score the original.
        jd_data = await parse_jd(job_description)
        orig_resume_data = await parse_resume(original_text)
        orig_gap = await analyze_gaps(orig_resume_data, jd_data)

        # Produce the tailored document, then re-parse + re-score IT (honest "after").
        tailored = await tailor_resume(original_text, jd_data, orig_gap)
        tailored_text = tailored.get("tailored_resume", original_text)
        new_resume_data = await parse_resume(tailored_text)
        new_gap = await analyze_gaps(new_resume_data, jd_data)
    except LLMUnavailable:
        raise HTTPException(503, RATE_LIMIT_MSG)

    record = {
        "job_title": job_title.strip() or jd_data.get("job_title") or "",
        "company": company.strip() or jd_data.get("company") or "",
        "jd_text": job_description[:MAX_JD_CHARS],
        "original_text": original_text,
        "tailored_text": tailored_text,
        "original_score": orig_gap.get("overall_score", 0),
        "tailored_score": new_gap.get("overall_score", 0),
        "changes": tailored.get("changes", []),
    }

    # Meter + persist + log (all no-ops / best-effort when store disabled).
    await repo.log_usage(user["id"], "tailor")
    saved = await repo.save_tailored(user["id"], record)
    await repo.log_interaction(user["id"], "tailor", company=record["company"],
                               match_score=record["tailored_score"])

    return {
        **record,
        "id": saved.get("id") if saved else None,
        "original_sections": orig_gap.get("section_scores", {}),
        "tailored_sections": new_gap.get("section_scores", {}),
        "_quota": await repo.check_quota(user, "tailor"),
    }


@app.post("/tailor/rescore")
async def tailor_rescore(payload: dict, user: dict = Depends(get_current_user)):
    """Re-score an edited tailored resume against the JD (free — no tailor spent)."""
    text = (payload or {}).get("resume_text", "")
    jd = (payload or {}).get("job_description", "")
    if not text.strip() or not jd.strip():
        raise HTTPException(400, "resume_text and job_description are required.")
    jd_data = await parse_jd(jd)
    rd = await parse_resume(text)
    gap = await analyze_gaps(rd, jd_data)
    return {"score": gap.get("overall_score", 0), "sections": gap.get("section_scores", {})}


@app.get("/me/tailored")
async def my_tailored(user: dict = Depends(get_current_user)):
    """List the user's saved tailored resumes (history)."""
    return {"tailored": await repo.list_tailored(user["id"])}


@app.get("/me/tailored/{tid}")
async def my_tailored_one(tid: int, user: dict = Depends(get_current_user)):
    rec = await repo.get_tailored(user["id"], tid)
    if not rec:
        raise HTTPException(404, "Not found.")
    return rec


@app.post("/jobs/search")
async def jobs_search(
    request: Request,
    resume_file: UploadFile = File(None),
    resume_text: str = Form(None),
    query: str = Form(""),
    location: str = Form(""),
    remote_only: bool = Form(False),
    domain: str = Form(""),
    experience: str = Form(""),
    posted_within_hours: int = Form(0),
    companies: str = Form(""),       # comma-separated registry slugs
    limit: int = Form(50),
):
    """
    Scrape + rank jobs against the resume. Ranking here is LLM-free (instant,
    free); the precise LLM gap score runs later via /analyze when a user opens
    a specific job to tailor their resume.
    """
    _check_rate_limit(request.client.host if request.client else "unknown")
    raw_resume = await _resolve_resume(resume_file, resume_text)

    filters = JobFilters(
        query=query.strip(),
        location=location.strip(),
        remote_only=remote_only,
        domain=domain.strip(),
        experience=experience.strip(),
        posted_within_hours=max(0, posted_within_hours),
        companies=[s.strip() for s in companies.split(",") if s.strip()],
        limit=max(1, min(limit, 100)),
    )
    # Lightweight resume payload — ranker tokenizes _raw when no parsed keywords.
    return await search_jobs({"_raw": raw_resume}, filters)


@app.get("/jobs/companies")
def jobs_companies():
    """List the companies currently in the registry (for UI filter chips)."""
    return {"companies": [{"name": c.name, "slug": c.slug, "ats": c.ats}
                          for c in all_companies()]}


@app.post("/outreach/draft")
async def outreach_draft(
    request: Request,
    resume_file: UploadFile = File(None),
    resume_text: str = Form(None),
    job_title: str = Form(...),
    company: str = Form(...),
    department: str = Form(""),
    recruiter_name: str = Form(""),
    recruiter_role: str = Form(""),
    company_context: str = Form(""),   # a VERIFIED recent fact, optional
):
    """
    Draft a personalised recruiter outreach message for one job, grounded in
    the user's real resume. The LLM never fabricates — thin inputs produce an
    honest plainer message flagged with a lower confidence.
    """
    _check_rate_limit(request.client.host if request.client else "unknown")
    raw_resume = await _resolve_resume(resume_file, resume_text)

    if not job_title.strip() or not company.strip():
        raise HTTPException(400, "job_title and company are required.")

    resume_data = await parse_resume(raw_resume)
    recruiter = None
    if recruiter_name.strip():
        recruiter = {"name": recruiter_name.strip(), "role": recruiter_role.strip()}

    return await draft_outreach(
        resume_data=resume_data,
        job={"title": job_title.strip(), "company": company.strip(),
             "department": department.strip()},
        recruiter=recruiter,
        company_context=company_context.strip(),
    )


@app.get("/outreach/contacts")
def outreach_contacts(name: str = "", domain: str = ""):
    """
    Return ranked likely email addresses for a recruiter at a company domain.
    Free pattern-based guessing — these are statistically likely, not verified.
    """
    if not domain.strip():
        raise HTTPException(400, "domain is required (e.g. 'stripe.com').")
    return discover_contacts(name.strip() or None, domain.strip())


@app.get("/outreach/recruiters")
async def outreach_recruiters(company: str = "", role_hint: str = ""):
    """
    Best-effort discovery of recruiters / hiring managers at a company via free
    public search. Results need a human eye — verify before reaching out.
    """
    if not company.strip():
        raise HTTPException(400, "company is required (e.g. 'Stripe').")
    return await find_recruiters(company.strip(), role_hint.strip())


@app.post("/outreach/follow-up")
async def outreach_follow_up(
    request: Request,
    resume_file: UploadFile = File(None),
    resume_text: str = Form(None),
    job_title: str = Form(...),
    company: str = Form(...),
    original_message: str = Form(...),
    days_since: int = Form(...),
    attempt_number: int = Form(1),
    recruiter_name: str = Form(""),
):
    """Draft a follow-up to an earlier outreach that got no reply."""
    _check_rate_limit(request.client.host if request.client else "unknown")
    raw_resume = await _resolve_resume(resume_file, resume_text)
    resume_data = await parse_resume(raw_resume)
    recruiter = {"name": recruiter_name.strip()} if recruiter_name.strip() else None
    return await draft_follow_up(
        resume_data=resume_data,
        job={"title": job_title.strip(), "company": company.strip()},
        original_message=original_message,
        days_since=max(0, days_since),
        attempt_number=max(1, attempt_number),
        recruiter=recruiter,
    )


@app.post("/interview/prep")
async def interview_prep(
    request: Request,
    resume_file: UploadFile = File(None),
    resume_text: str = Form(None),
    job_description: str = Form(...),
):
    """
    Generate an interview-prep pack (likely questions + how to answer them from
    the candidate's real experience) for a specific role.
    """
    _check_rate_limit(request.client.host if request.client else "unknown")
    raw_resume = await _resolve_resume(resume_file, resume_text)

    if not job_description.strip():
        raise HTTPException(400, "Job description cannot be empty.")
    if len(job_description) > MAX_JD_CHARS:
        raise HTTPException(413, f"Job description too long (max {MAX_JD_CHARS} chars).")

    # Parse resume + JD; gap analysis sharpens the gap_questions but is optional.
    resume_data = await parse_resume(raw_resume)
    jd_data = await parse_jd(job_description)
    gap = await run_analysis(raw_resume, job_description)
    gap_result = {"missing_keywords": gap.get("missing_keywords", [])}
    return await prep_interview(resume_data, jd_data, gap_result)


@app.post("/analytics/autopsy")
def analytics_autopsy(payload: dict):
    """
    Stateless application autopsy — caller passes the application records.
    Handy for the extension / testing. For a logged-in user, prefer /me/autopsy.

    Body: {"applications": [ {company, match_score, tailored, outreach_sent, status}, ... ]}
    """
    applications = payload.get("applications", []) if isinstance(payload, dict) else []
    if not isinstance(applications, list):
        raise HTTPException(400, "'applications' must be a list of records.")
    return run_autopsy(applications)


# ════════════════════════════════════════════════════════════
#  USER STORE  (auth-gated; all no-op / dev-user when store disabled)
# ════════════════════════════════════════════════════════════
@app.get("/me")
async def me(user: dict = Depends(get_current_user)):
    """Current user + freemium quota. The frontend calls this right after login."""
    await repo.upsert_profile(user)   # mirror auth user into profiles
    quota = await repo.check_quota(user, "tailor")
    return {
        "id": user["id"],
        "email": user.get("email"),
        "plan": quota["plan"],
        "quota": quota,
        "store_enabled": store_client.is_enabled(),
    }


@app.get("/me/resume")
async def get_my_resume(user: dict = Depends(get_current_user)):
    """Return the user's stored primary resume (so the extension needn't re-upload)."""
    resume = await repo.get_primary_resume(user["id"])
    if not resume:
        raise HTTPException(404, "No saved resume yet.")
    return resume


@app.post("/me/resume")
async def save_my_resume(
    resume_file: UploadFile = File(None),
    resume_text: str = Form(None),
    user: dict = Depends(get_current_user),
):
    """Save/replace the user's primary resume (raw text + parsed)."""
    raw_resume = await _resolve_resume(resume_file, resume_text)
    parsed = await parse_resume(raw_resume)
    await repo.save_primary_resume(user["id"], raw_resume, parsed)
    return {"saved": True, "store_enabled": store_client.is_enabled()}


@app.post("/interactions")
async def log_interaction(payload: dict, user: dict = Depends(get_current_user)):
    """
    Record a personalisation signal (the collaborative-filtering asset).
    Body: {event, job_id?, company?, title?, match_score?, meta?}
    event ∈ view | dismiss | not_interested | more_like_this | apply | outreach_sent
    """
    event = (payload or {}).get("event")
    if not event:
        raise HTTPException(400, "'event' is required.")
    await repo.log_interaction(
        user["id"], event,
        job_id=payload.get("job_id"), company=payload.get("company"),
        title=payload.get("title"), match_score=payload.get("match_score"),
        meta=payload.get("meta"),
    )
    return {"logged": True, "store_enabled": store_client.is_enabled()}


@app.get("/me/applications")
async def my_applications(user: dict = Depends(get_current_user)):
    return {"applications": await repo.list_applications(user["id"])}


@app.post("/me/applications")
async def add_my_application(payload: dict, user: dict = Depends(get_current_user)):
    """Track an application. Body: {company, title, job_id?, match_score?, tailored?, outreach_sent?, status?}"""
    saved = await repo.add_application(user["id"], payload or {})
    return {"saved": bool(saved) or not store_client.is_enabled(), "application": saved}


@app.patch("/me/applications/{app_id}")
async def update_my_application(app_id: int, payload: dict, user: dict = Depends(get_current_user)):
    status = (payload or {}).get("status")
    if not status:
        raise HTTPException(400, "'status' is required.")
    await repo.update_application_status(user["id"], app_id, status)
    return {"updated": True}


@app.get("/me/autopsy")
async def my_autopsy(user: dict = Depends(get_current_user)):
    """Application autopsy over the logged-in user's stored application history."""
    apps = await repo.list_applications(user["id"])
    return run_autopsy(apps)


@app.post("/gmail/draft")
async def gmail_draft(payload: dict, user: dict = Depends(get_current_user)):
    """
    Create a Gmail DRAFT (never sends) from an approved outreach message.

    Body: {google_access_token, to, subject, body, company?, title?}
    The token is the Google provider token from the user's Supabase login,
    which must include the gmail.compose scope. Used once, never stored.
    """
    p = payload or {}
    token = p.get("google_access_token", "")
    try:
        result = await create_draft(
            access_token=token,
            to=p.get("to", ""),
            subject=p.get("subject", ""),
            body=p.get("body", ""),
            from_email=user.get("email"),
        )
    except GmailError as e:
        raise HTTPException(400, str(e))

    # Record that outreach went out (feeds autopsy + personalisation).
    await repo.log_interaction(
        user["id"], "outreach_sent",
        company=p.get("company"), title=p.get("title"),
    )
    return result


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 8000))
    uvicorn.run("main:app", host="0.0.0.0", port=port)
