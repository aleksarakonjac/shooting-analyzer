import { DISCIPLINES } from '@/lib/domain/disciplines';
import type { DisciplineId, ParsedSiusResult } from '@/lib/domain/types';
import { alignMatch, selectMatchShots, type MatchSelection } from '@/lib/alignment/align';
import type { ScattData } from '@/lib/parsers/scatt';
import { hrWindow, type HrSample } from '@/lib/parsers/tcx';
import { hrStats, hrWindows } from '@/lib/report/derive';
import { createClient } from '@/lib/supabase/client';

export type SessionKind = 'trening' | 'kontrolni' | 'takmicenje';
export type SessionStage = 'slobodno' | 'eliminacije' | 'kvalifikacije' | 'finale';

export interface TrainingDraft {
  disciplineId: DisciplineId;
  kind?: SessionKind;
  stage?: SessionStage;
  /** Venue time zone; the database falls back to the owner's zone. */
  tz?: string | null;
  eventId?: string | null;
  /** Zone the heart-rate file's clock was read in, when the user reinterpreted it. */
  hrZone?: string | null;
  trainedOn: string; // YYYY-MM-DD
  /** UTC instants of the training's start and end clock time, when entered. */
  startedAt?: string | null;
  endedAt?: string | null;
  /** The training's owner. Defaults to the saving user; a coach names the shooter. */
  shooterId?: string;
  name?: string;
  place?: string;
  notes?: string;
  sius?: ParsedSiusResult;
  scatt?: ScattData;
  selection?: MatchSelection;
  ignoredScattIds: number[];
  hr?: HrSample[];
  hrOffsetMs: number;
  /** The user confirmed the alignment. Unconfirmed drafts are stored as "proposed". */
  confirmed: boolean;
}

export interface PayloadShot {
  idx: number;
  value: number;
  /** Decimal score next to a whole `value` (SIUS Cloud 3x20), null otherwise. */
  value_decimal: number | null;
  inner: boolean;
  direction: string | null;
  x: number | null;
  y: number | null;
  t_ms: number | null;
  scatt_shot_id: number | null;
}
export interface PayloadSeries {
  idx: number;
  position: string | null;
  total: number;
  total_decimal: number | null;
  mpi_x: number | null;
  mpi_y: number | null;
  group_mm: number | null;
  shots: PayloadShot[];
}
/** A sighter shot; never part of totals or stats. */
export interface PayloadSighter {
  idx: number;
  value: number;
  value_decimal: number | null;
  inner: boolean;
  x: number | null;
  y: number | null;
  t_ms: number | null;
}
export interface PayloadSighterGroup {
  /** idx of the match series the sighters were fired before. */
  before_series: number;
  position: string | null;
  shots: PayloadSighter[];
}
export interface SavePayload {
  training: {
    shooter_id: string;
    discipline: DisciplineId;
    trained_on: string;
    name: string;
    place: string;
    notes: string;
    started_at: string | null;
    ended_at: string | null;
    kind: SessionKind;
    stage: SessionStage;
    tz: string | null;
    event_id: string | null;
  };
  match: {
    label: string;
    align_state: 'proposed' | 'confirmed';
    selection: (MatchSelection & { ignoredScattIds: number[] }) | null;
    series: PayloadSeries[];
    sighters: PayloadSighterGroup[];
  } | null;
  loose_shots: { kind: 'warmup' | 'attempt'; t_ms: number; scatt_shot_id: number }[];
  hr_offset_ms: number | null;
  /** Average heart rate over the match shots (samples are not stored, so it is computed once here). */
  hr_avg_bpm: number | null;
  hr_zone: string | null;
}

export const defaultTrainingName = (trainedOn: string, disciplineId: DisciplineId) => {
  const [, mm, dd] = trainedOn.split('-');
  return `${dd}.${mm}. ${DISCIPLINES[disciplineId].nameSr}`;
};

/** Over the match shots; without shot times over the entered training time, else over the whole file. */
function hrAverage(draft: TrainingDraft, match: SavePayload['match']): number | null {
  if (!draft.hr || draft.hr.length === 0) return null;
  const times = match ? match.series.flatMap((s) => s.shots.map((x) => x.t_ms)) : [];
  const ms = draft.hr.map((x) => x.tMs + draft.hrOffsetMs);
  const file = { firstMs: Math.min(...ms), lastMs: Math.max(...ms) };
  const win = hrWindows(times, { startedAt: draft.startedAt ?? null, endedAt: draft.endedAt ?? null }, file, 0).match;
  if (!win) return null;
  return hrStats(hrWindow(draft.hr, win.fromMs, win.toMs, draft.hrOffsetMs))?.avg ?? null;
}

