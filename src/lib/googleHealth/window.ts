/** A span of time, Unix epoch milliseconds (UTC), from inclusive, to exclusive. */
export interface Span {
  fromMs: number;
  toMs: number;
}

/** A Google Health workout of type SHOOTING. */
export interface Workout {
  id: string;
  startMs: number;
  endMs: number;
}

export interface WindowInput {
  /** First..last shot time, from any source (SCATT, SIUS). */
  shots: Span | null;
  /** SHOOTING workouts near the training date. */
  workouts: Workout[];
  /** The training's entered start and end time. */
  training: Span | null;
  /** The caller is the shooter's coach, not the shooter: entered times are not a window source for a coach. */
  isCoach: boolean;
}

export type WindowResult =
  | { ok: true; match: Span; fetch: Span; workout: Workout | null; source: 'shots' | 'workout' | 'training' }
  | { ok: false; error: 'no_window' };

/** Pulse kept before and after the match. */
export const MARGIN_MS = 20 * 60_000;
/** Longest stretch of pulse read for one training. */
export const MAX_FETCH_MS = 6 * 3_600_000;

const overlaps = (a: Span, w: Workout) => w.startMs < a.toMs && w.endMs > a.fromMs;
const asSpan = (w: Workout): Span => ({ fromMs: w.startMs, toMs: w.endMs });
const longest = (ws: Workout[]) => ws.reduce<Workout | null>((best, w) => (!best || w.endMs - w.startMs > best.endMs - best.startMs ? w : best), null);

const union = (a: Span, b: Span): Span => ({ fromMs: Math.min(a.fromMs, b.fromMs), toMs: Math.max(a.toMs, b.toMs) });

/**
 * What counts as the match and which stretch of pulse to read for it. The SHOOTING workout logged on the watch
 * (Google Health) comes first: the training is surely inside it. With shots, the workout that holds them (the
 * caller has already put the shots on the watch's clock, see clockShift); the match is then the workout, widened
 * by any shot that falls just outside (the workout is started by hand). Without a fitting workout the shots, then
 * the entered times. Each shot then takes the pulse of its own moment (SCATT time), so the window only needs to hold
 * them all. The pulse read is the match with a margin either side, at most 6 h.
 */
export function chooseWindows({ shots, workouts, training, isCoach }: WindowInput): WindowResult {
  const times = isCoach ? null : training;
  let match: Span;
  let source: 'shots' | 'workout' | 'training';
  let workout: Workout | null;
  const withShots = shots ? longest(workouts.filter((w) => overlaps(shots, w))) : null;
  if (withShots) {
    workout = withShots;
    match = union(asSpan(withShots), shots!);
    source = 'workout';
  } else if (shots) {
    match = shots;
    source = 'shots';
    workout = null;
  } else if (workouts.length > 0) {
    workout = (times && longest(workouts.filter((w) => overlaps(times, w)))) || longest(workouts);
    match = asSpan(workout!);
    source = 'workout';
  } else if (times) {
    match = times;
    source = 'training';
    workout = null;
  } else {
    return { ok: false, error: 'no_window' };
  }

  // Typed times only widen the read when nothing better frames the training.
  const parts: Span[] = [{ fromMs: match.fromMs - MARGIN_MS, toMs: match.toMs + MARGIN_MS }];
  if (source === 'shots' && times) parts.push(times);
  let fetch: Span = { fromMs: Math.min(...parts.map((p) => p.fromMs)), toMs: Math.max(...parts.map((p) => p.toMs)) };
  if (fetch.toMs - fetch.fromMs > MAX_FETCH_MS) {
    const mid = (match.fromMs + match.toMs) / 2;
    fetch = { fromMs: mid - MAX_FETCH_MS / 2, toMs: mid + MAX_FETCH_MS / 2 };
  }
  return { ok: true, match, fetch, workout, source };
}

const QUARTER_MS = 15 * 60_000;
const MAX_SHIFT_MS = 14 * 3_600_000;
/** How far the shots may stick out of a workout and still count as inside it (the workout is started by hand). */
const FIT_TOLERANCE_MS = 5 * 60_000;

/**
 * The watch's clock against the shot times. SIUS shot times are true instants; when the shooter's SHOOTING workout
 * (and so the pulse, from the same watch) sits away from them, the watch was on another zone's clock (travel, a
 * competition abroad). For each workout the gap between its middle and the shots' middle is rounded to a whole
 * hour, else a half, else a quarter hour (zones are whole hours almost everywhere), as long as every shot then
 * falls inside the workout. The smallest such shift wins (0 when the shots already fit); null when none fits.
 */
export function clockShift(shots: Span, workouts: Workout[]): { shiftMs: number; workout: Workout } | null {
  const fits = (w: Workout, shiftMs: number) =>
    Math.abs(shiftMs) <= MAX_SHIFT_MS &&
    shots.fromMs + shiftMs >= w.startMs - FIT_TOLERANCE_MS &&
    shots.toMs + shiftMs <= w.endMs + FIT_TOLERANCE_MS;
  let best: { shiftMs: number; workout: Workout } | null = null;
  for (const w of workouts) {
    const gap = (w.startMs + w.endMs) / 2 - (shots.fromMs + shots.toMs) / 2;
    // A workout that already holds the shots means the clocks agree, wherever its middle is.
    const shiftMs = fits(w, 0) ? 0 : [4, 2, 1].map((q) => Math.round(gap / (q * QUARTER_MS)) * q * QUARTER_MS).find((s) => fits(w, s));
    if (shiftMs !== undefined && (!best || Math.abs(shiftMs) < Math.abs(best.shiftMs))) best = { shiftMs: shiftMs === 0 ? 0 : shiftMs, workout: w };
  }
  return best;
}
