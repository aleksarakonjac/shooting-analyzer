import { describe, expect, it } from 'vitest';
import { buildReportView, type RawSeries } from '@/lib/report/viewModel';
import { CHART, hrOption, pulseValueAt, rolling, timelineOption } from '@/lib/report/charts';

const raw: RawSeries[] = [
  { id: 'b', idx: 2, position: null, total: 103, total_decimal: 103.7, mpi_x: 1.2, mpi_y: -0.5, group_mm: 9.1,
    shots: [{ idx: 2, value: 9.8, inner: false, t_ms: 4000 }, { idx: 1, value: 10.6, inner: true, t_ms: 3000 }] },
  { id: 'a', idx: 1, position: null, total: 104, total_decimal: 104.5, mpi_x: null, mpi_y: null, group_mm: null,
    shots: [{ idx: 1, value: 10.2, inner: false, t_ms: 1000 }, { idx: 2, value: 10.5, inner: true, t_ms: null }] },
];

describe('buildReportView', () => {
  const v = buildReportView(raw, 'air_rifle');

  it('orders series and numbers the shots through the match', () => {
    expect(v.series.map((s) => s.idx)).toEqual([1, 2]);
    expect(v.series[1].shots.map((s) => s.n)).toEqual([3, 4]);
    expect(v.series[1].shots[0].value).toBe(10.6);
    expect(v.series[1]).toMatchObject({ firstShot: 3, lastShot: 4, total: 103.7, groupMm: 9.1, mpi: { x: 1.2, y: -0.5 } });
    expect(v.series[0].mpi).toBeNull();
  });

  it('sums the total, counts shots and timed shots, and bands each shot', () => {
    expect(v.total).toBe(208.2);
    expect(v.shotCount).toBe(4);
    expect(v.timedShots).toBe(3);
    expect(v.series[0].shots[1].band).toBe('top');
  });
});

describe('timelineOption', () => {
  const v = buildReportView(raw, 'air_rifle');

  it('plots timed shots only, shades one band per series and marks the selected shot', () => {
    const o = timelineOption(v, { series: 2, shot: 3 }, 'Europe/Belgrade');
    const shots = o.series[0].data;
    expect(shots).toHaveLength(3);
    expect(o.series[0].type).toBe('bar');
    expect(shots.find((d: { n: number }) => d.n === 3).itemStyle.color).toBe(CHART.pick);
    expect(shots.find((d: { n: number }) => d.n === 1).itemStyle.color).not.toBe(CHART.pick);
    expect(o.series[0].markArea.data).toHaveLength(2);
    expect(o.dataZoom.length).toBeGreaterThan(0);
    expect(o.yAxis[0].name).toBeUndefined(); // no axis label
    expect(o.yAxis).toHaveLength(1);
  });

  it('overlays the heart rate on a second axis when there is one', () => {
    const o = timelineOption(v, { series: 1, shot: null }, 'Europe/Belgrade', [{ tMs: 900, bpm: 80 }, { tMs: 4100, bpm: 84 }]);
    expect(o.yAxis).toHaveLength(2);
    expect(o.yAxis[1].name).toBeUndefined(); // the axis carries no title: the legend already says it is the pulse
    const hr = o.series.find((s: { name: string }) => s.name === 'Puls');
    expect(hr.yAxisIndex).toBe(1);
    // The heart rate sits in the lower third: its axis reaches far above the highest value.
    expect(o.yAxis[1].max).toBeGreaterThanOrEqual(84 + 2 * (84 - 80));
    expect(o.yAxis[1].min).toBeLessThanOrEqual(80);
    // Labels only inside the heart-rate band.
    expect(o.yAxis[1].axisLabel.formatter(82)).toBe('82');
    expect(o.yAxis[1].axisLabel.formatter(100)).toBe('');
  });

  it('follows the pointer along the time axis with a pulse: the pulse value, and the shot too when the pointer is on one', () => {
    const o = timelineOption(v, { series: 1, shot: null }, 'Europe/Belgrade', [{ tMs: 0, bpm: 80 }, { tMs: 2000, bpm: 84 }, { tMs: 5000, bpm: 90 }]);
    expect(o.tooltip.trigger).toBe('axis');
    expect(o.tooltip.axisPointer.type).toBe('line');
    // On a shot (the one at 3000 ms): both.
    const on = o.tooltip.formatter([{ axisValue: 3000 }]);
    expect(on).toContain('Puls');
    expect(on).toContain('Pogodak 3');
    // Away from the shots (the nearest is 1.9 s off): the pulse only.
    const off = o.tooltip.formatter([{ axisValue: 5900 }]);
    expect(off).toContain('Puls');
    expect(off).not.toContain('Pogodak');
    // Far from any pulse sample and any shot: nothing to show.
    expect(o.tooltip.formatter([{ axisValue: 60_000 }])).toBe('');
    // The dot on the pulse line follows the same value.
    expect(pulseValueAt([[0, 80], [2000, 84]], 1000)).toBe(82);
    expect(pulseValueAt([[0, 80], [20_000, 84]], 10_000)).toBeNull();
  });

  it('keeps the shot tooltip when there is no pulse', () => {
    expect(timelineOption(v, { series: 1, shot: null }, 'Europe/Belgrade').tooltip.trigger).toBe('item');
  });

  it('starts the score axis just below the lowest shot', () => {
    const o = timelineOption(v, { series: 1, shot: null }, 'Europe/Belgrade');
    expect(o.yAxis[0].min).toBe(9.7); // lowest timed shot 9.8, a tenth below it
    expect(o.yAxis[0].interval).toBe(0.1);
  });
});

