// Tailor Studio — original vs tailored resume, side by side. Each side shows the
// FULL ATS score (ring + section breakdown, same format as the first scan). The
// tailored side highlights what the agent changed in green. Read-only for now
// (live editing intentionally out of scope).
import { useMemo, useState } from "react";
import { ScorePanel, scoreColor } from "./Score";

const INDIGO = "#4338ca";

/* Word-level diff: returns the tailored text split into segments, each flagged
   `added` when it isn't part of the original (LCS-based). Additions render green. */
function diffAdditions(original, tailored) {
  const a = (original || "").split(/(\s+)/);
  const b = (tailored || "").split(/(\s+)/);
  const n = a.length, m = b.length;
  // LCS length table (resume-sized — a few hundred tokens, well within budget).
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);

  const segs = [];
  let i = 0, j = 0;
  const push = (text, added) => {
    const last = segs[segs.length - 1];
    if (last && last.added === added) last.text += text;
    else segs.push({ text, added });
  };
  while (j < m) {
    if (i < n && a[i] === b[j]) { push(b[j], false); i++; j++; }
    else if (i < n && dp[i + 1][j] >= dp[i][j + 1]) { i++; }      // deleted from original — not shown
    else { push(b[j], true); j++; }                               // added in tailored
  }
  return segs;
}

export default function TailorStudio({ result, onBack }) {
  const [copied, setCopied] = useState(false);

  const original = result.original_text || "";
  const tailored = result.tailored_text || "";
  const originalScore = result.original_score || 0;
  const tailoredScore = result.tailored_score || 0;
  const delta = tailoredScore - originalScore;

  const segments = useMemo(() => diffAdditions(original, tailored), [original, tailored]);

  const copy = async () => {
    try { await navigator.clipboard.writeText(tailored); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch {}
  };
  const download = () => {
    const blob = new Blob([tailored], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "tailored-resume.txt"; a.click();
    URL.revokeObjectURL(url);
  };

  const paneText = { fontSize: 13, lineHeight: 1.75, color: "var(--text)", whiteSpace: "pre-wrap", fontFamily: "'DM Mono', monospace", padding: 18, minHeight: 300 };

  return (
    <main style={{ maxWidth: 1120, margin: "0 auto", padding: "36px 24px 80px" }} className="fade-up">

      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12, marginBottom: 18 }}>
        <button onClick={onBack} style={{ padding: "8px 16px", background: "transparent", border: "1px solid var(--border2)", borderRadius: 100, color: "var(--muted)", fontSize: 13, fontWeight: 500 }}>← Back to analysis</button>
        <div style={{ display: "flex", gap: 10 }}>
          <button onClick={copy} style={{ padding: "8px 16px", background: "transparent", border: "1px solid var(--border2)", borderRadius: 100, color: copied ? INDIGO : "var(--text)", fontSize: 13, fontWeight: 500 }}>{copied ? "✓ Copied" : "Copy tailored"}</button>
          <button onClick={download} style={{ padding: "8px 16px", background: INDIGO, border: "none", borderRadius: 100, color: "#fff", fontSize: 13, fontWeight: 600 }}>Download .txt</button>
        </div>
      </div>

      <h1 style={{ fontFamily: "'Syne',sans-serif", fontWeight: 800, fontSize: "clamp(24px,3.5vw,34px)", letterSpacing: "-0.02em", marginBottom: 6 }}>
        Your tailored resume
        {delta > 0 && <span style={{ color: "#16a34a", fontSize: 18, marginLeft: 12 }}>▲ +{delta} ATS points</span>}
        {delta < 0 && <span style={{ color: "#dc2626", fontSize: 16, marginLeft: 12 }}>▼ {delta}</span>}
      </h1>
      <p style={{ color: "var(--muted)", fontSize: 14, marginBottom: 26, lineHeight: 1.6 }}>
        Each side is scored against the job, the same way your first scan was. <span style={{ background: "#dcfce7", color: "#15803d", padding: "1px 6px", borderRadius: 4, fontWeight: 600 }}>Green</span> shows what the agent added or changed.
      </p>

      {/* Side by side */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: 18 }}>

        {/* Original */}
        <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 16, overflow: "hidden" }}>
          <div style={{ padding: "18px 18px 8px", borderBottom: "1px solid var(--border)" }}>
            <div style={{ fontSize: 12, fontWeight: 600, letterSpacing: "0.08em", color: "var(--muted)", marginBottom: 14 }}>ORIGINAL — before</div>
            <ScorePanel score={originalScore} sections={result.original_sections} />
          </div>
          <div style={{ ...paneText, color: "#475569" }}>{original}</div>
        </div>

        {/* Tailored */}
        <div style={{ background: "var(--surface)", border: `2px solid ${INDIGO}`, borderRadius: 16, overflow: "hidden" }}>
          <div style={{ padding: "18px 18px 8px", borderBottom: "1px solid var(--border)", background: "#f7f8ff" }}>
            <div style={{ fontSize: 12, fontWeight: 600, letterSpacing: "0.08em", color: INDIGO, marginBottom: 14 }}>TAILORED ✦ — after</div>
            <ScorePanel score={tailoredScore} sections={result.tailored_sections} />
          </div>
          <div style={paneText}>
            {segments.map((s, i) =>
              s.added
                ? <span key={i} style={{ background: "#dcfce7", color: "#14532d", borderBottom: "2px solid #16a34a", borderRadius: 2 }}>{s.text}</span>
                : <span key={i}>{s.text}</span>
            )}
          </div>
        </div>
      </div>

      {/* What changed */}
      {result.changes?.length > 0 && (
        <div style={{ marginTop: 22, background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 16, padding: 22 }}>
          <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.1em", color: "var(--muted)", marginBottom: 14 }}>WHAT CHANGED</div>
          {result.changes.map((c, i) => (
            <div key={i} style={{ display: "flex", gap: 10, marginBottom: 10, alignItems: "flex-start" }}>
              <span style={{ color: "#16a34a", flexShrink: 0, fontWeight: 700 }}>✦</span>
              <span style={{ fontSize: 14, color: "#475569", lineHeight: 1.5 }}>{c}</span>
            </div>
          ))}
          <p style={{ fontSize: 12, color: "var(--muted)", marginTop: 12, lineHeight: 1.6, borderTop: "1px solid var(--border)", paddingTop: 12 }}>
            ⚠ Review every change before using it — keep only what's genuinely true of you.
          </p>
        </div>
      )}
    </main>
  );
}
