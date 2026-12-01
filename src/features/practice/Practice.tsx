/**
 * Oefenscherm (briefing §11.1): one focus — the note lane. While singing only
 * the lane and a small pause area remain; one tap anywhere pauses. Results
 * appear within a second: one verdict, at most one tip.
 * Driestemmig (D35): the other trio voices are drawn hollow on the lane, and one
 * switch at the bottom left turns the third voice on and off, also while singing.
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Ear,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  SkipForward,
  SkipBack,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { NoteLane, type LaneModel } from '../../components/NoteLane';
import {
  Button,
  Chosen,
  CoachText,
  IconButton,
  Segmented,
  Sheet,
  SupportDots,
  Toggle,
  VerdictMark,
  VERDICT_WORD,
} from '../../components/ui';
import { KIND_EXPLAIN, KIND_LEVEL } from '../../domain/harmony';
import { lineById, songView, suggestedLine, unitFor, sectionPhrases } from '../../domain/songview';
import { TOLERANCE_CENTS } from '../../domain/scoring';
import { anchorPart, PART_NAME, thirdPart, trioLineById, VOICINGS } from '../../domain/trio';
import { warmupSong } from '../../domain/warmups';
import type { Mode, Song } from '../../domain/types';
import { keyLabel } from '../../domain/theory';
import { DEFAULT_SETTINGS, useApp } from '../../store/app';
import { songRepo } from '../../store/repos';
import { acquireWakeLock, releaseWakeLock } from '../../lib/wakelock';
import { PracticeSession, THIRD_SILENT_BELOW, type SessionState } from './session';
import { Mixer, type MixerProps } from './Mixer';
import { registerSession } from '../../dev/DevPanel';
import { mic } from '../../audio/mic';

const TEMPOS = [0.6, 0.75, 0.9, 1];
/** Lane height kept free for the third-voice switch: its 48 px plus a 12 px margin. */
const SWITCH_ROOM = 60;

