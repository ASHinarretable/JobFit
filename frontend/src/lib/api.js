// API helper — one place that attaches the auth token to every backend call.
//
// The backend accepts `Authorization: Bearer <supabase access token>`. In dev
// mode (no token) it falls back to its dev user, so these helpers work with or
// without login.
import { supabase, authEnabled } from "./supabase";

export const API = import.meta.env.VITE_API_URL || "http://localhost:8000";

// Always read the freshest token — Supabase refreshes it under the hood.
async function authHeader() {
  if (!authEnabled) return {};
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

// POST multipart/form-data (used by /analyze, /me/resume, etc.).
export async function postForm(path, formData) {
  const res = await fetch(`${API}${path}`, {
    method: "POST",
    headers: { ...(await authHeader()) }, // don't set Content-Type; browser sets the boundary
    body: formData,
  });
  return handle(res);
}

// POST application/json (used by /interactions, /gmail/draft, /analytics/autopsy).
export async function postJson(path, body) {
  const res = await fetch(`${API}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(await authHeader()) },
    body: JSON.stringify(body),
  });
  return handle(res);
}

export async function getJson(path) {
  const res = await fetch(`${API}${path}`, { headers: { ...(await authHeader()) } });
  return handle(res);
}

// Convenience: create a Gmail draft from an approved outreach message.
// Needs the Google provider token captured at login (see auth.jsx).
export async function createGmailDraft({ googleToken, to, subject, body, company, title }) {
  return postJson("/gmail/draft", {
    google_access_token: googleToken,
    to,
    subject,
    body,
    company,
    title,
  });
}

async function handle(res) {
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* non-JSON body */
  }
  if (!res.ok) {
    // Surface the backend's helpful messages (402 quota, 401 auth, etc.).
    const msg = data?.detail || data?.message || `Request failed (${res.status})`;
    const err = new Error(msg);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}
