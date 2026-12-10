import { Suspense } from 'react';
import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import { DeleteTrainingButton } from '@/components/DeleteTrainingButton';
import { FinalEntry } from '@/components/FinalEntry';
import { CloseReport } from '@/components/report/CloseReport';
import { FinalsList, type FinalRow } from '@/components/FinalsList';
import { ReplaySettingsSection } from '@/components/report/replaySettings';
import { AlignFlag, type AlignFacts } from '@/components/report/AlignFlag';
import { CalendarIcon, ClockIcon, PinIcon, TrophyIcon } from '@/components/ui/icons';
import { LanePlate } from '@/components/LanePlate';
import { ReportWorkspace } from '@/components/report/ReportWorkspace';
import { MoreMenu } from '@/components/report/MoreMenu';
import { getAuthUser, getSessionProfile } from '@/lib/auth/session';
import { DISCIPLINES } from '@/lib/domain/disciplines';
import type { DisciplineId } from '@/lib/domain/types';
import { isFinalDiscipline } from '@/lib/finals/format';
import { sr } from '@/lib/i18n/sr';
import { hrWindows } from '@/lib/report/derive';
import { pipTopFor } from '@/lib/report/target';
import { buildReportView, type RawSeries, type RawSighter } from '@/lib/report/viewModel';
import { createClient } from '@/lib/supabase/server';
import { storedMismatch, type StoredSelection } from '@/lib/alignment/align';
import { Workspace } from '@/components/Workspace';

interface TrainingRow {
  id: string; shooter_id: string; name: string; discipline: DisciplineId; trained_on: string; place: string; notes: string;
  started_at: string | null; ended_at: string | null;
  kind: 'trening' | 'kontrolni' | 'takmicenje';
  stage: 'slobodno' | 'eliminacije' | 'kvalifikacije' | 'finale';
  tz: string;
  events: { id: string; name: string } | null;
  matches: { id: string; label: string; align_state: 'proposed' | 'confirmed'; selection: StoredSelection | null; series: RawSeries[] }[];
  hr_samples_ref: { offset_ms: number; zone: string | null } | { offset_ms: number; zone: string | null }[] | null;
  source_files: { kind: string; storage_path: string }[];
  finals: FinalRow[];
}

export default function ReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ izmena?: string; greska?: string }>;
}) {
  return (
    <Suspense fallback={null}>
      <Body params={params} searchParams={searchParams} />
    </Suspense>
  );
}

const SOURCE_LABEL: Record<string, string> = { sius_csv: 'SIUS CSV', sius_pdf: 'SIUS PDF', sius_prnx: 'SIUS PRNX', sius_html: 'SIUS HTML', sius_cloud: 'SIUS Cloud', scatt: 'SCATT', tcx: 'Puls (TCX)' };