export default function Practice() {
  const { songId = '', sectionId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { settings, profile, songs, updateSettings } = useApp();
  const [song, setSong] = useState<Song | null>(null);
  const [missing, setMissing] = useState(false);
  const range = useMemo(
    () => ({ lowest: profile.lowest, highest: profile.highest }),
    [profile.lowest, profile.highest],
  );

  // Leaving the practice screen frees the microphone (OS indicator, battery). This lives
  // here, not in the inner component, so switching phrases does not close it.
  useEffect(() => () => mic.scheduleClose(4000), []);

  useEffect(() => {
    let alive = true;
    if (songId.startsWith('opwarmer:')) {
      const s = warmupSong(songId.slice('opwarmer:'.length), range);
      if (s) setSong(s);
      else setMissing(true);
      return;
    }
    const inStore = songs.find((s) => s.id === songId);
    if (inStore) setSong(inStore);
    else
      void songRepo.get(songId).then((s) => {
        if (!alive) return;
        if (s) setSong(s);
        else setMissing(true);
      });
    return () => {
      alive = false;
    };
  }, [songId, songs, range]);

  if (missing)
    return (
      <div className="p-6">
        <p>Dit liedje bestaat niet (meer).</p>
        <Link className="inline-flex min-h-12 items-center underline" to="/liedjes">
          Naar de liedjes
        </Link>
      </div>
    );
  if (!song) return <div className="p-6 text-ink-2">Laden…</div>;
  if (!song.melody.length)
    return (
      <div className="flex flex-col gap-4 p-6">
        <p className="text-lg">Dit liedje heeft nog geen melodie.</p>
        <p className="text-ink-2">
          {song.notesForUser ?? 'Zing de melodie eerst in via Bewerken.'}
        </p>
        <Button
          variant="primary"
          onClick={() => navigate(`/liedjes/${song.id}/bewerken?stap=melodie`)}
        >
          Melodie inzingen
        </Button>
      </div>
    );
  return (
    <PracticeInner
      key={`${song.id}|${sectionId}|${params.toString()}|${range.lowest}|${range.highest}`}
      song={song}
      sectionId={sectionId}
      params={params}
      setParams={setParams}
      settings={settings}
      profile={profile}
      updateSettings={updateSettings}
    />
  );
}

function PracticeInner({
  song,
  sectionId,
  params,
  setParams,
  settings,
  profile,
  updateSettings,
}: {
  song: Song;
  sectionId: string;
  params: URLSearchParams;
  setParams: ReturnType<typeof useSearchParams>[1];
  settings: ReturnType<typeof useApp.getState>['settings'];
  profile: ReturnType<typeof useApp.getState>['profile'];
  updateSettings: (p: Partial<typeof settings>) => void;
}) {
  const transpose = params.has('t') ? Number(params.get('t')) : song.transpose;
  const view = useMemo(
    () => songView(song, { lowest: profile.lowest, highest: profile.highest }, { transpose }),
    [song, profile.lowest, profile.highest, transpose],
  );
  const mode =
    (params.get('modus') as Mode) || (song.id.startsWith('opwarmer:') ? 'opwarmen' : 'oefen');
  const tempo = Number(params.get('tempo') ?? '1') || 1;
  const levelParam = params.get('niveau');
  // A trio id (`trio:<voicing>:<part>`) selects a part of the trio for this range (D35).
  const trioSel = mode === 'vrij' ? undefined : trioLineById(view, params.get('lijn') ?? undefined);
  const line =
    mode === 'vrij'
      ? null
      : trioSel
        ? trioSel.trio.parts[trioSel.part]
        : (lineById(view, params.get('lijn') ?? undefined) ??
          suggestedLine(view, levelParam ? Number(levelParam) : undefined) ??
          null);
  const section = view.song.sections.find((s) => s.id === sectionId) ?? view.song.sections[0];
  const unitKey = params.get('eenheid') ?? (mode === 'doorloop' ? 'sectie' : 'p0');
  const unit = unitFor(view, section?.id ?? '', unitKey, settings.phraseLength);
  const phraseCount = section ? sectionPhrases(view, section, settings.phraseLength).length : 0;
  const level = mode === 'vrij' ? 6 : line ? (line.level ?? KIND_LEVEL[line.kind]) : 0;

  const session = useMemo(
    () =>
      unit
        ? new PracticeSession({
            view,
            line,
            unit,
            mode,
            settings,
            profile,
            tempo,
            level,
            songIdForProgress: song.id,
            ...(trioSel ? { trio: trioSel } : {}),
          })
        : null,
    // Rebuild only when the musical material changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [view, line?.id, unit?.key, unit?.sectionId, mode, tempo],
  );
  useEffect(() => {
    registerSession(session);
    return () => {
      registerSession(null);
      session?.dispose();
    };
  }, [session]);
  useEffect(() => {
    session?.updateConfig({ settings, profile });
  }, [session, settings, profile]);

  const state = useSyncExternalStore(
    session?.subscribe ?? noopSub,
    session?.getState ?? emptyState,
  );

  // Lane model updated per animation frame from the session.
  const model = useRef<LaneModel | null>(null);
  useEffect(() => {
    if (!session) return;
    let raf = 0;
    const target = mode === 'vrij' ? null : session.timedTarget();
    const melody = session.timedMelody();
    // Trio: the other voices as hollow bars; the third one shows whether it sounds.
    const trio = session.config.trio;
    const speakerLane = settings.outputType === 'speaker';
    const third = trio ? thirdPart(trio.trio, trio.part) : null;
    const lane = (on: boolean) =>
      session.timedOthers().map((o) => ({
        notes: o.notes,
        label: o.name.replace(/stem$/, ''),
        on: o.part !== third || on,
      }));
    const othersOn = trio ? lane(true) : undefined;
    const othersOff = trio ? lane(false) : undefined;
    const mp = melody.map((n) => n.pitch);
    const freeHint: [number, number] | undefined = mp.length
      ? view.placement === 'boven'
        ? [Math.min(...mp) - 3, Math.max(...mp) + 10]
        : [Math.min(...mp) - 10, Math.max(...mp) + 3]
      : undefined;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const st = session.getState();
      const singing = st.phase === 'aftellen' || st.phase === 'zingen' || st.phase === 'voorbeeld';
      const showing =
        st.phase === 'oordeel' ||
        st.phase === 'beheerst' ||
        st.phase === 'overzicht' ||
        st.phase === 'beoordelen' ||
        (st.phase === 'pauze' && !!st.result);
      const head = singing ? session.playheadMs() : showing ? null : -400;
      model.current = {
        playheadMs: head ?? 0,
        melody,
        target,
        voice: singing ? session.voice : showing ? session.lastVoice : [],
        toleranceCents: TOLERANCE_CENTS[settings.tolerance].green,
        key: view.key,
        noteNames: settings.noteNames,
        showLyrics: settings.showLyrics,
        staticView: showing
          ? { fromMs: -300, toMs: Math.max(1000, session.unitLengthMs + 300) }
          : undefined,
        countIn: st.phase === 'aftellen' || st.phase === 'voorbeeld' ? st.countIn : null,
        freeBands:
          mode === 'vrij' && singing ? session.fittingPcs(session.playheadMs()) : undefined,
        dimTarget: st.phase === 'zingen' && st.support === 0 ? false : undefined,
        // Free mode: room for a second voice a sixth below or above the melody.
        pitchHint: mode === 'vrij' ? freeHint : undefined,
        others: st.thirdHeard ? othersOn : othersOff,
        // You sing the melody yourself: its band is your target.
        hideMelody: trio?.part === 'melodie' ? true : undefined,
        // Room for the third-voice switch (48 px + 12 px margin) and the trio's listening label,
        // or for "Zing nu · begeleiding zwijgt" in speaker mode: always, so the lane never jumps.
        reserveBottom: trio || speakerLane ? SWITCH_ROOM : undefined,
      };
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [
    session,
    mode,
    settings.tolerance,
    settings.noteNames,
    settings.showLyrics,
    settings.outputType,
    view.key,
    view.placement,
  ]);

  const active =
    state.phase === 'aftellen' ||
    state.phase === 'zingen' ||
    state.phase === 'voorbeeld' ||
    state.phase === 'beoordelen';
  useEffect(() => {
    if (active) void acquireWakeLock();
    return () => {
      if (!active) void releaseWakeLock();
    };
  }, [active]);
  useEffect(() => () => void releaseWakeLock(), []);

  // The third-voice switch sits above the lyrics, so it never covers the current syllable.
  const lyricsShown = useMemo(
    () => settings.showLyrics && !!session?.timedMelody().some((n) => n.lyric),
    [session, settings.showLyrics],
  );
  /** The band above the lyrics that the lane keeps free of notes (reserveBottom). */
  const bandBottom = lyricsShown ? 'bottom-[46px]' : 'bottom-3';

  const [sheet, setSheet] = useState(false);
  const pauseRef = useRef<HTMLButtonElement>(null);
  const mainRef = useRef<HTMLButtonElement>(null);
  // Keyboard: Space or Escape pauses while singing; focus moves to the pause button and
  // back to the main button when the result is shown (nothing is lost on unmount).
  // The settings sheet stops the automatic next attempt (and pauses a running one).
  useEffect(() => {
    if (sheet) session?.hold();
  }, [sheet, session]);
  useEffect(() => {
    if (!active || sheet) return;
    pauseRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      // Escape pauses from anywhere in the volume panel, its sliders too (D36).
      if (e.key === 'Escape' && t?.closest('[data-mixer]')) {
        e.preventDefault();
        session?.pause();
        return;
      }
      // Keys typed in a dialog, a slider or a text field belong there.
      if (t?.closest('dialog, [role="dialog"], input, select, textarea, [contenteditable="true"]'))
        return;
      // Space on the third-voice switch toggles it (and must not also pause); Escape still pauses.
      // The same for every button of the volume panel (D36).
      if (e.key === ' ' && t?.closest('[role="switch"], [data-mixer]')) return;
      if (e.key === 'Escape' || e.key === ' ') {
        e.preventDefault();
        session?.pause();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      // The main button appears only after this phase, so the ref is read when focusing.
      // An open dialog (the settings sheet) keeps its focus.
      setTimeout(() => {
        if (document.querySelector('dialog[open]')) return;
        // eslint-disable-next-line react-hooks/exhaustive-deps
        mainRef.current?.focus({ preventScroll: true });
      }, 0);
    };
  }, [active, session, sheet]);
  const setParam = (k: string, v: string | null) => {
    const next = new URLSearchParams(params);
    if (v === null) next.delete(k);
    else next.set(k, v);
    setParams(next, { replace: true });
  };

  if (!unit || !session || !section)
    return (
      <div className="p-6">
        <p>Deze frase bestaat niet.</p>
        <Link to={`/liedjes/${song.id}`} className="inline-flex min-h-12 items-center underline">
          Terug naar het liedje
        </Link>
      </div>
    );

  const unitIndex = /^p(\d+)$/.exec(unit.key)?.[1];
  const goUnit = (k: string) => setParam('eenheid', k);
  const modeLabel =
    mode === 'vrij'
      ? 'Vrij improviseren'
      : mode === 'doorloop'
        ? 'Doorlopen'
        : mode === 'opwarmen'
          ? 'Opwarmen'
          : 'Oefenen';
  const backTo = song.id.startsWith('opwarmer:') ? '/opwarmen' : `/liedjes/${song.id}`;
  // Trio (D35): names of your part, the anchor voice and the switchable third voice.
  const trio = session.config.trio;
  const speaker = settings.outputType === 'speaker';
  // The "Derde stem" slider below THIRD_SILENT_BELOW counts as off (D35), not in speaker mode.
  const tooQuiet = !!trio && !speaker && (settings.volumes.third ?? 0) < THIRD_SILENT_BELOW;
  const partName = trio ? PART_NAME[trio.trio.voicing] : null;
  const ownName = trio && partName ? partName[trio.part] : null;
  const anchorName = trio && partName ? partName[anchorPart(trio.trio, trio.part)] : null;
  const thirdName = trio && partName ? partName[thirdPart(trio.trio, trio.part)] : null;
  const laneTrio =
    ownName && thirdName
      ? { own: ownName.toLowerCase(), third: speaker ? undefined : thirdName.toLowerCase() }
      : undefined;
  /** The one handler for the third voice (D35): the lane switch and the volume panel. */
  const toggleThird = (on: boolean) => {
    // Turned down to (almost) nothing on the slider: switching on brings it back.
    if (on && (settings.volumes.third ?? 0) < THIRD_SILENT_BELOW)
      updateSettings({
        volumes: { ...settings.volumes, third: DEFAULT_SETTINGS.volumes.third },
      });
    session.setThird(on);
  };
  // Volume panel (D36): the same voices while playing (under the lane) and in the sheet.
  const inExample = state.phase === 'voorbeeld';
  const ownOn = inExample ? !state.demoLineOff : state.support > 0;
  const exampleText = exampleLabel(
    !!trio,
    settings.volumes.melody > 0,
    !!line && mode !== 'vrij' && !state.demoLineOff,
  );
  // The example plays a third voice turned down to "off" at its default (D35): the
  // panel shows that level, and moving it starts from there, never below.
  const thirdRaised = inExample && !!trio && (settings.volumes.third ?? 0) < THIRD_SILENT_BELOW;
  const mixer: MixerProps = {
    settings,
    updateSettings,
    melodyLabel: anchorName ?? 'Melodie',
    ...(line && mode !== 'vrij'
      ? {
          own: {
            on: ownOn,
            note: inExample
              ? ownOn
                ? 'Zingt mee in het voorbeeld'
                : 'Voorbeeld zonder jouw stem'
              : ownOn
                ? `Steun ${Math.round(state.support * 100)}%`
                : 'Uit: je zingt alleen',
            onToggle: (on: boolean) => session.setOwnVoice(on),
          },
        }
      : {}),
    ...(trio && thirdName
      ? {
          third: {
            on: inExample || state.thirdHeard,
            name: thirdName,
            quiet: tooQuiet && !inExample,
            // The example always plays the whole trio: no switch then (as in the lane).
            noSwitch: speaker || inExample,
            onToggle: toggleThird,
            ...(thirdRaised ? { value: DEFAULT_SETTINGS.volumes.third } : {}),
          },
        }
      : {}),
    accompaniment: settings.accompaniment !== 'uit',
  };

  return (
    <div className="theme-dark fixed inset-0 flex flex-col bg-bg text-ink">
      {/* Always mounted, so screen readers announce each new verdict. */}
      <div className="sr-only" role="status" aria-live="polite">
        {announce(state, exampleText)}
      </div>
      {/* Header: hidden while singing. */}
      {!active && (
        <header className="safe-top flex items-center gap-1 px-2 py-1">
          <Link
            to={backTo}
            aria-label="Terug"
            className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-ui hover:bg-surface-2"
          >
            <ArrowLeft aria-hidden />
          </Link>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg font-bold">{song.title}</h1>
            <p className="truncate text-sm text-ink-2">
              {modeLabel} ·{' '}
              {unit.key === 'lied'
                ? 'Hele lied'
                : `${section.label} · ${unit.label}${unitIndex !== undefined ? ` van ${phraseCount}` : ''}`}
              {line && !trio ? ` · ${line.name}` : ''}
            </p>
            {trio && ownName && (
              <p className="truncate text-sm text-ink-2">
                Driestemmig {VOICINGS[trio.trio.voicing].short} · jij: {ownName.toLowerCase()}
              </p>
            )}
          </div>
          <IconButton label="Instellingen voor oefenen" onClick={() => setSheet(true)}>
            <SlidersHorizontal aria-hidden />
          </IconButton>
        </header>
      )}

      <div className="flex min-h-0 flex-1 flex-col landscape:flex-row">
        {/* The lane: tap anywhere pauses while singing. */}
        <div
          className="relative min-h-0 flex-1"
          onClick={() => {
            if (active) session.pause();
          }}
        >
          <NoteLane model={model} label={laneLabel(state, line?.name, laneTrio)} />
          {active && (
            <button
              ref={pauseRef}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                session.pause();
              }}
              className="absolute right-3 top-3 flex min-h-12 items-center gap-2 rounded-ui bg-surface/85 px-3 text-sm font-semibold"
            >
              <Pause size={18} aria-hidden /> Tik om te pauzeren
            </button>
          )}
          {/* Trio: in the switch's place (hidden now), the band the lane keeps free of notes.
              Duet: below the pause button where the two would meet (390 px), else at the top. */}
          {state.phase === 'voorbeeld' && (
            <div
              className={`pointer-events-none absolute left-3 flex items-center gap-2 rounded-ui bg-surface/85 px-3 py-2 font-semibold ${trio ? bandBottom : 'top-[68px] sm:top-3'}`}
            >
              <Ear size={18} aria-hidden />
              {exampleText}
            </div>
          )}
          {/* One switch for the third voice (D35). Its name is the visible voice name
              (2.5.3); aan/uit is the state, also given by aria-checked and the icon. */}
          {trio &&
            thirdName &&
            !speaker &&
            state.phase !== 'voorbeeld' &&
            state.phase !== 'beoordelen' && (
              <button
                type="button"
                role="switch"
                aria-checked={state.thirdHeard}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleThird(!state.thirdHeard);
                }}
                className={`absolute left-3 flex min-h-12 min-w-12 items-center gap-2 rounded-ui bg-surface/85 px-3 text-sm font-semibold ${bandBottom}`}
              >
                {state.thirdHeard ? (
                  <Volume2 size={18} aria-hidden />
                ) : (
                  <VolumeX size={18} aria-hidden />
                )}
                {thirdName}
                <span aria-hidden className="text-ink-2">
                  {state.thirdHeard ? 'aan' : 'uit'}
                </span>
              </button>
            )}
          {/* In the band the lane keeps free of notes in speaker mode, never over your target. */}
          {state.phase === 'zingen' && settings.outputType === 'speaker' && (
            <div
              className={`pointer-events-none absolute left-3 rounded-ui bg-surface/85 px-3 py-2 font-semibold ${bandBottom}`}
            >
              Zing nu · begeleiding zwijgt
            </div>
          )}
          {state.phase === 'beoordelen' && (
            <div
              className="absolute inset-x-0 bottom-3 text-center font-semibold text-ink-2"
              role="status"
            >
              Even luisteren…
            </div>
          )}
        </div>

        {/* While the app plays: the volume panel (D36), where the controls are otherwise. */}
        {active && (
          <section
            aria-label="Volume"
            className="safe-bottom max-h-[45vh] shrink-0 overflow-y-auto border-t border-line px-3 pt-2 landscape:max-h-none landscape:w-[22rem] landscape:border-l landscape:border-t-0"
          >
            <Mixer
              {...mixer}
              live
              note={
                speaker
                  ? 'Speakermodus: tijdens het zingen zwijgt alles. Je hoort het bij het voorbeeld.'
                  : undefined
              }
            />
          </section>
        )}

        {!active && (
          <div className="flex flex-col landscape:w-[22rem] landscape:shrink-0 landscape:justify-end landscape:overflow-y-auto landscape:border-l landscape:border-line">
            <ResultPanel
              state={state}
              session={session}
              settings={settings}
              songId={song.id}
              sectionId={section.id}
              params={params}
              onNextUnit={() => {
                if (unitIndex !== undefined && Number(unitIndex) + 1 < phraseCount)
                  goUnit(`p${Number(unitIndex) + 1}`);
              }}
              onCouple={() => {
                if (unitIndex !== undefined && Number(unitIndex) + 1 < phraseCount)
                  goUnit(`p${unitIndex}-${Number(unitIndex) + 1}`);
                else goUnit('sectie');
              }}
            />
            <nav
              className="safe-bottom flex items-center justify-between gap-1 border-t border-line px-2 pt-2"
              aria-label="Bediening"
            >
              <div className="flex items-center gap-1">
                <IconButton
                  label="Vorige frase"
                  disabled={unitIndex === undefined || Number(unitIndex) === 0}
                  onClick={() => goUnit(`p${Number(unitIndex) - 1}`)}
                >
                  <SkipBack aria-hidden />
                </IconButton>
                <IconButton label="Voorbeeld opnieuw" onClick={() => void session.again(true)}>
                  <Ear aria-hidden />
                </IconButton>
              </div>
              <button
                ref={mainRef}
                type="button"
                onClick={() =>
                  void (state.phase === 'klaar' || state.phase === 'fout'
                    ? session.begin()
                    : session.again(false))
                }
                className="inline-flex min-h-14 min-w-28 items-center justify-center gap-2 rounded-ui bg-accent px-4 text-lg font-bold text-on-accent"
              >
                {state.phase === 'klaar' || state.phase === 'fout' ? (
                  <Play aria-hidden />
                ) : (
                  <RotateCcw aria-hidden />
                )}
                {state.phase === 'klaar'
                  ? state.demoLeft > 0
                    ? 'Start'
                    : 'Zing'
                  : state.phase === 'fout'
                    ? 'Opnieuw'
                    : state.phase === 'pauze'
                      ? 'Verder'
                      : 'Nog eens'}
              </button>
              <div className="flex items-center gap-1">
                {mode !== 'vrij' && mode !== 'doorloop' && (
                  <button
                    type="button"
                    className="inline-flex min-h-12 min-w-12 flex-col items-center justify-center gap-0.5 rounded-ui px-1 hover:bg-surface-2"
                    aria-label={`Steunstem: ${Math.round(state.support * 100)} procent. Tik om te wisselen.`}
                    onClick={() => {
                      const steps = settings.supportSteps;
                      const i = steps.findIndex((s) => Math.abs(s - state.support) < 0.01);
                      session.setSupport(steps[(i + 1) % steps.length]);
                    }}
                  >
                    <SupportDots steps={settings.supportSteps} value={state.support} />
                    <span className="text-xs font-semibold text-ink-2" aria-hidden>
                      steun {Math.round(state.support * 100)}%
                    </span>
                  </button>
                )}
                <IconButton
                  label="Volgende frase"
                  disabled={unitIndex === undefined || Number(unitIndex) + 1 >= phraseCount}
                  onClick={() => goUnit(`p${Number(unitIndex) + 1}`)}
                >
                  <SkipForward aria-hidden />
                </IconButton>
              </div>
            </nav>
          </div>
        )}
      </div>

      <Sheet open={sheet} onClose={() => setSheet(false)} title="Oefenen instellen">
        <div className="flex flex-col gap-5">
          <Segmented
            label="Tempo"
            value={String(tempo)}
            options={TEMPOS.map((t) => ({ value: String(t), label: `${Math.round(t * 100)}%` }))}
            onChange={(v) => setParam('tempo', v)}
          />
          <div className="flex flex-col gap-2">
            <span className="text-sm font-semibold text-ink-2">
              Toonsoort: {keyLabel(view.keyName)}
            </span>
            <div className="flex gap-2">
              <Button onClick={() => setParam('t', String(transpose - 1))}>½ toon lager</Button>
              <Button onClick={() => setParam('t', String(transpose + 1))}>½ toon hoger</Button>
            </div>
          </div>
          <Segmented
            label="Fraselengte"
            value={settings.phraseLength}
            options={[
              { value: 'kort', label: 'Kort' },
              { value: 'regel', label: 'Een regel' },
              { value: 'couplet', label: 'Couplet' },
            ]}
            onChange={(v) => {
              updateSettings({ phraseLength: v });
              setParam('eenheid', 'p0');
            }}
          />
          <Segmented
            label="Wat je oefent"
            value={unit.key === 'sectie' || unit.key === 'lied' ? unit.key : 'frase'}
            options={[
              { value: 'frase', label: 'Frase' },
              { value: 'sectie', label: section.label },
              { value: 'lied', label: 'Hele lied' },
            ]}
            onChange={(v) => setParam('eenheid', v === 'frase' ? 'p0' : v)}
          />
          <Segmented
            label="Modus"
            value={mode}
            options={[
              { value: 'oefen', label: 'Oefenen' },
              { value: 'doorloop', label: 'Doorlopen' },
              { value: 'vrij', label: 'Vrij' },
            ]}
            onChange={(v) => setParam('modus', v)}
          />
          {mode !== 'vrij' && trio && (
            <div className="flex flex-col gap-2">
              <span className="text-sm font-semibold text-ink-2">Jij zingt</span>
              <div className="flex flex-col gap-2">
                {trio.trio.order.map((p) => {
                  const l = trio.trio.parts[p];
                  const chosen = p === trio.part;
                  const outOfRange = p === 'melodie' && !trio.trio.melodyFits;
                  return (
                    <button
                      key={l.id}
                      type="button"
                      // As on the song page (D33): the melody out of reach stays focusable,
                      // so a screen reader reads its reason, but cannot be chosen.
                      onClick={() => !outOfRange && setParam('lijn', l.id)}
                      aria-disabled={outOfRange || undefined}
                      aria-pressed={chosen}
                      className={`min-h-12 rounded-ui border px-3 py-2 text-left ${chosen ? 'border-2 border-accent' : outOfRange ? 'cursor-not-allowed border-dashed border-line' : 'border-line'}`}
                    >
                      <span className="flex flex-wrap items-center gap-x-2 font-semibold">
                        {l.name}
                        {chosen && <Chosen />}
                      </span>
                      <span className="block text-sm text-ink-2">
                        {outOfRange
                          ? `Ligt in ${keyLabel(view.keyName)} buiten je bereik.`
                          : l.explain}
                      </span>
                      {!outOfRange &&
                        l.remarks?.map((r) => (
                          <span key={r} className="block text-sm text-ink-2">
                            {r}
                          </span>
                        ))}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {mode !== 'vrij' && !trio && (
            <div className="flex flex-col gap-2">
              <span className="text-sm font-semibold text-ink-2">Tweede stem</span>
              <div className="flex flex-col gap-2">
                {view.lines
                  .filter((l) => l.notes.length)
                  .map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => setParam('lijn', l.id)}
                      aria-pressed={l.id === line?.id}
                      className={`min-h-12 rounded-ui border px-3 py-2 text-left ${l.id === line?.id ? 'border-2 border-accent' : 'border-line'}`}
                    >
                      <span className="flex flex-wrap items-center gap-x-2 font-semibold">
                        {l.name}
                        {l.id === line?.id && <Chosen />}
                      </span>
                      <span className="block text-sm text-ink-2">
                        Niveau {l.level ?? KIND_LEVEL[l.kind]} ·{' '}
                        {l.source === 'auteur'
                          ? 'uitgeschreven'
                          : l.source === 'engine'
                            ? (l.explain ?? KIND_EXPLAIN[l.kind])
                            : l.source}
                      </span>
                      {l.remarks?.map((r) => (
                        <span key={r} className="block text-sm text-ink-2">
                          {r}
                        </span>
                      ))}
                    </button>
                  ))}
              </div>
            </div>
          )}
          <Segmented
            label="Begeleiding"
            value={settings.accompaniment}
            options={[
              { value: 'uit', label: 'Alleen melodie' },
              { value: 'piano', label: 'Piano' },
              { value: 'gitaar', label: 'Gitaar' },
            ]}
            onChange={(v) => updateSettings({ accompaniment: v })}
          />
          {/* The same volume panel as while playing (D36); there it also works mid-take. */}
          <Mixer
            {...mixer}
            note={
              trio && speaker
                ? 'In speakermodus zwijgen de andere stemmen tijdens het zingen.'
                : undefined
            }
          />
          <Toggle
            label="Automatisch doorgaan"
            checked={settings.autoContinue}
            onChange={(v) => updateSettings({ autoContinue: v })}
            hint="Na het oordeel start de volgende poging vanzelf."
          />
          <Toggle
            label="Tekst onder de baan"
            checked={settings.showLyrics}
            onChange={(v) => updateSettings({ showLyrics: v })}
          />
        </div>
      </Sheet>
    </div>
  );
}

/** What the listening example plays, after the volume panel (D36). */
function exampleLabel(trio: boolean, melodyOn: boolean, ownOn: boolean): string {
  if (melodyOn && ownOn)
    return trio ? 'Luister: alle drie de stemmen' : 'Luister: melodie met je tweede stem';
  if (trio) return 'Luister: het voorbeeld';
  if (melodyOn) return 'Luister: de melodie';
  if (ownOn) return 'Luister: je tweede stem';
  return 'Luister: het voorbeeld';
}

function announce(state: SessionState, example: string): string {
  if (state.phase === 'fout') return state.error ?? '';
  // The overlay's text, also for a screen reader (the trio always starts with it).
  if (state.phase === 'voorbeeld') return `${example}.`;
  if (state.phase === 'aftellen') return 'Aftellen.';
  if (state.phase === 'zingen') return 'Zing nu.';
  const r = state.result;
  if (!r || state.phase === 'beoordelen') return '';
  return `${VERDICT_WORD[r.verdict]}${r.verdict !== 'niet-gehoord' ? `, ${r.score.total}` : ''}. ${r.tip.text.replace(/\*/g, '')}`;
}

function laneLabel(
  state: SessionState,
  lineName?: string,
  trio?: { own: string; third?: string },
): string {
  // Trio: which voice you sing, and whether the third voice sounds (not in speaker mode).
  const third = trio?.third
    ? ` De ${trio.third} ${state.thirdHeard ? 'klinkt mee' : 'staat uit'}.`
    : '';
  if (state.phase === 'zingen')
    return `Notenbaan: zing ${trio ? `de ${trio.own}` : (lineName ?? 'je tweede stem')}.${third}`;
  if (state.result)
    return `Notenbaan met je laatste poging: ${VERDICT_WORD[state.result.verdict]}.${third}`;
  return `Notenbaan${trio ? ` voor de ${trio.own}` : lineName ? ` voor ${lineName}` : ''}.${third}`;
}

function ResultPanel({
  state,
  session,
  settings,
  songId,
  sectionId,
  params,
  onNextUnit,
  onCouple,
}: {
  state: SessionState;
  session: PracticeSession;
  settings: ReturnType<typeof useApp.getState>['settings'];
  songId: string;
  sectionId: string;
  params: URLSearchParams;
  onNextUnit: () => void;
  onCouple: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!state.autoNextAt) return;
    const id = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(id);
  }, [state.autoNextAt]);
  const r = state.result;
  if (state.phase === 'fout') {
    return (
      <div className="border-t border-line px-4 py-3" role="alert">
        <p className="font-semibold">{state.error}</p>
      </div>
    );
  }
  if (state.phase === 'klaar' || (state.phase === 'pauze' && !state.result)) {
    const p = state.progress;
    return (
      <div className="border-t border-line px-4 py-3 text-ink-2">
        {state.phase === 'pauze' ? (
          <p>Gepauzeerd. Tik op Verder als je klaar bent.</p>
        ) : session.config.mode === 'vrij' ? (
          <p>
            Je hoort alleen de melodie. Verzin zelf een tweede stem. Dikke groene lijn: passend en
            zuiver; dunne oranje lijn: passend, nog niet zuiver; gestreept: schuurt.
          </p>
        ) : (
          <p>
            {state.demoLeft > 0 ? 'Eerst een keer luisteren, dan zing jij. ' : ''}
            Koptelefoon op.{' '}
            {p?.mastered
              ? 'Deze frase zit al.'
              : p && p.support === 0
                ? `Zonder steun: ${p.streak} van ${settings.masteryStreak} Raak.`
                : 'De steunstem zingt eerst mee en wordt steeds zachter.'}
          </p>
        )}
      </div>
    );
  }
  if (!r) return null;
  if (state.phase === 'overzicht' && state.overview) {
    return (
      <div className="max-h-[45vh] overflow-y-auto border-t border-line px-4 py-3">
        <div className="mb-2 flex items-center gap-3">
          <VerdictMark verdict={r.verdict} />
          <p className="text-xl font-bold">
            {VERDICT_WORD[r.verdict]} <span className="text-ink-2">· {r.score.total}</span>
          </p>
        </div>
        <ul className="flex flex-col gap-1">
          {state.overview.map((o) => {
            const next = new URLSearchParams(params);
            next.set('modus', 'oefen');
            next.set('eenheid', o.unitKey);
            return (
              <li key={`${o.sectionId}-${o.index}`} className="flex items-center gap-3">
                <VerdictMark verdict={o.verdict} size={22} />
                <span className="flex-1">
                  {o.label}{' '}
                  <span className="text-ink-2">
                    ·{' '}
                    {o.verdict === 'raak'
                      ? 'goed'
                      : o.verdict === 'bijna'
                        ? 'bijna'
                        : o.verdict === 'niet-gehoord'
                          ? 'niet gehoord'
                          : 'oefenen'}
                  </span>
                </span>
                {o.verdict !== 'raak' && (
                  <Link
                    className="min-h-12 content-center rounded-ui px-2 font-semibold text-accent underline"
                    to={`/oefenen/${songId}/${o.sectionId}?${next.toString()}`}
                  >
                    Oefen deze frase
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    );
  }
  const secondsLeft = state.autoNextAt
    ? Math.max(0, Math.ceil((state.autoNextAt - now) / 1000))
    : null;
  const free = r.free;
  return (
    <section className="border-t border-line px-4 py-3" data-result-panel>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <div className="flex items-center gap-2">
          <VerdictMark verdict={r.verdict} size={32} />
          <p className="text-2xl font-bold">{VERDICT_WORD[r.verdict]}</p>
        </div>
        {r.verdict !== 'niet-gehoord' && (
          <p className="text-ink-2">
            {r.score.total}
            {free ? (
              <>
                {' '}
                · passend {free.passend} · zuiver {free.zuiver} · eigen lijn {free.eigenLijn}
              </>
            ) : (
              <>
                {' '}
                · toonhoogte {r.score.pitch} · timing {r.score.timing} · vasthouden{' '}
                {r.score.stability}
              </>
            )}
          </p>
        )}
      </div>
      <CoachText text={r.tip.text} className="mt-1 text-lg" />
      {r.message && <p className="mt-1 text-ink-2">{r.message}</p>}
      {session.config.mode !== 'vrij' && r.change !== 'gelijk' && r.change !== 'beheerst' && (
        <p className="mt-1 text-sm text-ink-2">
          Steunstem {r.change === 'zachter' ? 'zachter' : 'weer luider'}:{' '}
          {Math.round(state.support * 100)}%
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {r.takeId && (
          <Link
            to={`/terugluisteren/${r.takeId}`}
            className="inline-flex min-h-12 items-center rounded-ui border border-line px-4 font-semibold"
            onClick={() => session.pause()}
          >
            Terugluisteren
          </Link>
        )}
        {state.phase === 'beheerst' && (
          <>
            <Button variant="primary" onClick={onCouple}>
              Koppelen
            </Button>
            <Button onClick={onNextUnit}>Volgende frase</Button>
          </>
        )}
        {secondsLeft !== null && state.phase === 'oordeel' && (
          <button
            type="button"
            onClick={() => session.pause()}
            className="min-h-12 rounded-ui px-3 text-ink-2 underline"
          >
            Volgende poging over {secondsLeft} s · pauzeer
          </button>
        )}
      </div>
      <span className="sr-only">{sectionId}</span>
    </section>
  );
}

const noopSub = () => () => {};
const EMPTY: SessionState = {
  phase: 'klaar',
  attempt: 0,
  progress: null,
  support: 1,
  result: null,
  overview: null,
  countIn: null,
  error: null,
  autoNextAt: null,
  demoLeft: 0,
  thirdOn: true,
  thirdHeard: true,
  demoLineOff: false,
};
const emptyState = () => EMPTY;
