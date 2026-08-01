// Outreach review UI — the full chain, visible end to end:
//   find the recruiter → draft the message → review/edit → deliver via the
//   user's own inbox (Gmail compose deep-link / mailto / copy).
//
// No Gmail OAuth: delivery uses lib/outreach.js (Tier 0). If the user has a
// saved resume (Supabase), we reuse it so they don't re-upload.
import { useEffect, useRef, useState } from "react";
import { postForm, getJson, postJson } from "../lib/api";
import { gmailComposeUrl, mailtoUrl, openInNewTab, copyMessage } from "../lib/outreach";

const ACCENT = "#4338ca";

const PANEL = {
  background: "var(--surface)", border: "1px solid var(--border)",
  borderRadius: 14, padding: 22, marginBottom: 16,
};
const LABEL = {
  fontFamily: "'DM Mono',monospace", fontSize: 11, color: "var(--muted)",
  letterSpacing: "0.12em", marginBottom: 10, display: "block",
};
const INPUT = {
  width: "100%", background: "var(--surface2)", border: "1px solid var(--border)",
  borderRadius: 8, padding: "10px 12px", color: "var(--text)", fontSize: 13,
  fontFamily: "'DM Mono',monospace", outline: "none", boxSizing: "border-box",
};

function domainFromCompany(name) {
  const slug = (name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  return slug ? `${slug}.com` : "";
}

export default function Outreach() {
  // Resume source
  const [savedResume, setSavedResume] = useState(null);      // {raw_text} if stored
  const [resumeMode, setResumeMode] = useState("file");       // "saved" | "file" | "text"
  const [file, setFile] = useState(null);
  const [resumeTxt, setResumeTxt] = useState("");
  const fileRef = useRef();

  // Job + recruiter
  const [jobTitle, setJobTitle] = useState("");
  const [company, setCompany] = useState("");
  const [department, setDepartment] = useState("");
  const [domain, setDomain] = useState("");
  const [companyContext, setCompanyContext] = useState("");
  const [recruiterName, setRecruiterName] = useState("");
  const [recruiterRole, setRecruiterRole] = useState("");
  const [recipient, setRecipient] = useState("");

  // Discovery + draft results
  const [emailGuesses, setEmailGuesses] = useState(null);
  const [recruiterHits, setRecruiterHits] = useState(null);
  const [draft, setDraft] = useState(null);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");

  // UI
  const [busy, setBusy] = useState("");   // "" | "draft" | "emails" | "recruiters"
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);
  const [sent, setSent] = useState(false);

  // Reuse a stored resume if the user has one (progressive enhancement).
  useEffect(() => {
    getJson("/me/resume")
      .then((r) => { if (r?.raw_text) { setSavedResume(r); setResumeMode("saved"); } })
      .catch(() => {/* none saved / dev mode — fine */});
  }, []);

  // Keep the domain suggestion in step with the company until the user edits it.
  const domainTouched = useRef(false);
  useEffect(() => {
    if (!domainTouched.current) setDomain(domainFromCompany(company));
  }, [company]);

  const attachResume = (fd) => {
    if (resumeMode === "saved" && savedResume?.raw_text) fd.append("resume_text", savedResume.raw_text);
    else if (resumeMode === "text") fd.append("resume_text", resumeTxt);
    else if (file) fd.append("resume_file", file);
  };

  const resumeReady =
    (resumeMode === "saved" && savedResume?.raw_text) ||
    (resumeMode === "text" && resumeTxt.trim()) ||
    (resumeMode === "file" && file);

  const generate = async () => {
    if (!jobTitle.trim() || !company.trim()) { setErr("Job title and company are required."); return; }
    if (!resumeReady) { setErr("Add your resume first."); return; }
    setErr(""); setBusy("draft"); setDraft(null); setSent(false);
    try {
      const fd = new FormData();
      attachResume(fd);
      fd.append("job_title", jobTitle);
      fd.append("company", company);
      fd.append("department", department);
      fd.append("recruiter_name", recruiterName);
      fd.append("recruiter_role", recruiterRole);
      fd.append("company_context", companyContext);
      const data = await postForm("/outreach/draft", fd);
      setDraft(data);
      setSubject(data.subject || "");
      setBody(data.body || "");
    } catch (e) {
      setErr(e.message || "Could not draft the message.");
    } finally { setBusy(""); }
  };

  const findEmails = async () => {
    if (!domain.trim()) { setErr("Enter the company email domain (e.g. stripe.com)."); return; }
    setErr(""); setBusy("emails");
    try {
      const q = new URLSearchParams({ name: recruiterName, domain });
      setEmailGuesses(await getJson(`/outreach/contacts?${q}`));
    } catch (e) {
      setErr(e.message || "Email lookup failed.");
    } finally { setBusy(""); }
  };

  const findRecruiters = async () => {
    if (!company.trim()) { setErr("Enter a company first."); return; }
    setErr(""); setBusy("recruiters");
    try {
      const q = new URLSearchParams({ company, role_hint: department });
      setRecruiterHits(await getJson(`/outreach/recruiters?${q}`));
    } catch (e) {
      setErr(e.message || "Recruiter search failed.");
    } finally { setBusy(""); }
  };

  const deliver = (kind) => {
    const payload = { to: recipient, subject, body };
    if (kind === "gmail") openInNewTab(gmailComposeUrl(payload));
    else openInNewTab(mailtoUrl(payload));
    markSent();
  };

  const doCopy = async () => {
    const ok = await copyMessage({ to: recipient, subject, body });
    setCopied(ok);
    setTimeout(() => setCopied(false), 2000);
    markSent();
  };

  // Log the outreach signal (feeds autopsy + personalisation). Best-effort.
  const markSent = () => {
    if (sent) return;
    setSent(true);
    postJson("/interactions", { event: "outreach_sent", company, title: jobTitle }).catch(() => {});
  };

  const confColor = { high: "#4338ca", medium: "#fbbf24", low: "#f87171" };

  return (
    <main style={{ maxWidth: 720, margin: "0 auto", padding: "40px 24px 80px" }} className="fade-up">
      <div style={{ marginBottom: 28 }}>
        <div style={{ fontFamily: "'DM Mono',monospace", fontSize: 11, color: "#4338ca", letterSpacing: "0.2em", marginBottom: 10 }}>
          FIND · DRAFT · SEND
        </div>
        <h1 style={{ fontFamily: "'Syne',sans-serif", fontWeight: 800, fontSize: "clamp(26px,4vw,38px)", letterSpacing: "-0.03em", marginBottom: 8 }}>
          Reach the human, <span style={{ color: "#4338ca" }}>not the void.</span>
        </h1>
        <p style={{ color: "var(--muted)", fontSize: 14, lineHeight: 1.6, maxWidth: 520 }}>
          A personalised note to a recruiter gets far more replies than the apply button.
          Draft one from your real experience, review it, and send it from your own inbox.
        </p>
      </div>

      {/* Resume */}
      <div style={PANEL}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <span style={{ ...LABEL, marginBottom: 0 }}>YOUR RESUME</span>
          <div style={{ display: "flex", gap: 6 }}>
            {savedResume && <ModeBtn active={resumeMode === "saved"} onClick={() => setResumeMode("saved")}>SAVED</ModeBtn>}
            <ModeBtn active={resumeMode === "file"} onClick={() => setResumeMode("file")}>UPLOAD</ModeBtn>
            <ModeBtn active={resumeMode === "text"} onClick={() => setResumeMode("text")}>PASTE</ModeBtn>
          </div>
        </div>
        {resumeMode === "saved" && (
          <div style={{ fontSize: 13, color: "#4338ca", fontFamily: "'DM Mono',monospace" }}>
            ✓ Using your saved resume
          </div>
        )}
        {resumeMode === "file" && (
          <div onClick={() => fileRef.current.click()} style={{
            border: "2px dashed var(--border2)", borderRadius: 10, padding: "22px 20px",
            textAlign: "center", cursor: "pointer", color: "var(--muted)", fontSize: 13,
          }}>
            {file ? <span style={{ color: "#4338ca" }}>✓ {file.name}</span> : "Click to upload PDF, DOCX, or TXT"}
            <input ref={fileRef} type="file" accept=".pdf,.docx,.txt" style={{ display: "none" }}
              onChange={(e) => setFile(e.target.files[0])} />
          </div>
        )}
        {resumeMode === "text" && (
          <textarea value={resumeTxt} onChange={(e) => setResumeTxt(e.target.value)}
            placeholder="Paste your resume text…" style={{ ...INPUT, minHeight: 120, resize: "vertical" }} />
        )}
      </div>

      {/* The role */}
      <div style={PANEL}>
        <span style={LABEL}>THE ROLE</span>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 10 }}>
          <input style={INPUT} placeholder="Job title *" value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} />
          <input style={INPUT} placeholder="Company *" value={company} onChange={(e) => setCompany(e.target.value)} />
        </div>
        <input style={{ ...INPUT, marginBottom: 10 }} placeholder="Department / team (optional)" value={department} onChange={(e) => setDepartment(e.target.value)} />
        <input style={INPUT} placeholder="One recent, TRUE fact about the company (optional but powerful — e.g. 'just launched X')"
          value={companyContext} onChange={(e) => setCompanyContext(e.target.value)} />
        <p style={{ fontSize: 11, color: "var(--muted)", marginTop: 8, lineHeight: 1.5 }}>
          The message never invents facts. A real detail here makes it noticeably stronger.
        </p>
      </div>

      {/* The recruiter */}
      <div style={PANEL}>
        <span style={LABEL}>THE RECRUITER (optional)</span>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 10 }}>
          <input style={INPUT} placeholder="Name" value={recruiterName} onChange={(e) => setRecruiterName(e.target.value)} />
          <input style={INPUT} placeholder="Their role" value={recruiterRole} onChange={(e) => setRecruiterRole(e.target.value)} />
        </div>
        <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
          <SmallBtn onClick={findRecruiters} busy={busy === "recruiters"}>Find recruiters</SmallBtn>
          <span style={{ fontSize: 11, color: "var(--muted)", alignSelf: "center" }}>
            searches public profiles — verify before use
          </span>
        </div>

        {recruiterHits && (
          <div style={{ marginBottom: 14 }}>
            {[...(recruiterHits.recruiters || []), ...(recruiterHits.hiring_managers || [])].slice(0, 6).map((h, i) => (
              <div key={i} onClick={() => setRecruiterName(h.name)} style={{
                padding: "8px 10px", borderRadius: 8, background: "var(--surface2)",
                border: "1px solid var(--border)", marginBottom: 6, cursor: "pointer",
                fontSize: 12, color: "var(--text)",
              }}>
                <span style={{ color: "#4338ca" }}>{h.name}</span>
                <span style={{ color: "var(--muted)" }}> — {h.headline}</span>
              </div>
            ))}
            {(!recruiterHits.recruiters?.length && !recruiterHits.hiring_managers?.length) && (
              <p style={{ fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>{recruiterHits.note}</p>
            )}
          </div>
        )}

        {/* Email discovery */}
        <div style={{ display: "flex", gap: 10, marginBottom: 10 }}>
          <input style={{ ...INPUT, flex: 1 }} placeholder="Company email domain (e.g. stripe.com)"
            value={domain} onChange={(e) => { domainTouched.current = true; setDomain(e.target.value); }} />
          <SmallBtn onClick={findEmails} busy={busy === "emails"}>Find likely emails</SmallBtn>
        </div>
        {emailGuesses && (
          <div>
            {(emailGuesses.named_guesses || []).map((g) => (
              <EmailChip key={g.email} email={g.email} rank={g.rank} onPick={() => setRecipient(g.email)} active={recipient === g.email} />
            ))}
            {(emailGuesses.role_inboxes || []).slice(0, 3).map((e) => (
              <EmailChip key={e} email={e} onPick={() => setRecipient(e)} active={recipient === e} />
            ))}
            <p style={{ fontSize: 11, color: "var(--muted)", marginTop: 6 }}>{emailGuesses.note}</p>
          </div>
        )}
      </div>

      {err && (
        <div style={{ background: "#f8717112", border: "1px solid #f87171", borderRadius: 8, padding: "12px 16px", color: "#f87171", fontSize: 13, fontFamily: "'DM Mono',monospace", marginBottom: 16 }}>
          ⚠ {err}
        </div>
      )}

      <button onClick={generate} disabled={busy === "draft"} style={{
        width: "100%", padding: 15, background: "#4338ca", color: "#ffffff", border: "none",
        borderRadius: 12, fontSize: 15, fontWeight: 800, fontFamily: "'Syne',sans-serif",
        letterSpacing: "0.04em", marginBottom: 20, opacity: busy === "draft" ? 0.7 : 1,
      }}>
        {busy === "draft" ? "Drafting…" : "✎ Draft my outreach message"}
      </button>

      {/* Review + deliver */}
      {draft && (
        <div className="fade-up" style={PANEL}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
            <span style={{ ...LABEL, marginBottom: 0 }}>REVIEW & EDIT</span>
            <span style={{
              fontSize: 10, fontFamily: "'DM Mono',monospace", letterSpacing: "0.1em",
              color: confColor[draft.confidence] || "#fbbf24",
              border: `1px solid ${confColor[draft.confidence] || "#fbbf24"}40`,
              padding: "3px 10px", borderRadius: 20,
            }}>
              {(draft.confidence || "medium").toUpperCase()} CONFIDENCE
            </span>
          </div>

          <label style={{ ...LABEL, fontSize: 10 }}>TO</label>
          <input style={{ ...INPUT, marginBottom: 12 }} placeholder="recipient@company.com"
            value={recipient} onChange={(e) => setRecipient(e.target.value)} />

          <label style={{ ...LABEL, fontSize: 10 }}>SUBJECT</label>
          <input style={{ ...INPUT, marginBottom: 12 }} value={subject} onChange={(e) => setSubject(e.target.value)} />

          <label style={{ ...LABEL, fontSize: 10 }}>MESSAGE</label>
          <textarea style={{ ...INPUT, minHeight: 150, resize: "vertical", lineHeight: 1.6 }}
            value={body} onChange={(e) => setBody(e.target.value)} />

          {draft.personalization_used?.length > 0 && (
            <div style={{ marginTop: 12 }}>
              <span style={{ ...LABEL, fontSize: 10 }}>PERSONALISATION USED</span>
              {draft.personalization_used.map((p, i) => (
                <span key={i} style={{
                  display: "inline-block", fontSize: 11, padding: "3px 9px", margin: "2px 3px",
                  borderRadius: 12, background: "#4338ca18", border: "1px solid #4338ca40", color: "#4338ca",
                  fontFamily: "'DM Mono',monospace",
                }}>{p}</span>
              ))}
            </div>
          )}

          {draft.warnings?.length > 0 && (
            <div style={{ marginTop: 12, background: "var(--surface2)", borderRadius: 8, padding: 12, borderLeft: "3px solid #fbbf24" }}>
              {draft.warnings.map((w, i) => (
                <div key={i} style={{ fontSize: 12, color: "#d0b040", lineHeight: 1.5, marginBottom: i < draft.warnings.length - 1 ? 6 : 0 }}>⚠ {w}</div>
              ))}
            </div>
          )}

          {draft.follow_up && (
            <div style={{ marginTop: 12 }}>
              <span style={{ ...LABEL, fontSize: 10 }}>SUGGESTED FOLLOW-UP (if no reply in ~5 days)</span>
              <div style={{ fontSize: 12, color: "var(--muted)", fontStyle: "italic", lineHeight: 1.6 }}>{draft.follow_up}</div>
            </div>
          )}

          {/* Delivery — Tier 0, no OAuth */}
          <div style={{ display: "flex", gap: 10, marginTop: 18, flexWrap: "wrap" }}>
            <button onClick={() => deliver("gmail")} style={{
              flex: 1, minWidth: 150, padding: 12, borderRadius: 10, border: "none",
              background: "#4338ca", color: "#ffffff", fontWeight: 700, fontSize: 13,
              fontFamily: "'Syne',sans-serif",
            }}>Open in Gmail →</button>
            <button onClick={() => deliver("mailto")} style={{
              padding: 12, borderRadius: 10, border: "1px solid var(--border2)",
              background: "transparent", color: "var(--text)", fontSize: 13, fontFamily: "'DM Mono',monospace",
            }}>Other email app</button>
            <button onClick={doCopy} style={{
              padding: 12, borderRadius: 10, border: "1px solid var(--border2)",
              background: "transparent", color: copied ? "#4338ca" : "var(--text)", fontSize: 13, fontFamily: "'DM Mono',monospace",
            }}>{copied ? "✓ Copied" : "Copy"}</button>
          </div>
          <p style={{ fontSize: 11, color: "var(--muted)", marginTop: 12, lineHeight: 1.5 }}>
            Opens in your own inbox, pre-filled — nothing sends until you press send.
          </p>
        </div>
      )}
    </main>
  );
}

