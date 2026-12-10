import type { Rhythm } from './rhythm';
import type { ReportView, SeriesView } from './viewModel';

export interface MatchSummary {
  total: number;
  shots: number;
  series: number;
  avgShot: number | null;
  avgSeries: number | null;
  /** Best and worst full series (only with two or more series). */
  best: { idx: number; total: number } | null;
  worst: { idx: number; total: number } | null;
  /** Shots scoring 10 and up, and inner tens. */
  tens: number;
  inner: number;
  /** Mean group of the series that have one, mm. */
  groupMm: number | null;
  /** First and last match shot (epoch ms) and the time between them. */
  fromMs: number | null;
  toMs: number | null;
  durationMs: number | null;
  /** Match time per shot, breaks included (what the match clock sees). */
  perShotMs: number | null;
  sighters: number;
}

export interface SessionSummary {
  /** Entered training time, else from the first shot (sighters included) to the last. */
  fromMs: number | null;
  toMs: number | null;
  durationMs: number | null;
  /** All shots: sighters and match. */
  shots: number;
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const round1 = (v: number) => Math.round(v * 10) / 10;

/** The match in numbers: score, series, tens, group, how long it took. */
export function matchSummary(view: ReportView): MatchSummary {
  const shots = view.series.flatMap((s) => s.shots);
  const times = shots.map((s) => s.tMs).filter((t): t is number => t !== null);
  const fromMs = times.length ? Math.min(...times) : null;
  const toMs = times.length ? Math.max(...times) : null;
  const durationMs = fromMs !== null && toMs !== null && times.length > 1 ? toMs - fromMs : null;
  // A series shorter than the others (an unfinished one) is not "the worst".
  const full = Math.max(0, ...view.series.map((s) => s.shots.length));
  const ranked: SeriesView[] = view.series.filter((s) => s.shots.length === full);
  const pick = (better: (a: number, b: number) => boolean) =>
    view.series.length > 1 && ranked.length > 1 ? ranked.reduce((x, s) => (better(s.total, x.total) ? s : x)) : null;
  const best = pick((a, b) => a > b);
  const worst = pick((a, b) => a < b);
  const groups = view.series.map((s) => s.groupMm).filter((g): g is number => g !== null);
  return {
    total: view.total,
    shots: shots.length,
    series: view.series.length,
    avgShot: shots.length ? Math.round((view.total / shots.length) * 100) / 100 : null,
    avgSeries: ranked.length ? round1(avg(ranked.map((s) => s.total))!) : null,
    best: best ? { idx: best.idx, total: best.total } : null,
    worst: worst && worst !== best ? { idx: worst.idx, total: worst.total } : null,
    tens: shots.filter((s) => s.value >= 10).length,
    inner: shots.filter((s) => s.inner).length,
    groupMm: groups.length ? round1(avg(groups)!) : null,
    fromMs,
    toMs,
    durationMs,
    perShotMs: durationMs !== null && times.length > 1 ? Math.round(durationMs / (times.length - 1)) : null,
    sighters: view.sighters.reduce((a, g) => a + g.shots.length, 0),
  };
}

/** The whole training: the entered time when there is one, else the shots' span with the sighters. */
export function sessionSummary(view: ReportView, entered: { startedAt: string | null; endedAt: string | null }): SessionSummary {
  const times = [...view.sighters.flatMap((g) => g.shots.map((s) => s.tMs)), ...view.series.flatMap((s) => s.shots.map((x) => x.tMs))].filter(
    (t): t is number => t !== null,
  );
  const fromMs = entered.startedAt ? Date.parse(entered.startedAt) : times.length ? Math.min(...times) : null;
  const toMs = entered.endedAt ? Date.parse(entered.endedAt) : times.length ? Math.max(...times) : null;
  return {
    fromMs,
    toMs,
    durationMs: fromMs !== null && toMs !== null && toMs > fromMs ? toMs - fromMs : null,
    shots: view.shotCount + view.sighters.reduce((a, g) => a + g.shots.length, 0),
  };
}

/** "47 min", "1h 05m"; under ten minutes with seconds ("6:40"). */
export function durationText(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 600) return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}

/** Only the shots of one series, for charts that can show a series or the whole match. */
export function seriesView(view: ReportView, idx: number): ReportView | null {
  const s = view.series.find((x) => x.idx === idx);
  if (!s) return null;
  return { ...view, series: [s], total: s.total, shotCount: s.shots.length, timedShots: s.shots.filter((x) => x.tMs !== null).length };
}

/** The rhythm of one series: its gaps only, with their own mean and spread. */
export function seriesRhythm(r: Rhythm, idx: number): Rhythm {
  const points = r.points.filter((p) => p.series === idx && !p.afterBreak);
  const gaps = points.map((p) => p.seconds);
  const mean = avg(gaps);
  if (mean === null) return { points, meanS: null, sdS: null };
  const sd = Math.sqrt(gaps.reduce((x, y) => x + (y - mean) ** 2, 0) / gaps.length);
  return { points, meanS: round1(mean), sdS: Math.round(sd * 1000) / 1000 };
}
