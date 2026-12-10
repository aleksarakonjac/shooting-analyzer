import type { ParsedShot, ParsedSiusResult } from '@/lib/domain/types';
import type { ScattShot } from '@/lib/parsers/scatt';

export type MatchSelection = (
  | { kind: 'last'; n: number }
  | { kind: 'first'; n: number }
  | { kind: 'from'; fromShotId: number; n: number }
) & {
  /**
   * Counted over SCATT's match shots only (probes never take part). Every new selection sets it; a selection
   * saved before it existed counted over all shots and keeps meaning that.
   */
  matchOnly?: boolean;
  /** 1-based SIUS match shots (SIUS order) that SCATT did not record: no SCATT shot is paired with them. */
  missingSius?: number[];
};

export interface AlignedShot {
  /** 1-based position of the shot within the match (SIUS order). */
  order: number;
  sius: ParsedShot;
  scatt?: ScattShot;
  /** SCATT did not record this SIUS shot (the user said so); the next SCATT shot goes to the next SIUS shot. */
  missing: boolean;
  /**
   * Reserved. Ignoring is done by SCATT shot id (see alignMatch); ignored
   * SCATT shots are skipped and never appear here, so this stays false.
   */
  ignored: boolean;
}

/** Absolute-time order (UTC ms), ties by id; safe across clock changes. */
const byTime = (a: ScattShot, b: ScattShot) => a.tMs - b.tMs || a.id - b.id;

/**
 * The SCATT shots a match is chosen from, in time order: the shots SCATT marked as match shots. A file with
 * no match shot at all (SCATT was never switched to the match) offers every shot.
 */
export function matchPool(shots: ScattShot[]): ScattShot[] {
  const sorted = [...shots].sort(byTime);
  const match = sorted.filter((s) => s.flaggedMatch);
  return match.length ? match : sorted;
}

/** The shots a selection counts over: match shots, or every shot for a selection saved before that rule. */
export function selectionPool(shots: ScattShot[], sel: Pick<MatchSelection, 'matchOnly'> | undefined): ScattShot[] {
  return sel?.matchOnly ? matchPool(shots) : [...shots].sort(byTime);
}

export function selectMatchShots(shots: ScattShot[], sel: MatchSelection): ScattShot[] {
  const sorted = selectionPool(shots, sel);
  const n = Math.max(0, Math.floor(sel.n));
  if (sel.kind === 'first') return sorted.slice(0, n);
  if (sel.kind === 'last') return n === 0 ? [] : sorted.slice(-n);
  const start = sorted.findIndex((s) => s.id === sel.fromShotId);
  return start < 0 ? [] : sorted.slice(start, start + n);
}

/**
 * A selection saved before probes were left out, said over match shots when it picks the same shots (all of them
 * match shots, one after another): then it reads like any new one. Otherwise it stays as saved.
 */
export function toMatchOnly(shots: ScattShot[], sel: MatchSelection): MatchSelection {
  if (sel.matchOnly) return sel;
  const picked = selectMatchShots(shots, sel);
  const pool = matchPool(shots);
  const at = picked.length ? pool.findIndex((s) => s.id === picked[0].id) : -1;
  if (at < 0 || picked.length !== sel.n || picked.some((s, i) => pool[at + i]?.id !== s.id)) return sel;
  const base = { n: picked.length, matchOnly: true, ...(sel.missingSius?.length ? { missingSius: sel.missingSius } : {}) };
  if (at === 0) return { kind: 'first', ...base };
  if (at + picked.length === pool.length) return { kind: 'last', ...base };
  return { kind: 'from', fromShotId: picked[0].id, ...base };
}

const siusShots = (sius: ParsedSiusResult): ParsedShot[] => sius.series.flatMap((s) => s.shots);

/** SIUS shots that should get a SCATT partner: all of them less the ones SCATT did not record. */
export function expectedScattCount(siusShotCount: number, missingSius: number[] = []): number {
  return siusShotCount - new Set(missingSius.filter((o) => o >= 1 && o <= siusShotCount)).size;
}

