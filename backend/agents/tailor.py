"""
agents/tailor.py  —  AGENT 7
Produces a FULL tailored resume document (not just bullet suggestions), so the
UI can show original-vs-tailored side by side and score each honestly.

The output is the complete rewritten resume text. We then re-parse and re-score
that text against the JD elsewhere, so the "after" ATS score is REAL — measured
on the actual tailored document, never invented.

Cardinal rule (same as every generative agent here): NEVER fabricate. Keep every
employer, title, date, and degree exactly as in the original. Only surface skills
and impact the candidate genuinely has — rephrased to match the JD, quantified
where the original implies it. Inventing a skill to boost the score is a fireable
offence for a real resume writer, and it gets the candidate caught.

Model: Groq Llama-3.3-70b (free) primary, Gemini Flash fallback.
"""
import json
import logging
import os
from typing import List

from dotenv import load_dotenv
from pydantic import BaseModel, Field

from utils.json_utils import extract_json
from utils.llm_client import complete_json, LLMUnavailable

load_dotenv()
logger = logging.getLogger(__name__)

MODEL       = os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile")
TEMPERATURE = float(os.getenv("TAILOR_TEMPERATURE", "0.35"))
MAX_TOKENS  = int(os.getenv("TAILOR_MAX_TOKENS", "3200"))
MAX_RESUME_CHARS = 8000


class TailorResponse(BaseModel):
    tailored_resume: str = ""
    changes: List[str] = Field(default_factory=list)


SYSTEM = """
You are an expert resume writer who tailors a candidate's EXISTING resume to a
specific job — truthfully. You rewrite the whole document so it reads naturally
and passes ATS screening for THIS role.

You receive the candidate's full original resume text, the job's key
requirements/keywords, and the specific gaps between them.

Return ONLY a valid JSON object:

{
  "tailored_resume": "the COMPLETE tailored resume as plain text, ready to paste. Preserve the original's sections and order. Keep it ATS-clean: standard headings (Summary, Skills, Experience, Projects, Education), simple bullet points, no tables or columns.",
  "changes": ["short, specific list of the edits you made — e.g. 'Added REST API to Skills', 'Rewrote 2nd bullet to lead with Built and quantify impact', 'Reworded summary to mirror the JD'"]
}

HOW TO TAILOR:
1. Weave in MISSING keywords the candidate plausibly has — into Skills, the
   summary, or existing bullets. If a missing keyword has no truthful basis in
   the original, DO NOT add it; note that in changes instead.
2. Strengthen weak bullets: strong action verb first (Built, Designed, Led,
   Automated, Reduced), then what + measurable result. Keep any real numbers;
   only estimate when the original clearly implies a magnitude.
3. Mirror the JD's phrasing where it's honest (e.g. "REST APIs" if that's the
   JD's wording and the person built APIs).
4. Add or tighten a Professional Summary at the top that reflects THIS role.
5. Keep length reasonable (1 page for early-career).

ABSOLUTE RULES — NEVER FABRICATE:
- Never change or invent employers, job titles, dates, degrees, or institutions.
- Never claim a skill, tool, or achievement the original gives no basis for.
- Prefer an honest gap over a fake match. It's fine for the tailored resume to
  still be missing something — say so in changes.
- Return ONLY the JSON object.
"""


def _brief_jd(jd_data: dict) -> dict:
    return {
        "required_skills": (jd_data.get("required_skills") or [])[:15],
        "preferred_skills": (jd_data.get("preferred_skills") or [])[:10],
        "keywords": (jd_data.get("keywords") or [])[:30],
        "must_have_phrases": (jd_data.get("must_have_phrases") or [])[:10],
        "job_title": jd_data.get("job_title"),
    }


def _missing(gap_result: dict) -> List[str]:
    out = []
    for m in (gap_result or {}).get("missing_keywords", []):
        out.append(m if isinstance(m, str) else m.get("keyword", ""))
    return [k for k in out if k][:12]


async def tailor_resume(resume_text: str, jd_data: dict, gap_result: dict | None = None) -> dict:
    """
    Rewrite the whole resume tailored to the JD. Always returns a complete dict;
    on failure, falls back to returning the original text unchanged (honest — we
    didn't improve it) rather than raising.
    """
    original = (resume_text or "")[:MAX_RESUME_CHARS]
    payload = {
        "original_resume": original,
        "job": _brief_jd(jd_data),
        "missing_keywords_to_weave_in_if_truthful": _missing(gap_result or {}),
    }
    user_message = f"Tailor this resume:\n\n{json.dumps(payload, ensure_ascii=False)}"

    # Groq → Gemini failover. If BOTH are exhausted, raise so the endpoint can
    # tell the user the honest truth (rate-limited) instead of a vague "try again".
    raw = await complete_json(SYSTEM, user_message, temperature=TEMPERATURE,
                              max_tokens=MAX_TOKENS, groq_model=MODEL)

    try:
        result = TailorResponse(**raw).model_dump()
    except Exception:
        result = {"tailored_resume": "", "changes": []}

    # Honest fallback: if the model returned an empty document, keep the original.
    if not result.get("tailored_resume", "").strip():
        return {
            "tailored_resume": original,
            "changes": ["The tailoring model returned an empty result — showing your original. Please try again."],
        }
    return result


# ── Smoke test ────────────────────────────────────────────────
if __name__ == "__main__":
    import asyncio
    resume = (
        "Rahul Sharma\n"
        "Skills: Python, Django, PostgreSQL\n"
        "Experience:\nBackend Intern, Webify (2023)\n"
        "- worked on api endpoints\n- fixed slow database queries\n"
        "Education: B.Tech CS, Mumbai University 2024"
    )
    jd = {"job_title": "Backend Engineer", "required_skills": ["Python", "Django", "REST APIs", "Docker"],
          "keywords": ["Python", "Django", "REST API", "PostgreSQL", "Docker", "CI/CD"]}
    gap = {"missing_keywords": ["REST API", "Docker", "CI/CD"]}
    out = asyncio.run(tailor_resume(resume, jd, gap))
    print(json.dumps(out, indent=2))
