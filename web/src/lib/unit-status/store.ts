/**
 * Read/write access to unit publish state (`public.unit_status` and
 * `public.unit_status_events`).
 *
 * Server-only. Both tables have RLS enabled with no policies, so every call
 * here goes through the secret-key client in lib/supabase/server.ts, which
 * bypasses RLS. Mirrors lib/reports/store.ts and lib/subscribers/store.ts:
 * a discriminated union for user errors, a throw for infrastructure errors.
 *
 * NOTE ON DUPLICATION: web/scripts/generate-content-index.mjs issues the same
 * `unit_status` select with a raw supabase-js client, because it runs as a
 * plain Node script before the TypeScript build exists. Keep the two shapes in
 * step; the script's copy is the one the build depends on.
 *
 * LOCAL MOCK. Under `npm run dev` with ADMIN_LOCAL_MOCK=1, every function here
 * reads and writes a gitignored JSON file instead (./local-mock.ts), so the
 * panel can be exercised before migration 0006 is applied anywhere. The
 * validation above the storage calls is shared, so the mock refuses exactly
 * what the database path refuses.
 */
import { getServiceClient } from "@/lib/supabase/server";
import type { PublishStatus } from "@/lib/content/types";
import { localMockEnabled, readMockDb, writeMockDb } from "./local-mock";

const MAX_NOTE = 4000;

/** The four file statuses, reused verbatim so the DB adds no new vocabulary. */
const STATUSES: PublishStatus[] = ["draft", "planned", "published", "verified"];

export type StatusVerdict = "pass" | "partial";

export function isPublishStatus(v: unknown): v is PublishStatus {
  return typeof v === "string" && (STATUSES as string[]).includes(v);
}

export function isStatusVerdict(v: unknown): v is StatusVerdict {
  return v === "pass" || v === "partial";
}

export interface SetUnitStatusInput {
  unitId: string;
  status: PublishStatus;
  /** The status being left, for the history row. Null if nothing was set yet. */
  fromStatus?: PublishStatus | null;
  /** Required when status is `verified`, rejected otherwise. */
  verdict?: StatusVerdict | null;
  /** Required when status is `verified`: what was actually run. */
  note?: string | null;
  actorId?: string | null;
  actorHandle?: string | null;
}

export type SetUnitStatusResult =
  | { status: "ok" }
  | { status: "invalid"; reason: string };

export interface UnitStatusEvent {
  id: number;
  unitId: string;
  fromStatus: string | null;
  toStatus: string;
  verdict: StatusVerdict | null;
  note: string | null;
  actorHandle: string | null;
  createdAt: string;
}

/**
 * Every override, as `{ [unitId]: status }`.
 *
 * Used by the admin panel at request time. The BUILD does not call this: it
 * reads the same table through the prebuild script and bakes the answer into
 * web/src/generated/unit-status.json, which keeps the content loaders
 * synchronous.
 */
export async function listStatusOverrides(): Promise<
  Record<string, PublishStatus>
> {
  if (localMockEnabled()) {
    const out: Record<string, PublishStatus> = {};
    for (const [id, row] of Object.entries(readMockDb().unit_status)) {
      if (isPublishStatus(row.status)) out[id] = row.status;
    }
    return out;
  }

  const supabase = getServiceClient();
  const { data, error } = await supabase
    .from("unit_status")
    .select("unit_id, status");

  if (error) {
    throw new Error(`Failed to read unit statuses: ${error.message}`);
  }

  const out: Record<string, PublishStatus> = {};
  for (const row of data ?? []) {
    if (isPublishStatus(row.status)) out[row.unit_id as string] = row.status;
  }
  return out;
}

/**
 * Set a unit's status and record why.
 *
 * Two writes: an upsert of the current state, then an append to the history.
 * They are issued in that order so the visible state is never behind the log.
 * If the history insert fails the upsert stands, which is the right way round:
 * the state is what the build reads, and a missing log line is recoverable
 * where a missing status is not. The old file-based flow had the opposite
 * problem, writing three files with no transaction and no way to retry.
 */
