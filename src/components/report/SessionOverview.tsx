'use client';
import { useMemo } from 'react';
import { sr } from '@/lib/i18n/sr';
import type { HrSample } from '@/lib/parsers/tcx';
import { hrAvgOverShots } from '@/lib/report/derive';
import type { Rhythm } from '@/lib/report/rhythm';
import { durationText, matchSummary, sessionSummary } from '@/lib/report/summary';
import type { ReportView } from '@/lib/report/viewModel';

const t = sr.report;

export interface SessionInfo {
  startedAt: string | null;
  endedAt: string | null;
  notes: string;
  place: string;
  /** Discipline, kind of session and event, as one line. */
  label: string;
}

/** The top of the analysis: the match in numbers, then the training as a whole. */
export function SessionOverview({ view, rhythm, samples, tz, info }: { view: ReportView; rhythm: Rhythm; samples?: HrSample[]; tz: string; info?: SessionInfo }) {
  const m = useMemo(() => matchSummary(view), [view]);
  const s = useMemo(() => sessionSummary(view, { startedAt: info?.startedAt ?? null, endedAt: info?.endedAt ?? null }), [view, info?.startedAt, info?.endedAt]);
  const hrAvg = useMemo(() => (samples?.length ? hrAvgOverShots(samples, view.series.flatMap((x) => x.shots.map((sh) => sh.tMs))) : null), [samples, view]);
  if (!view.series.length && !info) return null;
  const clock = (ms: number) => new Intl.DateTimeFormat('sr-Latn-RS', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(ms);
  const range = (a: number | null, b: number | null) => (a !== null && b !== null ? `${clock(a)}–${clock(b)}` : null);
  const dec = view.decimal ? 1 : 0;
  const matchRange = range(m.fromMs, m.toMs);
  const sessionRange = range(s.fromMs, s.toMs);
  const sessionLine = [sessionRange, s.durationMs !== null ? durationText(s.durationMs) : null, `${t.sumShotsN(s.shots)}${m.sighters ? ` (${t.sumSighters(m.sighters)})` : ''}`]
    .filter(Boolean)
    .join(' · ');
  return (
    <section className="analysis__sec overview" aria-labelledby="overview-title">
      <h3 id="overview-title" className="analysis__title">{t.summary}</h3>
      {view.series.length > 0 && (
        <>
          {/* The score as the board shows it, with when and how long beside it. */}
          <div className="overview__head">
            <span className="overview__label">{t.sumMatch}</span>
            <strong className="overview__total num">{m.total.toFixed(dec)}</strong>
            <span className="overview__meta num">
              {[t.sumShotsN(m.shots), matchRange, m.durationMs !== null ? durationText(m.durationMs) : null].filter(Boolean).join(' · ')}
            </span>
          </div>
          <dl className="facts overview__facts">
            {m.avgSeries !== null && <Fact label={t.sumAvgSeries} value={m.avgSeries.toFixed(1)} />}
            {m.best && <Fact label={t.sumBest} value={m.best.total.toFixed(dec)} unit={`S${m.best.idx}`} />}
            {m.worst && <Fact label={t.sumWorst} value={m.worst.total.toFixed(dec)} unit={`S${m.worst.idx}`} />}
            <Fact label={t.sumTens} value={String(m.tens)} unit={`/${m.shots}`} />
            {m.inner > 0 && <Fact label={t.sumInner} value={String(m.inner)} />}
            {m.groupMm !== null && <Fact label={t.sumGroup} value={m.groupMm.toFixed(1)} unit="mm" />}
            {m.perShotMs !== null && <Fact label={t.sumPerShot} title={t.sumPerShotTitle} value={durationText(m.perShotMs)} />}
            {rhythm.meanS !== null && <Fact label={t.sumRhythm} value={rhythm.meanS.toFixed(0)} unit="s" />}
            {hrAvg !== null && <Fact label={t.sumHr} value={String(Math.round(hrAvg))} unit="bpm" />}
          </dl>
        </>
      )}
      <p className="overview__session">
        <span className="overview__label">{t.sumSession}</span>
        <span className="num">{sessionLine}</span>
      </p>
      {(info?.label || info?.place) && <p className="overview__line">{[info.label, info.place].filter(Boolean).join(' · ')}</p>}
      {info?.notes && <p className="overview__notes">{info.notes}</p>}
    </section>
  );
}

function Fact({ label, value, unit, title }: { label: string; value: string; unit?: string; title?: string }) {
  return (
    <div className="fact" title={title}>
      <dt>{label}</dt>
      <dd className="num">
        {value}
        {unit && <small>{unit}</small>}
      </dd>
    </div>
  );
}
