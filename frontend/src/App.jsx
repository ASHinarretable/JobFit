import { useState, useRef, useEffect } from "react";
import { useAuth } from "./auth";
import { postForm } from "./lib/api";
import Login from "./components/Login";
import Outreach from "./components/Outreach";
import TailorStudio from "./components/TailorStudio";
import { ScoreRing, Bar } from "./components/Score";

const INDIGO = "#4338ca";
const INK = "#0c1445";
const EYEBROW = { fontFamily: "'Inter',sans-serif", fontSize: 11, fontWeight: 600, letterSpacing: "0.14em", textTransform: "uppercase" };

/* ─────────────────────────────────────────────────────────
   Keyword chip
───────────────────────────────────────────────────────── */
function Chip({ text, type }) {
  const map = {
    present:           { bg: "#dcfce7", bd: "#86efac", cl: "#15803d" },
    missing_critical:  { bg: "#fee2e2", bd: "#fca5a5", cl: "#b91c1c" },
    missing_important: { bg: "#fef3c7", bd: "#fcd34d", cl: "#b45309" },
    missing_nice:      { bg: "#ede9fe", bd: "#c4b5fd", cl: "#6d28d9" },
  };
  const s = map[type] || map.missing_nice;
  return (
    <span style={{
      display: "inline-block", padding: "4px 11px", margin: "3px 3px",
      borderRadius: 20, fontSize: 12, fontWeight: 500, fontFamily: "'Inter',sans-serif",
      background: s.bg, border: `1px solid ${s.bd}`, color: s.cl,
    }}>{text}</span>
  );
}

/* ─────────────────────────────────────────────────────────
   Loader
───────────────────────────────────────────────────────── */
const STEPS = [
  "Parsing your resume…",
  "Extracting the job's requirements…",
  "Running the gap analysis…",
  "Rewriting your bullet points…",
];
function Loader() {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), 4000);
    return () => clearInterval(t);
  }, []);
  return (
    <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 16, padding: "32px 28px" }}>
      {STEPS.map((s, i) => (
        <div key={i} style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 16, opacity: i > step ? 0.3 : 1, transition: "opacity 0.4s" }}>
          <div style={{
            width: 9, height: 9, borderRadius: "50%",
            background: i <= step ? INDIGO : "var(--border2)",
            animation: i === step ? "pulse 1.2s infinite" : "none", flexShrink: 0,
          }} />
          <span style={{ fontSize: 14, color: i < step ? INDIGO : i === step ? "var(--text)" : "var(--muted)" }}>{s}</span>
          {i < step && <span style={{ marginLeft: "auto", fontSize: 12, color: INDIGO }}>✓</span>}
        </div>
      ))}
      <div style={{ marginTop: 20, height: 3, background: "var(--surface2)", borderRadius: 2, overflow: "hidden" }}>
        <div style={{ height: "100%", background: INDIGO, borderRadius: 2, width: `${((step + 1) / STEPS.length) * 100}%`, transition: "width 4s linear" }} />
      </div>
    </div>
  );
}

const SECTION_LABEL = { ...EYEBROW, fontSize: 10, color: "var(--muted)", marginBottom: 12 };
const CARD = { background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 16, padding: 22 };

