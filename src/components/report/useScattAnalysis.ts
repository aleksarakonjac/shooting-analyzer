'use client';
import { useEffect, useMemo, useState } from 'react';
import type { DisciplineId } from '@/lib/domain/types';
import { scattBrowserOptions } from '@/lib/parsers/browser';
import { readScattTraces, type ScattTraceFile } from '@/lib/parsers/scatt';
import { mergeScattTraces } from '@/lib/scatt/merge';
import { analyseShots, intervalStability, type ShotAnalysis } from '@/lib/scatt/analysis';
import { buildReplay, type Replay } from '@/lib/scatt/replay';
import { scattTargetFor } from '@/lib/scatt/targets';
import { createClient } from '@/lib/supabase/client';

export type ScattState =
  | { status: 'none' }
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; byShot: Map<number, ShotAnalysis>; file: ScattTraceFile; caliberMm: number; stability: number };

type Ready = Extract<ScattState, { status: 'ready' }>;

/**
 * Decoded sessions kept while the app is open: stored files never change (they are named by content), and opening
 * a report again (back, or from the list) then needs no download and no decoding. A few, as traces take memory.
 */
const KEEP = 4;
const decoded = new Map<string, Promise<Ready>>();
const finished = new Map<string, Ready>();

function decode(path: string, target: ReturnType<typeof scattTargetFor>): Promise<Ready> {
  const key = `${path}#${target.id}`;
  const hit = decoded.get(key);
  if (hit) return hit;
  const job = (async (): Promise<Ready> => {
    const files = await Promise.all(
      path.split('|').map(async (p) => {
        const { data } = await createClient().storage.from('source-files').download(p);
        if (!data) throw new Error('no file');
        return readScattTraces(new Uint8Array(await data.arrayBuffer()), scattBrowserOptions);
      }),
    );
    const file = mergeScattTraces(files);
    const rows = await analyseShots(file, target);
    const match = rows.filter((r) => r.match && !r.missed).map((r) => r.shotMs);
    const ready: Ready = { status: 'ready', byShot: new Map(rows.map((r) => [r.shotId, r])), file, caliberMm: target.caliber, stability: intervalStability(match) };
    finished.set(key, ready);
    return ready;
  })();
  decoded.set(key, job);
  job.catch(() => decoded.delete(key));
  while (decoded.size > KEEP) {
    const oldest = decoded.keys().next().value as string;
    decoded.delete(oldest);
    finished.delete(oldest);
  }
  return job;
}

/** Downloads the stored SCATT files (one match can span several) and decodes their aim traces into per-shot positions and metrics. */
export function useScattAnalysis(paths: string[], discipline: DisciplineId): ScattState {
  const path = paths.length ? paths.join('|') : null;
  const [state, setState] = useState<{ path: string; value: ScattState } | null>(null);
  const target = scattTargetFor(discipline);

  useEffect(() => {
    if (path === null) return;
    let alive = true;
    decode(path, target).then(
      (value) => alive && setState({ path, value }),
      () => alive && setState({ path, value: { status: 'error' } }),
    );
    return () => {
      alive = false;
    };
  }, [path, target]);

  if (path === null) return { status: 'none' };
  if (state?.path !== path) {
    // Decoded before in this visit to the app: shown at once.
    const kept = finished.get(`${path}#${target.id}`);
    return kept ?? { status: 'loading' };
  }
  return state.value;
}

/** The replay of one SCATT shot's aim trace, or null when the shot has none (or missed the target). */
export function useReplay(state: ScattState, scattId: number | null): Replay | null {
  return useMemo(() => {
    if (state.status !== 'ready' || scattId === null) return null;
    const a = state.byShot.get(scattId);
    const shot = state.file.shots.find((x) => x.shotId === scattId);
    const tr = a && !a.missed && shot ? state.file.traces.get(shot.traceId) : undefined;
    return tr && shot ? buildReplay(tr, shot.offset, state.file.sampleRate) : null;
  }, [state, scattId]);
}

/** Replays of several SCATT shots at once (for charts over a series or the match), by SCATT shot id. */
export function useReplays(state: ScattState, scattIds: number[]): Map<number, Replay> {
  const key = scattIds.join(',');
  return useMemo(() => {
    const out = new Map<number, Replay>();
    if (state.status !== 'ready') return out;
    for (const id of scattIds) {
      const a = state.byShot.get(id);
      const shot = state.file.shots.find((x) => x.shotId === id);
      const tr = a && !a.missed && shot ? state.file.traces.get(shot.traceId) : undefined;
      if (tr && shot) out.set(id, buildReplay(tr, shot.offset, state.file.sampleRate));
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, key]);
}
