/** Decides where a returning learner should pick up. Pure, so easy to check. */
import { isUnitComplete, type ProgressState } from "./store";

export interface ResumeUnit {
  id: string;
  title: string;
}

export interface ResumePath {
  title: string;
  /** Live units, in path order. */
  units: ResumeUnit[];
}

function isStarted(state: ProgressState, id: string): boolean {
  return (
    !isUnitComplete(state, id) &&
    Object.values(state.units[id]?.objectives ?? {}).some(Boolean)
  );
}

/**
 * A lab with some objectives ticked comes first, then the first unfinished unit
 * in path order. Null when every unit is complete.
 */
export function nextUnit(
  state: ProgressState,
  units: ResumeUnit[],
): ResumeUnit | null {
  return (
    units.find((u) => isStarted(state, u.id)) ??
    units.find((u) => !isUnitComplete(state, u.id)) ??
    null
  );
}

/** How many of these units the learner has finished or started. */
export function countTouched(
  state: ProgressState,
  units: ResumeUnit[],
): number {
  return units.filter(
    (u) => isUnitComplete(state, u.id) || isStarted(state, u.id),
  ).length;
}

/**
 * The unfinished path the learner has done most of, with its next unit. Earlier
 * paths win ties, because some units are shared between paths. Null when they
 * have no progress, or nothing left to do in the paths they began.
 */
export function pathToResume(
  state: ProgressState,
  paths: ResumePath[],
): { path: ResumePath; unit: ResumeUnit } | null {
  let best: { path: ResumePath; unit: ResumeUnit; touched: number } | null =
    null;
  for (const path of paths) {
    const touched = countTouched(state, path.units);
    const unit = nextUnit(state, path.units);
    if (unit && touched > (best?.touched ?? 0)) best = { path, unit, touched };
  }
  return best;
}
