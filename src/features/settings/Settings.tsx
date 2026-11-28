/**
 * Instellingen: stembereik, latentie, koptelefoon, tolerantie, stemtoon,
 * nootnamen, steunstem, gesproken tips, opslag en mijn data.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, PageHeader, Segmented, Slider, Toggle } from '../../components/ui';
import { noteName } from '../../domain/theory';
import type { OutputType, Settings } from '../../domain/types';
import { isAndroidApp, SaveTooLargeError, saveFile } from '../../lib/platform';
import { useAsync } from '../../lib/useAsync';
import { useApp, VOICE_TYPES } from '../../store/app';
import { exportAll, importAll, requestPersistence, storageUse, wipeAll } from '../../store/repos';
import { CalibrationPanel, RangePanel } from '../onboarding/Calibration';

const OUTPUT_LABEL: Record<OutputType, string> = {
  bedraad: 'koptelefoon met draad',
  bluetooth: 'bluetooth',
  speaker: 'zonder koptelefoon',
};

const STEP_PRESETS: { label: string; steps: number[] }[] = [
  { label: '100 → 60 → 30 → 0', steps: [1, 0.6, 0.3, 0] },
  { label: '100 → 50 → 0', steps: [1, 0.5, 0] },
  { label: '100 → 70 → 40 → 20 → 0', steps: [1, 0.7, 0.4, 0.2, 0] },
];

function mb(bytes: number) {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export default function SettingsPage() {
  const { settings, profile, updateSettings, updateProfile, load } = useApp();
  const { data: use, reload } = useAsync(() => storageUse(), []);
  const [wipeStep, setWipeStep] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) =>
    updateSettings({ [k]: v } as Partial<Settings>);

  const doExport = async () => {
    try {
      const blob = await exportAll();
      const name = `demunnik-backup-${new Date().toISOString().slice(0, 10)}.json`;
      const route = await saveFile(name, 'application/json', blob);
      setMsg(
        route === 'android'
          ? 'Kies waar je de back-up bewaart. Let op: dit bestand bevat opnames van je stem.'
          : 'Back-up gemaakt. Let op: dit bestand bevat opnames van je stem.',
      );
    } catch (err) {
      setMsg(
        err instanceof SaveTooLargeError
          ? `De back-up is te groot om in de app te bewaren (${mb(err.size)}; tot ${mb(err.limit)} lukt het). Verwijder opnames die je niet meer nodig hebt en probeer het opnieuw.`
          : `Exporteren lukte niet: ${(err as Error).message}`,
      );
    }
  };

  return (
    <div>
      <PageHeader title="Instellingen" />
      <div className="flex flex-col gap-5 p-4">
        <Card className="flex flex-col gap-3">
          <h2 className="text-lg font-bold">Stem</h2>
          <p>
            Bereik: {noteName(profile.lowest, false, true)} tot{' '}
            {noteName(profile.highest, false, true)}
            {profile.voiceType
              ? ` (${VOICE_TYPES.find((v) => v.id === profile.voiceType)?.label ?? profile.voiceType})`
              : ''}
          </p>
          <RangePanel compact />
        </Card>

        <Card className="flex flex-col gap-4">
          <h2 className="text-lg font-bold">Koptelefoon en vertraging</h2>
          <Segmented<OutputType>
            label="Waarmee luister je?"
            value={settings.outputType}
            options={[
              { value: 'bedraad', label: 'Koptelefoon met draad' },
              { value: 'bluetooth', label: 'Bluetooth' },
              { value: 'speaker', label: 'Geen koptelefoon' },
            ]}
            onChange={(v) => set('outputType', v)}
          />
          <CalibrationPanel />
          <Slider
            label={`Vertraging (${OUTPUT_LABEL[settings.outputType]})`}
            value={profile.latencyMs[settings.outputType]}
            min={0}
            max={500}
            step={5}
            format={(v) => `${v} ms`}
            onChange={(v) =>
              updateProfile({ latencyMs: { ...profile.latencyMs, [settings.outputType]: v } })
            }
          />
        </Card>

        <Card className="flex flex-col gap-4">
          <h2 className="text-lg font-bold">Beoordeling</h2>
          <Segmented
            label="Tolerantie"
            value={settings.tolerance}
            options={[
              { value: 'streng', label: 'Streng ±15 cent' },
              { value: 'normaal', label: 'Normaal ±25' },
              { value: 'mild', label: 'Mild ±35' },
            ]}
            onChange={(v) => set('tolerance', v)}
          />
          <Slider
            label="Stemtoon A"
            value={settings.a4}
            min={430}
            max={450}
            step={1}
            format={(v) => `${v} Hz`}
            onChange={(v) => set('a4', v)}
          />
          <Segmented
            label="Nootnamen"
            value={settings.noteNames}
            options={[
              { value: 'letters', label: 'C D E' },
              { value: 'solmisatie', label: 'do re mi' },
            ]}
            onChange={(v) => set('noteNames', v)}
          />
        </Card>

        <Card className="flex flex-col gap-4">
          <h2 className="text-lg font-bold">Leerlus</h2>
          <Segmented
            label="Steunstem"
            value={
              STEP_PRESETS.find((p) => p.steps.join() === settings.supportSteps.join())?.label ??
              STEP_PRESETS[0].label
            }
            options={STEP_PRESETS.map((p) => ({ value: p.label, label: p.label }))}
            onChange={(v) => set('supportSteps', STEP_PRESETS.find((p) => p.label === v)!.steps)}
          />
          <Segmented
            label="Beheerst na"
            value={String(settings.masteryStreak)}
            options={[2, 3, 4, 5].map((n) => ({ value: String(n), label: `${n}× Raak` }))}
            onChange={(v) => set('masteryStreak', Number(v))}
          />
          <Segmented
            label="Voorbeelden vooraf"
            value={String(settings.demoCount)}
            options={[0, 1, 2].map((n) => ({
              value: String(n),
              label: n === 0 ? 'Geen' : `${n}×`,
            }))}
            onChange={(v) => set('demoCount', Number(v))}
          />
          <Segmented
            label="Fraselengte"
            value={settings.phraseLength}
            options={[
              { value: 'kort', label: 'Kort (2–4 s)' },
              { value: 'regel', label: 'Een regel (8–10 s)' },
              { value: 'couplet', label: 'Couplet' },
            ]}
            onChange={(v) => set('phraseLength', v)}
          />
          <Toggle label="Aftellen" checked={settings.countIn} onChange={(v) => set('countIn', v)} />
          <Toggle
            label="Inzetnoot"
            checked={settings.startNote}
            onChange={(v) => set('startNote', v)}
            hint="Vóór elke poging klinkt zacht je eerste noot."
          />
          <Toggle
            label="Automatisch doorgaan"
            checked={settings.autoContinue}
            onChange={(v) => set('autoContinue', v)}
          />
          <Toggle
            label="Gesproken tips"
            checked={settings.spokenTips}
            onChange={(v) => set('spokenTips', v)}
            hint="Standaard uit. Alleen met een Nederlandse stem die op je apparaat zelf draait; anders blijft het bij tekst."
          />
          <Slider
            label="Pauzehint na"
            value={settings.pauseHintMinutes}
            min={10}
            max={60}
            step={5}
            format={(v) => `${v} min`}
            onChange={(v) => set('pauseHintMinutes', v)}
          />
        </Card>

        <Card className="flex flex-col gap-4">
          <h2 className="text-lg font-bold">Weergave</h2>
          <Segmented
            label="Thema"
            value={settings.theme}
            options={[
              { value: 'systeem', label: 'Systeem' },
              { value: 'licht', label: 'Licht' },
              { value: 'donker', label: 'Donker' },
            ]}
            onChange={(v) => set('theme', v)}
          />
          <Toggle
            label="Experimenteel: eigen audiobestand"
            checked={settings.experimentalAudio}
            onChange={(v) => set('experimentalAudio', v)}
            hint="Een eigen opname als begeleiding, met automatische tempo- en akkoordherkenning."
          />
        </Card>

        <Card className="flex flex-col gap-3">
          <h2 className="text-lg font-bold">Opslag en mijn data</h2>
          {use && (
            <p className="text-ink-2">
              In gebruik: {mb(use.usage)} (opnames {mb(use.audioBytes)})
              {use.quota ? ` van ${mb(use.quota)}` : ''}. Opslag{' '}
              {use.persisted
                ? 'is beschermd tegen opruimen'
                : isAndroidApp()
                  ? 'kan bij weinig vrije ruimte worden opgeruimd'
                  : 'kan door de browser worden opgeruimd'}
              .
            </p>
          )}
          {use && !use.persisted && (
            <Button onClick={() => void requestPersistence().then(reload)}>
              Vraag blijvende opslag aan
            </Button>
          )}
          <Segmented
            label="Overige opnames bewaren"
            value={String(settings.keepTakesDays)}
            options={[3, 7, 14, 30].map((d) => ({ value: String(d), label: `${d} dagen` }))}
            onChange={(v) => set('keepTakesDays', Number(v))}
          />
          <p className="text-sm text-ink-2">
            De beste opname van elke dag en vastgepinde opnames blijven altijd.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void doExport()}>Exporteren</Button>
            <label className="inline-flex min-h-12 cursor-pointer items-center rounded-ui border border-line bg-surface-2 px-5 font-semibold">
              Importeren
              <input
                type="file"
                accept="application/json,.json"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  void importAll(f, 'samenvoegen')
                    .then((r) => {
                      setMsg(`Geïmporteerd: ${r.songs} liedjes en ${r.takes} opnames.`);
                      return load();
                    })
                    .catch((err: Error) => setMsg(`Importeren lukte niet: ${err.message}`));
                }}
              />
            </label>
          </div>
          {wipeStep === 0 && (
            <Button variant="danger" onClick={() => setWipeStep(1)}>
              Alles wissen
            </Button>
          )}
          {wipeStep === 1 && (
            <div className="flex flex-wrap items-center gap-2">
              <span>Alle liedjes, opnames en voortgang wissen?</span>
              <Button variant="danger" onClick={() => setWipeStep(2)}>
                Ja
              </Button>
              <Button onClick={() => setWipeStep(0)}>Nee</Button>
            </div>
          )}
          {wipeStep === 2 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold">Zeker weten? Dit kan niet ongedaan worden gemaakt.</span>
              <Button
                variant="danger"
                onClick={() =>
                  void wipeAll().then(async () => {
                    setWipeStep(0);
                    setMsg('Alles is gewist.');
                    await load();
                  })
                }
              >
                Definitief wissen
              </Button>
              <Button onClick={() => setWipeStep(0)}>Annuleren</Button>
            </div>
          )}
          {msg && (
            <p role="status" className="font-semibold">
              {msg}
            </p>
          )}
        </Card>

        <Link to="/over" className="min-h-12 content-center font-semibold text-accent underline">
          Over De Munnik: privacy, auteursrecht en licenties
        </Link>
      </div>
    </div>
  );
}