/* ── small building blocks ── */
function ModeBtn({ active, onClick, children }) {
  return (
    <button onClick={onClick} style={{
      padding: "4px 12px", borderRadius: 8, fontSize: 11, fontFamily: "'DM Mono',monospace",
      letterSpacing: "0.06em", transition: "all .2s",
      background: active ? "#4338ca18" : "transparent",
      border: `1px solid ${active ? "#4338ca" : "var(--border)"}`,
      color: active ? "#4338ca" : "var(--muted)",
    }}>{children}</button>
  );
}

function SmallBtn({ onClick, busy, children }) {
  return (
    <button onClick={onClick} disabled={busy} style={{
      padding: "9px 14px", borderRadius: 8, fontSize: 12, fontFamily: "'DM Mono',monospace",
      background: "var(--surface2)", border: "1px solid var(--border2)", color: "var(--text)",
      whiteSpace: "nowrap", opacity: busy ? 0.6 : 1,
    }}>{busy ? "…" : children}</button>
  );
}

function EmailChip({ email, rank, onPick, active }) {
  return (
    <div onClick={onPick} style={{
      display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer",
      padding: "5px 10px", margin: "3px 4px 3px 0", borderRadius: 8, fontSize: 12,
      fontFamily: "'DM Mono',monospace",
      background: active ? "#4338ca18" : "var(--surface2)",
      border: `1px solid ${active ? "#4338ca" : "var(--border)"}`,
      color: active ? "#4338ca" : "var(--text)",
    }}>
      {rank && <span style={{ color: "var(--muted)", fontSize: 10 }}>#{rank}</span>}
      {email}
    </div>
  );
}
