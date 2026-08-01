import hashlib
import logging
import os
from collections import OrderedDict
from groq import AsyncGroq

logger = logging.getLogger(__name__)

_client = None

def get_client():
    global _client
    if _client is None:
        api_key = os.getenv("GROQ_API_KEY")
        if not api_key:
            raise ValueError("GROQ_API_KEY missing")
        _client = AsyncGroq(api_key=api_key)
    return _client


class LLMUnavailable(Exception):
    """Both providers failed (e.g. Groq daily cap hit AND Gemini failed)."""


# ── Response cache ────────────────────────────────────────────
# Identical prompts return identical JSON, so we cache them. This is the biggest
# lever against rate limits: re-analysing the same resume/JD, or the /tailor flow
# re-scoring a resume it just parsed, costs ZERO tokens on a hit. Bounded LRU.
_CACHE: "OrderedDict[str, dict]" = OrderedDict()
_CACHE_MAX = int(os.getenv("LLM_CACHE_MAX", "1000"))
_CACHE_ENABLED = os.getenv("LLM_CACHE", "true").lower() == "true"


def _cache_key(system: str, user: str, temperature: float, max_tokens: int, model: str) -> str:
    raw = f"{model}\x00{temperature}\x00{max_tokens}\x00{system}\x00{user}"
    return hashlib.md5(raw.encode("utf-8")).hexdigest()


def _cache_get(key: str):
    if not _CACHE_ENABLED or key not in _CACHE:
        return None
    _CACHE.move_to_end(key)          # mark most-recently-used
    return _CACHE[key]


def _cache_put(key: str, value: dict) -> None:
    if not _CACHE_ENABLED:
        return
    _CACHE[key] = value
    _CACHE.move_to_end(key)
    while len(_CACHE) > _CACHE_MAX:
        _CACHE.popitem(last=False)   # evict least-recently-used


async def complete_json(system: str, user: str, *, temperature: float = 0.1,
                        max_tokens: int = 2000, groq_model: str | None = None) -> dict:
    """
    JSON-mode completion with automatic failover: Groq first, Gemini on ANY Groq
    failure (rate limit, timeout, error). Returns the parsed dict.

    Identical calls are served from an in-memory LRU cache (no LLM hit), which is
    the primary defence against the free-tier daily caps.

    Raises LLMUnavailable if BOTH providers fail — callers should surface an
    honest "temporarily unavailable" instead of a fabricated result.
    """
    from utils.json_utils import extract_json
    groq_model = groq_model or os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile")

    key = _cache_key(system, user, temperature, max_tokens, groq_model)
    cached = _cache_get(key)
    if cached is not None:
        logger.info("[llm] cache hit")
        return cached

    # ── Groq (primary) ──
    try:
        client = get_client()
        resp = await client.chat.completions.create(
            model=groq_model,
            temperature=temperature,
            max_tokens=max_tokens,
            response_format={"type": "json_object"},
            messages=[{"role": "system", "content": system},
                      {"role": "user", "content": user}],
            timeout=25,
        )
        data = extract_json(resp.choices[0].message.content)
        if data:
            _cache_put(key, data)
            return data
        logger.warning("[llm] Groq returned unparseable JSON — trying Gemini")
    except Exception as e:
        logger.warning("[llm] Groq failed (%s) — trying Gemini", str(e)[:120])

    # ── Gemini (fallback) ──
    try:
        import google.generativeai as genai
        genai.configure(api_key=os.getenv("GEMINI_API_KEY"))
        gemini_model = os.getenv("GEMINI_MODEL", "gemini-flash-latest")
        model = genai.GenerativeModel(model_name=gemini_model, system_instruction=system)
        resp = model.generate_content(user)
        data = extract_json(resp.text)
        if data:
            _cache_put(key, data)
            return data
        logger.warning("[llm] Gemini returned unparseable JSON")
    except Exception as e:
        logger.warning("[llm] Gemini failed: %s", str(e)[:120])

    raise LLMUnavailable("Both Groq and Gemini failed")