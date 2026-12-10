import { Suspense } from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { connection } from 'next/server';
import { Workspace } from '@/components/Workspace';
import { getSessionProfile } from '@/lib/auth/session';
import { linkedShooters } from '@/lib/auth/linkedShooters';
import { sr } from '@/lib/i18n/sr';
import { periodRange } from '@/lib/stats/periodStats';
import { coachRow } from '@/lib/stats/coachCards';
import { DISCIPLINES } from '@/lib/domain/disciplines';
import { sessionPoints, type TrainingSummary } from '@/lib/stats/periodStats';
import { waitingInbox } from '@/lib/inbox/waiting';
import { LatestByDay, ShooterBoard, type BoardShooter, type LatestSession } from '@/components/coach/CoachBoard';
import { SUMMARY_SELECT, toSummary, type SummaryRow } from '@/lib/stats/summaryQuery';
import { createClient } from '@/lib/supabase/server';
import { HOME } from '@/lib/routes';

export default function ShootersPage() {
  return (
    <Suspense fallback={null}>
      <Body />
    </Suspense>
  );
}

async function Body() {
  await connection();
  const profile = await getSessionProfile();
  if (!profile || profile.role !== 'coach') redirect(HOME);
  const t = sr.coach;
  const shooters = await linkedShooters();
  const strip = (
    <>
      <div className="ws__head">
        <h1 className="ws__title">{t.title}</h1>
        <p className="ws__meta">{t.count(shooters.length)}</p>
      </div>
      <div className="ws__strip-end">
        <Link className="button button--quiet" href="/profil/veze">{t.emptyLink}</Link>
      </div>
    </>
  );
  if (shooters.length === 0) {
    return (
      <Workspace
        label={t.title}
        strip={strip}
        rows={1}
        panels={[{ id: 'none', title: t.title, col: '1 / 13', row: '1 / 2', children: <p className="panel__empty dash__empty">{t.empty}</p> }]}
      />
    );
  }

  const ids = shooters.map((s) => s.id);
  const now = new Date();
  // Cards compare this month with last month: read from the start of last month.
  const { from } = periodRange('month', now, profile.tz);
  const lastMonth = new Date(Date.parse(`${from}T12:00:00Z`) - 86_400_000);
  const since = periodRange('month', lastMonth, profile.tz).from;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: profile.tz }).format(now);

  const supabase = await createClient();
  const [recent, newest, waiting] = await Promise.all([
    supabase
      .from('trainings')
      .select(SUMMARY_SELECT)
      .in('shooter_id', ids)
      .is('deleted_at', null)
      .gte('trained_on', since)
      .order('trained_on', { ascending: false }),
    // The newest sessions across shooters: the feed, each shooter's newest session and the trend before this month.
    supabase
      .from('trainings')
      .select(SUMMARY_SELECT)
      .in('shooter_id', ids)
      .is('deleted_at', null)
      .order('trained_on', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(200),
    waitingInbox(ids),
  ]);
  const byId = new Map<string, { shooterId: string; s: TrainingSummary }>();
  for (const r of [...((recent.data ?? []) as unknown as SummaryRow[]), ...((newest.data ?? []) as unknown as SummaryRow[])]) {
    if (!byId.has(r.id)) byId.set(r.id, { shooterId: r.shooter_id, s: toSummary(r) });
  }
  const all = [...byId.values()];
  const nameOf = new Map(shooters.map((s) => [s.id, s.name]));

  const board: BoardShooter[] = shooters.map((sh) => ({
    id: sh.id,
    name: sh.name,
    row: coachRow(all.filter((r) => r.shooterId === sh.id).map((r) => r.s), now, profile.tz),
    waiting: waiting.filter((w) => w.shooterId === sh.id).length,
  }));
  // Who trained last comes first; shooters without a session at the end, by name.
  board.sort((a, b) => (b.row.lastTrainedOn ?? '').localeCompare(a.row.lastTrainedOn ?? '') || a.name.localeCompare(b.name, 'sr'));

  const feed: LatestSession[] = ((newest.data ?? []) as unknown as SummaryRow[]).slice(0, 20).map((r) => {
    const s = toSummary(r);
    const point = sessionPoints([s], s.discipline)[0];
    return { id: s.id, name: s.name, trainedOn: s.trainedOn, shooterName: nameOf.get(r.shooter_id) ?? '', total: point?.total ?? null, decimal: DISCIPLINES[s.discipline].decimal };
  });

  return (
    <Workspace
      label={t.title}
      strip={strip}
      rows={6}
      panels={[
        { id: 'shooters', title: t.shootersPanel, range: t.count(shooters.length), col: '1 / 9', row: '1 / 7', flush: true, children: <ShooterBoard shooters={board} /> },
        { id: 'latest', title: t.latestTitle, col: '9 / 13', row: '1 / 7', flush: true, children: <LatestByDay sessions={feed} today={today} /> },
      ]}
    />
  );
}
