'use client';
import { sr } from '@/lib/i18n/sr';
import { updateHrAlignmentForm } from '@/lib/trainings';
import { NumberStepper } from '@/components/ui/NumberStepper';

const t = sr.report;

/** Three small dots next to the pulse title that open the alignment form: it is rarely needed, so it stays out of the way. */
export function HrAlignToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <button type="button" className="hr-align__toggle button--quiet" onClick={onToggle} aria-expanded={open} aria-label={t.hrAlign} title={t.hrAlign}>
      <svg viewBox="0 0 16 4" width="14" height="4" aria-hidden="true" fill="currentColor">
        <circle cx="2" cy="2" r="1.5" />
        <circle cx="8" cy="2" r="1.5" />
        <circle cx="14" cy="2" r="1.5" />
      </svg>
    </button>
  );
}

/**
 * Offset of the heart-rate file; changes preview at once, saving stores it with the new average. The watch clock's
 * zone is not asked for: it is read automatically and stored as it was read.
 */
export function HrAlign({
  trainingId,
  offsetS,
  zone,
  avgBpm,
  ready,
  onOffset,
}: {
  trainingId: string;
  offsetS: number;
  /** The zone the clock is read in, '' for as written. */
  zone: string;
  /** Average over the shot window for the values shown, null when no sample falls in it. */
  avgBpm: number | null;
  ready: boolean;
  onOffset: (s: number) => void;
}) {
  return (
    <div className="hr-align">
      <form action={updateHrAlignmentForm} className="hr-align__form">
        <input type="hidden" name="training_id" value={trainingId} />
        <input type="hidden" name="offset_ms" value={offsetS * 1000} />
        <input type="hidden" name="avg_bpm" value={avgBpm ?? ''} />
        <NumberStepper label={t.hrOffsetS} value={offsetS} onChange={onOffset} min={-43_200} max={43_200} description={t.hrOffsetHint} />
        <input type="hidden" name="zone" value={zone} />
        <p className="panel__empty">{t.hrPreview}</p>
        <button type="submit" disabled={!ready}>{t.hrSave}</button>
      </form>
    </div>
  );
}
