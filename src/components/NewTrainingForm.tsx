'use client';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { useRouter } from 'next/navigation';
import { expectedScattCount, mergeAsIs, proposeSelection, selectMatchShots, toMatchOnly, type MatchSelection } from '@/lib/alignment/align';
import { DISCIPLINES } from '@/lib/domain/disciplines';
import type { DisciplineId, ParsedSiusResult } from '@/lib/domain/types';
import { sr } from '@/lib/i18n/sr';
import { buildPreview, groupByPosition } from '@/lib/import/draft';
import { defaultTrainingName, replaceTrainingData, saveTraining, type SessionKind, type SessionStage, type TrainingDraft } from '@/lib/import/saveTraining';
import { findImported, type ImportedMatch } from '@/lib/import/duplicates';
import { parseScattFile, parseSiusFile, siusKind } from '@/lib/import/readFiles';
import { MAX_UPLOAD_BYTES, sha256Hex, uploadSource, type SourceKind, type SourceMeta } from '@/lib/import/uploadSource';
import type { ScattData } from '@/lib/parsers/scatt';
import { mergeScattData } from '@/lib/scatt/merge';
import { autoHrClock, parseTcx, type HrSample } from '@/lib/parsers/tcx';
import { HealthPull, pullBody, type PulledInfo } from './HealthPull';
import { hrCoverage } from '@/lib/report/derive';
import { isRepeatedHour, toInstantRange, type Fold } from '@/lib/import/times';
import { isValidZone } from '@/lib/time/zone';
import { isFinalDiscipline } from '@/lib/finals/format';
import { createClient } from '@/lib/supabase/client';
import type { EventOption } from '@/lib/eventTypes';
import { discardInboxFiles } from '@/lib/inbox/actions';
import { isSius, type InboxItem } from '@/lib/inbox/types';
import { FinalEntry, type FinalDraft } from './FinalEntry';
import { Segmented } from './ui/Segmented';
import { ManualEntry } from './entry/ManualEntry';
import { PasteEntry } from './entry/PasteEntry';
import { SiusCloudTab, type CloudPick } from './entry/SiusCloudTab';
import { cloudPickTarget, prefillSession, restoreCloudResult } from '@/lib/sius/formPrefill';
import { LanePlate } from './LanePlate';
import { MatchSelector } from './MatchSelector';
import { MismatchNotice } from './MismatchNotice';
import { SourceCard } from './SourceCard';
import { ComboField } from './ui/ComboField';
import { DateTimeRange } from './ui/DateTimeRange';
import { FileField } from './ui/FileField';
import { NumberStepper } from './ui/NumberStepper';
import { SegTabs } from './ui/SegTabs';
import { Select } from './ui/Select';

const t = sr.newTraining;

interface Loaded<T> {
  file: File;
  data: T;
  /** Content hash, to find an earlier import of the same file. */
  sha: string;
  /** Came from the phone inbox; removed from there once the session is saved. */
  inboxId?: string;
  /** SIUS Cloud JSON: its source kind and metadata (exercise id, first shot, count). */
  cloud?: SourceMeta;
}
interface HrData {
  samples: HrSample[];
  xml: string;
  /** The file's clock carried no zone; times were read as UTC. */
  missingOffset: boolean;
}

/** A saved session opened for changing its files and alignment. */
export interface SessionEdit {
  trainingId: string;
  initial: {
    disciplineId: DisciplineId;
    trainedOn: string;
    timeFrom: string;
    timeTo: string;
    kind: SessionKind;
    stage: SessionStage;
    eventName: string;
    tz: string;
    name: string;
    place: string;
    notes: string;
  };
  /** Stored original files of the session. */
  files: { kind: SourceKind; path: string }[];
  /** The saved result when it was typed or pasted (no SIUS file). */
  storedSius: ParsedSiusResult | null;
  selection: (MatchSelection & { ignoredScattIds?: number[] }) | null;
  confirmed: boolean;
  hrOffsetS: number;
  hrZone: string | null;
}

const NO_HEALTH = { status: 'none' as const, isCoach: false };

