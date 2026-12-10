import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { alignMatch, expectedScattCount, matchPool, mergeAsIs, proposeSelection, selectMatchShots, storedMismatch, toMatchOnly } from '@/lib/alignment/align';
import { decodeText } from '@/lib/parsers/decode';
import { parseSiusCsv } from '@/lib/parsers/siusCsv';
import { readScatt, type ScattShot } from '@/lib/parsers/scatt';
import type { ParsedSiusResult } from '@/lib/domain/types';

const fx = (n: string) => new Uint8Array(readFileSync(join(__dirname, '../fixtures', n)));

let sius: ParsedSiusResult;
let all: ScattShot[];

beforeAll(async () => {
  sius = parseSiusCsv(decodeText(fx('2026-10-21T190309.csv')));
  all = (await readScatt(fx('export_2026-10-22_14.11.scatt-expert'))).shots;
});

const belgradeClock = (ms: number) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Belgrade', hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date(ms));

describe('selectMatchShots', () => {
  it('last 80 starts at shot id 50, 18:00:36 Belgrade', () => {
    const r = selectMatchShots(all, { kind: 'last', n: 80 });
    expect(r).toHaveLength(80);
    expect(r[0].id).toBe(50);
    expect(belgradeClock(r[0].tMs)).toBe('18:00:36');
  });

  it('first 80 returns the first 80 shots', () => {
    const r = selectMatchShots(all, { kind: 'first', n: 80 });
    expect(r).toHaveLength(80);
    expect(r[0].id).toBe(1);
    expect(r[79].id).toBe(80);
  });

  it('from shot 50, n 80 equals last 80', () => {
    expect(selectMatchShots(all, { kind: 'from', fromShotId: 50, n: 80 })).toEqual(
      selectMatchShots(all, { kind: 'last', n: 80 }),
    );
  });

  it('returns what exists when n is too large, and [] for an unknown start shot', () => {
    expect(selectMatchShots(all, { kind: 'last', n: 500 })).toHaveLength(129);
    expect(selectMatchShots(all, { kind: 'from', fromShotId: 9999, n: 5 })).toEqual([]);
    expect(selectMatchShots([], { kind: 'last', n: 5 })).toEqual([]);
  });

  it('does not mutate its input', () => {
    const copy = all.slice();
    selectMatchShots(all, { kind: 'last', n: 10 });
    expect(all).toEqual(copy);
  });
});

describe('alignMatch', () => {
  it('80 SIUS shots vs last 80 SCATT shots: mismatch 0, in order', () => {
    const sel = selectMatchShots(all, { kind: 'last', n: 80 });
    const r = alignMatch(sius, sel, []);
    expect(r.countMismatch).toBe(0);
    expect(r.shots).toHaveLength(80);
    expect(r.shots.map((s) => s.order)).toEqual(Array.from({ length: 80 }, (_, i) => i + 1));
    expect(r.shots[0].sius.value).toBe(10.6);
    expect(r.shots[0].scatt?.id).toBe(50);
    expect(r.shots[79].scatt?.id).toBe(129);
  });

  it('103 selected shots give countMismatch -23 and the first 80 are mapped', () => {
    const sel = selectMatchShots(all, { kind: 'last', n: 103 });
    const r = alignMatch(sius, sel, []);
    expect(r.countMismatch).toBe(-23);
    expect(r.shots).toHaveLength(80);
  });

  it('ignoring 3 of 83 selected shots gives mismatch 0 and skips them without breaking order', () => {
    const sel = selectMatchShots(all, { kind: 'last', n: 83 });
    const ignored = [sel[5].id, sel[40].id, sel[70].id];
    const r = alignMatch(sius, sel, ignored);
    expect(r.countMismatch).toBe(0);
    const used = r.shots.map((s) => s.scatt!.id);
    for (const id of ignored) expect(used).not.toContain(id);
    expect(used).toEqual([...used].sort((a, b) => a - b));
  });

  it('fewer SCATT than SIUS shots leaves the tail unmatched with a positive mismatch', () => {
    const sel = selectMatchShots(all, { kind: 'last', n: 78 });
    const r = alignMatch(sius, sel, []);
    expect(r.countMismatch).toBe(2);
    expect(r.shots).toHaveLength(80);
    expect(r.shots[78].scatt).toBeUndefined();
    expect(r.shots[79].scatt).toBeUndefined();
  });
});

