// Auth context: tracks the Supabase session and exposes login/logout.
//
// Login is PLAIN Google sign-in (email + profile only). We deliberately do NOT
// request the gmail.compose scope here — that's a restricted scope that would
// trigger a scary consent screen and Google's CASA verification requirement.
// Outreach messages are delivered via the Gmail compose deep-link instead
// (see lib/outreach.js), which needs no OAuth scope at all. Programmatic Gmail
// drafts remain an optional, opt-in "Connect Gmail" upgrade for later.
import { createContext, useContext, useEffect, useState } from "react";
import { supabase, authEnabled } from "./lib/supabase";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(authEnabled); // only "loading" when we must check

  useEffect(() => {
    if (!authEnabled) return; // dev mode — no session to track

    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const signInWithGoogle = () =>
    supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: window.location.origin },
    });

  const signOut = async () => {
    if (authEnabled) await supabase.auth.signOut();
    setSession(null);
  };

  const value = {
    authEnabled,
    loading,
    session,
    user: session?.user ?? null,
    accessToken: session?.access_token ?? null, // JobFit JWT -> Authorization header
    signInWithGoogle,
    signOut,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
