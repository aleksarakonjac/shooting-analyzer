'use client';
import { matchPool, selectionPool, type MatchSelection } from '@/lib/alignment/align';
import type { ScattShot } from '@/lib/parsers/scatt';
import { sr } from '@/lib/i18n/sr';
import { NumberStepper } from './ui/NumberStepper';

type Mode = MatchSelection['kind'];

/**
 * Which SCATT shots make up the match: the last or first N of SCATT's match shots, or a range of them (from-to).
 * Probes are never counted. Three modes, none chosen until a file gives a proposal.
 */
export function MatchSelector({
  shots,
  selection,
  defaultN,
  onChange,
}: {
  shots: ScattShot[];
  selection: MatchSelection | undefined;
  /** Count used when a mode is first picked (the SIUS shots SCATT should have). */
  defaultN?: number;
  onChange: (next: MatchSelection) => void;
}) {
  const t = sr.newTraining;
  // A selection saved before probes were left out counts over every shot until it is changed here.
  const shown = selectionPool(shots, selection ?? { matchOnly: true });
  const pool = matchPool(shots);
  const legacy = selection !== undefined && !selection.matchOnly;
  const probes = shots.length - pool.length;
  const n = Math.min(selection?.n ?? defaultN ?? pool.length, pool.length);
  const keep = { matchOnly: true as const, ...(selection?.missingSius?.length ? { missingSius: selection.missingSius } : {}) };

  // A shot of the current selection still in the match shots, else the first match shot.
  const startId = (id: number | undefined): number => (id !== undefined && pool.some((s) => s.id === id) ? id : (pool[0]?.id ?? 0));

  const pick = (kind: Mode): void => {
    if (kind === 'from') onChange({ kind, fromShotId: startId(selection?.kind === 'from' ? selection.fromShotId : undefined), n, ...keep });
    else onChange({ kind, n, ...keep });
  };
  const MODES: [Mode, string][] = [
    ['last', t.modeLast],
    ['first', t.modeFirst],
    ['from', t.modeRange],
  ];

  const fromNo = selection?.kind === 'from' ? Math.max(1, shown.findIndex((x) => x.id === selection.fromShotId) + 1) : 1;
  const toNo = selection?.kind === 'from' ? Math.min(shown.length, fromNo + selection.n - 1) : 1;
  const setRange = (from: number, to: number): void => {
    const f = Math.min(Math.max(1, from), Math.max(1, pool.length));
    const last = Math.min(Math.max(f, to), pool.length);
    onChange({ kind: 'from', fromShotId: pool[f - 1]?.id ?? pool[0]?.id ?? 0, n: Math.max(0, last - f + 1), ...keep });
  };

  return (
    <fieldset className="match-selector">
      <legend>{t.matchSelector}</legend>
      <small>{t.matchPool(pool.length, probes)}</small>
      {legacy && <small>{t.legacySelection}</small>}
      <div className="match-selector__modes">
        {MODES.map(([kind, label]) => (
          <label key={kind} className="match-selector__mode">
            <input
              type="radio"
              name="match-mode"
              value={kind}
              checked={selection?.kind === kind}
              onChange={() => pick(kind)}
            />{' '}
            {label}
          </label>
        ))}
      </div>
      {selection && (
        <div className="match-selector__nums">
          {selection.kind === 'from' ? (
            <>
              <NumberStepper
                label={t.rangeFrom}
                value={fromNo}
                min={1}
                max={Math.max(1, pool.length)}
                onChange={(v) => setRange(Math.floor(v), Math.max(Math.floor(v), toNo))}
              />
              <NumberStepper
                label={t.rangeTo}
                value={toNo}
                min={1}
                max={Math.max(1, pool.length)}
                onChange={(v) => setRange(fromNo, Math.floor(v))}
              />
            </>
          ) : (
            <NumberStepper
              label={t.shotsWord}
              value={selection.n}
              min={0}
              max={pool.length}
              onChange={(v) => onChange({ kind: selection.kind, n: Math.max(0, Math.floor(v)), ...keep })}
            />
          )}
        </div>
      )}
    </fieldset>
  );
}