describe('proposeSelection', () => {
  // The sample: shots 1-26 are probes, 27-129 match shots (103), SIUS has 80 (the match was restarted).
  it('picks among match shots only: the last N where N is the SIUS shot count', () => {
    const sel = proposeSelection(sius, { shots: all });
    expect(sel).toEqual({ kind: 'last', n: 80, matchOnly: true });
    expect(selectMatchShots(all, sel)[0].id).toBe(50);
  });

  it('takes every match shot when there are not more of them than SIUS has (probes never count)', () => {
    // Shots 1-100: 26 probes, 74 match shots.
    const sel = proposeSelection(sius, { shots: all.slice(0, 100) });
    expect(sel).toEqual({ kind: 'first', n: 80, matchOnly: true });
    expect(selectMatchShots(all.slice(0, 100), sel).map((s) => s.id)).toEqual(Array.from({ length: 74 }, (_, i) => 27 + i));
  });

  it('starts at the SCATT match start when that leaves no more match shots than SIUS has', () => {
    const start = all[60].tMs;
    expect(proposeSelection(sius, { shots: all, matchStartMs: start })).toEqual({ kind: 'from', fromShotId: all[60].id, n: 80, matchOnly: true });
  });

  it('keeps the last N when more match shots follow the match start than SIUS has (restarted match)', () => {
    expect(proposeSelection(sius, { shots: all, matchStartMs: all[0].tMs })).toEqual({ kind: 'last', n: 80, matchOnly: true });
  });

  it('asks for fewer SCATT shots when SIUS shots are marked as missed by SCATT', () => {
    expect(proposeSelection(sius, { shots: all }, [30])).toEqual({ kind: 'last', n: 79, matchOnly: true, missingSius: [30] });
  });
});

describe('match shots only (probes never take part)', () => {
  it('first and last N start at the same shot when the match shots are exactly N', () => {
    const shots = all.slice(0, 106); // 26 probes + 80 match shots
    const first = selectMatchShots(shots, { kind: 'first', n: 80, matchOnly: true });
    const last = selectMatchShots(shots, { kind: 'last', n: 80, matchOnly: true });
    expect(first[0].id).toBe(27);
    expect(first).toEqual(last);
  });

  it('counts "from" over match shots', () => {
    const r = selectMatchShots(all, { kind: 'from', fromShotId: 30, n: 5, matchOnly: true });
    expect(r.map((s) => s.id)).toEqual([30, 31, 32, 33, 34]);
  });

  it('offers every shot when SCATT marked none as a match shot', () => {
    const probes = all.slice(0, 10).map((s) => ({ ...s, flaggedMatch: false }));
    expect(matchPool(probes)).toHaveLength(10);
    expect(selectMatchShots(probes, { kind: 'first', n: 3, matchOnly: true }).map((s) => s.id)).toEqual([1, 2, 3]);
  });

  it('a selection saved before keeps counting over all shots', () => {
    expect(selectMatchShots(all, { kind: 'first', n: 3 }).map((s) => s.id)).toEqual([1, 2, 3]);
  });

  it('a saved selection of match shots only is read over match shots; one with probes stays as it was', () => {
    expect(toMatchOnly(all, { kind: 'last', n: 80 })).toEqual({ kind: 'last', n: 80, matchOnly: true });
    expect(toMatchOnly(all, { kind: 'from', fromShotId: 30, n: 10 })).toEqual({ kind: 'from', fromShotId: 30, n: 10, matchOnly: true });
    expect(toMatchOnly(all, { kind: 'from', fromShotId: 27, n: 10 })).toEqual({ kind: 'first', n: 10, matchOnly: true });
    const withProbes = { kind: 'first' as const, n: 80 };
    expect(toMatchOnly(all, withProbes)).toBe(withProbes);
  });
});

describe('SIUS shots SCATT did not record', () => {
  it('leaves the missed SIUS shot without SCATT and keeps the following ones paired in order', () => {
    // SCATT missed SIUS shot 30: 79 SCATT shots for 80 SIUS shots.
    const sel = selectMatchShots(all, { kind: 'last', n: 79, matchOnly: true });
    const r = alignMatch(sius, sel, [], [30]);
    expect(r.countMismatch).toBe(0);
    expect(r.shots[28].scatt?.id).toBe(sel[28].id);
    expect(r.shots[29].missing).toBe(true);
    expect(r.shots[29].scatt).toBeUndefined();
    expect(r.shots[30].scatt?.id).toBe(sel[29].id);
    expect(r.shots[79].scatt?.id).toBe(sel[78].id);
  });

  it('counts the missed shots in the mismatch', () => {
    const sel = selectMatchShots(all, { kind: 'last', n: 80, matchOnly: true });
    expect(alignMatch(sius, sel, [], [30]).countMismatch).toBe(-1);
    expect(alignMatch(sius, sel, [sel[10].id], [30]).countMismatch).toBe(0);
    expect(expectedScattCount(80, [30, 30, 0, 81])).toBe(79);
  });

  it('a saved match with missed shots can be confirmed', () => {
    expect(storedMismatch({ kind: 'last', n: 78, matchOnly: true, missingSius: [3, 40], ignoredScattIds: [] }, 80)).toBe(0);
  });
});

