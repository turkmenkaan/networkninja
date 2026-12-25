-- Admin allowlist for the local authoring panel (/admin).
--
-- The panel edits content files and flips a unit to `verified`, so it only runs
-- where a real writable content/ directory exists (local `npm run dev`). This
-- table answers the separate question of WHO may use it: identity comes from
-- Supabase GitHub OAuth, and membership here is the authorization.
--
-- RLS is enabled with NO policies, deliberately, matching subscribers,
-- lesson_reports and support_requests. A browser client therefore cannot read
-- this table at all; the lookup happens server-side through the secret key
-- (lib/supabase/server.ts), which means the guard in lib/admin/guard.ts IS the
-- security boundary. There is no policy to get subtly wrong.
--
-- Add yourself once, from the Supabase SQL editor:
--   insert into public.admin_users (user_id, note)
--   select id, 'owner' from auth.users where email = 'you@example.com';

create table if not exists public.admin_users (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  -- Free-text reminder of why this person has access ("owner", "co-author").
  note       text,
  created_at timestamptz not null default now()
);

alter table public.admin_users enable row level security;
