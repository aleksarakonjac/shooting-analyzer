import { XMLParser } from 'fast-xml-parser';
import { zonedWallTimeToUtcMs } from '@/lib/time/zone';

export interface HrSample {
  /** Unix epoch milliseconds, UTC. */
  tMs: number;
  bpm: number;
}

interface RawPoint {
  time: string;
  bpm?: number;
}

const parser = new XMLParser({
  ignoreAttributes: true,
  parseTagValue: false, // keep <Time> text exactly as written
  isArray: (name) => name === 'Trackpoint',
});

function rawPoints(xml: string): RawPoint[] {
  const doc = parser.parse(xml);
  const points: RawPoint[] = [];
  const walk = (node: unknown): void => {
    if (!node || typeof node !== 'object') return;
    for (const [key, val] of Object.entries(node as Record<string, unknown>)) {
      if (key === 'Trackpoint' && Array.isArray(val)) {
        for (const tp of val as Record<string, unknown>[]) {
          const time = typeof tp.Time === 'string' ? tp.Time : undefined;
          if (!time) continue;
          const hr = tp.HeartRateBpm as { Value?: string } | undefined;
          const bpm = hr?.Value !== undefined ? Number(hr.Value) : undefined;
          points.push({ time, bpm });
        }
      } else walk(val);
    }
  };
  walk(doc);
  return points;
}

const valid = (bpm: number | undefined): bpm is number => bpm !== undefined && Number.isFinite(bpm) && bpm > 0;
const bySampleTime = (a: HrSample, b: HrSample) => a.tMs - b.tMs;

/** Parses a TCX file honouring the written UTC offset. */
const HAS_OFFSET = /(?:Z|[+-]\d{2}:?\d{2})$/i;

export interface ParsedTcx {
  samples: HrSample[];
  startLocalAsWritten: string;
  /** True when some <Time> carried no UTC offset; those were read as UTC, so the UI should offer zone reinterpretation. */
  missingOffset: boolean;
}

export function parseTcx(xml: string): ParsedTcx {
  const points = rawPoints(xml);
  const samples: HrSample[] = [];
  const written = new Map<HrSample, string>();
  let missingOffset = false;
  for (const p of points) {
    const hasOffset = HAS_OFFSET.test(p.time);
    if (!hasOffset) missingOffset = true;
    // Date.parse of an offset-less time uses the device zone; pin it to UTC instead.
    const tMs = Date.parse(hasOffset ? p.time : `${p.time}Z`);
    if (Number.isFinite(tMs) && valid(p.bpm)) {
      const sample = { tMs, bpm: p.bpm };
      samples.push(sample);
      written.set(sample, p.time);
    }
  }
  samples.sort(bySampleTime);
  return { samples, startLocalAsWritten: samples[0] ? written.get(samples[0])! : '', missingOffset };
}

const WALL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?/;

/** Ignores the written offset and treats each wall-clock time as local time in `tz`. */
export function reinterpretAsZone(xml: string, tz: string): HrSample[] {
  const samples: HrSample[] = [];
  for (const p of rawPoints(xml)) {
    const m = WALL.exec(p.time);
    if (!m || !valid(p.bpm)) continue;
    const [y, mo, d, h, mi, s] = m.slice(1, 7).map(Number);
    const ms = m[7] ? Number(m[7].padEnd(3, '0').slice(0, 3)) : 0;
    samples.push({ tMs: zonedWallTimeToUtcMs(y, mo, d, h, mi, s, ms, tz), bpm: p.bpm });
  }
  return samples.sort(bySampleTime);
}

/**
 * Samples whose corrected time (tMs + offsetMs) lies in [fromMs, toMs].
 * Returned samples carry the corrected time so they sit on the shot clock.
 */
export function hrWindow(samples: HrSample[], fromMs: number, toMs: number, offsetMs: number): HrSample[] {
  const out: HrSample[] = [];
  for (const s of samples) {
    const t = s.tMs + offsetMs;
    if (t >= fromMs && t <= toMs) out.push({ tMs: t, bpm: s.bpm });
  }
  return out;
}

/** The samples of a stored TCX: read in `zone` sample by sample when one was chosen, else on the file's own clock. */
export function samplesFromTcx(xml: string, zone: string | null): HrSample[] {
  return zone ? reinterpretAsZone(xml, zone) : parseTcx(xml).samples;
}

export interface HrClock {
  /** The zone the watch clock was read in (stored as the file's zone), null for the times as written. */
  zone: string | null;
  samples: HrSample[];
  /** How the clock was read: as written (UTC or a right offset), or as the local time where the training was. */
  how: 'written' | 'venue';
}

const PAD_MS = 60_000;

/**
 * Reads a watch file's clock on its own, so pulse meets the shots without asking for a zone. SCATT and SIUS times
 * are true instants; a watch writes the local time where it was, but Fitbit labels it with a wrong offset (a
 * Belgrade training in November written as +03:00) and some files carry no offset at all. Two readings are tried:
 * the times as written, and the wall clock read in the zone of the place the training happened. The one with more
 * samples in the shot window wins (else in the entered training time); with nothing to compare, or a tie, a file
 * written in UTC (`Z`, as Garmin and our Google Health import write it) or whose offset is right
 * for that place is taken as written, any other as local time of the place.
 */
export function autoHrClock(
  xml: string,
  venueTz: string,
  ref: { shotTimes?: (number | null | undefined)[]; startedAt?: string | null; endedAt?: string | null } = {},
): HrClock {
  const written = parseTcx(xml).samples;
  const venue = reinterpretAsZone(xml, venueTz);
  const same = written.length === venue.length && written.every((s, i) => s.tMs === venue[i].tMs);
  if (same) return { zone: null, samples: written, how: 'written' };

  const times = (ref.shotTimes ?? []).filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
  let win: { from: number; to: number } | null = times.length
    ? { from: Math.min(...times) - PAD_MS, to: Math.max(...times) + PAD_MS }
    : null;
  if (!win && ref.startedAt && ref.endedAt) {
    const from = Date.parse(ref.startedAt);
    const to = Date.parse(ref.endedAt);
    if (Number.isFinite(from) && Number.isFinite(to) && to > from) win = { from, to };
  }
  if (win) {
    const inside = (xs: HrSample[]) => xs.filter((s) => s.tMs >= win!.from && s.tMs <= win!.to).length;
    const a = inside(written);
    const b = inside(venue);
    if (a !== b) return a > b ? { zone: null, samples: written, how: 'written' } : { zone: venueTz, samples: venue, how: 'venue' };
  }
  const allUtc = rawPoints(xml).every((p) => /Z$/i.test(p.time));
  return allUtc ? { zone: null, samples: written, how: 'written' } : { zone: venueTz, samples: venue, how: 'venue' };
}
