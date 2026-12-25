# Generated

Build artifacts written by `web/scripts/generate-content-index.mjs`, which runs
as the `prebuild` and `predev` npm hooks.

- `unit-status.json` — publish-status overrides read from Supabase
  (`public.unit_status`). Imported by `src/lib/content/status-overrides.ts`.
- `unit-index.json` — one entry per built unit, derived from `../content`.
  Imported by the admin panel, which cannot read `content/` when deployed.

Both are **committed with placeholder content** so a fresh checkout typechecks
and `next dev` works before the generator has ever run. Running a build
rewrites them, which dirties the working tree; that is expected. Committing the
rewritten `unit-status.json` is optional and gives a git trail of releases.

Do not edit by hand.