describe('clock change on 2026-10-25 (Review Focus 3)', () => {
  // 02:00-03:00 local happens twice: CEST (UTC+2) then CET (UTC+1).
  const base = Date.UTC(2026, 9, 25, 0, 0, 0); // 02:00 CEST
  const shots: ScattShot[] = [
    { id: 4, tMs: base + 105 * 60_000, flaggedMatch: true }, // 02:45 CET (second pass)
    { id: 2, tMs: base + 45 * 60_000, flaggedMatch: true }, // 02:45 CEST
    { id: 1, tMs: base + 15 * 60_000, flaggedMatch: true }, // 02:15 CEST
    { id: 3, tMs: base + 75 * 60_000, flaggedMatch: true }, // 02:15 CET (wall clock goes backwards)
  ];

  it('orders by absolute time, not wall-clock', () => {
    const r = selectMatchShots(shots, { kind: 'first', n: 4 });
    expect(r.map((s) => s.id)).toEqual([1, 2, 3, 4]);
    expect(selectMatchShots(shots, { kind: 'last', n: 2 }).map((s) => s.id)).toEqual([3, 4]);
    expect(selectMatchShots(shots, { kind: 'from', fromShotId: 2, n: 2 }).map((s) => s.id)).toEqual([2, 3]);
  });

  it('keeps alignment order across the change', () => {
    const small: ParsedSiusResult = {
      discipline: 'Air Rifle 80', total: 0,
      series: [{ index: 1, total: 0, shots: [{ value: 10 }, { value: 9 }, { value: 8 }, { value: 7 }] }],
    };
    const r = alignMatch(small, selectMatchShots(shots, { kind: 'first', n: 4 }), []);
    expect(r.shots.map((s) => s.scatt!.id)).toEqual([1, 2, 3, 4]);
    expect(r.countMismatch).toBe(0);
  });
});

describe('storedMismatch (a saved match, as the report sees it)', () => {
  it('compares the SIUS shots with the selected SCATT shots that were not ignored', () => {
    expect(storedMismatch({ kind: 'last', n: 60, ignoredScattIds: [] }, 60)).toBe(0);
    expect(storedMismatch({ kind: 'last', n: 62, ignoredScattIds: [5, 9] }, 60)).toBe(0);
    expect(storedMismatch({ kind: 'first', n: 58 }, 60)).toBe(2);
    expect(storedMismatch({ kind: 'from', fromShotId: 3, n: 61, ignoredScattIds: [] }, 60)).toBe(-1);
  });
  it('is null without a selection (nothing to align)', () => {
    expect(storedMismatch(null, 60)).toBeNull();
  });
});

describe('mergeAsIs', () => {
  it('SCATT stopped halfway: the SIUS shots after it are recorded as missed by SCATT', () => {
    const sel = selectMatchShots(all, { kind: 'last', n: 80, matchOnly: true }).slice(0, 50);
    const r = mergeAsIs(sius, sel, [], []);
    expect(r.missingSius).toEqual(Array.from({ length: 30 }, (_, i) => 51 + i));
    const a = alignMatch(sius, sel, r.ignoredIds, r.missingSius);
    expect(a.countMismatch).toBe(0);
    expect(a.shots[49].scatt?.id).toBe(sel[49].id);
  });

  it('SCATT shots left over at the end are skipped', () => {
    const sel = selectMatchShots(all, { kind: 'first', n: 83, matchOnly: true });
    const r = mergeAsIs(sius, sel, [], []);
    expect(r.ignoredIds).toEqual(sel.slice(80).map((s) => s.id));
    expect(alignMatch(sius, sel, r.ignoredIds).countMismatch).toBe(0);
  });

  it('changes nothing when the counts agree', () => {
    const sel = selectMatchShots(all, { kind: 'last', n: 80, matchOnly: true });
    expect(mergeAsIs(sius, sel, [], [])).toEqual({ missingSius: [], ignoredIds: [] });
  });
});
