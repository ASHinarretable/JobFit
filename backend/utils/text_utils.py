import re
from typing import List

# Common words that add noise, not skill signal, when we tokenize raw resume text.
_STOP = {
    "the", "and", "for", "with", "you", "your", "our", "are", "will", "this",
    "that", "have", "from", "their", "they", "all", "can", "who", "what", "was",
    "were", "has", "had", "not", "but", "out", "use", "used", "using", "into",
    "job", "role", "work", "worked", "working", "team", "teams", "experience",
    "years", "year", "skills", "skill", "ability", "strong", "good", "new", "etc",
    "including", "across", "various", "responsible", "responsibilities", "such",
    "email", "phone", "com", "gmail", "www", "http", "https", "project", "projects",
    "university", "college", "degree", "education", "based", "also", "well", "more",
}
_TOKEN_RE = re.compile(r"[a-zA-Z][a-zA-Z0-9+#.]*")


def keywords_from_text(text: str, limit: int = 60) -> List[str]:
    """
    Best-effort keyword extraction from raw text, used as a SAFETY NET when the
    LLM parser can't structure a resume. Filters stopwords and short tokens so
    the gap analyzer always has real terms to match against — never an empty set.
    """
    out: List[str] = []
    seen = set()
    for raw in _TOKEN_RE.findall(text or ""):
        t = raw.lower().strip(".")
        if len(t) < 3 or t in _STOP or t in seen:
            continue
        seen.add(t)
        out.append(t)
        if len(out) >= limit:
            break
    return out


def normalize(text: str) -> List[str]:
    text = text.lower()
    text = re.sub(r"[^a-z0-9\s]", " ", text)
    text = re.sub(r"\s+", " ", text)
    return text.split()

def smart_truncate(text: str, limit: int) -> str:
    if len(text) <= limit:
        return text
    return text[:limit//2] + "\n...\n" + text[-limit//2:]

def dedupe_preserve_order(items: List[str]) -> List[str]:
    seen = set()
    result = []
    for item in items:
        if item not in seen:
            seen.add(item)
            result.append(item)
    return result