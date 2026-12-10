// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { SessionOverview } from '@/components/report/SessionOverview';
import { buildReportView, type RawSeries } from '@/lib/report/viewModel';
import { shotRhythm } from '@/lib/report/rhythm';

const T0 = Date.parse('2026-12-10T09:00:00Z');
const raw = (idx: number, values: number[], startS: number): RawSeries => ({
  id: `s${idx}`, idx, position: null, total: null, total_decimal: values.reduce((a, b) => a + b, 0),
  mpi_x: null, mpi_y: null, group_mm: null,
  shots: values.map((v, i) => ({ idx: i + 1, value: v, inner: false, t_ms: T0 + (startS + i * 50) * 1000 })),
});

describe('SessionOverview', () => {
  it('shows the match and the training', () => {
    const view = buildReportView([raw(1, [10.1, 9.8], 0), raw(2, [10.4, 10.2], 600)], 'air_rifle');
    render(
      <SessionOverview
        view={view}
        rhythm={shotRhythm(view)}
        tz="Europe/Belgrade"
        info={{ startedAt: '2026-12-10T08:30:00Z', endedAt: '2026-12-10T10:00:00Z', notes: 'Vetar sa leva', place: 'Beograd', label: 'Vazdušna puška' }}
      />,
    );
    expect(screen.getByText('40.5')).toBeInTheDocument();
    expect(screen.getByText('Najbolja').nextSibling).toHaveTextContent('20.6S2');
    expect(screen.getByText(/10:00–10:10/)).toBeInTheDocument();
    expect(screen.getByText(/09:30–11:00/)).toBeInTheDocument();
    expect(screen.getByText(/1h 30m/)).toBeInTheDocument();
    expect(screen.getByText('Vetar sa leva')).toBeInTheDocument();
    expect(within(screen.getByRole('region')).getByText('Vazdušna puška · Beograd')).toBeInTheDocument();
  });
});