export async function setUnitStatus(
  input: SetUnitStatusInput,
): Promise<SetUnitStatusResult> {
  const unitId = input.unitId?.trim();
  if (!unitId) {
    return { status: "invalid", reason: "Missing the unit being changed." };
  }
  if (!isPublishStatus(input.status)) {
    return { status: "invalid", reason: "Unknown status." };
  }

  const note = input.note?.trim() ?? "";
  const verdict = input.verdict ?? null;

  // Marking something verified is the one transition that makes a claim about
  // the world, so it is the one that requires evidence.
  if (input.status === "verified") {
    if (!note) {
      return {
        status: "invalid",
        reason: "A note is required: no recorded run, no verified.",
      };
    }
    if (!isStatusVerdict(verdict)) {
      return {
        status: "invalid",
        reason: "Choose a verdict: pass or partial.",
      };
    }
  } else if (verdict !== null) {
    return {
      status: "invalid",
      reason: "A verdict only applies when marking a unit verified.",
    };
  }

  if (note.length > MAX_NOTE) {
    return {
      status: "invalid",
      reason: `Please keep the note under ${MAX_NOTE} characters.`,
    };
  }

  if (localMockEnabled()) {
    const db = readMockDb();
    const now = new Date().toISOString();
    db.unit_status[unitId] = {
      status: input.status,
      actor_handle: input.actorHandle ?? null,
      updated_at: now,
    };
    db.unit_status_events.push({
      id: db.unit_status_events.length + 1,
      unit_id: unitId,
      from_status: input.fromStatus ?? null,
      to_status: input.status,
      verdict,
      note: note || null,
      actor_handle: input.actorHandle ?? null,
      created_at: now,
    });
    writeMockDb(db);
    return { status: "ok" };
  }

  const supabase = getServiceClient();

  const { error: upsertError } = await supabase.from("unit_status").upsert(
    {
      unit_id: unitId,
      status: input.status,
      actor_id: input.actorId ?? null,
      actor_handle: input.actorHandle ?? null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "unit_id" },
  );

  if (upsertError) {
    throw new Error(`Failed to set unit status: ${upsertError.message}`);
  }

  const { error: eventError } = await supabase
    .from("unit_status_events")
    .insert({
      unit_id: unitId,
      from_status: input.fromStatus ?? null,
      to_status: input.status,
      verdict,
      note: note || null,
      actor_id: input.actorId ?? null,
      actor_handle: input.actorHandle ?? null,
    });

  if (eventError) {
    throw new Error(
      `Status set to ${input.status}, but the history entry failed: ${eventError.message}`,
    );
  }

  return { status: "ok" };
}

/** A unit's history, newest first. Rendered in the admin panel. */
export async function listUnitEvents(
  unitId: string,
  limit = 20,
): Promise<UnitStatusEvent[]> {
  if (localMockEnabled()) {
    return readMockDb()
      .unit_status_events.filter((e) => e.unit_id === unitId)
      .reverse()
      .slice(0, limit)
      .map((r) => ({
        id: r.id,
        unitId: r.unit_id,
        fromStatus: r.from_status,
        toStatus: r.to_status,
        verdict: isStatusVerdict(r.verdict) ? r.verdict : null,
        note: r.note,
        actorHandle: r.actor_handle,
        createdAt: r.created_at,
      }));
  }

  const supabase = getServiceClient();
  const { data, error } = await supabase
    .from("unit_status_events")
    .select(
      "id, unit_id, from_status, to_status, verdict, note, actor_handle, created_at",
    )
    .eq("unit_id", unitId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    throw new Error(`Failed to read unit history: ${error.message}`);
  }

  return (data ?? []).map((r) => ({
    id: r.id as number,
    unitId: r.unit_id as string,
    fromStatus: (r.from_status as string | null) ?? null,
    toStatus: r.to_status as string,
    verdict: isStatusVerdict(r.verdict) ? r.verdict : null,
    note: (r.note as string | null) ?? null,
    actorHandle: (r.actor_handle as string | null) ?? null,
    createdAt: r.created_at as string,
  }));
}
