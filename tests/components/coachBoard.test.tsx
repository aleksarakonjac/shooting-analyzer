// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { LatestByDay, ShooterBoard, ago } from '@/components/coach/CoachBoard';
import type { CoachRow } from '@/lib/stats/coachCards';

const row = (over: Partial<CoachRow> = {}): CoachRow => ({
  lastTrainedOn: '2026-10-21',
  discipline: 'air_rifle',
  trainingsThisMonth: 3,
  avgSeries: 103.4,
  delta: 1.2,
  last: { id: 't1', name: 'Trening', trainedOn: '2026-10-21', total: 621.5 },
  trend: [101, 102, 103.4],
  daysSince: 1,
  ...over,
});

describe('ShooterBoard', () => {
  it('shows each shooter with the newest session, figures and links', () => {
    render(
      <ShooterBoard
        shooters={[
          { id: 's1', name: 'Ana', row: row(), waiting: 2 },
          { id: 's2', name: 'Boris', row: row({ last: null, lastTrainedOn: null, discipline: null, trend: [], daysSince: null, avgSeries: null, delta: null, trainingsThisMonth: 0 }), waiting: 0 },
        ]}
      />,
    );
    const [ana, boris] = screen.getAllByTestId('shooter-card');
    expect(within(ana).getByRole('link', { name: 'Ana' })).toHaveAttribute('href', '/strelci/s1');
    expect(within(ana).getByText('621.5')).toBeInTheDocument();
    expect(within(ana).getByText(ago(1))).toBeInTheDocument();
    expect(within(ana).getByTestId('card-delta')).toHaveAttribute('data-sign', 'up');
    expect(within(ana).getByRole('img')).toBeInTheDocument();
    expect(ana.querySelector('a[href="/trening/t1"]')).not.toBeNull();
    expect(ana.querySelector('a[href="/sa-telefona"]')).not.toBeNull();
    expect(ana.querySelector('a[href="/strelci/s1/novi"]')).not.toBeNull();
    expect(boris.querySelector('a[href^="/trening/"]')).toBeNull();
    expect(boris.querySelector('a[href="/sa-telefona"]')).toBeNull();
  });

  it('marks a shooter who has not trained for a while', () => {
    render(<ShooterBoard shooters={[{ id: 's1', name: 'Ana', row: row({ daysSince: 14 }), waiting: 0 }]} />);
    expect(screen.getByText(ago(14))).toHaveAttribute('data-quiet', 'true');
  });
});

describe('LatestByDay', () => {
  it('groups sessions under their day', () => {
    render(
      <LatestByDay
        today="2026-10-22"
        sessions={[
          { id: 'a', name: 'Jutro', trainedOn: '2026-10-22', shooterName: 'Ana', total: 104.2, decimal: true },
          { id: 'b', name: 'Veče', trainedOn: '2026-10-22', shooterName: 'Boris', total: null, decimal: true },
          { id: 'c', name: 'Meč', trainedOn: '2026-10-18', shooterName: 'Ana', total: 98, decimal: false },
        ]}
      />,
    );
    const days = screen.getAllByRole('region');
    expect(days).toHaveLength(2);
    expect(within(days[0]).getAllByRole('link')).toHaveLength(2);
    expect(within(days[0]).getByText(ago(0))).toBeInTheDocument();
    expect(within(days[1]).getByText('98')).toBeInTheDocument();
  });
});
