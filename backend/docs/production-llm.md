# Production LLM strategy — avoiding rate limits at scale

The free Groq + Gemini tiers have daily caps that get exhausted under real load
(each `/tailor` is ~6 model calls). This is how JobFit stays reliable in
production, in order of impact.

## 1. Response caching (built — `utils/llm_client.py`)
Identical prompts return cached JSON with **zero** LLM calls. Re-analysing the
same resume/JD, or the `/tailor` flow re-scoring a resume it just parsed, is
free on a cache hit. Bounded LRU.

| Env var | Default | Purpose |
|---|---|---|
| `LLM_CACHE` | `true` | Master on/off for the response cache |
| `LLM_CACHE_MAX` | `1000` | Max cached entries (LRU eviction) |

For multi-instance deploys, move this cache to Redis (same key scheme).

## 2. Right-size the model (built — seam only)
Parsing (resume/JD/gap) is high-frequency and tolerant of a smaller model;
tailoring needs the strong one. Split them to cut token spend ~50–60%.

| Env var | Default | Purpose |
|---|---|---|
| `GROQ_MODEL` | `llama-3.3-70b-versatile` | Main model (tailoring, outreach) |
| `GROQ_PARSE_MODEL` | = `GROQ_MODEL` | Parsing/gap model — set to e.g. `llama-3.1-8b-instant` |
| `GEMINI_MODEL` | `gemini-flash-latest` | Fallback model |

## 3. Multi-provider failover (built — `complete_json`)
Groq → Gemini automatically today. For production add a **paid tier on at least
one provider** — this is the real fix that removes daily caps:
- **Gemini pay-as-you-go**: flash-tier is cents; simplest upgrade.
- **Groq Dev tier**: higher TPD.
- Optionally add a 3rd provider (Anthropic/OpenAI) in `complete_json` for
  defence-in-depth.

## 4. Fewer calls per action
`/tailor` re-scores the original redundantly; caching (#1) already neutralises
most of this because the original parse is cached from the preceding `/analyze`.

## 5. Queue + backpressure (not yet built)
Under spikes, move heavy work to **Celery + Redis** and show a "queued" state
instead of failing. Per-user rate limits already exist in `main.py`.

## 6. Observability (not yet built)
Track token usage per provider and alert before caps. Log cache hit-rate to tune
`LLM_CACHE_MAX`.

## Honest failure
When every provider is exhausted, the API returns **503 with a clear
rate-limit message** (`RATE_LIMIT_MSG`) rather than a fabricated score — see
`LLMUnavailable` handling in `main.py`.
