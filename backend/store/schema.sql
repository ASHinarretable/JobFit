-- JobFit — Supabase schema
-- Run this once in the Supabase SQL editor (Dashboard → SQL → New query).
-- It creates the tables the backend reads/writes. Auth (auth.users) is managed
-- by Supabase itself; these tables hang off it.

-- ── Profiles ──────────────────────────────────────────────────
-- A row we control per user, holding the email + name we can mail later, and
-- the plan that governs the freemium quota.
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  email       text,
  full_name   text,
  plan        text not null default 'free',   -- 'free' | 'pro'
  created_at  timestamptz not null default now()
);

-- ── Resumes ───────────────────────────────────────────────────
-- The user's master resume (raw text + parsed JSON), so the extension and
-- tailoring flows never make them re-upload.
create table if not exists public.resumes (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  raw_text    text,
  parsed      jsonb,
  is_primary  boolean not null default true,
  updated_at  timestamptz not null default now()
);
create index if not exists resumes_user_idx on public.resumes(user_id);

-- ── Usage events (freemium metering) ──────────────────────────
-- One row per metered action. Quota = count of these in the current month.
create table if not exists public.usage_events (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users(id) on delete cascade,
  action      text not null,                  -- 'tailor' | 'outreach' | 'interview_prep'
  created_at  timestamptz not null default now()
);
create index if not exists usage_user_action_idx on public.usage_events(user_id, action, created_at);

-- ── Interactions (the personalisation / autopsy asset) ────────
-- Every meaningful signal. Feeds the application autopsy today and
-- collaborative filtering once there's a user base.
create table if not exists public.interactions (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users(id) on delete cascade,
  event       text not null,   -- view | tailor | dismiss | not_interested | more_like_this | apply | outreach_sent
  job_id      text,
  company     text,
  title       text,
  match_score int,
  meta        jsonb,
  created_at  timestamptz not null default now()
);
create index if not exists interactions_user_idx on public.interactions(user_id, created_at);

-- ── Applications (feeds the autopsy) ──────────────────────────
create table if not exists public.applications (
  id            bigint generated always as identity primary key,
  user_id       uuid not null references auth.users(id) on delete cascade,
  company       text,
  title         text,
  job_id        text,
  match_score   int,
  tailored      boolean not null default false,
  outreach_sent boolean not null default false,
  status        text not null default 'applied',  -- applied|viewed|replied|interview|offer|rejected
  applied_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists applications_user_idx on public.applications(user_id, applied_at);

-- ── Tailored resumes (history — revisit past tailors) ─────────
create table if not exists public.tailored_resumes (
  id             bigint generated always as identity primary key,
  user_id        uuid not null references auth.users(id) on delete cascade,
  job_title      text,
  company        text,
  jd_text        text,
  original_text  text,
  tailored_text  text,
  original_score int,
  tailored_score int,
  changes        jsonb,
  created_at     timestamptz not null default now()
);
create index if not exists tailored_user_idx on public.tailored_resumes(user_id, created_at);

-- ── Row Level Security ────────────────────────────────────────
-- The backend uses the SERVICE ROLE key, which bypasses RLS. These policies
-- matter if the frontend ever queries Supabase directly: a user sees only
-- their own rows.
alter table public.profiles     enable row level security;
alter table public.resumes      enable row level security;
alter table public.usage_events enable row level security;
alter table public.interactions enable row level security;
alter table public.applications enable row level security;
alter table public.tailored_resumes enable row level security;

do $$
begin
  -- profiles: self read/write
  if not exists (select 1 from pg_policies where policyname = 'profiles_self') then
    create policy profiles_self on public.profiles
      for all using (auth.uid() = id) with check (auth.uid() = id);
  end if;
  if not exists (select 1 from pg_policies where policyname = 'resumes_self') then
    create policy resumes_self on public.resumes
      for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
  end if;
  if not exists (select 1 from pg_policies where policyname = 'usage_self') then
    create policy usage_self on public.usage_events
      for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
  end if;
  if not exists (select 1 from pg_policies where policyname = 'interactions_self') then
    create policy interactions_self on public.interactions
      for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
  end if;
  if not exists (select 1 from pg_policies where policyname = 'applications_self') then
    create policy applications_self on public.applications
      for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
  end if;
  if not exists (select 1 from pg_policies where policyname = 'tailored_self') then
    create policy tailored_self on public.tailored_resumes
      for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
  end if;
end $$;
