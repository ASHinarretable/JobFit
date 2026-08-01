// Shared score components so the analyze screen and the tailor studio render
// the ATS score in the exact same format (ring + section breakdown).
import { useEffect, useState } from "react";

const INK = "#0c1445";
export const scoreColor = (s) => (s >= 75 ? "#16a34a" : s >= 55 ? "#d97706" : "#dc2626");

export function ScoreRing({ score, size = 130 }) {
  const [display, setDisplay] = useState(0);
  const R = 52, C = 2 * Math.PI * R;
  const color = scoreColor(score);
  const label = score >= 75 ? "STRONG MATCH" : score >= 55 ? "PARTIAL MATCH" : "NEEDS WORK";

  useEffect(() => {
    let start = null, dur = 1000;
    const tick = (ts) => {
      if (!start) start = ts;
      const p = Math.min((ts - start) / dur, 1);
      setDisplay(Math.round(p * score));
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, [score]);

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
      <svg width={size} height={size} viewBox="0 0 130 130">
        <circle cx={65} cy={65} r={R} fill="none" stroke="#e5e8f0" strokeWidth={10} />
        <circle cx={65} cy={65} r={R} fill="none" stroke={color} strokeWidth={10}
          strokeDasharray={`${(display / 100) * C} ${C}`} strokeLinecap="round"
          transform="rotate(-90 65 65)" style={{ transition: "stroke-dasharray .05s linear" }} />
        <text x={65} y={60} textAnchor="middle" dominantBaseline="central" fill={INK} fontSize={26} fontWeight={800} fontFamily="'Syne',sans-serif">{display}</text>
        <text x={65} y={80} textAnchor="middle" dominantBaseline="central" fill="#94a3b8" fontSize={11} fontFamily="'Inter',sans-serif">/100</text>
      </svg>
      <span style={{ fontFamily: "'Inter',sans-serif", fontSize: 11, fontWeight: 600, letterSpacing: "0.1em", color, padding: "4px 12px", borderRadius: 20, background: `${color}14`, border: `1px solid ${color}33` }}>{label}</span>
    </div>
  );
}

export function Bar({ label, score, delay = 0 }) {
  const [w, setW] = useState(0);
  const color = scoreColor(score);
  useEffect(() => {
    const t = setTimeout(() => setW(score), delay);
    return () => clearTimeout(t);
  }, [score, delay]);
  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 5 }}>
        <span style={{ fontFamily: "'Inter',sans-serif", fontSize: 11, fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: "var(--muted)" }}>{label.replace(/_/g, " ")}</span>
        <span style={{ fontSize: 13, fontWeight: 600, color }}>{score}%</span>
      </div>
      <div style={{ height: 6, background: "#eceff5", borderRadius: 3, overflow: "hidden" }}>
        <div style={{ height: "100%", width: `${w}%`, background: color, borderRadius: 3, transition: `width 0.9s cubic-bezier(.4,0,.2,1) ${delay}ms` }} />
      </div>
    </div>
  );
}

// Ring + section breakdown, side by side — the "full score" format.
export function ScorePanel({ score, sections }) {
  return (
    <div style={{ display: "flex", gap: 24, alignItems: "center", flexWrap: "wrap" }}>
      <ScoreRing score={score || 0} size={112} />
      <div style={{ flex: 1, minWidth: 180 }}>
        {Object.entries(sections || {}).map(([k, v], i) => (
          <Bar key={k} label={k} score={v} delay={i * 100} />
        ))}
      </div>
    </div>
  );
}