/**
 * Maps SIUS shots one to one, in order, onto the usable (not ignored) selected SCATT shots. A SIUS shot listed
 * in missingSius gets no SCATT shot and the following ones stay paired as they were fired.
 * countMismatch = SIUS shots expecting a partner - usable SCATT shots.
 */
export function alignMatch(
  sius: ParsedSiusResult,
  selected: ScattShot[],
  ignoredIds: number[],
  missingSius: number[] = [],
): { shots: AlignedShot[]; countMismatch: number } {
  const ignore = new Set(ignoredIds);
  const missing = new Set(missingSius);
  const usable = [...selected].sort(byTime).filter((s) => !ignore.has(s.id));
  let k = 0;
  const all = siusShots(sius);
  const shots = all.map<AlignedShot>((shot, i) => {
    const isMissing = missing.has(i + 1);
    return { order: i + 1, sius: shot, scatt: isMissing ? undefined : usable[k++], missing: isMissing, ignored: false };
  });
  return { shots, countMismatch: expectedScattCount(all.length, missingSius) - usable.length };
}

/**
 * A proposal only: the user must confirm. Chosen among SCATT's match shots (never the probes). When there are no
 * more of them than SIUS has, all of them. Otherwise the last N (N = the SIUS shot count), unless SCATT says when
 * the match started and the shots from that moment are not more than SIUS has: then exactly those. More shots
 * after the start means the SIUS match was restarted inside the SCATT session, so the last N stay.
 */
export function proposeSelection(sius: ParsedSiusResult, scatt: { shots: ScattShot[]; matchStartMs?: number }, missingSius: number[] = []): MatchSelection {
  const n = expectedScattCount(siusShots(sius).length, missingSius);
  const pool = matchPool(scatt.shots);
  const base = { matchOnly: true, ...(missingSius.length ? { missingSius } : {}) };
  if (pool.length <= n) return { kind: 'first', n, ...base };
  if (scatt.matchStartMs !== undefined) {
    const after = pool.filter((s) => s.tMs >= scatt.matchStartMs!);
    if (after.length > 0 && after.length <= n) return { kind: 'from', fromShotId: after[0].id, n, ...base };
  }
  return { kind: 'last', n, ...base };
}

/**
 * SIUS shots expecting a SCATT partner minus usable SCATT shots of a saved match (the selection's count less the
 * ignored shots), or null when the match has no SCATT selection. Only 0 may be confirmed.
 */
export type StoredSelection = MatchSelection & { ignoredScattIds?: number[] };

export function storedMismatch(selection: StoredSelection | null, siusShots: number): number | null {
  if (!selection) return null;
  return expectedScattCount(siusShots, selection.missingSius) - (selection.n - (selection.ignoredScattIds?.length ?? 0));
}

/**
 * "Merge as it is": the SCATT shots pair in order from the first SIUS shot and the difference is recorded, so the
 * counts agree. SIUS shots left without a SCATT shot (SCATT stopped halfway) are listed as missed by SCATT; SCATT
 * shots left over at the end are skipped.
 */
export function mergeAsIs(
  sius: ParsedSiusResult,
  selected: ScattShot[],
  ignoredIds: number[],
  missingSius: number[] = [],
): { missingSius: number[]; ignoredIds: number[] } {
  const r = alignMatch(sius, selected, ignoredIds, missingSius);
  if (r.countMismatch > 0) {
    const unpaired = r.shots.filter((a) => !a.scatt && !a.missing).map((a) => a.order);
    return { missingSius: [...missingSius, ...unpaired].sort((a, b) => a - b), ignoredIds };
  }
  if (r.countMismatch < 0) {
    const ignore = new Set(ignoredIds);
    const usable = [...selected].sort(byTime).filter((s) => !ignore.has(s.id));
    return { missingSius, ignoredIds: [...ignoredIds, ...usable.slice(usable.length + r.countMismatch).map((s) => s.id)] };
  }
  return { missingSius, ignoredIds };
}
