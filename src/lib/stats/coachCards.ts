import type { DisciplineId } from '@/lib/domain/types';
import { periodRange, periodStats, sessionPoints, type TrainingSummary } from './periodStats';

export interface ShooterCard {
  /** Date of the newest training, YYYY-MM-DD. */
  lastTrainedOn: string | null;
  /** Discipline of that newest training; the card compares only this discipline. */
  discipline: DisciplineId | null;
  trainingsThisMonth: number;
  avgSeries: number | null;
  /** This month's average series minus last month's, null when either side is missing. */
  delta: number | null;
}

/** Summary of one shooter for the coach's card: latest date and the monthly trend. */
export function shooterCard(trainings: TrainingSummary[], now: Date, tz: string): ShooterCard {
  const newest = trainings.reduce<TrainingSummary | null>(
    (best, t) => (best === null || t.trainedOn > best.trainedOn ? t : best),
    null,
  );
  if (!newest) return { lastTrainedOn: null, discipline: null, trainingsThisMonth: 0, avgSeries: null, delta: null };

  // Series scores of different disciplines are not comparable.
  const same = trainings.filter((t) => t.discipline === newest.discipline);
  const { from } = periodRange('month', now, tz);
  const lastMonth = new Date(Date.parse(`${from}T12:00:00Z`) - 86_400_000);
  const current = periodStats(same, 'month', now, tz);
  const previous = periodStats(same, 'month', lastMonth, tz);
  const delta =
    current.avgSeries === null || previous.avgSeries === null
      ? null
      : Math.round((current.avgSeries - previous.avgSeries) * 10) / 10;
  return {
    lastTrainedOn: newest.trainedOn,
    discipline: newest.discipline,
    trainingsThisMonth: current.trainings,
    avgSeries: current.avgSeries,
    delta,
  };
}

export interface CoachRow extends ShooterCard {
  /** The newest session, to open it straight from the board. */
  last: { id: string; name: string; trainedOn: string; total: number | null } | null;
  /** Average series of the latest sessions of the same discipline, oldest first (at most `TREND_N`). */
  trend: number[];
  /** Whole days since the newest session (0 = today), null without one. */
  daysSince: number | null;
}

export const TREND_N = 10;

const dayMs = (date: string) => Date.parse(`${date}T00:00:00Z`);

/**
 * One shooter's row on the coach's board: the card figures (this month in the newest discipline), the newest session
 * with its total, and the trend of the latest sessions in that discipline. `trainings` may reach further back than
 * the month: the trend and the newest session read all of them, the month figures only their period.
 */
export function coachRow(trainings: TrainingSummary[], now: Date, tz: string): CoachRow {
  const card = shooterCard(trainings, now, tz);
  if (!card.discipline || !card.lastTrainedOn) return { ...card, last: null, trend: [], daysSince: null };
  const points = sessionPoints(trainings, card.discipline);
  const newest = points[points.length - 1];
  if (!newest) return { ...card, last: null, trend: [], daysSince: null };
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(now);
  return {
    ...card,
    last: { id: newest.id, name: newest.name, trainedOn: newest.trainedOn, total: newest.total },
    trend: points.slice(-TREND_N).flatMap((p) => (p.avgSeries === null ? [] : [p.avgSeries])),
    daysSince: Math.max(0, Math.round((dayMs(today) - dayMs(card.lastTrainedOn)) / 86_400_000)),
  };
}
