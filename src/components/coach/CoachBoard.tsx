import Link from 'next/link';
import { DISCIPLINES } from '@/lib/domain/disciplines';
import { sr } from '@/lib/i18n/sr';
import type { CoachRow } from '@/lib/stats/coachCards';

const t = sr.coach;

export interface BoardShooter {
  id: string;
  name: string;
  row: CoachRow;
  /** Files waiting in this shooter's inbox (sent from the phone or the range). */
  waiting: number;
}

export interface LatestSession {
  id: string;
  name: string;
  trainedOn: string;
  shooterName: string;
  total: number | null;
  decimal: boolean;
}

/** After this many days without a session the line says so in words. */
export const QUIET_DAYS = 10;

const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}`;
const dayMonth = (date: string) => `${Number(date.slice(8, 10))}. ${Number(date.slice(5, 7))}.`;

/** "danas", "juče", "pre 5 dana". */
export function ago(days: number): string {
  if (days === 0) return t.today;
  if (days === 1) return t.yesterday;
  return t.daysAgo(days);
}

/** A small line of the latest sessions' average series; the newest point is marked. No axes: the trend only. */
export function Trend({ values }: { values: number[] }) {
  if (values.length < 2) return <span className="cboard__trend cboard__trend--none" aria-hidden="true" />;
  const W = 96;
  const H = 28;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo || 1;
  const pts = values.map((v, i) => [2 + (i * (W - 4)) / (values.length - 1), H - 3 - ((v - lo) / span) * (H - 6)] as const);
  const [lx, ly] = pts[pts.length - 1];
  return (
    <svg className="cboard__trend" viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={t.trendLabel(values.length)}>
      <polyline points={pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={lx} cy={ly} r="2.5" fill="currentColor" />
    </svg>
  );
}

/**
 * The coach's board: one row per shooter (who, the newest session, this month, the trend) and the newest sessions
 * across shooters by day. A row opens the shooter; its newest session and "new session" are links of their own.
 */
export function ShooterBoard({ shooters }: { shooters: BoardShooter[] }) {
  return (
    <ol className="cboard" aria-label={t.shootersPanel}>
      <li className="cboard__head" aria-hidden="true">
        <span>{t.colShooter}</span>
        <span>{t.lastTraining}</span>
        <span className="cboard__num">{t.colLastScore}</span>
        <span className="cboard__num">{t.thisMonth}</span>
        <span className="cboard__num">{t.avgSeries}</span>
        <span>{t.colTrend}</span>
        <span />
      </li>
      {shooters.map(({ id, name, row, waiting }) => {
        const decimal = row.discipline ? DISCIPLINES[row.discipline].decimal : true;
        const quiet = row.daysSince !== null && row.daysSince >= QUIET_DAYS;
        return (
          <li key={id} className="cboard__row" data-testid="shooter-card">
            <div className="cboard__who">
              <Link className="cboard__name" href={`/strelci/${id}`}>{name}</Link>
              <span className="cboard__sub">
                {row.discipline ? DISCIPLINES[row.discipline].nameSr : t.noTrainings}
                {waiting > 0 && (
                  <Link className="cboard__waiting" href="/sa-telefona">{t.waiting(waiting)}</Link>
                )}
              </span>
            </div>
            <div className="cboard__last" data-label={t.lastTraining}>
              {row.last ? (
                <Link href={`/trening/${row.last.id}`} title={row.last.name}>
                  <span className="num">{dayMonth(row.last.trainedOn)}</span>
                  <span className="cboard__ago" data-quiet={quiet || undefined}>{ago(row.daysSince ?? 0)}</span>
                </Link>
              ) : (
                <span className="cboard__none">{t.noValue}</span>
              )}
            </div>
            <div className="cboard__num cboard__fig" data-label={t.colLastScore}>
              <strong className="num">{row.last?.total == null ? t.noValue : row.last.total.toFixed(decimal ? 1 : 0)}</strong>
            </div>
            <div className="cboard__num cboard__fig" data-label={t.thisMonth}>
              <strong className="num">{row.trainingsThisMonth}</strong>
              <small>{t.trainingsCount}</small>
            </div>
            <div className="cboard__num cboard__fig" data-label={t.avgSeries}>
              <strong className="num">{row.avgSeries === null ? t.noValue : row.avgSeries.toFixed(1)}</strong>
              {row.delta !== null && (
                <small className="num coach__delta" data-testid="card-delta" data-sign={row.delta > 0 ? 'up' : row.delta < 0 ? 'down' : 'flat'} title={t.deltaLabel}>
                  {signed(row.delta)}
                </small>
              )}
            </div>
            <div className="cboard__spark">
              <Trend values={row.trend} />
            </div>
            <div className="cboard__act">
              <Link className="button button--quiet cboard__new" href={`/strelci/${id}/novi`} aria-label={`${t.addFor}: ${name}`} title={t.addFor}>
                <span aria-hidden="true">+</span>
                <span className="cboard__new-label">{t.newShort}</span>
              </Link>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** The newest sessions across shooters, under a heading per day. */
export function LatestByDay({ sessions, today }: { sessions: LatestSession[]; today: string }) {
  if (sessions.length === 0) return <p className="panel__empty">{t.latestEmpty}</p>;
  const days: { date: string; items: LatestSession[] }[] = [];
  for (const s of sessions) {
    const last = days[days.length - 1];
    if (last && last.date === s.trainedOn) last.items.push(s);
    else days.push({ date: s.trainedOn, items: [s] });
  }
  const diff = (d: string) => Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${d}T00:00:00Z`)) / 86_400_000);
  return (
    <div className="cfeed">
      {days.map((d) => (
        <section key={d.date} className="cfeed__day" aria-label={dayMonth(d.date)}>
          <h3 className="cfeed__date">
            <span className="num">{dayMonth(d.date)}</span>
            {diff(d.date) <= 1 && <span className="cfeed__rel">{ago(diff(d.date))}</span>}
          </h3>
          <ul className="cfeed__list">
            {d.items.map((s) => (
              <li key={s.id}>
                <Link href={`/trening/${s.id}`}>
                  <span className="cfeed__main">
                    <strong className="cfeed__who">{s.shooterName}</strong>
                    <span className="cfeed__name">{s.name}</span>
                  </span>
                  <span className="cfeed__score num">{s.total === null ? t.noValue : s.total.toFixed(s.decimal ? 1 : 0)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
