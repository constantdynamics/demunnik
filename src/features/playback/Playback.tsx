/**
 * Terugluisteren (briefing §4.3.4, §6.1): your recording as a duet with the
 * melody, alone, or with the target voice. Tap a spot to hear the target note
 * and your note one after the other and together. A trio take (D35) plays with
 * the other two voices instead of the melody alone.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Pause, Pin, PinOff, Play, Trash2 } from 'lucide-react';
import { NoteLane, type LaneModel } from '../../components/NoteLane';
import { Button, CoachText, Segmented, VerdictMark, VERDICT_WORD } from '../../components/ui';
import { audio } from '../../audio/engine';
import { decodeBlob, TakePlayer, type Mix, type TakeTrioVoices } from '../../audio/playback';
import { playNow } from '../../audio/sequencer';
import { TOLERANCE_CENTS } from '../../domain/scoring';
import { displayNote, hzToMidi, keyName, parseKey } from '../../domain/theory';
import { formatDay } from '../../lib/clock';
import { useAsync } from '../../lib/useAsync';
import { useApp } from '../../store/app';
import { takeRepo } from '../../store/repos';

export default function Playback() {
  const { takeId = '' } = useParams();
  const navigate = useNavigate();
  const { settings, songs } = useApp();
  const { data, reload } = useAsync(async () => {
    const take = await takeRepo.get(takeId);
    const blob = take ? await takeRepo.audio(take.audioRef) : undefined;
    return { take, blob };
  }, [takeId]);
  const take = data?.take;
  const player = useMemo(() => new TakePlayer(), []);
  useEffect(() => () => player.stop(), [player]);
  // null: the default for this take ('trio' for a trio take, else 'duet').
  const [mixChoice, setMix] = useState<Mix | null>(null);
  const [playing, setPlaying] = useState(false);
  const [compare, setCompare] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const marker = useRef<number | null>(null);
  const model = useRef<LaneModel | null>(null);
  const key = take ? parseKey(keyName(take.scoring.keyTonic, take.scoring.keyMode)) : parseKey('C');

  useEffect(() => {
    if (!take) return;
    let raf = 0;
    const voice = take.pitchTrack.map((f) => ({
      t: f.t,
      midi: f.hz && f.clarity >= 0.8 ? hzToMidi(f.hz, take.scoring.a4) : null,
    }));
    // Trio take: the other stems as hollow bars, labelled like on the practice screen.
    const others = take.trio
      ? (take.scoring.others ?? []).map((o) => ({
          notes: o.notes,
          label: o.name.replace(/stem$/, ''),
          on: true,
        }))
      : undefined;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      model.current = {
        playheadMs: 0,
        melody: take.scoring.melody,
        target: take.mode === 'vrij' ? null : take.scoring.target,
        voice,
        toleranceCents: TOLERANCE_CENTS[take.scoring.tolerance].green,
        key,
        noteNames: settings.noteNames,
        showLyrics: settings.showLyrics,
        staticView: { fromMs: -300, toMs: take.durationMs + 300 },
        marker: player.playing ? player.positionMs() : marker.current,
        others,
        // You sang the melody yourself: its band is your target.
        hideMelody: take.trio?.part === 'melodie' ? true : undefined,
      };
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [take, player, settings.noteNames, settings.showLyrics]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!data) return <p className="p-6 text-ink-2">Laden…</p>;
  if (!take)
    return (
      <div className="p-6">
        <p>
          Deze opname bestaat niet meer (oude opnames worden na {settings.keepTakesDays} dagen
          opgeruimd).
        </p>
        <Link to="/voortgang" className="inline-flex min-h-12 items-center underline">
          Naar je voortgang
        </Link>
      </div>
    );
  const song = songs.find((s) => s.id === take.songId);
  const mix: Mix = mixChoice ?? (take.trio ? 'trio' : 'duet');
  const trioVoices: TakeTrioVoices | undefined = take.trio
    ? { part: take.trio.part, others: take.scoring.others ?? [] }
    : undefined;
  const backTo = take.songId.startsWith('opwarmer:') ? '/opwarmen' : `/liedjes/${take.songId}`;

  const play = async (fromMs = 0) => {
    if (!data.blob) return;
    await audio.unlock();
    const buf = await decodeBlob(take.audioRef, data.blob);
    setPlaying(true);
    await player.play(
      buf,
      take.audioStartMs ?? -350,
      take.scoring.melody,
      take.scoring.target,
      mix,
      take.scoring.a4,
      fromMs,
      trioVoices,
    );
    setPlaying(false);
  };

  const onTap = (ms: number) => {
    if (take.mode === 'vrij') {
      marker.current = ms;
      void play(Math.max(0, ms - 500));
      return;
    }
    const n =
      take.scoring.target.find((x) => x.startMs <= ms && x.endMs > ms) ??
      take.scoring.target.reduce(
        (best, x) =>
          Math.abs((x.startMs + x.endMs) / 2 - ms) < Math.abs((best.startMs + best.endMs) / 2 - ms)
            ? x
            : best,
        take.scoring.target[0],
      );
    if (!n) return;
    marker.current = (n.startMs + n.endMs) / 2;
    const frames = take.pitchTrack.filter(
      (f) => f.hz && f.clarity >= 0.8 && f.t >= n.startMs + 100 && f.t <= n.endMs - 40,
    );
    const sung =
      frames.length >= 3
        ? frames.map((f) => hzToMidi(f.hz!, take.scoring.a4)).sort((a, b) => a - b)[
            Math.floor(frames.length / 2)
          ]
        : null;
    void audio.unlock().then(() => {
      player.stop();
      setPlaying(false);
      const notes: { midi: number; dur: number; at: number; kind: 'support' | 'melody' }[] = [
        { midi: n.pitch, dur: 0.7, at: 0, kind: 'support' },
      ];
      if (sung !== null) {
        const octave = take.score.octaveShift ?? 0;
        const s = sung - 12 * octave;
        notes.push(
          { midi: s, dur: 0.7, at: 0.85, kind: 'melody' },
          { midi: n.pitch, dur: 1.2, at: 1.7, kind: 'support' },
          { midi: s, dur: 1.2, at: 1.7, kind: 'melody' },
        );
      }
      playNow(notes, take.scoring.a4);
    });
    const cents =
      sung !== null
        ? Math.round((sung - 12 * (take.score.octaveShift ?? 0) - n.pitch) * 100)
        : null;
    setCompare(
      `${n.lyric ? `Op *${n.lyric.replace(/[-.,;:!?]/g, '')}*: ` : ''}doel ${displayNote(n.pitch, key, settings.noteNames, true)}${n.why ? ` (${n.why.split(' · ')[0]})` : ''}` +
        (sung !== null
          ? `, jij ${displayNote(Math.round(sung - 12 * (take.score.octaveShift ?? 0)), key, settings.noteNames, true)} (${cents! > 0 ? '+' : ''}${cents} cent). Je hoort doel, jij, en samen.`
          : ', hier hoorde ik je niet.'),
    );
  };

  return (
    <div className="theme-dark fixed inset-0 flex flex-col bg-bg text-ink">
      <header className="safe-top flex items-center gap-1 px-2 py-1">
        <Link
          to={backTo}
          aria-label="Terug"
          className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-ui hover:bg-surface-2"
        >
          <ArrowLeft aria-hidden />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-bold">Terugluisteren</h1>
          <p className="truncate text-sm text-ink-2">
            {song?.title ?? (take.songId.startsWith('opwarmer:') ? 'Opwarmer' : 'Liedje')} ·{' '}
            {formatDay(take.day)}{' '}
            {new Date(take.at).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}
            {take.bestOfDay ? ' · beste van de dag' : ''}
          </p>
        </div>
      </header>
      <div className="relative min-h-0 flex-1">
        <NoteLane
          model={model}
          onTap={onTap}
          label="Je opname op de notenbaan. Tik op een noot om doel en jouw noot te horen."
        />
      </div>
      <section className="border-t border-line px-4 py-3" aria-live="polite">
        <div className="flex flex-wrap items-center gap-3">
          <VerdictMark verdict={take.verdict} />
          <p className="text-xl font-bold">
            {VERDICT_WORD[take.verdict]} <span className="text-ink-2">· {take.score.total}</span>
          </p>
        </div>
        {compare ? (
          <CoachText text={compare} className="mt-1" />
        ) : take.tipText ? (
          <CoachText text={take.tipText} className="mt-1 text-ink-2" />
        ) : null}
        <p className="mt-1 text-sm text-ink-2">
          Tik op een noot in de baan om de doelnoot en jouw noot te vergelijken.
        </p>
      </section>
      <nav
        className="safe-bottom flex flex-col gap-3 border-t border-line px-3 pt-2"
        aria-label="Terugluisteren"
      >
        <Segmented<Mix>
          label="Wat je hoort"
          value={mix}
          options={[
            take.trio
              ? { value: 'trio', label: 'Jij + de andere twee' }
              : { value: 'duet', label: 'Jij + melodie' },
            { value: 'jij', label: 'Alleen jij' },
            ...(take.mode === 'vrij' ? [] : [{ value: 'doel' as Mix, label: 'Jij + doelstem' }]),
          ]}
          onChange={(v) => {
            setMix(v);
            player.stop();
            setPlaying(false);
          }}
        />
        <div className="flex items-center justify-between gap-2">
          <Button
            variant="ghost"
            onClick={() => void takeRepo.setPinned(take.id, !take.pinned).then(reload)}
            aria-pressed={take.pinned}
          >
            {take.pinned ? <PinOff aria-hidden size={18} /> : <Pin aria-hidden size={18} />}
            {take.pinned ? 'Vastgepind' : 'Vastpinnen'}
          </Button>
          <button
            type="button"
            onClick={() => (playing ? (player.stop(), setPlaying(false)) : void play())}
            className="inline-flex min-h-14 min-w-32 items-center justify-center gap-2 rounded-ui bg-accent px-6 text-lg font-bold text-on-accent"
          >
            {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
            {playing ? 'Stop' : 'Luister'}
          </button>
          {confirm ? (
            <Button
              variant="danger"
              onClick={() => void takeRepo.remove(take.id).then(() => navigate(-1))}
            >
              Echt wissen
            </Button>
          ) : (
            <Button variant="ghost" onClick={() => setConfirm(true)} aria-label="Opname wissen">
              <Trash2 aria-hidden size={18} />
            </Button>
          )}
        </div>
      </nav>
    </div>
  );
}
