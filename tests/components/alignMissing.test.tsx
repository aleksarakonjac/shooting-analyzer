// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const download = vi.fn();
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ storage: { from: () => ({ download }) } }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('@/lib/inbox/actions', () => ({ discardInboxFiles: async () => {} }));
const saveTraining = vi.fn();
vi.mock('@/lib/import/saveTraining', async (orig) => ({ ...(await orig<object>()), saveTraining: (...a: unknown[]) => saveTraining(...a) }));
vi.mock('@/lib/import/duplicates', async (orig) => ({ ...(await orig<object>()), findImported: async () => [] }));
vi.mock('@/lib/import/uploadSource', async (orig) => ({ ...(await orig<object>()), uploadSource: async () => ({ id: 'x', duplicate: false }) }));
const parseSiusFile = vi.fn();
const parseScattFile = vi.fn();
vi.mock('@/lib/import/readFiles', async (orig) => ({
  ...(await orig<typeof import('@/lib/import/readFiles')>()),
  parseSiusFile: (...a: unknown[]) => parseSiusFile(...a),
  parseScattFile: (...a: unknown[]) => parseScattFile(...a),
}));

const { NewTrainingForm } = await import('../../src/components/NewTrainingForm');

// Four SIUS shots; SCATT has two probes and three match shots (it missed SIUS shot 2).
const sius = {
  discipline: 'Air Rifle 60', disciplineId: 'air_rifle', total: 41.6,
  series: [{ index: 1, total: 41.6, shots: [{ value: 10.5 }, { value: 10.4 }, { value: 10.3 }, { value: 10.4 }] }],
};
const scatt = {
  sessionStartMs: 1, distanceM: 10, caliberMm: 4.5,
  shots: [
    { id: 1, tMs: 1000, flaggedMatch: false },
    { id: 2, tMs: 2000, flaggedMatch: false },
    { id: 3, tMs: 3000, flaggedMatch: true },
    { id: 4, tMs: 4000, flaggedMatch: true },
    { id: 5, tMs: 5000, flaggedMatch: true },
  ],
};
const items = [
  { id: 'a', kind: 'sius_prnx', path: 'p/a', name: 'r.prnx', createdAt: '2026-11-24T10:00:00Z' },
  { id: 'b', kind: 'scatt', path: 'p/b', name: 't.scatt-expert', createdAt: '2026-11-24T10:00:00Z' },
];

beforeEach(() => {
  Element.prototype.scrollIntoView ??= () => {};
  download.mockResolvedValue({ data: new Blob(['x']), error: null });
  parseSiusFile.mockResolvedValue({ parsed: sius, sha: 's1' });
  parseScattFile.mockResolvedValue({ data: scatt, sha: 's2' });
  saveTraining.mockResolvedValue({ trainingId: 't1' });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const form = () => <NewTrainingForm userId="u" tz="Europe/Belgrade" today="2026-11-24" inbox={items as never} autoInbox={['a', 'b']} />;

describe('alignment with a SIUS shot SCATT missed', () => {
  it('never counts probes, lets the missed shot be skipped, then saves without a separate confirmation', async () => {
    render(form());
    await waitFor(() => expect(screen.getByText(/3 SCATT meč pogodaka \(2 probnih se ne gleda\)/)).toBeTruthy());
    // Three match shots for four SIUS shots: one SIUS shot more.
    expect(screen.getAllByText(/SIUS ima 1 pogodaka više/)[0]).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Potvrdi' })).toBeNull();

    const no = screen.getByRole('textbox', { name: 'SIUS pogodak broj' }) as HTMLInputElement;
    fireEvent.change(no, { target: { value: '2' } });
    fireEvent.blur(no);
    fireEvent.click(screen.getByRole('button', { name: 'Dodaj' }));
    await waitFor(() => expect(screen.getByText('Broj pogodaka se poklapa.')).toBeTruthy());
    expect(screen.getByText('nema u SCATT-u')).toBeTruthy();

    // Counts agree: saving asks nothing.
    fireEvent.submit(document.getElementById('new-training')!);
    await waitFor(() => expect(saveTraining).toHaveBeenCalled());
    const draft = saveTraining.mock.calls[0][0];
    expect(draft.selection).toEqual({ kind: 'first', n: 3, matchOnly: true, missingSius: [2] });
    expect(draft.confirmed).toBe(true);
  });

  it('saves as it is when counts differ, without asking (SCATT stopped before the end)', async () => {
    render(form());
    await waitFor(() => expect(screen.getAllByText(/SIUS ima 1 pogodaka više/)[0]).toBeTruthy());
    // The adjustments stay on offer, and the header says it will be saved as it is.
    expect(screen.getByRole('button', { name: 'Spoji kako jeste' })).toBeTruthy();
    expect(screen.getByText(/Sačuvaće se kako jeste/)).toBeTruthy();
    const save = screen.getByRole('button', { name: /^Sačuvaj/ }) as HTMLButtonElement;
    expect(save.disabled).toBe(false);
    fireEvent.submit(document.getElementById('new-training')!);
    await waitFor(() => expect(saveTraining).toHaveBeenCalled());
    expect(screen.queryByRole('alertdialog')).toBeNull();
    const draft = saveTraining.mock.calls[0][0];
    // The three SCATT shots go to SIUS shots 1-3; the fourth SIUS shot has none.
    expect(draft.selection).toMatchObject({ kind: 'first', n: 4, matchOnly: true, missingSius: [4] });
    expect(draft.confirmed).toBe(true);
  });

  it('offers merging as it is in the alignment too', async () => {
    render(form());
    await waitFor(() => expect(screen.getAllByText(/SIUS ima 1 pogodaka više/)[0]).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Spoji kako jeste' }));
    await waitFor(() => expect(screen.getByText('Broj pogodaka se poklapa.')).toBeTruthy());
    expect(screen.getByText('Pogodak 4')).toBeTruthy();
  });
});
