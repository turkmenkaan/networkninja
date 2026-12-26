# Admin panel: status and editing

`/admin` (web/src/app/admin) is the authoring panel. It does two different jobs, and they run in different places.

| | Where it runs | What it writes |
|---|---|---|
| Status: Publish, Unpublish, Hide, Verify, Trigger rebuild | Everywhere the panel runs, including production | Supabase `unit_status` + `unit_status_events` |
| Editing: MDX, metadata, draft preview | Local `npm run dev` only (`adminContentWritesEnabled()`) | Files under `content/` |

Access is the same for both: a signed-in Supabase user listed in `admin_users` (`lib/admin/guard.ts`). The panel needs `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SECRET_KEY`. Without them it does not exist (404). The API routes are excluded from middleware, so each route calls `requireAdmin()` itself.

## Status: one source, one flow

**Every status change the panel makes is a database write, in every environment.** There is no longer a file-based Verify.

The old local panel verified a unit by rewriting `meta.yaml`, every path manifest that listed the unit, and a `docs/verification/<unit>.md` report. That was retired when status moved into Supabase, because the two flows conflict. A database row overrides the files (`lib/content/status-overrides.ts`). So a file-based verify on a unit that already had a row would have changed files and nothing visible. Worse, it would have left the database and the files telling different stories. Having one writer removes that.

What each part now means:

- **Files** (`status:` in `meta.yaml` and the path manifests) are the default. Any unit without a database row uses them, exactly as before. New units still start with a status in their files, and you can still change a file status by hand and commit it. It applies whenever the unit has no row.
- **The database row**, once a unit has one, decides the status for meta.yaml and every manifest at once. You change it only through the panel. There is no "revert to file status" button. To hand control back to the files, delete the row in the Supabase SQL editor (`delete from public.unit_status where unit_id = '...'`) and rebuild.
- **Verification evidence** is the `note` and `verdict` (`pass` or `partial`) on the `unit_status_events` row. It replaces the generated `docs/verification/*.md` files. The existing hand-written report in `docs/verification/` stays as history.

Actions (`POST /api/admin/units/[id]/status`, body `{ action, verdict?, note? }`):

| Action | Sets | Allowed when |
|---|---|---|
| `publish` | `published` | not already published |
| `unpublish` | `planned` (coming-soon page, noindex) | not already planned |
| `hide` | `draft` (404, listed nowhere) | not already draft |
| `verify` | `verified` | currently `published`; verdict and note required |

## When a change is live

Status is baked into the static site at build time (`web/scripts/generate-content-index.mjs` writes `web/src/generated/unit-status.json`). A saved change is therefore not live until the next deploy. After saving, the status route calls the Vercel deploy hook and returns the result:

- `triggered`: a production build has started.
- `skipped`: `VERCEL_DEPLOY_HOOK_URL` is not set here (normal locally).
- `failed`: the hook did not answer.

In all three cases the status is saved. The panel compares the database with the status this build was made with. Any unit where they differ is listed under **Awaiting deploy** and shows `X now · Y after deploy`. When the next build lands, the row goes back to `Y · live`. **Trigger rebuild** (`POST /api/admin/rebuild`) starts a build by hand. The hook is debounced per server instance (20 s), so publishing several units in a row does not start a build for each.

Banners on the panel cover the remaining cases. One appears if the status store cannot be read (usually migration 0006 not applied), and status controls are then disabled. Another appears if this build could not read the database and is serving a kept snapshot or the file statuses.

## Trying it locally without Supabase

```sh
cd web
ADMIN_LOCAL_MOCK=1 npm run dev
```

With `ADMIN_LOCAL_MOCK=1` under `npm run dev` only (strict `NODE_ENV === "development"`), the panel skips sign-in and acts as a fixed `local-mock` admin. It also keeps statuses in `web/.admin-drafts/unit-status.mock.json` (gitignored) instead of Supabase. Mock changes never reach the build, so they always show as awaiting deploy. `next build` / `next start` ignore the flag, so there it is inert. To try the hook paths, point `VERCEL_DEPLOY_HOOK_URL` at a local HTTP listener; never use the real hook locally.

Setup for production is in `DEPLOY.md` → "Admin panel: publish and verify on the deployed site".
