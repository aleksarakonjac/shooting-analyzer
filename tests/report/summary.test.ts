import { describe, expect, it } from 'vitest';
import { buildReportView, type RawSeries } from '@/lib/report/viewModel';
import { shotRhythm } from '@/lib/report/rhythm';
import { durationText, matchSummary, seriesRhythm, seriesView, sessionSummary } from '@/lib/report/summary';

const T0 = Date.parse('2026-12-10T09:00:00Z');
const raw = (idx: number, values: number[], startS: number, step = 60): RawSeries => ({
  id: `s${idx}`, idx, position: null, total: null, total_decimal: values.reduce((a, b) => a + b, 0),
  mpi_x: null, mpi_y: null, group_mm: idx === 1 ? 10 : 12,
  shots: values.map((v, i) => ({ idx: i + 1, value: v, inner: v >= 10.5, t_ms: T0 + (startS + i * step) * 1000 })),
});

const view = buildReportView(
  [raw(1, [10.1, 9.8, 10.6], 0), raw(2, [10.4, 10.2, 10.9], 600), raw(3, [9.5], 1200)],
  'air_rifle',
  undefined,
  [{ before_series: 1, position: null, idx: 1, value: 9.9, value_decimal: null, inner: false, t_ms: T0 - 300_000 }],
);

describe('matchSummary', () => {
  it('counts the match and ranks only full series', () => {
    const m = matchSummary(view);
    expect(m.shots).toBe(7);
    expect(m.series).toBe(3);
    expect(m.tens).toBe(5);
    expect(m.inner).toBe(2);
    expect(m.best?.idx).toBe(2);
    expect(m.worst?.idx).toBe(1);
    expect(m.groupMm).toBe(11.3);
    expect(m.durationMs).toBe(1_200_000);
    expect(m.perShotMs).toBe(200_000);
    expect(m.sighters).toBe(1);
  });

  it('has no best or worst with one series', () => {
    const one = seriesView(view, 1)!;
    expect(matchSummary(one).best).toBeNull();
    expect(matchSummary(one).worst).toBeNull();
  });
});

describe('sessionSummary', () => {
  it('takes the entered time when there is one', () => {
    const s = sessionSummary(view, { startedAt: '2026-12-10T08:30:00Z', endedAt: '2026-12-10T10:00:00Z' });
    expect(s.durationMs).toBe(90 * 60_000);
    expect(s.shots).toBe(8);
  });
  it('else spans the shots with the sighters', () => {
    expect(sessionSummary(view, { startedAt: null, endedAt: null }).durationMs).toBe(1_500_000);
  });
});

describe('series scope', () => {
  it('keeps one series and its own rhythm', () => {
    const v = seriesView(view, 2)!;
    expect(v.series.map((s) => s.idx)).toEqual([2]);
    expect(v.shotCount).toBe(3);
    const r = seriesRhythm(shotRhythm(view), 2);
    expect(r.points).toHaveLength(2);
    expect(r.meanS).toBe(60);
  });
  it('is null for a series that is not there', () => expect(seriesView(view, 9)).toBeNull());
});

it('durationText', () => {
  expect(durationText(400_000)).toBe('6:40');
  expect(durationText(47 * 60_000)).toBe('47 min');
  expect(durationText(65 * 60_000)).toBe('1h 05m');
});
