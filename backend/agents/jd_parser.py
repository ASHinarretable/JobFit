"""
agents/jd_parser.py  —  AGENT 2
Reads raw job description → extracts what the employer actually wants.
Model: Groq Llama-3.3-70b (free, configured via env)
"""
import json
import logging
import os
import re, asyncio
from pydantic import BaseModel
from typing import List, Optional, Dict
from dotenv import load_dotenv
from utils.json_utils import extract_json
from utils.llm_client import complete_json, LLMUnavailable
load_dotenv()
logger = logging.getLogger(__name__)

class JDResponse(BaseModel):
    job_title: Optional[str]
    company: Optional[str]
    seniority: str = "not_specified"
    employment_type: str = "not_specified"
    required_skills: List[str] = []
    preferred_skills: List[str] = []
    technologies: List[str] = []
    soft_skills: List[str] = []
    experience_required: str = "not_specified"
    education_required: str = "not_specified"
    keywords: List[str] = []
    keyword_frequency: Dict[str, int] = {}
    must_have_phrases: List[str] = []
    red_flags_if_missing: List[str] = []
    responsibilities: List[str] = []
    industry_context: Optional[str]
    
    
# ── Config constants ──────────────────────────────────────────
# Parsing is high-frequency and cheap-to-get-right, so it can run on a smaller
# model. Defaults to the main model; set GROQ_PARSE_MODEL to right-size tokens.
MODEL        = os.getenv("GROQ_PARSE_MODEL") or os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile")
TEMPERATURE  = float(os.getenv("JD_TEMPERATURE", "0.05"))
MAX_TOKENS   = int(os.getenv("JD_MAX_TOKENS", "2000"))
JD_MAX_CHARS = 6000   # ~1500 tokens, leaves room for prompt + response
MAX_RETRIES = 3

# ── Default structure — returned when parsing fails ───────────
DEFAULT = {
    "job_title":             None,
    "company":               None,
    "seniority":             "not_specified",
    "employment_type":       "not_specified",
    "required_skills":       [],
    "preferred_skills":      [],
    "technologies":          [],
    "soft_skills":           [],
    "experience_required":   "not_specified",
    "education_required":    "not_specified",
    "keywords":              [],
    "keyword_frequency":     {},
    "must_have_phrases":     [],
    "red_flags_if_missing":  [],
    "responsibilities":      [],
    "industry_context":      None,
}

SYSTEM = """
You are a senior technical recruiter with 15 years of experience parsing job descriptions.

Your job: extract EXACTLY what the employer wants so a candidate can tailor their resume.

Return ONLY a valid JSON object — no markdown, no explanation:

{
  "job_title": "exact role title",
  "company": "company name or null",
  "seniority": "intern | fresher | junior | mid | senior | lead",
  "employment_type": "full-time | internship | contract | part-time",
  "required_skills": ["skills explicitly labeled required / must-have"],
  "preferred_skills": ["skills labeled preferred / nice-to-have / bonus"],
  "technologies": ["every specific tool, language, framework, cloud, platform"],
  "soft_skills": ["communication", "teamwork",etc.],
  "experience_required": "e.g. 0-1 years / 2+ years / fresher /  not_specified",
  "education_required": "e.g. B.Tech CS / Any degree /  not_specified",
  "keywords": ["COMPREHENSIVE list — every technical term an ATS would scan for.  Include synonyms: e.g. both 'REST' and 'REST API' and 'RESTful'"],
  "keyword_frequency": { "Python": 4, "Docker": 2 },
  "must_have_phrases": ["exact phrases from the JD that should appear on a resume"],
  "red_flags_if_missing": ["3-5 skills so critical missing them = instant rejection"],
  "responsibilities": ["key responsibilities listed in the JD"],
  "industry_context": "one sentence about what this role/company does"
}

Rules:
- Return ONLY the JSON object, nothing else.
- keywords must be exhaustive — this is what gets compared against the resume.
- red_flags_if_missing: only truly non-negotiable skills.
"""

# ── Shape validator ───────────────────────────────────────────
def _validate(data: dict) -> dict:
    validated = {**DEFAULT, **data}
    
    # Ensure list fields
    for key in [
        "required_skills", "preferred_skills", "technologies",
        "soft_skills", "keywords", "must_have_phrases",
        "red_flags_if_missing", "responsibilities"
    ]:
        if not isinstance(validated.get(key), list):
            validated[key] = []

    # Ensure dict
    if not isinstance(validated.get("keyword_frequency"), dict):
        validated["keyword_frequency"] = {}
    
    # Deduplicate keywords while preserving order
    seen = set()
    validated["keywords"] = [
        x for x in validated["keywords"]
        if not (x in seen or seen.add(x))
    ]
    return validated


# ── Main function ─────────────────────────────────────────────
async def parse_jd(text: str) -> dict:
    truncated_text = text[:JD_MAX_CHARS]
    """
    Parse a job description and extract structured requirements.

    Args:
        text: Raw job description text

    Returns:
        dict with keys: job_title, required_skills, preferred_skills,
        technologies, keywords, red_flags_if_missing, and more.
        Always returns a complete dict — missing fields use defaults.
    """
    for attempt in range(MAX_RETRIES):
        try:
            # Groq → Gemini failover so a Groq daily-cap 429 doesn't kill parsing.
            parsed = await complete_json(
                SYSTEM,
                f"Parse this job description:\n\n{truncated_text}",
                temperature=TEMPERATURE, max_tokens=MAX_TOKENS, groq_model=MODEL,
            )
            validated = JDResponse(**parsed)  # Pydantic validation
            if not validated.keywords:
                raise ValueError("Invalid response structure")
            return _validate(validated.model_dump())

        except LLMUnavailable:
            # Both providers down — don't burn retries, surface it to the caller.
            logger.error("[jd_parser] both providers unavailable")
            raise
        except Exception as e:
            logger.warning(f"[jd_parser] Attempt {attempt +1} failed: {e}")

        if attempt < MAX_RETRIES - 1:
            await asyncio.sleep(1)  # brief pause before retrying

    logger.error("[jd_parser] All attempts failed")
    return _validate({})


# ── Test ──────────────────────────────────────────────────────
if __name__ == "__main__":
    logging.basicConfig(level=logging.DEBUG)

    test_jd = """
    Backend Developer — FinTech Startup, Mumbai
    We are hiring a Python developer to build financial data APIs.
    Must have: Python, Django, REST APIs, PostgreSQL
    Nice to have: Docker, AWS, Redis
    Experience: 1-3 years. B.Tech CS preferred.
    Responsibilities:
    - Design and build RESTful APIs for mobile and web clients
    - Write and optimise PostgreSQL queries
    - Collaborate with frontend team in an Agile environment
    """

    result = parse_jd(test_jd)
    print(json.dumps(result, indent=2))