/** Pure: turns a draft into the rows the database function stores. */
export function buildSavePayload(draft: TrainingDraft, userId: string): SavePayload {
  const scattShots = draft.scatt ? [...draft.scatt.shots].sort((a, b) => a.tMs - b.tMs || a.id - b.id) : [];
  const selected = draft.scatt && draft.selection ? selectMatchShots(scattShots, draft.selection) : [];
  const cfg = DISCIPLINES[draft.disciplineId];

  let match: SavePayload['match'] = null;
  const used = new Set<number>();
  if (draft.sius) {
    const aligned = alignMatch(draft.sius, selected, draft.ignoredScattIds, draft.selection?.missingSius).shots;
    let k = 0;
    const series = draft.sius.series.map<PayloadSeries>((s) => {
      const shots = s.shots.map<PayloadShot>((shot, i) => {
        const a = aligned[k++];
        if (a.scatt) used.add(a.scatt.id);
        return {
          idx: i + 1,
          value: shot.value,
          value_decimal: shot.valueDecimal ?? null,
          inner: shot.inner ?? false,
          direction: shot.direction ?? null,
          x: shot.x ?? null,
          y: shot.y ?? null,
          t_ms: a.scatt?.tMs ?? shot.tMs ?? null,
          scatt_shot_id: a.scatt?.id ?? null,
        };
      });
      // Decimal disciplines: the parsed series total is the decimal one; the whole-ring total is derived.
      // A series entered as a total only has no shots: keep its typed whole-ring total.
      const wholeRings = shots.length ? shots.reduce((sum, x) => sum + Math.floor(x.value), 0) : s.total;
      return {
        idx: s.index,
        position: s.position ?? null,
        // A whole-ring discipline can still receive decimal values (a SIUS Cloud final or unknown exercise): the
        // stored total is then the whole-ring sum and the decimal one goes beside it (series.total is an integer).
        total: cfg.decimal || !Number.isInteger(s.total) ? wholeRings : s.total,
        total_decimal: cfg.decimal ? (s.totalDecimal ?? s.total) : (s.totalDecimal ?? (Number.isInteger(s.total) ? null : s.total)),
        mpi_x: s.mpi?.x ?? null,
        mpi_y: s.mpi?.y ?? null,
        group_mm: s.groupMm ?? null,
        shots,
      };
    });
    // SIUS series are never cut here (the selection picks SCATT shots), so before_series stays as parsed.
    let n = 0;
    const sighters = (draft.sius.sighters ?? []).map<PayloadSighterGroup>((g) => ({
      before_series: g.beforeSeries,
      position: g.position ?? null,
      shots: g.shots.map((shot) => ({
        idx: ++n,
        value: shot.value,
        value_decimal: shot.valueDecimal ?? null,
        inner: shot.inner ?? false,
        x: shot.x ?? null,
        y: shot.y ?? null,
        t_ms: shot.tMs ?? null,
      })),
    }));
    match = {
      label: '',
      align_state: draft.confirmed ? 'confirmed' : 'proposed',
      selection: draft.selection ? { ...draft.selection, ignoredScattIds: draft.ignoredScattIds } : null,
      series,
      sighters,
    };
  }

  // Every SCATT shot that is not part of the match is kept: probes as warm-up,
  // match-flagged leftovers (restarted or ignored) as failed attempts.
  const loose_shots = scattShots
    .filter((s) => !used.has(s.id))
    .map((s) => ({ kind: s.flaggedMatch ? ('attempt' as const) : ('warmup' as const), t_ms: s.tMs, scatt_shot_id: s.id }));

  return {
    training: {
      shooter_id: draft.shooterId ?? userId,
      discipline: draft.disciplineId,
      trained_on: draft.trainedOn,
      name: draft.name?.trim() || defaultTrainingName(draft.trainedOn, draft.disciplineId),
      place: draft.place ?? '',
      notes: draft.notes ?? '',
      started_at: draft.startedAt ?? null,
      ended_at: draft.endedAt ?? null,
      kind: draft.kind ?? 'trening',
      stage: draft.stage ?? 'slobodno',
      tz: draft.tz ?? null,
      event_id: draft.eventId ?? null,
    },
    match,
    loose_shots,
    hr_offset_ms: draft.hr && draft.hr.length > 0 ? draft.hrOffsetMs : null,
    hr_avg_bpm: hrAverage(draft, match),
    hr_zone: draft.hr && draft.hr.length > 0 ? (draft.hrZone ?? null) : null,
  };
}

interface RpcClient {
  rpc: (fn: string, args: object) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

/** Writes the whole training in one database transaction (the save_training function). */
export async function saveTraining(
  draft: TrainingDraft,
  userId: string,
  client: RpcClient = createClient(),
): Promise<{ trainingId: string }> {
  const { data, error } = await client.rpc('save_training', { payload: buildSavePayload(draft, userId) });
  if (error) throw new Error(error.message);
  return { trainingId: String(data) };
}

/** Rewrites an existing session with a new draft in one transaction (files or alignment changed); its id stays. */
export async function replaceTrainingData(
  trainingId: string,
  draft: TrainingDraft,
  userId: string,
  client: RpcClient = createClient(),
): Promise<{ trainingId: string }> {
  const { error } = await client.rpc('replace_training_data', { tid: trainingId, payload: buildSavePayload(draft, userId) });
  if (error) throw new Error(error.message);
  return { trainingId };
}
