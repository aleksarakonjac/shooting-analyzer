'use client';
import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { autoHrClock, hrWindow, samplesFromTcx, type HrSample } from '@/lib/parsers/tcx';

type Span = { fromMs: number; toMs: number };

export type HrState =
  | { status: 'none' }
  | { status: 'loading' }
  | {
      status: 'ready';
      /** Samples inside the match window (the whole file when nothing else sets the window). */
      samples: HrSample[];
      /** Every sample of the file, for "before and after the match". */
      full: HrSample[];
      /** The file reaches at least a minute past the match window on one side. */
      fullAvailable: boolean;
      match: Span | null;
      /** The zone the watch clock is read in (null: as written), to store with the alignment. */
      zone?: string | null;
    };

const AROUND_MS = 60_000;

/** Stored files never change (named by content): a pulse file read once is kept while the app is open. */
const tcxText = new Map<string, Promise<string | null>>();
function readTcx(path: string): Promise<string | null> {
  const hit = tcxText.get(path);
  if (hit) return hit;
  const job = createClient()
    .storage.from('source-files')
    .download(path)
    .then(async ({ data }) => (data ? await data.text() : null));
  tcxText.set(path, job);
  // A failed or empty download is tried again next time.
  job.then((x) => x === null && tcxText.delete(path), () => tcxText.delete(path));
  while (tcxText.size > 8) tcxText.delete(tcxText.keys().next().value as string);
  return job;
}

/**
 * Downloads the stored TCX once; the offset and zone are applied on every change without a new download.
 * `match` is the match window on the shot clock (null: the whole file is the match).
 */
export function useHrSamples(
  tcxPath: string | null,
  offsetMs: number,
  match: Span | null,
  /** Zone the file's clock is read in, sample by sample (null: read automatically, see autoHrClock). */
  zone: string | null = null,
  /** Zone of the place the training happened. */
  venueTz = 'Europe/Belgrade',
): HrState {
  const [file, setFile] = useState<{ path: string; xml: string | null } | null>(null);
  const from = match?.fromMs;
  const to = match?.toMs;

  useEffect(() => {
    if (tcxPath === null) return;
    let alive = true;
    readTcx(tcxPath)
      .then((xml) => alive && setFile({ path: tcxPath, xml }))
      .catch(() => alive && setFile({ path: tcxPath, xml: null }));
    return () => {
      alive = false;
    };
  }, [tcxPath]);

  const clock = useMemo((): { samples: HrSample[]; zone: string | null } => {
    if (!file?.xml) return { samples: [], zone };
    try {
      if (zone) return { samples: samplesFromTcx(file.xml, zone), zone };
      const auto = autoHrClock(file.xml, venueTz, { shotTimes: from === undefined || to === undefined ? [] : [from, to] });
      return { samples: auto.samples, zone: auto.zone };
    } catch {
      return { samples: [], zone };
    }
  }, [file, zone, venueTz, from, to]);
  const parsed = clock.samples;

  const view = useMemo(() => {
    const full = hrWindow(parsed, -Infinity, Infinity, offsetMs);
    if (full.length === 0) return { samples: [], full, fullAvailable: false, match: null };
    const fileSpan = { fromMs: full[0].tMs, toMs: full[full.length - 1].tMs };
    const m = from === undefined || to === undefined ? fileSpan : { fromMs: from, toMs: to };
    const samples = full.filter((x) => x.tMs >= m.fromMs && x.tMs <= m.toMs);
    const fullAvailable = fileSpan.fromMs < m.fromMs - AROUND_MS || fileSpan.toMs > m.toMs + AROUND_MS;
    return { samples, full, fullAvailable, match: m };
  }, [parsed, from, to, offsetMs]);

  if (tcxPath === null) return { status: 'none' };
  if (file?.path !== tcxPath) return { status: 'loading' };
  return { status: 'ready', ...view, zone: clock.zone };
}
