/**
 * Nieuw liedje (briefing §10.2): inzingen, akkoordenblad plakken, MIDI of
 * MusicXML, en (experimenteel) een eigen audiobestand. All data stays local.
 */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FileMusic, Mic, ClipboardPaste, AudioLines } from 'lucide-react';
import { Button, Card, PageHeader, Segmented, Toggle } from '../../components/ui';
import { autoSections } from '../../domain/phrasing';
import { STYLE_PRESETS } from '../../domain/songview';
import { explainLine } from '../../domain/explain';
import { songEnd } from '../../domain/timeline';
import type { ChordEvent, HarmonyLine, Note, Song } from '../../domain/types';
import { uid, clock } from '../../lib/clock';
import { parseChordSheet, type ChordSheetResult } from '../../import/chordsheet';
import { buildFromMidi, guessMelodyTrack, parseMidi, type ParsedMidi } from '../../import/midi';
import { parseMusicXml, xmlFromFile, type ParsedXml } from '../../import/musicxml';
import { analyseAudio } from '../../import/audiofile';
import { audio } from '../../audio/engine';
import { db } from '../../store/db';
import { useApp } from '../../store/app';
import { SingIn } from './SingIn';

type Route = 'kies' | 'inzingen' | 'plakken' | 'bestand' | 'audio';

function baseSong(title: string, artist: string, preset: string): Song {
  return {
    id: uid('lied'),
    title: title.trim() || 'Nieuw liedje',
    artist: artist.trim() || undefined,
    origin: 'eigen',
    publicDomain: false,
    key: 'C',
    meter: [4, 4],
    bpm: 100,
    melody: [],
    chords: [],
    sections: [],
    harmonies: [],
    stylePreset: preset || undefined,
    transpose: 0,
    createdAt: clock.now().toISOString(),
  };
}

function withSections(song: Song): Song {
  if (song.sections.length) return song;
  const sections = autoSections(song);
  return { ...song, sections };
}

