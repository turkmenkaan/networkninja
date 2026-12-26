-- Publish/verify state for curriculum units, moved out of the filesystem.
--
-- WHY THIS EXISTS. A unit's status used to live only in files: its own
-- meta.yaml and every path manifest listing it. Releasing something therefore
-- meant editing files and redeploying, which coupled two things that should be
-- separate: committing work, and making it visible. With status here you can
-- push a finished module, leave it hidden, and later click Publish or Verify on
-- the deployed site.
--
-- HOW IT COMBINES WITH FILES. This table holds OVERRIDES, not the whole truth.
-- A unit with no row here falls back to the status in its files, so the units
-- that shipped before this table need no migration and a Supabase outage can
-- never blank the curriculum (the build just sees no overrides). See
-- web/src/lib/content/status-overrides.ts.
--
-- WHEN IT TAKES EFFECT. The build reads this table (web/scripts/
-- generate-content-index.mjs) and bakes the result into the static site, so a
-- status change takes effect on the next deploy. The admin status route fires a
-- Vercel deploy hook to start one.
--
-- RLS is enabled with NO policies on both tables, deliberately, matching
-- subscribers, lesson_reports, support_requests and admin_users. A browser
-- client cannot read either one; access is server-side through the secret key
-- (lib/supabase/server.ts), which means the guard in lib/admin/guard.ts IS the
-- security boundary. There is no policy to get subtly wrong.

-- ---------------------------------------------------------------------------
-- Current state
-- ---------------------------------------------------------------------------
-- One row per unit whose status has been deliberately set. `unit_id` is the
-- content id (the directory name under content/units/), not a foreign key:
-- units live in git, not in this database, so there is nothing to reference.
create table if not exists public.unit_status (
  unit_id      text primary key,
  status       text not null check (status in ('draft','planned','published','verified')),
  -- Who set it. Nullable and ON DELETE SET NULL so removing an admin account
  -- never deletes the release history.
  actor_id     uuid references auth.users(id) on delete set null,
  -- Denormalized GitHub login, kept so history stays readable after an account
  -- is gone.
  actor_handle text,
  updated_at   timestamptz not null default now()
);

alter table public.unit_status enable row level security;

-- ---------------------------------------------------------------------------
-- History
-- ---------------------------------------------------------------------------
-- Append-only. This replaces the docs/verification/<unit-id>.md files the old
-- local panel generated, and improves on them in one specific way: the old
-- generator hardcoded a PASS verdict, so it could not express the PARTIAL
-- outcome that the one hand-written report in docs/verification/ actually
-- records. `verdict` here is nullable for a plain publish (nothing was run) and
-- required when marking a unit verified.
create table if not exists public.unit_status_events (
  id           bigserial primary key,
  unit_id      text not null,
  -- The status being left. Null when nothing was overridden before, i.e. the
  -- unit was still sitting on whatever its files said.
  from_status  text,
  to_status    text not null,
  verdict      text check (verdict in ('pass','partial')),
  -- What was actually run. Required for a verify: no recorded run, no verified.
  note         text,
  actor_id     uuid references auth.users(id) on delete set null,
  actor_handle text,
  created_at   timestamptz not null default now()
);

-- The panel reads a unit's history newest-first.
create index if not exists unit_status_events_unit_idx
  on public.unit_status_events (unit_id, created_at desc);

alter table public.unit_status_events enable row level security;
