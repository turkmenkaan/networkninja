/**
 * Unit id validation, shared by the content writers and the status route.
 *
 * Extracted from content-writer.ts, where it guarded against escaping the units
 * directory. The status route has no filesystem to escape, but it does write the
 * id into a database column, and the same rule keeps junk out of it.
 */

/** Unit ids are lowercase kebab-case: the directory names under content/units. */
export function isSafeUnitId(id: string): boolean {
  return /^[a-z0-9][a-z0-9-]*$/.test(id);
}

export function assertSafeUnitId(id: string): void {
  if (!isSafeUnitId(id)) {
    throw new Error(`Refusing to touch an unsafe unit id: ${id}`);
  }
}
