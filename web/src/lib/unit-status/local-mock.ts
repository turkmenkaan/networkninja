/**
 * A file-backed stand-in for the unit_status tables, for exercising the admin
 * panel under `npm run dev` without a Supabase project, migration 0006, or a
 * GitHub sign-in.
 *
 * Opt-in and dev-only, with both conditions required:
 *
 *   ADMIN_LOCAL_MOCK=1  and  NODE_ENV === "development"
 *
 * `next build` and `next start` always run with NODE_ENV=production, so a stray
 * ADMIN_LOCAL_MOCK in a deployed environment does nothing. When active it also
 * stands in for sign-in (lib/admin/guard.ts returns a fixed local admin), which
 * is why the NODE_ENV check is strict equality rather than "not production".
 *
 * Data lives in web/.admin-drafts/unit-status.mock.json (gitignored). It is
 * never read by the build: web/src/generated/unit-status.json only ever comes
 * from the real table, so mock changes always show as "awaiting deploy".
 *
 * Server-only (node:fs).
 */
import fs from "node:fs";
import path from "node:path";
import type { PublishStatus } from "@/lib/content/types";

export function localMockEnabled(): boolean {
  return (
    process.env.NODE_ENV === "development" &&
    process.env.ADMIN_LOCAL_MOCK === "1"
  );
}

export interface MockStatusRow {
  status: PublishStatus;
  actor_handle: string | null;
  updated_at: string;
}

export interface MockEventRow {
  id: number;
  unit_id: string;
  from_status: string | null;
  to_status: string;
  verdict: string | null;
  note: string | null;
  actor_handle: string | null;
  created_at: string;
}

interface MockDb {
  unit_status: Record<string, MockStatusRow>;
  unit_status_events: MockEventRow[];
}

const FILE = path.join(process.cwd(), ".admin-drafts", "unit-status.mock.json");

export function readMockDb(): MockDb {
  try {
    const parsed = JSON.parse(fs.readFileSync(FILE, "utf8")) as Partial<MockDb>;
    return {
      unit_status: parsed.unit_status ?? {},
      unit_status_events: parsed.unit_status_events ?? [],
    };
  } catch {
    return { unit_status: {}, unit_status_events: [] };
  }
}

export function writeMockDb(db: MockDb): void {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(db, null, 2) + "\n", "utf8");
}
