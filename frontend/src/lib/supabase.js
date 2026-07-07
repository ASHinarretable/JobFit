// Supabase browser client.
//
// Graceful degradation (mirrors the backend): if the env vars are absent, the
// app runs WITHOUT login — exactly as before — and the backend treats requests
// as its dev user. Login only becomes mandatory once these are set.
//
// Put these in frontend/.env (see .env.example):
//   VITE_SUPABASE_URL=https://<project>.supabase.co
//   VITE_SUPABASE_ANON_KEY=<anon public key>
import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

// True only when both are present — the whole auth layer keys off this.
export const authEnabled = Boolean(url && anonKey);

export const supabase = authEnabled ? createClient(url, anonKey) : null;
