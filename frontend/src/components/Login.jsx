// Login gate — first screen users see. Built in the JobFit design language
// (Airtasker-inspired): deep navy field, white card, indigo primary, Syne
// display + Inter body. This screen is the visual anchor the rest of the app
// migrates toward.
import { useAuth } from "../auth";

const NAVY = "#06082e";
const INDIGO = "#4338ca";
const INDIGO_LIGHT = "#818cf8";
const INK = "#0c1445";

export default function Login() {
  const { signInWithGoogle } = useAuth();

  return (
    <div style={{
      minHeight: "100vh", background: NAVY, display: "flex",
      alignItems: "center", justifyContent: "center", padding: 24,
      fontFamily: "'Inter', system-ui, sans-serif",
    }}>
      <div style={{ width: "100%", maxWidth: 400 }} className="fade-up">

        {/* Brand */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10, marginBottom: 22 }}>
          <div style={{ width: 34, height: 34, background: INDIGO, borderRadius: 9, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <svg width={19} height={19} viewBox="0 0 16 16" fill="none">
              <rect x={2} y={5} width={12} height={9} rx={2} stroke="#fff" strokeWidth={1.8} />
              <path d="M5 5V4a3 3 0 016 0v1" stroke="#fff" strokeWidth={1.8} strokeLinecap="round" />
              <line x1={8} y1={8} x2={8} y2={11} stroke="#fff" strokeWidth={1.8} strokeLinecap="round" />
              <line x1={6} y1={9.5} x2={10} y2={9.5} stroke="#fff" strokeWidth={1.8} strokeLinecap="round" />
            </svg>
          </div>
          <span style={{ fontFamily: "'Syne',sans-serif", fontWeight: 800, fontSize: 22, letterSpacing: "-0.02em", color: "#fff" }}>
            Job<span style={{ color: INDIGO_LIGHT }}>Fit</span>
          </span>
        </div>

        {/* Card */}
        <div style={{ background: "#fff", borderRadius: 18, padding: 40, textAlign: "center" }}>
          <div style={{ fontSize: 11, color: INDIGO, letterSpacing: "0.18em", fontWeight: 600, marginBottom: 14 }}>
            AI-POWERED CAREER MATCHING
          </div>
          <h1 style={{ fontFamily: "'Syne',sans-serif", fontWeight: 800, fontSize: 27, lineHeight: 1.15, letterSpacing: "-0.02em", color: INK, marginBottom: 12 }}>
            Get hired.<br /><span style={{ color: INDIGO }}>Faster.</span>
          </h1>
          <p style={{ color: "#64748b", fontSize: 14, lineHeight: 1.65, marginBottom: 28 }}>
            Sign in to save your profile, tailor your resume to any role, and reach
            recruiters directly — all in one place.
          </p>

          <button onClick={signInWithGoogle} style={{
            width: "100%", padding: 14, borderRadius: 100,
            background: INDIGO, color: "#fff", border: "none",
            fontSize: 14, fontWeight: 600, fontFamily: "'Inter',sans-serif",
            display: "flex", alignItems: "center", justifyContent: "center", gap: 10,
            transition: "transform .15s, background .15s", cursor: "pointer",
          }}
            onMouseEnter={(e) => { e.currentTarget.style.transform = "translateY(-1px)"; e.currentTarget.style.background = "#3730a3"; }}
            onMouseLeave={(e) => { e.currentTarget.style.transform = "none"; e.currentTarget.style.background = INDIGO; }}
          >
            <span style={{ background: "#fff", borderRadius: "50%", width: 22, height: 22, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <svg width={13} height={13} viewBox="0 0 18 18">
                <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 01-1.8 2.72v2.26h2.92c1.71-1.57 2.68-3.89 2.68-6.62z" />
                <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 009 18z" />
                <path fill="#FBBC05" d="M3.97 10.72a5.4 5.4 0 010-3.44V4.95H.96a9 9 0 000 8.1l3.01-2.33z" />
                <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A9 9 0 00.96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58z" />
              </svg>
            </span>
            Continue with Google
          </button>

          <p style={{ color: "#94a3b8", fontSize: 11, marginTop: 18, lineHeight: 1.6 }}>
            We only access your name and email. JobFit never reads or sends mail —
            outreach opens in your own inbox for you to review and send.
          </p>
        </div>

        {/* Trust row */}
        <div style={{ display: "flex", justifyContent: "center", gap: 22, marginTop: 22 }}>
          {[["12K+", "resumes tailored"], ["3×", "more callbacks"], ["Free", "to start"]].map(([n, l]) => (
            <div key={l} style={{ textAlign: "center" }}>
              <div style={{ fontFamily: "'Syne',sans-serif", fontSize: 18, fontWeight: 800, color: "#fff" }}>{n}</div>
              <div style={{ fontSize: 11, color: "#64748b", marginTop: 2 }}>{l}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