export function NewTrainingForm({
  userId,
  tz,
  today,
  places = [],
  title = sr.newTraining.title,
  events = [],
  edit,
  inbox = [],
  autoInbox = [],
  health = NO_HEALTH,
}: {
  /** The shooter's Google Health connection, and whether the person entering is their coach. */
  health?: { status: 'none' | 'ok' | 'broken'; isCoach: boolean };
  /** SCATT files sent from the phone (share-sheet Shortcut) and waiting to be entered. */
  inbox?: InboxItem[];
  /** Inbox ids to load straight away (the Shortcut opens the page with the file it just sent). */
  autoInbox?: string[];
  /** Change a saved session instead of creating one: its files are loaded back into the form. */
  edit?: SessionEdit;
  /** The shooter's events, offered when the session belongs to a competition or control match. */
  events?: EventOption[];
  userId: string;
  tz: string;
  today: string;
  /** Places entered before, offered as suggestions. */
  places?: string[];
  title?: string;
}) {
  const init = edit?.initial;
  const router = useRouter();
  const [disciplineId, setDisciplineId] = useState<DisciplineId | ''>(init?.disciplineId ?? '');
  const [trainedOn, setTrainedOn] = useState(init?.trainedOn ?? today);
  const [dateTouched, setDateTouched] = useState(Boolean(edit));
  const [timeFrom, setTimeFrom] = useState(init?.timeFrom ?? '');
  const [timeTo, setTimeTo] = useState(init?.timeTo ?? '');
  const [tab, setTab] = useState('file');
  const [kind, setKind] = useState<SessionKind>(init?.kind ?? 'trening');
  const [stage, setStage] = useState<SessionStage>(init?.stage ?? 'slobodno');
  const [eventName, setEventName] = useState(init?.eventName ?? '');
  // No zone input: a session is entered where it happened, so the device clock and the venue clock agree.
  // A competition picked from SIUS moves it to the competition's zone (times then read as on that range).
  const [venueTz, setVenueTz] = useState(init?.tz ?? tz);
  const [foldFrom, setFoldFrom] = useState<Fold>('earlier');
  const [foldTo, setFoldTo] = useState<Fold>('earlier');
  const [finalDraft, setFinalDraft] = useState<FinalDraft | null>(null);
  // A final picked from SIUS Cloud: shots for the finals grid and the JSON kept as the source file.
  const [finalPrefill, setFinalPrefill] = useState<{ value: number; tMs?: number }[] | undefined>(undefined);
  const [finalSource, setFinalSource] = useState<{ file: File; meta: SourceMeta } | null>(null);
  const onFinalDraft = useCallback((d: FinalDraft) => setFinalDraft(d), []);
  const [name, setName] = useState(init?.name ?? '');
  const [place, setPlace] = useState(init?.place ?? '');
  const [notes, setNotes] = useState(init?.notes ?? '');
  // Eliminations exist only in small-bore three positions.
  const stageOptions = (['slobodno', 'eliminacije', 'kvalifikacije', 'finale'] as const).filter(
    (id) => id !== 'eliminacije' || disciplineId === 'smallbore_3p',
  );
  const [restoring, setRestoring] = useState(Boolean(edit));

  const [siusFile, setSiusFile] = useState<Loaded<ParsedSiusResult> | null>(null);
  const [manual, setManual] = useState<ParsedSiusResult | null>(null);
  // One match can span several SCATT files (a session that stopped by itself after a long pause).
  const [scattFiles, setScattFiles] = useState<Loaded<ScattData>[]>([]);
  const [hrLoaded, setHrLoaded] = useState<Loaded<HrData> | null>(null);
  const [hrOffsetS, setHrOffsetS] = useState(edit?.hrOffsetS ?? 0);

  const [selection, setSelection] = useState<MatchSelection | undefined>();
  const [ignored, setIgnored] = useState<number[]>([]);
  // SIUS match shots (1-based, SIUS order) that SCATT did not record.
  const [missing, setMissing] = useState<number[]>([]);
  const [missingNo, setMissingNo] = useState(1);
  // Saving with SIUS and SCATT counts that differ: asks to adjust or to merge as it is.
  const [askAlign, setAskAlign] = useState(false);

  const [errors, setErrors] = useState<{ sius?: string; scatt?: string; hr?: string; save?: string }>({});
  const [askEmpty, setAskEmpty] = useState(false);
  const [dupes, setDupes] = useState<ImportedMatch[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<{ id: string; failedUploads: number } | null>(null);

  const sius = siusFile?.data ?? manual ?? undefined;
  const scatt = useMemo(() => (scattFiles.length ? mergeScattData(scattFiles.map((f) => f.data)) : undefined), [scattFiles]);
  const effectiveName = name.trim() || (disciplineId ? defaultTrainingName(trainedOn, disciplineId) : '');

  const siusCount = sius ? sius.series.reduce((a, x) => a + x.shots.length, 0) : 0;
  // The selection as stored: with the SIUS shots SCATT missed.
  const fullSelection = useMemo<MatchSelection | undefined>(() => {
    if (!selection) return undefined;
    const { missingSius: _old, ...rest } = selection;
    void _old;
    return missing.length ? { ...rest, missingSius: [...missing].sort((a, b) => a - b) } : rest;
  }, [selection, missing]);
  const selectedScatt = useMemo(
    () => (scatt && fullSelection ? selectMatchShots(scatt.shots, fullSelection) : []),
    [scatt, fullSelection],
  );
  // Only shots inside the selection can be skipped; one left from an earlier selection would skew the saved count.
  const ignoredInSel = useMemo(() => ignored.filter((id) => selectedScatt.some((x) => x.id === id)), [ignored, selectedScatt]);
  const preview = useMemo(
    () => (sius && scatt ? buildPreview(sius, scatt, fullSelection, ignoredInSel) : undefined),
    [sius, scatt, fullSelection, ignoredInSel],
  );
  // Shot times on the true clock: SCATT times of the aligned shots, else the times a result carries.
  const refShotTimes = useMemo(
    () => (preview?.shots.length ? preview.shots.map((a) => a.scatt?.tMs) : (sius?.series.flatMap((x) => x.shots.map((sh) => sh.tMs)) ?? [])),
    [preview, sius],
  );
  // The watch clock is read on its own: as written, or as local time where the training was, whichever meets the shots.
  const hrClock = useMemo(() => {
    if (!hrLoaded) return null;
    const range = trainedOn ? toInstantRange(trainedOn, timeFrom, timeTo, venueTz, { from: foldFrom, to: foldTo }) : null;
    return autoHrClock(hrLoaded.data.xml, venueTz, { shotTimes: refShotTimes, startedAt: range?.startedAt, endedAt: range?.endedAt });
  }, [hrLoaded, venueTz, refShotTimes, trainedOn, timeFrom, timeTo, foldFrom, foldTo]);
  const hr = hrClock?.samples;

  const changeSelection = (next: MatchSelection | undefined) => {
    setSelection(next);
  };
  /** SIUS shots SCATT missed: the count of SCATT shots to pick follows (N = SIUS shots less the missed ones). */
  const changeMissing = (next: number[]) => {
    setMissing(next);
    if (selection) setSelection({ ...selection, n: expectedScattCount(siusCount, next) });
  };
  const toggleIgnored = (id: number) => {
    setIgnored((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  };

  /**
   * Called whenever the SIUS result or SCATT file changes: fresh proposal, nothing confirmed. The SIUS shots
   * SCATT missed stay when only SCATT files change (a second file of the same match), not with a new result.
   */
  const repropose = (s: ParsedSiusResult | undefined, sc: ScattData | undefined, keepMissing = false) => {
    const miss = keepMissing ? missing : [];
    setIgnored([]);
    setMissing(miss);
    setSelection(s && sc ? proposeSelection(s, sc, miss) : undefined);
  };

  /** `withScatt` is the SCATT data to align with, for a caller that has just added some (its state is not here yet). */
  const applySius = (s: ParsedSiusResult, file: File | null, sha = '', inboxId?: string, cloud?: SourceMeta, withScatt = scatt) => {
    setSiusFile(file ? { file, data: s, sha, inboxId, cloud } : null);
    setManual(file ? null : s);
    setErrors((e) => ({ ...e, sius: undefined }));
    if (!disciplineId && s.disciplineId) setDisciplineId(s.disciplineId);
    if (!dateTouched && s.reportTime) {
      setTrainedOn(new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(s.reportTime));
    }
    repropose(s, withScatt);
  };

  /** A SIUS Cloud pick: into the match (series), or into the finals grid when it is a final. */
  const applyCloud = async (p: CloudPick) => {
    const target = cloudPickTarget(stage, p.session?.stage);
    if (target === 'final') {
      if (!disciplineId && p.parsed.disciplineId) setDisciplineId(p.parsed.disciplineId);
      setFinalPrefill(p.parsed.series.flatMap((x) => x.shots).map((x) => ({ value: x.value, tMs: x.tMs })));
      setFinalSource({ file: p.file, meta: p.meta });
    } else {
      const sha = await sha256Hex(await p.file.arrayBuffer());
      applySius(p.parsed, p.file, sha, undefined, p.meta);
    }
    // After applySius, so the competition's own day wins over the shot time read in the owner's zone.
    if (p.session) {
      const ch = prefillSession({ name, eventName, place, dateTouched }, p.session);
      if (ch.name !== undefined) setName(ch.name);
      if (ch.eventName !== undefined) setEventName(ch.eventName);
      if (ch.place !== undefined) setPlace(ch.place);
      if (ch.trainedOn !== undefined) setTrainedOn(ch.trainedOn);
      if (ch.stage !== undefined) setStage(ch.stage);
      if (ch.tz !== undefined && isValidZone(ch.tz)) setVenueTz(ch.tz);
    } else if (target === 'final') {
      setStage('finale');
    }
  };

  const tooLarge = (file: File, key: 'sius' | 'scatt' | 'hr'): boolean => {
    if (file.size <= MAX_UPLOAD_BYTES) return false;
    setErrors((e) => ({ ...e, [key]: t.tooLarge }));
    return true;
  };

  const onSius = async (ev: ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file || tooLarge(file, 'sius')) return;
    try {
      const { parsed, sha } = await parseSiusFile(file, tz);
      applySius(parsed, file, sha);
    } catch {
      setErrors((e) => ({ ...e, sius: t.unreadable }));
    }
  };

  /** Parses and adds SCATT files; one that is already loaded (same content) is skipped with a notice. Returns all the SCATT data there is then. */
  const addScatt = async (incoming: { file: File; inboxId?: string }[]): Promise<ScattData | undefined> => {
    try {
      const parsed = await Promise.all(incoming.map(async ({ file, inboxId }) => ({ file, inboxId, ...(await parseScattFile(file)) })));
      const next = [...scattFiles];
      let duplicate = false;
      for (const p of parsed) {
        if (next.some((f) => f.sha === p.sha)) duplicate = true;
        else next.push(p);
      }
      setErrors((e) => ({ ...e, scatt: duplicate ? t.scattDuplicate : undefined }));
      if (next.length === scattFiles.length) return scatt;
      const merged = mergeScattData(next.map((f) => f.data));
      setScattFiles(next);
      repropose(sius, merged, true);
      return merged;
    } catch {
      setErrors((e) => ({ ...e, scatt: t.unreadable }));
      return scatt;
    }
  };

  const onScatt = async (ev: ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file || tooLarge(file, 'scatt')) return;
    await addScatt([{ file }]);
  };

  const addHr = async (file: File, inboxId?: string) => {
    try {
      const { data, sha } = await parseHrFile(file);
      setHrLoaded({ file, data, sha, inboxId });
      setErrors((e) => ({ ...e, hr: undefined }));
    } catch {
      setErrors((e) => ({ ...e, hr: t.unreadable }));
    }
  };

  // Pulse from Google Health arrives as a TCX file and goes the same way as an upload.
  const onHealthPulled = async (file: File, info: PulledInfo) => {
    await addHr(file);
    // Google's samples are already on the right clock: an offset set for an earlier watch file does not apply.
    setHrOffsetS(0);
    if (!timeFrom && !timeTo && info.workout) {
      const hm = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: venueTz });
      setTimeFrom(hm.format(info.workout.startMs));
      setTimeTo(hm.format(info.workout.endMs));
    }
  };

  const onHr = async (ev: ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file || tooLarge(file, 'hr')) return;
    await addHr(file);
  };

  // Phone inbox: files still waiting (not discarded here), and loading them from storage.
  const [inboxLeft, setInboxLeft] = useState(inbox);
  const [inboxBusy, setInboxBusy] = useState<string | null>(null);
  const usedInbox = new Set([...scattFiles.map((f) => f.inboxId), hrLoaded?.inboxId, siusFile?.inboxId].filter(Boolean));
  /** One file that is gone (taken meanwhile) does not stop the others. */
  const downloadInbox = async (items: InboxItem[]) => {
    const storage = createClient().storage.from('inbox');
    const all = await Promise.allSettled(
      items.map(async (it) => {
        const { data, error } = await storage.download(it.path);
        if (error || !data) throw new Error(error?.message ?? 'missing');
        const type = it.kind === 'tcx' ? 'application/xml' : it.kind === 'sius_pdf' ? 'application/pdf' : 'application/octet-stream';
        return { file: new File([data], nameFor(it), { type }), inboxId: it.id, kind: it.kind };
      }),
    );
    return all.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  };
  const addFromInbox = async (items: InboxItem[]) => {
    if (!items.length) return;
    setInboxBusy(items[0].id);
    try {
      const loaded = await downloadInbox(items);
      const gone = items.find((it) => !loaded.some((x) => x.inboxId === it.id));
      const scattIn = loaded.filter((x) => x.kind === 'scatt');
      const withScatt = scattIn.length ? await addScatt(scattIn) : scatt;
      // One pulse file per session: the newest one sent wins.
      const hrIn = loaded.find((x) => x.kind === 'tcx');
      if (hrIn) await addHr(hrIn.file, hrIn.inboxId);
      // Likewise one SIUS result.
      const siusIn = loaded.find((x) => isSius(x.kind));
      if (siusIn) {
        try {
          const { parsed, sha } = await parseSiusFile(siusIn.file, tz);
          applySius(parsed, siusIn.file, sha, siusIn.inboxId, undefined, withScatt);
        } catch {
          setErrors((e) => ({ ...e, sius: t.unreadable }));
        }
      }
      if (gone) {
        const key = gone.kind === 'tcx' ? 'hr' : isSius(gone.kind) ? 'sius' : 'scatt';
        setErrors((e) => ({ ...e, [key]: sr.inbox.loadFailed }));
      }
    } finally {
      setInboxBusy(null);
    }
  };
  const discardInbox = async (id: string) => {
    setInboxLeft((cur) => cur.filter((x) => x.id !== id));
    await discardInboxFiles([id]).catch(() => {});
  };
  // The files the inbox page sent here load once; when editing, only after the stored files are back,
  // so they add to the session instead of being overwritten by the restore.
  const autoLoaded = useRef(false);
  useEffect(() => {
    if (autoLoaded.current || restoring) return;
    autoLoaded.current = true;
    const wanted = inbox.filter((it) => autoInbox.includes(it.id));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads the files the inbox page asked for, once
    if (wanted.length) void addFromInbox(wanted);
    // Someone else (the shooter or their coach) already used one of them.
    if (wanted.length < autoInbox.length) setErrors((e) => ({ ...e, save: sr.inbox.loadFailed }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the form is ready
  }, [restoring]);

  /** Waiting files of these kinds, each to add here or discard. */
  const inboxTray = (kinds: InboxItem['kind'][]) => {
    const left = inboxLeft.filter((it) => kinds.includes(it.kind) && !usedInbox.has(it.id));
    if (!left.length) return null;
    return (
      <div className="inbox__tray" aria-label={sr.inbox.waitingTitle}>
        <small>{sr.inbox.waitingHint}</small>
        <ul className="rows">
          {left.map((it) => (
            <li key={it.id} className="rows__item">
              <div className="rows__main">
                <strong>{it.name}</strong>
                <div className="rows__muted num">{new Date(it.createdAt).toLocaleString('sr-Latn-RS', { dateStyle: 'short', timeStyle: 'short' })}</div>
              </div>
              <div className="rows__actions">
                <button type="button" onClick={() => addFromInbox([it])} disabled={inboxBusy !== null}>{sr.inbox.add}</button>
                <button type="button" className="button--quiet" onClick={() => discardInbox(it.id)}>{sr.inbox.discard}</button>
              </div>
            </li>
          ))}
        </ul>
      </div>
    );
  };

  // Editing: load the stored files back once, then restore the saved alignment on top of the fresh proposal.
  const restored = useRef(false);
  useEffect(() => {
    if (!edit || restored.current) return;
    restored.current = true;
    (async () => {
      const supabase = createClient();
      const loadAll = async (kind: SourceKind[]) => {
        const found = await Promise.all(
          edit.files
            .filter((x) => kind.includes(x.kind))
            .map(async (f) => {
              const { data } = await supabase.storage.from('source-files').download(f.path);
              return data ? new File([data], f.path.split('/').pop() ?? f.kind, { type: data.type }) : null;
            }),
        );
        return found.filter((x): x is File => x !== null);
      };
      const load = async (kind: SourceKind[]) => (await loadAll(kind))[0] ?? null;
      try {
        const [siusF, scattFs, hrF, cloudF] = await Promise.all([
          load(['sius_csv', 'sius_pdf', 'sius_prnx', 'sius_html']),
          loadAll(['scatt']),
          load(['tcx']),
          load(['sius_cloud']),
        ]);
        const siusP: { parsed: ParsedSiusResult; sha: string; cloud?: SourceMeta } | null = siusF
          ? await parseSiusFile(siusF, tz)
          : cloudF
            ? await readCloudFile(cloudF, edit)
            : null;
        const siusFileF = siusF ?? (siusP ? cloudF : null);
        const scattPs = await Promise.all(scattFs.map((f) => parseScattFile(f)));
        const scattLoadedAll = scattFs.map((file, i) => ({ file, data: scattPs[i].data, sha: scattPs[i].sha }));
        const scattMerged = scattPs.length ? mergeScattData(scattPs.map((p) => p.data)) : null;
        const hrP = hrF ? await parseHrFile(hrF) : null;
        if (siusFileF && siusP) setSiusFile({ file: siusFileF, data: siusP.parsed, sha: siusP.sha, cloud: siusP.cloud });
        else if (edit.storedSius) setManual(edit.storedSius);
        setScattFiles(scattLoadedAll);
        if (hrF && hrP) {
          setHrLoaded({ file: hrF, data: hrP.data, sha: hrP.sha });
        }
        const sel = edit.selection;
        if (sel) {
          const { ignoredScattIds, missingSius, ...rest } = sel;
          // Saved before probes were left out: read over match shots when that picks the same shots.
          setSelection(scattMerged ? toMatchOnly(scattMerged.shots, rest) : rest);
          setIgnored(ignoredScattIds ?? []);
          setMissing(missingSius ?? []);
        } else {
          const s = siusP?.parsed ?? edit.storedSius ?? undefined;
          setSelection(s && scattMerged ? proposeSelection(s, scattMerged) : undefined);
        }
      } catch {
        setErrors((e) => ({ ...e, save: t.restoreFailed }));
      } finally {
        setRestoring(false);
      }
    })();
  }, [edit, tz]);

  const removeScatt = (sha: string) => {
    const next = scattFiles.filter((f) => f.sha !== sha);
    setScattFiles(next);
    repropose(sius, next.length ? mergeScattData(next.map((f) => f.data)) : undefined, true);
  };
  const removeSius = () => {
    setSiusFile(null);
    setManual(null);
    repropose(undefined, scatt);
  };

  /** The changes "merge as it is" makes (SIUS shots SCATT missed, SCATT shots left over), or null with nothing to merge. */
  const asIsPatch = (): AsIs | null =>
    sius && scatt && fullSelection ? mergeAsIs(sius, selectedScatt, ignoredInSel, fullSelection.missingSius ?? []) : null;
  /** Merge as it is: the form shows it, and the session is saved with it. */
  const applyAsIs = (): AsIs | null => {
    const patch = asIsPatch();
    if (patch) {
      setMissing(patch.missingSius);
      setIgnored(patch.ignoredIds);
    }
    return patch;
  };

  const doSave = async (patch: AsIs | null = null) => {
    if (!disciplineId) return;
    setSaving(true);
    setAskEmpty(false);
    setAskAlign(false);
    setDupes(null);
    setErrors((e) => ({ ...e, save: undefined }));
    const range = toInstantRange(trainedOn, timeFrom, timeTo, venueTz, { from: foldFrom, to: foldTo });
    let eventId: string | null = null;
    try {
      eventId = kind === 'takmicenje' ? await resolveEvent() : null;
    } catch {
      setErrors((e) => ({ ...e, save: t.saveFailed }));
      setSaving(false);
      return;
    }
    const draft: TrainingDraft = {
      disciplineId,
      shooterId: userId,
      kind,
      stage,
      tz: venueTz,
      eventId,
      hrZone: hrClock?.zone ?? null,
      trainedOn,
      startedAt: range.startedAt,
      endedAt: range.endedAt,
      name: effectiveName,
      place,
      notes,
      sius,
      scatt,
      selection: fullSelection && patch ? { ...fullSelection, ...(patch.missingSius.length ? { missingSius: patch.missingSius } : {}) } : fullSelection,
      ignoredScattIds: patch ? patch.ignoredIds : ignoredInSel,
      hr,
      hrOffsetMs: hrOffsetS * 1000,
      // Nothing to confirm by hand: counts that agree (or were merged as they are) are the confirmation.
      confirmed: true,
    };
    try {
      const { trainingId } = edit ? await replaceTrainingData(edit.trainingId, draft, userId) : await saveTraining(draft, userId);
      if (!edit && stage === 'finale' && finalDraft?.ok) {
        const { error } = await createClient().rpc('save_final', { payload: { training_id: trainingId, ...finalDraft.payload } });
        if (error) throw new Error(error.message);
      }
      const files: [File | undefined, SourceKind, SourceMeta?, string?][] = [
        [siusFile?.file, siusFile ? (siusFile.cloud ? 'sius_cloud' : siusKind(siusFile.file)) : 'sius_csv', siusFile?.cloud, siusFile?.inboxId],
        ...scattFiles.map((f): [File, SourceKind, undefined, string?] => [f.file, 'scatt', undefined, f.inboxId]),
        [hrLoaded?.file, 'tcx', undefined, hrLoaded?.inboxId],
        // A final from SIUS Cloud keeps its JSON too, so "uvezeno" and the duplicate check see it.
        ...(!edit && stage === 'finale' && finalSource ? [[finalSource.file, 'sius_cloud', finalSource.meta] as [File, SourceKind, SourceMeta]] : []),
      ];
      let failedUploads = 0;
      const stored: string[] = [];
      for (const [file, kind, meta, inboxId] of files) {
        if (!file) continue;
        try {
          await uploadSource(file, trainingId, kind, undefined, meta);
          if (inboxId) stored.push(inboxId);
        } catch {
          failedUploads++;
        }
      }
      // Kept with the session: the inbox copies are no longer needed. One that was not stored stays there.
      if (stored.length) await discardInboxFiles(stored).catch(() => {});
      // After a failed upload nothing replaced is deleted, and the message below is shown instead of the report.
      if (edit && failedUploads === 0) {
        await dropReplacedFiles(trainingId, [siusFile?.sha, ...scattFiles.map((f) => f.sha), hrLoaded?.sha]);
        router.push(`/trening/${trainingId}`);
        router.refresh();
        return;
      }
      setSaved({ id: trainingId, failedUploads });
    } catch {
      setErrors((e) => ({ ...e, save: t.saveFailed }));
    } finally {
      setSaving(false);
    }
  };

  /** The event named in the form: an existing one of this kind by name, or a new one on the session's day. */
  async function resolveEvent(): Promise<string | null> {
    const wanted = eventName.trim();
    if (!wanted) return null;
    const hit = events.find((e) => e.kind === kind && e.name.toLocaleLowerCase('sr') === wanted.toLocaleLowerCase('sr'));
    if (hit) return hit.id;
    const { data, error } = await createClient()
      .from('events')
      .insert({ shooter_id: userId, kind, name: wanted, place, starts_on: trainedOn, ends_on: trainedOn })
      .select('id')
      .single();
    if (error) throw new Error(error.message);
    return data.id as string;
  }

  /** Before saving files: has the same content been imported already? Then ask first. */
  const checkThenSave = async (patch: AsIs | null = null) => {
    const picked = [siusFile, ...scattFiles, hrLoaded]
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .map((x) => ({ fileName: x.file.name, sha: x.sha }));
    let found: ImportedMatch[] = [];
    try {
      found = await findImported(userId, picked);
    } catch {
      found = []; // the check is a courtesy; a failed lookup must not block saving
    }
    if (found.length) setDupes(found);
    else void doSave(patch);
  };

  const proceed = (patch: AsIs | null = null) => (edit ? void doSave(patch) : void checkThenSave(patch));

  const onSave = () => {
    if (!disciplineId) return;
    const hasFinal = stage === 'finale' && finalDraft?.ok === true;
    if (!sius && !scatt && !hr && !hasFinal) setAskEmpty(true);
    // Only a mismatch asks anything; counts that agree are saved as they are.
    else if (sius && scatt && selection && (preview?.countMismatch ?? 0) !== 0) setAskAlign(true);
    else proceed();
  };

  if (saved) {
    return (
      <div className="page page--narrow">
        <div role="status" className="saved" data-training-id={saved.id}>
          <h2>{t.savedTitle}</h2>
          <p>
            <Link className="button" href={`/trening/${saved.id}`}>{t.savedLink}</Link>
          </p>
          {saved.failedUploads > 0 && <p role="alert">{t.uploadsFailed(saved.failedUploads)}</p>}
        </div>
      </div>
    );
  }

  const timeFmt = new Intl.DateTimeFormat('en-GB', { timeStyle: 'medium', timeZone: venueTz });
  const aligned = preview?.shots ?? [];
  // Do the watch samples meet the shots? (SCATT times when aligned, else times from a paste.)
  const shotTimes = aligned.length ? aligned.map((a) => a.scatt?.tMs) : (sius?.series.flatMap((x) => x.shots.map((sh) => sh.tMs)) ?? []);
  const coverage = hr ? hrCoverage(hr, shotTimes, hrOffsetS * 1000) : null;
  const cfg = disciplineId ? DISCIPLINES[disciplineId] : null;
  const shotTotal = siusCount;
  const firstUsable = aligned.find((a) => a.scatt)?.scatt;
  let cursor = 0;

  const strip = (
    <>
      <div className="ws__head">
        <h1 className="ws__title">{title}</h1>
        {effectiveName && <p className="ws__meta">{effectiveName}</p>}
      </div>
      {sius && (
        <LanePlate
          label={sr.report.total}
          value={String(sius.totalDecimal ?? sius.total)}
          variant="score"
        />
      )}
      <div className="ws__strip-end">
        {dupes ? (
          <div role="alertdialog" aria-label={t.dupTitle} className="strip-confirm">
            <p>
              {t.dupTitle}{' '}
              {dupes.map((d, i) => (
                <span key={d.fileName}>
                  {i > 0 && ', '}
                  {d.fileName} → <Link href={`/trening/${d.trainingId}`}>{d.trainingName}</Link>
                </span>
              ))}
            </p>
            <button type="button" onClick={() => void doSave()}>{t.dupYes}</button>
            <button type="button" className="button--quiet" onClick={() => setDupes(null)}>{t.emptyNo}</button>
          </div>
        ) : askAlign ? (
          <div role="alertdialog" aria-label={t.alignAsk} className="strip-confirm">
            <p>
              {t.alignAsk} <MismatchText mismatch={preview?.countMismatch ?? 0} />
            </p>
            <button type="button" onClick={() => proceed(applyAsIs())}>{t.asIsSave}</button>
            <button
              type="button"
              className="button--quiet"
              onClick={() => {
                setAskAlign(false);
                document.getElementById('entry-align')?.scrollIntoView({ block: 'start' });
              }}
            >
              {t.alignAdjust}
            </button>
          </div>
        ) : askEmpty ? (
          <div role="alertdialog" aria-label={t.emptyConfirm} className="strip-confirm">
            <p>{t.emptyConfirm}</p>
            <button type="button" onClick={() => void doSave()}>{t.emptyYes}</button>
            <button type="button" className="button--quiet" onClick={() => setAskEmpty(false)}>{t.emptyNo}</button>
          </div>
        ) : (
          <button type="submit" form="new-training" disabled={!disciplineId || saving || restoring}>
            {saving ? t.saving : edit ? t.editSave : t.save}
          </button>
        )}
      </div>
      {restoring && <p role="status" className="strip-alert">{t.restoring}</p>}
      {errors.save && <p role="alert" className="strip-alert">{errors.save}</p>}
    </>
  );

  const basics = (
    <div className="form-grid">
      <div className="span-2">
        <Select
          label={t.discipline}
          placeholder={t.chooseDiscipline}
          isRequired
          value={disciplineId || null}
          onChange={(id) => {
            setDisciplineId(id as DisciplineId);
            if (id !== 'smallbore_3p' && stage === 'eliminacije') setStage('slobodno');
          }}
          items={(Object.keys(DISCIPLINES) as DisciplineId[]).map((id) => ({ id, label: DISCIPLINES[id].nameSr }))}
        />
      </div>
      <div className="span-2">
        <Segmented
          label={t.kind}
          isDisabled={!disciplineId}
          value={kind}
          onChange={setKind}
          options={(['trening', 'kontrolni', 'takmicenje'] as const).map((id) => ({ id, label: t.kinds[id] }))}
        />
      </div>
      <div className="span-2">
        <Segmented
          label={t.stage}
          isDisabled={!disciplineId}
          value={stage}
          onChange={setStage}
          options={stageOptions.map((id) => ({ id, label: t.stages[id] }))}
        />
        {!disciplineId && <small className="ui-hint">{t.pickDisciplineFirst}</small>}
      </div>
      {kind === 'takmicenje' && (
        <div className="span-2">
          <ComboField
            label={t.event}
            value={eventName}
            onChange={setEventName}
            suggestions={events.filter((e) => e.kind === kind).map((e) => e.name)}
            description={t.eventHint}
          />
        </div>
      )}
      <div className="span-2">
        <DateTimeRange
          label={t.dateTime}
          name="trained"
          today={today}
          value={{ date: trainedOn, from: timeFrom, to: timeTo }}
          onChange={(v) => {
            if (v.date !== trainedOn) setDateTouched(true);
            setTrainedOn(v.date);
            setTimeFrom(v.from);
            setTimeTo(v.to);
          }}
        />
      </div>
      {(isRepeatedHour(trainedOn, timeFrom, venueTz) || isRepeatedHour(trainedOn, timeTo, venueTz)) && (
        <div className="span-2 ui-fold">
          {isRepeatedHour(trainedOn, timeFrom, venueTz) && (
            <Segmented label={t.foldFrom} value={foldFrom} onChange={setFoldFrom}
              options={[{ id: 'earlier', label: t.foldEarlier }, { id: 'later', label: t.foldLater }]} />
          )}
          {isRepeatedHour(trainedOn, timeTo, venueTz) && (
            <Segmented label={t.foldTo} value={foldTo} onChange={setFoldTo}
              options={[{ id: 'earlier', label: t.foldEarlier }, { id: 'later', label: t.foldLater }]} />
          )}
        </div>
      )}
      <label>
        {t.name}
        <input value={name} placeholder={effectiveName} onChange={(e) => setName(e.target.value)} />
      </label>
      <ComboField label={t.place} value={place} onChange={setPlace} suggestions={places} />
      <label className="span-2">
        {t.notes}
        <textarea rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </label>
    </div>
  );

  const loadedSummary = sius && (
    <p className="source-card__loaded">
      {t.loaded}: {siusFile?.file.name ?? (tab === 'paste' ? t.tabPaste : t.tabManual)} —{' '}
      {t.siusSummary(sius.series.length, shotTotal, String(sius.totalDecimal ?? sius.total))}{' '}
      <button type="button" className="button--quiet" onClick={removeSius}>{t.remove}</button>
    </p>
  );

  const finaleResults =
    stage !== 'finale' || edit ? null : disciplineId && isFinalDiscipline(disciplineId) ? (
      <div className="stack">
        <SourceCard title={sr.sius.cloud.tab}>
          <SiusCloudTab shooterId={userId} sessionKind={kind} date={trainedOn} onApply={(p) => void applyCloud(p)} />
        </SourceCard>
        <FinalEntry key={disciplineId} discipline={disciplineId} tz={venueTz} date={trainedOn} onDraft={onFinalDraft} prefill={finalPrefill} />
      </div>
    ) : (
      <p className="panel__empty">{t.finaleNoDiscipline}</p>
    );

  const results = finaleResults ?? (
    <div className="results">
      <SegTabs
        label={t.resultSource}
        value={tab}
        onChange={setTab}
        tabs={[
          {
            id: 'file',
            label: t.tabFile,
            content: (
              <SourceCard title={t.siusTitle} error={errors.sius}>
                <FileField label={t.siusFile} accept=".csv,.pdf,.prnx,.html,.htm,text/csv,application/pdf,text/html" onChange={onSius} fileName={siusFile?.file.name} />
                {inboxTray(['sius_pdf', 'sius_prnx'])}
              </SourceCard>
            ),
          },
          {
            id: 'cloud',
            label: sr.sius.cloud.tab,
            content: <SiusCloudTab shooterId={userId} sessionKind={kind} date={trainedOn} onApply={(p) => void applyCloud(p)} />,
          },
          { id: 'manual', label: t.tabManual, content: <ManualEntry disciplineId={disciplineId} onApply={(r) => applySius(r, null)} /> },
          { id: 'paste', label: t.tabPaste, content: <PasteEntry disciplineId={disciplineId} date={trainedOn} tz={venueTz} onApply={(r) => applySius(r, null)} /> },
        ]}
      />
      {loadedSummary}
      {sius ? (
        <section className="preview" aria-label={t.previewTitle}>
          {groupByPosition(sius.series).map((g, gi) => (
            <div key={gi} className="preview__group" data-testid="position-group">
              {g.position && <h3 className="other__title">{t.positionGroup[g.position]}</h3>}
              {g.series.map((s) => (
                <details key={s.index} className="preview__series" open={gi === 0 && s.index === g.series[0].index}>
                  <summary>
                    <span>{t.seriesLabel(s.index)}</span>
                    <strong className="num">{s.totalDecimal ?? s.total}</strong>
                  </summary>
                  {s.shots.length > 0 ? (
                    <table className="shots">
                      <thead>
                        <tr><th>{t.shotCol}</th><th>{t.siusCol}</th><th>{t.scattCol}</th></tr>
                      </thead>
                      <tbody>
                        {s.shots.map((shot, i) => {
                          const a = aligned[cursor++];
                          const time = a?.scatt?.tMs ?? shot.tMs;
                          return (
                            <tr key={i}>
                              <td className="num">{i + 1}</td>
                              <td className="num">{shot.value}{shot.inner ? '*' : ''}</td>
                              <td className="num">{a?.missing ? <em>{t.missingCell}</em> : time ? timeFmt.format(time) : t.noScatt}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  ) : (
                    <p className="panel__empty">{t.totalOnly}</p>
                  )}
                </details>
              ))}
            </div>
          ))}
        </section>
      ) : null}
    </div>
  );

  const sources = (
    <div className="sources">
      <SourceCard title={t.scattTitle} error={errors.scatt}>
        <FileField
          key={scattFiles.length}
          label={scattFiles.length ? t.scattAddFile : t.scattFile}
          accept=".scatt-expert,application/octet-stream"
          onChange={onScatt}
        />
        {scattFiles.map((f) => (
          <p key={f.sha} className="source-card__loaded">
            {t.loaded}: {f.file.name} — {t.scattSummary(f.data.shots.length)}{' '}
            <button type="button" className="button--quiet" onClick={() => removeScatt(f.sha)}>{t.remove}</button>
          </p>
        ))}
        {scattFiles.length > 1 && scatt && <small>{t.scattMerged(scattFiles.length, scatt.shots.length)}</small>}
        {inboxTray(['scatt'])}
      </SourceCard>
      <SourceCard title={t.hrTitle} error={errors.hr}>
        <FileField label={t.hrFile} accept=".tcx,application/xml,text/xml" onChange={onHr} fileName={hrLoaded?.file.name} />
        {inboxTray(['tcx'])}
        <HealthPull
          status={health.status}
          isCoach={health.isCoach}
          tz={venueTz}
          body={() => {
            if (!trainedOn) return null;
            const range = toInstantRange(trainedOn, timeFrom, timeTo, venueTz, { from: foldFrom, to: foldTo });
            const times = shotTimes.length ? shotTimes : (scatt?.shots.map((x) => x.tMs) ?? []);
            return pullBody({ trainingId: edit?.trainingId, shooterId: userId, date: trainedOn, shotTimes: times, startedAt: range.startedAt, endedAt: range.endedAt });
          }}
          onPulled={onHealthPulled}
          disabled={restoring}
          loadedName={hrLoaded?.file.name ?? null}
        />
        {hrLoaded && (
          <>
            <p className="source-card__loaded">
              {t.loaded}: {hrLoaded.file.name} — {t.hrSamples(hrLoaded.data.samples.length)}
            </p>
            {coverage && coverage.inside > 0 && <p role="status">{t.hrCoverage(coverage.inside, coverage.total)}</p>}
            {coverage && coverage.inside === 0 && <p role="alert">{t.hrNoOverlap}</p>}
            {hrClock && <small>{hrClock.how === 'venue' ? t.hrClockVenue(venueTz) : t.hrClockWritten}</small>}
            <details className="hr-fine">
              <summary>{t.hrFine}</summary>
              <NumberStepper label={t.hrOffset} value={hrOffsetS} onChange={setHrOffsetS} min={-600} max={600} />
            </details>
          </>
        )}
      </SourceCard>
    </div>
  );

  const alignment =
    sius && scatt ? (
      <div className="align">
        <MatchSelector shots={scatt.shots} selection={selection} defaultN={expectedScattCount(shotTotal, missing)} onChange={changeSelection} />
        {selection && <MismatchNotice mismatch={preview?.countMismatch ?? 0} />}
        {firstUsable && (
          <p>
            {t.firstScatt}: <strong className="num" data-testid="first-scatt">{timeFmt.format(firstUsable.tMs)}</strong>
          </p>
        )}
        <fieldset className="match-selector" aria-describedby="missing-hint">
          <legend>{t.missingTitle}</legend>
          <small id="missing-hint">{t.missingHint}</small>
          <div className="match-selector__nums">
            <NumberStepper label={t.missingShotNo} value={missingNo} min={1} max={Math.max(1, shotTotal)} onChange={(v) => setMissingNo(Math.floor(v))} />
            <button
              type="button"
              className="align__add"
              onClick={() => changeMissing([...missing, missingNo])}
              disabled={missingNo < 1 || missingNo > shotTotal || missing.includes(missingNo)}
            >
              {t.missingAdd}
            </button>
          </div>
          {missing.length ? (
            <ul className="align__missing">
              {[...missing].sort((a, b) => a - b).map((no) => (
                <li key={no}>
                  {t.missingItem(no)}{' '}
                  <button type="button" className="button--quiet" onClick={() => changeMissing(missing.filter((x) => x !== no))}>{t.remove}</button>
                </li>
              ))}
            </ul>
          ) : (
            <small>{t.missingNone}</small>
          )}
        </fieldset>
        {selection && (preview?.countMismatch ?? 0) !== 0 && (
          <div className="align__asis">
            <button type="button" onClick={() => applyAsIs()}>{t.asIs}</button>
            <small>{t.asIsHint}</small>
          </div>
        )}
        <details>
          <summary>{t.skipTitle}</summary>
          <ul className="preview__skip">
            {selectedScatt.map((s, i) => (
              <li key={s.id}>
                <label className="check">
                  <input type="checkbox" checked={ignoredInSel.includes(s.id)} onChange={() => toggleIgnored(s.id)} /> {i + 1}. {timeFmt.format(s.tMs)}
                </label>
              </li>
            ))}
          </ul>
        </details>
      </div>
    ) : (
      <p className="panel__empty">{t.needBoth}</p>
    );

  return (
    <form
      id="new-training"
      className="entry"
      onSubmit={(e) => {
        e.preventDefault();
        onSave();
      }}
    >
      <header className="ws__strip entry-bar">{strip}</header>
      <div className="entry-cols">
        <section className="entry-col entry-basics" aria-labelledby="entry-basics">
          <h2 id="entry-basics" className="entry-sec__title">{t.basics}</h2>
          {basics}
        </section>
        <div className="entry-col">
          <section className="entry-sec" aria-labelledby="entry-results">
            <h2 id="entry-results" className="entry-sec__title">
              {t.results}
              <span className="panel__range">
                {stage === 'finale' ? t.stages.finale : sius ? `${sius.series.length} serija · ${shotTotal} pogodaka` : cfg?.nameSr}
              </span>
            </h2>
            {results}
          </section>
          <section className="entry-sec" aria-labelledby="entry-sources">
            <h2 id="entry-sources" className="entry-sec__title">{t.sources}</h2>
            {sources}
          </section>
          <section className="entry-sec" aria-labelledby="entry-align">
            <h2 id="entry-align" className="entry-sec__title">{t.alignment}</h2>
            {alignment}
          </section>
        </div>
      </div>
    </form>
  );
}

type AsIs = { missingSius: number[]; ignoredIds: number[] };

/** The mismatch in words, for the question asked on saving. */
function MismatchText({ mismatch }: { mismatch: number }) {
  return <>{mismatch > 0 ? t.mismatchMoreSius(mismatch) : t.mismatchMoreScatt(-mismatch)}</>;
}

/** The inbox knows a file's kind from its content; a SIUS report's kind is later read from its name, so the two must agree. */
const nameFor = (it: InboxItem) => (it.kind === 'sius_prnx' && !/\.prnx$/i.test(it.name) ? `${it.name}.prnx` : it.name);

/** A stored SIUS Cloud JSON, read back for editing with the saved positions (see restoreCloudResult). */
async function readCloudFile(file: File, edit: SessionEdit): Promise<{ parsed: ParsedSiusResult; sha: string; cloud: SourceMeta } | null> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  try {
    const raw = JSON.parse(new TextDecoder().decode(bytes));
    const parsed = restoreCloudResult(raw, edit.initial.disciplineId, edit.storedSius);
    if (!parsed) return null;
    const first = parsed.series.flatMap((x) => x.shots).find((x) => x.tMs !== undefined)?.tMs;
    const shotCount = parsed.series.reduce((a, x) => a + x.shots.length, 0);
    // Stored files are named by content hash; the existing source row keeps the real exercise id (re-upload is a no-op).
    const externalId = file.name.replace(/\.json$/, '');
    return { parsed, sha: await sha256Hex(bytes), cloud: { externalId, firstShotAt: first !== undefined ? new Date(first).toISOString() : null, shotCount } };
  } catch {
    return null;
  }
}

async function parseHrFile(file: File): Promise<{ data: HrData; sha: string }> {
  const xml = await file.text();
  const parsed = parseTcx(xml);
  return { data: { samples: parsed.samples, xml, missingOffset: parsed.missingOffset }, sha: await sha256Hex(new TextEncoder().encode(xml)) };
}

/** After an edit: stored files the session no longer uses (replaced or removed) are deleted with their rows. */
async function dropReplacedFiles(trainingId: string, keep: (string | undefined)[]): Promise<void> {
  const supabase = createClient();
  const { data } = await supabase.from('source_files').select('id, sha256, storage_path').eq('training_id', trainingId);
  const gone = ((data ?? []) as { id: string; sha256: string; storage_path: string }[]).filter((f) => !keep.includes(f.sha256));
  if (!gone.length) return;
  await supabase.storage.from('source-files').remove(gone.map((f) => f.storage_path));
  await supabase.from('source_files').delete().in('id', gone.map((f) => f.id));
}