/* ─────────────────────────────────────────────────────────
   Main App
───────────────────────────────────────────────────────── */
export default function App() {
  const { authEnabled, loading: authLoading, user, signOut } = useAuth();
  const [view, setView] = useState("analyze");
  const [mode, setMode] = useState("file");
  const [file, setFile] = useState(null);
  const [resumeTxt, setResumeTxt] = useState("");
  const [jd, setJd] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState("score");
  const [quota, setQuota] = useState(null);
  const [tailorResult, setTailorResult] = useState(null);
  const [tailoring, setTailoring] = useState(false);
  const fileRef = useRef();

  const buildForm = () => {
    const fd = new FormData();
    fd.append("job_description", jd);
    if (mode === "file") fd.append("resume_file", file);
    else fd.append("resume_text", resumeTxt);
    return fd;
  };

  const analyze = async () => {
    if (!jd.trim()) { setErr("Paste a job description."); return; }
    if (mode === "file" && !file) { setErr("Upload your resume."); return; }
    if (mode === "text" && !resumeTxt.trim()) { setErr("Paste your resume text."); return; }
    setErr(""); setLoading(true); setResult(null);
    try {
      const data = await postForm("/analyze", buildForm());
      setResult(data);
      if (data._quota) setQuota(data._quota);
      setTab("score");
    } catch (e) {
      setErr(e.message || "Analysis failed — is the backend running?");
    } finally { setLoading(false); }
  };

  // The metered "tailor" action → opens the side-by-side studio.
  const runTailor = async () => {
    setErr(""); setTailoring(true);
    try {
      const data = await postForm("/tailor", buildForm());
      setTailorResult(data);
      if (data._quota) setQuota(data._quota);
    } catch (e) {
      setErr(e.message || "Tailoring failed. Try again.");
    } finally { setTailoring(false); }
  };

  if (authEnabled && authLoading) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <span style={{ color: "var(--muted)", fontSize: 14 }}>Loading…</span>
      </div>
    );
  }
  if (authEnabled && !user) return <Login />;

  const TABS = [
    { id: "score", label: "Score" },
    { id: "gaps", label: "Keyword Gaps" },
    { id: "wins", label: "Quick Wins" },
  ];

  return (
    <div style={{ minHeight: "100vh" }}>

      {/* ── Top bar ── */}
      <header style={{
        borderBottom: "1px solid var(--border)", padding: "0 28px", height: 60,
        display: "flex", alignItems: "center", justifyContent: "space-between",
        position: "sticky", top: 0, zIndex: 100,
        background: "rgba(255,255,255,.85)", backdropFilter: "blur(12px)",
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ width: 30, height: 30, background: INDIGO, borderRadius: 8, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <svg width={17} height={17} viewBox="0 0 16 16" fill="none">
              <rect x={2} y={5} width={12} height={9} rx={2} stroke="#fff" strokeWidth={1.8} />
              <path d="M5 5V4a3 3 0 016 0v1" stroke="#fff" strokeWidth={1.8} strokeLinecap="round" />
              <line x1={8} y1={8} x2={8} y2={11} stroke="#fff" strokeWidth={1.8} strokeLinecap="round" />
              <line x1={6} y1={9.5} x2={10} y2={9.5} stroke="#fff" strokeWidth={1.8} strokeLinecap="round" />
            </svg>
          </div>
          <span style={{ fontFamily: "'Syne',sans-serif", fontWeight: 800, fontSize: 19, letterSpacing: "-0.02em", color: INK }}>
            Job<span style={{ color: INDIGO }}>Fit</span>
          </span>

          <nav style={{ display: "flex", gap: 4, marginLeft: 18 }}>
            {[["analyze", "Analyze"], ["outreach", "Outreach"]].map(([id, label]) => (
              <button key={id} onClick={() => setView(id)} style={{
                padding: "6px 15px", borderRadius: 100, fontSize: 13, fontWeight: 500,
                background: view === id ? "#eef0fc" : "transparent",
                border: "1px solid transparent",
                color: view === id ? INDIGO : "var(--muted)", transition: "all .2s",
              }}>{label}</button>
            ))}
          </nav>
        </div>

        {authEnabled && user && (
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            {quota && quota.limit != null && (
              <span style={{
                fontSize: 12, fontWeight: 500,
                color: quota.remaining > 0 ? "#15803d" : "#b91c1c",
                border: `1px solid ${quota.remaining > 0 ? "#86efac" : "#fca5a5"}`,
                background: quota.remaining > 0 ? "#dcfce7" : "#fee2e2",
                padding: "4px 11px", borderRadius: 20,
              }}>
                {quota.remaining}/{quota.limit} free tailors left
              </span>
            )}
            <span style={{ fontSize: 13, color: "var(--muted)" }}>{user.email}</span>
            <button onClick={signOut} style={{
              padding: "6px 13px", borderRadius: 100, fontSize: 12, fontWeight: 500,
              background: "transparent", border: "1px solid var(--border2)", color: "var(--muted)", transition: "all .2s",
            }}
              onMouseEnter={(e) => { e.currentTarget.style.borderColor = "#dc2626"; e.currentTarget.style.color = "#dc2626"; }}
              onMouseLeave={(e) => { e.currentTarget.style.borderColor = "var(--border2)"; e.currentTarget.style.color = "var(--muted)"; }}
            >Log out</button>
          </div>
        )}
      </header>

      {view === "outreach" && <Outreach />}

      {/* Tailor studio takes over the screen when a tailored result exists */}
      {view === "analyze" && tailorResult && (
        <TailorStudio result={tailorResult} jobDescription={jd} onBack={() => setTailorResult(null)} />
      )}

      {view === "analyze" && !tailorResult && (
        <main style={{ maxWidth: 920, margin: "0 auto", padding: "48px 24px 80px" }}>

          {/* Hero */}
          {!result && !loading && (
            <div style={{ textAlign: "center", marginBottom: 44 }} className="fade-up">
              <div style={{ ...EYEBROW, color: INDIGO, marginBottom: 16 }}>Match · Tailor · Apply</div>
              <h1 style={{ fontFamily: "'Syne',sans-serif", fontWeight: 800, fontSize: "clamp(30px,5vw,52px)", lineHeight: 1.08, letterSpacing: "-0.03em", marginBottom: 16, color: INK }}>
                Stop getting filtered out<br />
                <span style={{ color: INDIGO }}>before humans see you.</span>
              </h1>
              <p style={{ color: "var(--muted)", fontSize: 16, maxWidth: 520, margin: "0 auto", lineHeight: 1.6 }}>
                Paste your resume and a job description. JobFit scores your match,
                surfaces every keyword gap, and rewrites your bullets for that role.
              </p>
            </div>
          )}

          {/* Input grid */}
          {!result && !loading && (
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 18, marginBottom: 18 }} className="fade-up">

              {/* Resume */}
              <div style={CARD}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
                  <span style={SECTION_LABEL}>Your resume</span>
                  <div style={{ display: "flex", gap: 6 }}>
                    {["file", "text"].map((m) => (
                      <button key={m} onClick={() => setMode(m)} style={{
                        padding: "5px 13px", borderRadius: 100, fontSize: 11, fontWeight: 500, letterSpacing: "0.04em",
                        background: mode === m ? "#eef0fc" : "transparent",
                        border: `1px solid ${mode === m ? INDIGO : "var(--border)"}`,
                        color: mode === m ? INDIGO : "var(--muted)", transition: "all .2s",
                      }}>{m === "file" ? "UPLOAD" : "PASTE"}</button>
                    ))}
                  </div>
                </div>

                {mode === "file" ? (
                  <div onClick={() => fileRef.current.click()} style={{
                    border: "2px dashed var(--border2)", borderRadius: 12, padding: "36px 20px",
                    textAlign: "center", cursor: "pointer", transition: "border-color .2s, background .2s",
                  }}
                    onMouseEnter={(e) => { e.currentTarget.style.borderColor = INDIGO; e.currentTarget.style.background = "#f7f8ff"; }}
                    onMouseLeave={(e) => { e.currentTarget.style.borderColor = "var(--border2)"; e.currentTarget.style.background = "transparent"; }}
                  >
                    <div style={{ fontSize: 28, marginBottom: 10 }}>📄</div>
                    <div style={{ color: "var(--muted)", fontSize: 13 }}>
                      {file ? <span style={{ color: INDIGO, fontWeight: 500 }}>✓ {file.name}</span> : "Click to upload PDF, DOCX, or TXT"}
                    </div>
                    <input ref={fileRef} type="file" accept=".pdf,.docx,.txt" style={{ display: "none" }} onChange={(e) => setFile(e.target.files[0])} />
                  </div>
                ) : (
                  <textarea value={resumeTxt} onChange={(e) => setResumeTxt(e.target.value)}
                    placeholder="Paste your full resume text here…"
                    style={{ width: "100%", minHeight: 180, background: "var(--surface2)", border: "1px solid var(--border)", borderRadius: 10, padding: 14, color: "var(--text)", fontSize: 13, resize: "vertical", outline: "none", transition: "border-color .2s", boxSizing: "border-box" }}
                    onFocus={(e) => (e.target.style.borderColor = INDIGO)}
                    onBlur={(e) => (e.target.style.borderColor = "var(--border)")}
                  />
                )}
              </div>

              {/* JD */}
              <div style={CARD}>
                <div style={{ ...SECTION_LABEL, marginBottom: 16 }}>Job description</div>
                <textarea value={jd} onChange={(e) => setJd(e.target.value)}
                  placeholder="Paste the full job description — required skills, responsibilities, qualifications…"
                  style={{ width: "100%", minHeight: 210, background: "var(--surface2)", border: "1px solid var(--border)", borderRadius: 10, padding: 14, color: "var(--text)", fontSize: 13, resize: "vertical", outline: "none", transition: "border-color .2s", boxSizing: "border-box" }}
                  onFocus={(e) => (e.target.style.borderColor = INDIGO)}
                  onBlur={(e) => (e.target.style.borderColor = "var(--border)")}
                />
              </div>
            </div>
          )}

          {/* Analyze button */}
          {!result && !loading && (
            <button onClick={analyze} className="fade-up" style={{
              width: "100%", padding: 16, background: INDIGO, color: "#fff", border: "none",
              borderRadius: 100, fontSize: 15, fontWeight: 600, letterSpacing: "0.02em",
              transition: "transform .15s, box-shadow .15s, background .15s", marginBottom: err ? 16 : 0,
            }}
              onMouseEnter={(e) => { e.currentTarget.style.transform = "translateY(-2px)"; e.currentTarget.style.boxShadow = "0 10px 30px #4338ca44"; e.currentTarget.style.background = "#3730a3"; }}
              onMouseLeave={(e) => { e.currentTarget.style.transform = "none"; e.currentTarget.style.boxShadow = "none"; e.currentTarget.style.background = INDIGO; }}
            >
              ⚡ Analyse my resume
            </button>
          )}

          {err && (
            <div style={{ background: "#fee2e2", border: "1px solid #fca5a5", borderRadius: 10, padding: "12px 16px", color: "#b91c1c", fontSize: 13, marginBottom: 16 }}>⚠ {err}</div>
          )}

          {loading && <div className="fade-up"><Loader /></div>}

          {/* Results */}
          {result && !loading && (
            <div className="fade-up">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 20 }}>
                <button onClick={() => { setResult(null); setErr(""); }} style={{
                  padding: "8px 16px", background: "transparent",
                  border: "1px solid var(--border2)", borderRadius: 100, color: "var(--muted)",
                  fontSize: 13, fontWeight: 500, transition: "all .2s",
                }}
                  onMouseEnter={(e) => { e.currentTarget.style.borderColor = INDIGO; e.currentTarget.style.color = INDIGO; }}
                  onMouseLeave={(e) => { e.currentTarget.style.borderColor = "var(--border2)"; e.currentTarget.style.color = "var(--muted)"; }}
                >← New analysis</button>

                {/* The headline action: tailor the actual document */}
                <button onClick={runTailor} disabled={tailoring} style={{
                  padding: "10px 22px", background: INDIGO, border: "none", borderRadius: 100,
                  color: "#fff", fontSize: 14, fontWeight: 600, opacity: tailoring ? 0.7 : 1,
                  boxShadow: "0 4px 14px #4338ca33",
                }}>
                  {tailoring ? "Tailoring your resume…" : "✦ Tailor my resume →"}
                </button>
              </div>

              {/* Tab bar */}
              <div style={{ display: "flex", borderBottom: "1px solid var(--border)", overflowX: "auto" }}>
                {TABS.map((t) => (
                  <button key={t.id} onClick={() => setTab(t.id)} style={{
                    padding: "12px 20px", background: "transparent", border: "none",
                    borderBottom: tab === t.id ? `2px solid ${INDIGO}` : "2px solid transparent",
                    color: tab === t.id ? INDIGO : "var(--muted)", fontSize: 14, fontWeight: 500, whiteSpace: "nowrap", transition: "color .2s",
                  }}>{t.label}</button>
                ))}
              </div>

              <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderTop: "none", borderRadius: "0 0 16px 16px", padding: 28 }}>

                {/* SCORE */}
                {tab === "score" && (
                  <div>
                    <div style={{ display: "flex", gap: 36, alignItems: "flex-start", flexWrap: "wrap" }}>
                      <ScoreRing score={result.match_score || 0} />
                      <div style={{ flex: 1, minWidth: 200 }}>
                        <div style={SECTION_LABEL}>Section breakdown</div>
                        {Object.entries(result.section_scores || {}).map(([k, v], i) => (
                          <Bar key={k} label={k} score={v} delay={i * 120} />
                        ))}
                      </div>
                    </div>

                    {result.honest_assessment && (
                      <div style={{ marginTop: 24, background: "var(--surface2)", borderRadius: 12, padding: 18, borderLeft: `3px solid ${INDIGO}` }}>
                        <div style={{ ...SECTION_LABEL, color: INDIGO, marginBottom: 8 }}>Honest assessment</div>
                        <p style={{ fontSize: 14.5, color: "#334155", lineHeight: 1.7 }}>{result.honest_assessment}</p>
                      </div>
                    )}

                    {result.strengths?.length > 0 && (
                      <div style={{ marginTop: 20 }}>
                        <div style={{ ...SECTION_LABEL, marginBottom: 10 }}>✓ Strengths</div>
                        {result.strengths.map((s, i) => (
                          <div key={i} style={{ display: "flex", gap: 10, marginBottom: 8, alignItems: "flex-start" }}>
                            <span style={{ color: "#16a34a", flexShrink: 0 }}>▸</span>
                            <span style={{ fontSize: 14, color: "#475569", lineHeight: 1.5 }}>{s}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* GAPS */}
                {tab === "gaps" && (
                  <div>
                    {result.present_keywords?.length > 0 && (
                      <div style={{ marginBottom: 28 }}>
                        <div style={{ ...SECTION_LABEL, color: "#15803d" }}>✓ Already in your resume</div>
                        <div>{result.present_keywords.map((k) => <Chip key={k} text={k} type="present" />)}</div>
                      </div>
                    )}

                    {result.missing_keywords?.length > 0 && (
                      <div>
                        <div style={SECTION_LABEL}>✗ Missing keywords — ranked by importance</div>
                        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                          {result.missing_keywords.map((item, i) => {
                            const kw = typeof item === "string" ? item : item.keyword;
                            const imp = item.importance || "nice-to-have";
                            const type = imp === "critical" ? "missing_critical" : imp === "important" ? "missing_important" : "missing_nice";
                            return (
                              <div key={i} style={{ background: "var(--surface2)", borderRadius: 12, padding: 16, border: "1px solid var(--border)" }}>
                                <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: item.suggested_placement ? 8 : 0 }}>
                                  <Chip text={kw} type={type} />
                                  {item.frequency_in_jd > 0 && (
                                    <span style={{ fontSize: 12, color: "var(--muted)" }}>{item.frequency_in_jd}× in JD</span>
                                  )}
                                </div>
                                {item.suggested_placement && (
                                  <div style={{ fontSize: 13, color: "#475569", marginBottom: 4 }}>💡 {item.suggested_placement}</div>
                                )}
                                {item.context && (
                                  <div style={{ fontSize: 13, color: "var(--muted)", fontStyle: "italic" }}>{item.context}</div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* QUICK WINS */}
                {tab === "wins" && (
                  <div>
                    {result.quick_wins?.map((w, i) => (
                      <div key={i} style={{ display: "flex", gap: 16, alignItems: "flex-start", background: "var(--surface2)", borderRadius: 12, padding: 18, marginBottom: 12, border: "1px solid var(--border)" }}>
                        <div style={{ width: 30, height: 30, borderRadius: "50%", background: "#eef0fc", border: `1px solid ${INDIGO}`, color: INDIGO, fontSize: 13, fontWeight: 700, fontFamily: "'Syne',sans-serif", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{i + 1}</div>
                        <div>
                          <div style={{ fontSize: 14.5, color: "var(--text)", marginBottom: 8, lineHeight: 1.5 }}>{w.action}</div>
                          <div style={{ display: "flex", gap: 16 }}>
                            {w.impact && <span style={{ fontSize: 13, color: "#16a34a", fontWeight: 500 }}>↑ {w.impact}</span>}
                            {w.effort && <span style={{ fontSize: 13, color: "var(--muted)" }}>⏱ {w.effort}</span>}
                          </div>
                        </div>
                      </div>
                    ))}

                    {result.score_to_75?.length > 0 && (
                      <div style={{ marginTop: 24 }}>
                        <div style={{ ...SECTION_LABEL, color: "#b45309" }}>⭐ To reach 75%+ match</div>
                        {result.score_to_75.map((s, i) => (
                          <div key={i} style={{ display: "flex", gap: 10, marginBottom: 8, fontSize: 14, color: "#92400e", lineHeight: 1.5 }}>
                            <span style={{ flexShrink: 0 }}>▸</span>{s}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

              </div>
            </div>
          )}

          {/* Footer */}
          <footer style={{ marginTop: 60, textAlign: "center" }}>
            <p style={{ fontSize: 12, color: "var(--muted)" }}>© 2026 JobFit. All rights reserved.</p>
          </footer>
        </main>
      )}
    </div>
  );
}