async function Body({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ izmena?: string; greska?: string }> }) {
  const [{ id }, { izmena, greska }] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  // Independent reads go out together: each is a round trip to the database.
  const [profile, user, { data }] = await Promise.all([
    getSessionProfile(),
    getAuthUser(),
    supabase
      .from('trainings')
      .select(
        'id,shooter_id,name,discipline,trained_on,place,notes,started_at,ended_at,kind,stage,tz,events(id,name),' +
          'matches(id,label,align_state,selection,series(id,idx,position,total,total_decimal,mpi_x,mpi_y,group_mm,shots(id,idx,value,inner,direction,x,y,t_ms,scatt_shot_id))),' +
          'hr_samples_ref(offset_ms,zone),source_files(kind,storage_path),' +
          'finals(id,placement,eliminated_after_shot,created_at,final_shots(idx,stage_idx,value))',
      )
      .eq('id', id)
      .is('deleted_at', null)
      .maybeSingle(),
  ]);
  const replayPrefs = (user?.user_metadata as { replay_prefs?: unknown } | undefined)?.replay_prefs;
  const tr = data as unknown as TrainingRow | null;
  if (!tr) notFound();

  const t = sr.report;
  const cfg = DISCIPLINES[tr.discipline];
  // Clock times read in the venue's zone; the zone is named when it is not the viewer's own.
  const tz = tr.tz;
  const viewerTz = profile?.tz ?? tz;
  const nt = sr.newTraining;
  // A training holds one match in practice; a second match would follow the first in the same board.
  const match = tr.matches[0] ?? null;
  const mismatch = match ? storedMismatch(match.selection, match.series.reduce((n, se) => n + se.shots.length, 0)) : null;
  const shotIds = tr.matches.flatMap((m) => m.series.flatMap((se) => se.shots.flatMap((sh) => (sh.id ? [sh.id] : []))));
  const matchIds = tr.matches.map((m) => m.id);
  const [{ data: me }, { data: commentRows, error: commentError }, { data: decimalRows }, { data: sighterRows }] = await Promise.all([
    // The pip rule is the viewer's own display setting.
    profile ? supabase.from('profiles').select('pip_top').eq('id', profile.id).maybeSingle() : Promise.resolve({ data: null }),
    // Shot comments are read apart from the report, so the report still opens where the comment column does not exist yet.
    shotIds.length
      ? supabase.from('shots').select('id, comment').in('id', shotIds)
      : Promise.resolve({ data: [] as { id: string; comment: string | null }[], error: null }),
    // Decimals and sighters (SIUS Cloud) are read apart too, so the report opens before migration 0030 has run.
    shotIds.length
      ? supabase.from('shots').select('id, value_decimal').in('id', shotIds)
      : Promise.resolve({ data: [] as { id: string; value_decimal: number | string | null }[] }),
    matchIds.length
      ? supabase.from('sighter_shots').select('before_series, position, idx, value, value_decimal, inner, t_ms').in('match_id', matchIds).order('idx')
      : Promise.resolve({ data: [] as RawSighter[] }),
  ]);
  const commentsEnabled = !commentError;
  const commentOf = new Map((commentRows ?? []).map((r) => [r.id as string, (r.comment as string | null) ?? '']));
  const decimalOf = new Map((decimalRows ?? []).map((r) => [r.id as string, r.value_decimal as number | string | null]));
  const series = tr.matches.flatMap((m) => m.series).map((se) => ({
    ...se,
    shots: se.shots.map((sh) => ({ ...sh, comment: sh.id ? commentOf.get(sh.id) ?? '' : '', value_decimal: sh.id ? decimalOf.get(sh.id) ?? null : null })),
  }));
  const view = buildReportView(series, tr.discipline, pipTopFor(me?.pip_top as Record<string, unknown> | null, tr.discipline), (sighterRows ?? []) as RawSighter[]);
  const hrRef = Array.isArray(tr.hr_samples_ref) ? tr.hr_samples_ref[0] : tr.hr_samples_ref;
  const tcx = tr.source_files.find((f) => f.kind === 'tcx')?.storage_path ?? null;
  const scattPaths = tr.source_files.filter((f) => f.kind === 'scatt').map((f) => f.storage_path);
  const allShots = view.series.flatMap((s) => s.shots);
  // Match window: the shots with a minute either side, else the entered training time (null: the whole file).
  const win = hrWindows(allShots.map((s) => s.tMs), { startedAt: tr.started_at, endedAt: tr.ended_at }, null).match;
  const canEdit = profile !== null;
  const date = new Intl.DateTimeFormat('sr-Latn-RS', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${tr.trained_on}T00:00:00Z`));
  const hm = (iso: string | null) =>
    iso ? new Intl.DateTimeFormat('sr-Latn-RS', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: tz }).format(new Date(iso)) : null;
  const clock = tr.started_at || tr.ended_at ? `${hm(tr.started_at) ?? '—'}–${hm(tr.ended_at) ?? '—'}` : null;
  // The part says enough when there is one (a qualification is a competition's); otherwise the kind of session.
  const sessionLabel = tr.stage !== 'slobodno' ? nt.stages[tr.stage] : tr.kind !== 'trening' ? nt.kinds[tr.kind] : '';

  // The name the app gives when none is typed (day, month, discipline) only repeats the facts below it, so the
  // header shows the facts alone; a name the shooter chose heads the page.
  const [, autoMm, autoDd] = [...tr.trained_on.split('-')];
  const hasOwnName = tr.name.trim() !== `${autoDd}.${autoMm}. ${cfg.nameSr}`;

  // Editing opens the full form at once: words, type, event, time, files and alignment.
  if (canEdit && izmena) redirect(`/trening/${tr.id}/podaci`);

  const shotsAll = match ? match.series.flatMap((se) => se.shots) : [];
  const alignFacts: AlignFacts = {
    siusShots: shotsAll.length,
    pairedShots: shotsAll.filter((sh) => sh.scatt_shot_id != null).length,
    selection: match?.selection ? t.alignFlag.selection(match.selection.kind, match.selection.n) : null,
    mismatch,
    hr: hrRef ? { offsetS: Math.round(Number(hrRef.offset_ms ?? 0) / 1000), zone: hrRef.zone ?? null } : null,
  };

  const showDiscipline = !hasOwnName || !tr.name.includes(cfg.nameSr);
  const menu = (
    <MoreMenu>
      {(showDiscipline || sessionLabel || tr.events) && (
        <ul className="more__facts">
          {showDiscipline && <li>{cfg.nameSr}</li>}
          {(sessionLabel || tr.events) && (
            <li>
              <TrophyIcon />
              {sessionLabel && <span>{sessionLabel}</span>}
              {tr.events && <Link href={`/dogadjaj/${tr.events.id}`}>{tr.events.name}</Link>}
            </li>
          )}
        </ul>
      )}
      <section aria-labelledby="info-title" className="more__section">
        <h3 id="info-title" className="more__title">{t.info}</h3>
        <ul className="more__files">
          {tr.source_files.map((f) => <li key={f.storage_path}>{SOURCE_LABEL[f.kind] ?? f.kind}</li>)}
          {tr.source_files.length === 0 && <li className="panel__empty">—</li>}
        </ul>
        {match && <p>{t.alignInfo(match.align_state)}</p>}
      </section>
      <section aria-labelledby="notes-title" className="more__section">
        <h3 id="notes-title" className="more__title">{t.notes}</h3>
        {tr.notes ? <p>{tr.notes}</p> : <p className="panel__empty">{t.noNotes}</p>}
      </section>
      {scattPaths.length > 0 && <ReplaySettingsSection />}
      {canEdit && (
        <div className="more__actions">
          <Link className="button button--quiet" href={`/trening/${tr.id}/podaci`}>{t.edit}</Link>
          <DeleteTrainingButton id={tr.id} />
        </div>
      )}
    </MoreMenu>
  );

  const strip = (
    <>
      {/* The name, then one line of facts in groups: when, where, and the competition it belongs to. Whatever the
          name already says (the discipline, the event) is not repeated. */}
      <div className="ws__head ws__head--session">
        {hasOwnName ? (
          <h1 className="ws__title ws__title--session">{tr.name}</h1>
        ) : (
          <h1 className="sr-only">{tr.name}</h1>
        )}
        <ul className="ws__facts">
          <li><CalendarIcon /><span className="num">{date}</span></li>
          {clock && (
            <li>
              <ClockIcon />
              <span className="num">{clock}</span>
              {tz !== viewerTz && <span className="ws__facts-muted">{tz.split('/').pop()?.replace(/_/g, ' ')}</span>}
            </li>
          )}
          {tr.place && <li className="ws__facts-place"><PinIcon /><span>{tr.place}</span></li>}
          {/* On a phone the header keeps to one line of facts; these two are in the ⋯ menu there. */}
          {showDiscipline && <li className="ws__facts-extra">{cfg.nameSr}</li>}
          {(sessionLabel || tr.events) && (
            <li className="ws__facts-extra">
              <TrophyIcon />
              {sessionLabel && <span>{sessionLabel}</span>}
              {tr.events && (
                <Link href={`/dogadjaj/${tr.events.id}`}>{hasOwnName && tr.name.includes(tr.events.name) ? t.eventLink : tr.events.name}</Link>
              )}
            </li>
          )}
        </ul>
      </div>
      {greska === 'puls' && <p role="alert">{t.hrInvalid}</p>}
      {match?.align_state === 'proposed' && (
        <div className="align-state">
          <AlignFlag matchId={match.id} trainingId={tr.id} canEdit={canEdit} facts={alignFacts} />
        </div>
      )}
      <div className="ws__strip-end ws__strip-end--row">
        {/* The report workspace puts its expand / collapse all button here on a phone (see ReportWorkspace). */}
        <div id="series-toggle-slot" className="ws__slot" />
        {view.series.length > 0 && (
          <div className="ws__score">
            <LanePlate label={t.total} value={view.total.toFixed(cfg.decimal ? 1 : 0)} variant="score" />
          </div>
        )}
        {menu}
        <CloseReport />
      </div>
    </>
  );


  // A finale session is the final and nothing else: its stages, totals and elimination, and the entry beside them.
  if (tr.stage === 'finale') {
    const f = sr.finals;
    const fd = isFinalDiscipline(tr.discipline) ? tr.discipline : null;
    return (
      <Workspace
        label={t.panels}
        rows={1}
        strip={strip}
        panels={[
          {
            id: 'finals',
            title: f.title,
            range: tr.finals.length ? String(tr.finals.length) : undefined,
            col: canEdit && fd ? '1 / 8' : '1 / 13',
            row: '1 / 2',
            children: fd ? (
              <FinalsList trainingId={tr.id} discipline={fd} finals={tr.finals} canEdit={canEdit} />
            ) : (
              <p className="panel__empty">{sr.newTraining.finaleNoDiscipline}</p>
            ),
          },
          ...(canEdit && fd
            ? [{ id: 'final-entry', title: f.add, col: '8 / 13', row: '1 / 2', children: <FinalEntry trainingId={tr.id} discipline={fd} tz={tz} date={tr.trained_on} /> }]
            : []),
        ]}
      />
    );
  }

  return (
    <ReportWorkspace
      strip={strip}
      view={view}
      discipline={tr.discipline}
      tz={tz}
      hr={{ tcxPath: tcx, offsetMs: Number(hrRef?.offset_ms ?? 0), zone: hrRef?.zone ?? null, window: win }}
      scattPaths={scattPaths}
      trainingId={tr.id}
      trainingName={tr.name}
      canEdit={canEdit}
      replayPrefs={replayPrefs}
      commentsEnabled={commentsEnabled}
      info={{
        startedAt: tr.started_at,
        endedAt: tr.ended_at,
        notes: tr.notes,
        place: tr.place,
        label: [cfg.nameSr, sessionLabel, tr.events?.name].filter(Boolean).join(' · '),
      }}
    />
  );
}