export default function NewSong() {
  const navigate = useNavigate();
  const { saveSong, settings } = useApp();
  const [route, setRoute] = useState<Route>('kies');
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [preset, setPreset] = useState('');
  const [meter, setMeter] = useState<'4/4' | '3/4' | '6/8'>('4/4');
  const [bpm, setBpm] = useState(100);
  const [err, setErr] = useState<string | null>(null);
  const [sheet, setSheet] = useState('');
  const [perBar, setPerBar] = useState<'1' | '2'>('1');
  const [keepLyrics, setKeepLyrics] = useState(false);
  const [parsed, setParsed] = useState<ChordSheetResult | null>(null);
  const [midi, setMidi] = useState<ParsedMidi | null>(null);
  const [xml, setXml] = useState<ParsedXml | null>(null);
  const [melTrack, setMelTrack] = useState<string>('');
  /** extra (D37): every track to import as a voice of its own, in file order. */
  const [harmTracks, setHarmTracks] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const meterTuple = meter.split('/').map(Number) as [number, number];

  const save = async (song: Song, next: 'bewerken' | 'melodie' = 'bewerken') => {
    await saveSong(song);
    navigate(`/liedjes/${song.id}/bewerken${next === 'melodie' ? '?stap=melodie' : ''}`, {
      replace: true,
    });
  };

  /** The tracks of the chosen file; all but the melody can become voices (D37). */
  const trackOptions = midi
    ? midi.tracks.filter((t) => !t.drums).map((t) => ({ id: String(t.index), label: t.name }))
    : xml
      ? xml.tracks.map((t) => ({ id: t.id, label: t.name }))
      : [];
  const voiceOptions = trackOptions.filter((o) => o.id !== melTrack);
  /** Each chosen track a voice of its own, named after the track (D37). */
  const importedVoices = (
    voices: { id: string; notes: Note[] }[],
    melody: Note[],
    chords: ChordEvent[],
  ): HarmonyLine[] =>
    voices
      .filter((v) => v.notes.length)
      .map((v, i) => ({
        id: uid('lijn'),
        kind: 'eigen',
        source: 'import',
        name:
          trackOptions.find((o) => o.id === v.id)?.label.trim() || `Geïmporteerde stem ${i + 1}`,
        notes: explainLine(v.notes, melody, chords),
      }));

  const meta = (
    <Card className="flex flex-col gap-3">
      <label className="flex flex-col gap-1">
        <span className="text-sm font-semibold text-ink-2">Titel</span>
        <input
          className="min-h-12 rounded-ui border border-line bg-surface px-3"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm font-semibold text-ink-2">Artiest (optioneel)</span>
        <input
          className="min-h-12 rounded-ui border border-line bg-surface px-3"
          value={artist}
          onChange={(e) => setArtist(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm font-semibold text-ink-2">Stijl van de tweede stem</span>
        <select
          className="min-h-12 rounded-ui border border-line bg-surface px-3"
          value={preset}
          onChange={(e) => setPreset(e.target.value)}
        >
          <option value="">Automatisch</option>
          {Object.entries(STYLE_PRESETS).map(([id, p]) => (
            <option key={id} value={id}>
              {p.label}
            </option>
          ))}
        </select>
        {preset && <span className="text-sm text-ink-2">{STYLE_PRESETS[preset].explain}</span>}
      </label>
    </Card>
  );

  return (
    <div>
      <PageHeader
        title="Nieuw liedje"
        back={route === 'kies' ? '/liedjes' : undefined}
        right={
          route !== 'kies' ? (
            <Button variant="ghost" onClick={() => setRoute('kies')}>
              Andere route
            </Button>
          ) : undefined
        }
      />
      <div className="flex flex-col gap-4 p-4">
        <p className="text-sm text-ink-2">
          Voor eigen gebruik: wat je invoert blijft op dit apparaat en wordt nooit gedeeld.
        </p>
        {route === 'kies' && (
          <div className="grid gap-3">
            <RouteCard
              icon={<Mic aria-hidden />}
              title="Melodie inzingen"
              text="Zing de hoofdmelodie in op een klik; de app maakt er noten van. De snelste route."
              onClick={() => setRoute('inzingen')}
            />
            <RouteCard
              icon={<ClipboardPaste aria-hidden />}
              title="Akkoordenblad plakken"
              text="Plak tekst met akkoorden erboven, of ChordPro. Daarna zing je de melodie in, met de akkoorden als begeleiding."
              onClick={() => setRoute('plakken')}
            />
            <RouteCard
              icon={<FileMusic aria-hidden />}
              title="MIDI of MusicXML"
              text="Een eigen bestand, bijvoorbeeld een export uit MuseScore. Kies welk spoor de melodie is."
              onClick={() => setRoute('bestand')}
            />
            {settings.experimentalAudio && (
              <RouteCard
                icon={<AudioLines aria-hidden />}
                title="Eigen audiobestand (experimenteel)"
                text="Een opname uit je eigen collectie als begeleiding. De app schat tempo en akkoorden."
                onClick={() => setRoute('audio')}
              />
            )}
          </div>
        )}

        {route === 'inzingen' && (
          <>
            {meta}
            <Card className="flex flex-col gap-3">
              <Segmented
                label="Maatsoort"
                value={meter}
                options={['4/4', '3/4', '6/8'].map((m) => ({ value: m as '4/4', label: m }))}
                onChange={setMeter}
              />
              <label className="flex flex-col gap-1">
                <span className="text-sm font-semibold text-ink-2">Tempo: {bpm} bpm</span>
                <input
                  type="range"
                  min={50}
                  max={180}
                  value={bpm}
                  onChange={(e) => setBpm(Number(e.target.value))}
                  className="h-12 accent-[var(--accent)]"
                />
              </label>
              <SingIn
                bpm={bpm}
                meter={meterTuple}
                chords={[]}
                label="Zing de hoofdmelodie in."
                onDone={(r) => {
                  const s: Song = {
                    ...baseSong(title, artist, preset),
                    key: r.key,
                    meter: meterTuple,
                    bpm,
                    melody: r.notes,
                  };
                  void save(withSections(s));
                }}
              />
            </Card>
          </>
        )}

        {route === 'plakken' && (
          <>
            {meta}
            <Card className="flex flex-col gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-sm font-semibold text-ink-2">Akkoordenblad of ChordPro</span>
                <textarea
                  className="min-h-56 rounded-ui border border-line bg-surface p-3 font-mono text-base"
                  value={sheet}
                  placeholder={
                    '[Refrein]\nF        F       G7\nGuantanamera …\nC        F       G7'
                  }
                  onChange={(e) => {
                    setSheet(e.target.value);
                    setParsed(null);
                  }}
                />
              </label>
              <Segmented
                label="Maatsoort"
                value={meter}
                options={['4/4', '3/4', '6/8'].map((m) => ({ value: m as '4/4', label: m }))}
                onChange={setMeter}
              />
              <Segmented
                label="Akkoorden per maat (zonder | in het blad)"
                value={perBar}
                options={[
                  { value: '1', label: 'Eén' },
                  { value: '2', label: 'Twee' },
                ]}
                onChange={setPerBar}
              />
              <Toggle
                label="Alleen akkoorden bewaren"
                checked={!keepLyrics}
                onChange={(v) => setKeepLyrics(!v)}
                hint="De tekst wordt dan niet opgeslagen."
              />
              <Button
                onClick={() => {
                  const r = parseChordSheet(sheet, {
                    meter: meterTuple,
                    chordsPerBar: perBar === '2' ? 2 : 1,
                    keepLyrics,
                  });
                  setParsed(r);
                  if (r.title && !title) setTitle(r.title);
                  if (r.artist && !artist) setArtist(r.artist);
                }}
              >
                Lees het blad
              </Button>
              {parsed && (
                <div className="flex flex-col gap-2">
                  {parsed.warnings.map((w) => (
                    <p key={w} className="font-semibold text-miss">
                      {w}
                    </p>
                  ))}
                  <p>
                    {parsed.chords.length} akkoordwisselingen in {parsed.bars} maten, toonsoort{' '}
                    {parsed.key}.
                  </p>
                  <ul className="text-ink-2">
                    {parsed.sections.map((s) => (
                      <li key={s.id}>
                        {s.label}:{' '}
                        {Math.round((s.end - s.start) / (meterTuple[0] * (4 / meterTuple[1])))}{' '}
                        maten
                      </li>
                    ))}
                  </ul>
                  {parsed.chords.length > 0 && (
                    <Button
                      variant="primary"
                      onClick={() => {
                        const s: Song = {
                          ...baseSong(
                            title || parsed.title || '',
                            artist || parsed.artist || '',
                            preset,
                          ),
                          key: parsed.key,
                          meter: parsed.meter,
                          bpm: parsed.bpm ?? bpm,
                          chords: parsed.chords,
                          sections: parsed.sections,
                          lyricsLines: keepLyrics ? parsed.lyrics : undefined,
                        };
                        void save(s, 'melodie');
                      }}
                    >
                      Bewaren en melodie inzingen
                    </Button>
                  )}
                </div>
              )}
            </Card>
          </>
        )}

        {route === 'bestand' && (
          <>
            {meta}
            <Card className="flex flex-col gap-3">
              <label className="inline-flex min-h-12 cursor-pointer items-center justify-center rounded-ui border border-line bg-surface-2 px-5 font-semibold">
                Kies een .mid, .musicxml, .xml of .mxl
                <input
                  type="file"
                  accept=".mid,.midi,.musicxml,.xml,.mxl,audio/midi"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    setErr(null);
                    setMidi(null);
                    setXml(null);
                    void f.arrayBuffer().then((buf) => {
                      try {
                        if (/\.midi?$/i.test(f.name)) {
                          const p = parseMidi(buf);
                          setMidi(p);
                          const g = guessMelodyTrack(p);
                          setMelTrack(g !== null ? String(g) : '');
                          // MIDI tracks are often instruments: no voices chosen until you tick them.
                          setHarmTracks([]);
                          if (!title) setTitle(p.title || f.name.replace(/\.[^.]+$/, ''));
                        } else {
                          const p = parseMusicXml(xmlFromFile(f.name, buf));
                          setXml(p);
                          setMelTrack(p.tracks[0]?.id ?? '');
                          // MusicXML parts are sung voices: all of them, the melody aside.
                          setHarmTracks(p.tracks.slice(1).map((t) => t.id));
                          if (!title) setTitle(p.title || f.name.replace(/\.[^.]+$/, ''));
                          if (!artist && p.composer) setArtist(p.composer);
                        }
                      } catch (ex) {
                        setErr((ex as Error).message || 'Dit bestand kon ik niet lezen.');
                      }
                    });
                  }}
                />
              </label>
              {err && <p className="font-semibold text-miss">{err}</p>}
              {(midi || xml) && (
                <>
                  <label className="flex flex-col gap-1">
                    <span className="text-sm font-semibold text-ink-2">Melodie</span>
                    <select
                      className="min-h-12 rounded-ui border border-line bg-surface px-3"
                      value={melTrack}
                      onChange={(e) => {
                        setMelTrack(e.target.value);
                        setHarmTracks((h) => h.filter((id) => id !== e.target.value));
                      }}
                    >
                      {(midi
                        ? midi.tracks
                            .filter((t) => !t.drums)
                            .map((t) => ({
                              id: String(t.index),
                              label: `${t.name} (${t.noteCount} noten)`,
                            }))
                        : xml!.tracks.map((t) => ({
                            id: t.id,
                            label: `${t.name} (${t.noteCount} noten)`,
                          }))
                      ).map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <fieldset className="flex flex-col gap-1">
                    <legend className="text-sm font-semibold text-ink-2">
                      Stemmen om te oefenen
                    </legend>
                    <p className="text-sm text-ink-2">
                      Elk aangevinkt spoor wordt een eigen tweede stem. Op de liedpagina kies je
                      welke je oefent.
                    </p>
                    {voiceOptions.length === 0 && (
                      <p className="text-sm text-ink-2">Dit bestand heeft geen andere sporen.</p>
                    )}
                    {voiceOptions.map((o) => (
                      <label key={o.id} className="flex min-h-12 cursor-pointer items-center gap-3">
                        <input
                          type="checkbox"
                          checked={harmTracks.includes(o.id)}
                          onChange={(e) =>
                            setHarmTracks((h) =>
                              e.target.checked
                                ? voiceOptions
                                    .map((x) => x.id)
                                    .filter((id) => id === o.id || h.includes(id))
                                : h.filter((id) => id !== o.id),
                            )
                          }
                          className="h-6 w-6 shrink-0 accent-[var(--accent)]"
                        />
                        <span>{o.label}</span>
                      </label>
                    ))}
                  </fieldset>
                  <Button
                    variant="primary"
                    onClick={() => {
                      let s = baseSong(title, artist, preset);
                      if (midi) {
                        const r = buildFromMidi(midi, Number(melTrack), harmTracks.map(Number));
                        s = {
                          ...s,
                          melody: r.melody,
                          chords: r.chords,
                          key: r.key,
                          bpm: r.bpm,
                          meter: r.meter,
                        };
                        s.harmonies = importedVoices(
                          harmTracks.map((id, i) => ({ id, notes: r.harmonies[i] ?? [] })),
                          r.melody,
                          r.chords,
                        );
                      } else if (xml) {
                        const mel = xml.notesOf(melTrack);
                        s = {
                          ...s,
                          melody: mel,
                          chords: xml.chords,
                          key: xml.key,
                          bpm: xml.bpm,
                          meter: xml.meter,
                        };
                        s.harmonies = importedVoices(
                          harmTracks.map((id) => ({ id, notes: xml.notesOf(id) })),
                          mel,
                          xml.chords,
                        );
                      }
                      if (!s.melody.length) return setErr('Dit spoor heeft geen noten.');
                      void save(withSections(s));
                    }}
                  >
                    Liedje maken
                  </Button>
                </>
              )}
            </Card>
          </>
        )}

        {route === 'audio' && (
          <>
            {meta}
            <Card className="flex flex-col gap-3">
              <p>
                Experimenteel. De app laadt het bestand lokaal, schat tempo en akkoorden, en
                gebruikt het als begeleiding. De melodie zing je daarna zelf in.
              </p>
              <label className="inline-flex min-h-12 cursor-pointer items-center justify-center rounded-ui border border-line bg-surface-2 px-5 font-semibold">
                {busy ? 'Bezig met analyseren…' : 'Kies een audiobestand'}
                <input
                  type="file"
                  accept="audio/*"
                  className="sr-only"
                  disabled={busy}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    setBusy(true);
                    setErr(null);
                    void (async () => {
                      try {
                        await audio.unlock();
                        const ctx = audio.ensure();
                        const buf = await ctx.decodeAudioData(await f.arrayBuffer());
                        const mono = buf.getChannelData(0);
                        const a = analyseAudio(mono, buf.sampleRate, meterTuple[0] === 3 ? 3 : 4);
                        const audioId = uid('eigenaudio');
                        await db().audio.put({
                          id: audioId,
                          blob: f,
                          mime: f.type || 'audio/mpeg',
                          bytes: f.size,
                        });
                        const s: Song = {
                          ...baseSong(title || f.name.replace(/\.[^.]+$/, ''), artist, preset),
                          bpm: a.bpm,
                          meter: meterTuple,
                          chords: a.chords,
                          audioRef: audioId,
                          audioOffsetMs: a.firstBeatMs,
                          notesForUser: `Tempo geschat op ${a.bpm} bpm; eerste tel op ${(a.firstBeatMs / 1000).toFixed(2)} s. Controleer en zing de melodie in.`,
                        };
                        const end = Math.max(
                          songEnd(s),
                          Math.floor(a.durationMs / 1000 / (60 / a.bpm)),
                        );
                        s.sections = [
                          { id: 'heel', label: 'Heel lied', start: 0, end, phrases: [] },
                        ];
                        void save(s, 'melodie');
                      } catch {
                        setErr('Dit audiobestand kon ik niet openen.');
                      } finally {
                        setBusy(false);
                      }
                    })();
                  }}
                />
              </label>
              {err && <p className="font-semibold text-miss">{err}</p>}
            </Card>
          </>
        )}
      </div>
    </div>
  );
}

function RouteCard({
  icon,
  title,
  text,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  text: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-20 items-start gap-3 rounded-ui border border-line bg-surface p-4 text-left hover:border-accent"
    >
      <span className="mt-1 text-accent">{icon}</span>
      <span>
        <span className="block text-lg font-bold">{title}</span>
        <span className="block text-ink-2">{text}</span>
      </span>
    </button>
  );
}