describe('hrOption', () => {
  const v = buildReportView(raw, 'air_rifle');
  const hr = [{ tMs: 900, bpm: 80 }, { tMs: 2900, bpm: 82 }, { tMs: 4100, bpm: 84 }];

  it('puts every timed shot on the heart-rate curve, at the heart rate of that moment', () => {
    const o = hrOption(hr, v, { series: 1, shot: null }, 'Europe/Belgrade');
    expect(o.series[0].data).toEqual([[900, 80], [2900, 82], [4100, 84]]);
    const shots = o.series.find((s: { name: string }) => s.name === 'Pogoci');
    expect(shots.data.map((d: { n: number; value: [number, number] }) => [d.n, d.value[1]])).toEqual([[1, 80.1], [3, 82.2], [4, 83.8]]);
  });

  it('draws a marker line only for the selected shot, and the selected shot large', () => {
    expect(hrOption(hr, v, { series: 1, shot: null }, 'Europe/Belgrade').series[0].markLine.data).toHaveLength(0);
    const o = hrOption(hr, v, { series: 2, shot: 3 }, 'Europe/Belgrade');
    expect(o.series[0].markLine.data).toHaveLength(1);
    const shots = o.series.find((s: { name: string }) => s.name === 'Pogoci');
    const big = shots.data.find((d: { n: number }) => d.n === 3);
    expect(big.symbolSize).toBeGreaterThan(shots.data.find((d: { n: number }) => d.n === 1).symbolSize);
  });
});

describe('hrOption outside the match', () => {
  const v = buildReportView(raw, 'air_rifle');
  const hr = [{ tMs: 100, bpm: 70 }, { tMs: 2900, bpm: 82 }, { tMs: 9000, bpm: 75 }];
  it('greys the parts before and after the match when a match span is given', () => {
    const o = hrOption(hr, v, { series: null, shot: null }, 'Europe/Belgrade', { fromMs: 1000, toMs: 5000 });
    expect(o.series[0].markArea.data).toEqual([[{ xAxis: 100 }, { xAxis: 1000 }], [{ xAxis: 5000 }, { xAxis: 9000 }]]);
  });
  it('draws no grey area without a match span', () => {
    expect(hrOption(hr, v, { series: null, shot: null }, 'Europe/Belgrade').series[0].markArea).toBeUndefined();
  });
});

describe('rolling', () => {
  it('averages the trailing window', () => {
    const s = [0, 1000, 2000, 20000].map((tMs, i) => ({ tMs, bpm: [90, 100, 110, 80][i] }));
    expect(rolling(s, 15000)).toEqual([[0, 90], [1000, 95], [2000, 100], [20000, 80]]);
  });
});

describe('buildReportView: group and mean point from SIUS coordinates', () => {
  const shot = (idx: number, x: number | null, y: number | null) => ({ idx, value: 10, inner: false, t_ms: null, x, y });
  const raw = (shots: ReturnType<typeof shot>[], extra: object = {}) =>
    [{ id: 'a', idx: 1, position: null, total: 30, total_decimal: 30.6, mpi_x: null, mpi_y: null, group_mm: null, shots, ...extra }];

  it('carries shot coordinates', () => {
    const v = buildReportView(raw([shot(1, 1.5, -2), shot(2, null, null)]), 'air_rifle');
    expect(v.series[0].shots.map((s) => [s.x, s.y])).toEqual([[1.5, -2], [null, null]]);
  });

  it('computes the mean point and the group (widest centre-to-centre spread) when SIUS gave none', () => {
    const v = buildReportView(raw([shot(1, 0, 0), shot(2, 4, 0), shot(3, 2, 3)]), 'air_rifle');
    expect(v.series[0].mpi).toEqual({ x: 2, y: 1 });
    expect(v.series[0].groupMm).toBeCloseTo(4, 6);
  });

  it('keeps the figures SIUS reported', () => {
    const v = buildReportView(raw([shot(1, 0, 0), shot(2, 4, 0)], { mpi_x: 0.5, mpi_y: -0.5, group_mm: 9 }), 'air_rifle');
    expect(v.series[0].mpi).toEqual({ x: 0.5, y: -0.5 });
    expect(v.series[0].groupMm).toBe(9);
  });

  it('needs at least two placed shots', () => {
    const v = buildReportView(raw([shot(1, 1, 1), shot(2, null, null)]), 'air_rifle');
    expect(v.series[0].mpi).toBeNull();
    expect(v.series[0].groupMm).toBeNull();
  });
});
