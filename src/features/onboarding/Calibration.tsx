/**
 * Shared calibration panels: headphone check, latency measurement and the
 * voice range test (used in onboarding and settings).
 */
import { useEffect, useState } from 'react';
import { Button, MicMeter, Segmented } from '../../components/ui';
import { audio } from '../../audio/engine';
import { headphoneCheck, holdNote, measureLatency } from '../../audio/calibrate';
import { mic } from '../../audio/mic';
import { micProblemText } from '../../lib/platform';
import { hzToMidi, noteName } from '../../domain/theory';
import { useApp, VOICE_TYPES } from '../../store/app';

async function ensureAudio(): Promise<string | null> {
  const ok = await audio.unlock();
  if (!ok) return 'Ik kan geen geluid afspelen. Tik nog eens.';
  const m = await mic.open();
  if (!m.ok)
    return micProblemText(
      m.error,
      m.error === 'geen-toestemming'
        ? 'Ik mag de microfoon niet gebruiken. Geef toestemming in je browser.'
        : 'De microfoon werkt hier niet.',
    );
  return null;
}

export function useMicLevel(): number {
  const [level, setLevel] = useState(0);
  useEffect(() => mic.onFrames((_f, l) => setLevel(l)), []);
  // Free the microphone when leaving the calibration panels.
  useEffect(() => () => mic.scheduleClose(4000), []);
  return level;
}

export function CalibrationPanel() {
  const { settings, profile, updateProfile, updateSettings } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const level = useMicLevel();

  const runCheck = async () => {
    const err = await ensureAudio();
    if (err) return setMsg(err);
    setBusy('check');
    setMsg('Ik speel drie tonen en luister of de microfoon ze hoort…');
    const r = await headphoneCheck();
    setBusy(null);
    if (r.leaking) {
      setMsg(
        'Ik hoor de begeleiding via je microfoon. Gebruik een koptelefoon voor de beste feedback, of kies "Geen koptelefoon": dan zwijgt de begeleiding terwijl je zingt.',
      );
    } else setMsg('Goed: de microfoon hoort de begeleiding niet. Je koptelefoon werkt.');
  };

  const runLatency = async (mode: 'meezingen' | 'automatisch') => {
    const err = await ensureAudio();
    if (err) return setMsg(err);
    setBusy(mode);
    setMsg(
      mode === 'meezingen'
        ? 'Na vier tikken: zing kort "ta" precies op elke volgende tik (acht keer).'
        : 'Zet het volume aan en houd de telefoon vrij. Ik meet zelf…',
    );
    const r = await measureLatency(mode);
    setBusy(null);
    if (!r.ok) {
      setMsg(
        `Dat lukte niet goed (${r.matched} van 8 tikken gevonden). Probeer het nog eens, iets duidelijker op de tik.`,
      );
      return;
    }
    const type = mode === 'automatisch' ? 'speaker' : settings.outputType;
    updateProfile({
      latencyMs: {
        ...profile.latencyMs,
        [type]: Math.max(0, r.latencyMs),
        ...(mode === 'automatisch' && profile.latencyMeasured?.bedraad !== true
          ? { bedraad: Math.max(0, r.latencyMs) }
          : {}),
      },
      latencyMeasured: { ...profile.latencyMeasured, [type]: true },
    });
    setMsg(
      `Gemeten: ${r.latencyMs} ms vertraging (spreiding ${r.spreadMs} ms). Opname en begeleiding liggen nu gelijk.`,
    );
  };

  return (
    <div className="flex flex-col gap-3">
      <MicMeter level={level} />
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void runCheck()} disabled={!!busy}>
          Koptelefooncheck
        </Button>
        <Button onClick={() => void runLatency('meezingen')} disabled={!!busy}>
          Vertraging meten (meezingen)
        </Button>
        <Button onClick={() => void runLatency('automatisch')} disabled={!!busy}>
          Automatisch meten (luidspreker)
        </Button>
      </div>
      {settings.outputType === 'bluetooth' && (
        <p className="text-sm text-ink-2">
          Bluetooth geeft vaak flinke vertraging. Een koptelefoon met draad werkt het best; meten
          corrigeert een vaste vertraging.
        </p>
      )}
      {msg && (
        <p role="status" className="font-semibold">
          {msg}
        </p>
      )}
      {msg?.includes('Geen koptelefoon') && settings.outputType !== 'speaker' && (
        <Button onClick={() => updateSettings({ outputType: 'speaker' })}>
          Kies "Geen koptelefoon"
        </Button>
      )}
    </div>
  );
}

export function RangePanel({ compact = false }: { compact?: boolean }) {
  const { profile, updateProfile } = useApp();
  useEffect(() => () => mic.scheduleClose(4000), []);
  const [step, setStep] = useState<'idle' | 'laag' | 'hoog'>('idle');
  const [live, setLive] = useState<number | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [low, setLow] = useState<number | null>(null);

  const sing = async (which: 'laag' | 'hoog') => {
    const err = await ensureAudio();
    if (err) return setMsg(err);
    setStep(which);
    setMsg(
      which === 'laag'
        ? 'Zing je laagste comfortabele toon op "aa" en houd hem drie seconden vast.'
        : 'Zing nu je hoogste comfortabele toon en houd hem drie seconden vast.',
    );
    const m = await holdNote(3200, (hz) => setLive(hz ? hzToMidi(hz) : null));
    setStep('idle');
    setLive(null);
    if (m === null) return setMsg('Ik hoorde geen duidelijke toon. Nog eens?');
    const midi = Math.round(m);
    if (which === 'laag') {
      setLow(midi);
      setMsg(`Laagste: ${noteName(midi, false, true)}. Nu je hoogste toon.`);
    } else {
      const lo = low ?? profile.lowest;
      if (midi - lo < 7)
        return setMsg('Dat is een klein bereik. Probeer het nog eens, of kies je stemsoort.');
      updateProfile({ lowest: lo, highest: midi, voiceType: undefined });
      setMsg(
        `Je bereik: ${noteName(lo, false, true)} tot ${noteName(midi, false, true)}. De app legt de tweede stemmen daarbinnen.`,
      );
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <Segmented
        label="Of kies je stemsoort"
        value={profile.voiceType ?? ''}
        options={VOICE_TYPES.map((v) => ({ value: v.id, label: v.label }))}
        onChange={(id) => {
          const v = VOICE_TYPES.find((x) => x.id === id)!;
          updateProfile({ lowest: v.lowest, highest: v.highest, voiceType: v.id });
          setMsg(
            `${v.label}: ${noteName(v.lowest, false, true)} tot ${noteName(v.highest, false, true)}.`,
          );
        }}
      />
      <div className="flex flex-wrap gap-2">
        <Button
          onClick={() => void sing('laag')}
          disabled={step !== 'idle'}
          variant={compact ? 'secondary' : 'primary'}
        >
          Zing je laagste toon
        </Button>
        <Button
          onClick={() => void sing('hoog')}
          disabled={step !== 'idle' || (low === null && !compact)}
        >
          Zing je hoogste toon
        </Button>
      </div>
      {step !== 'idle' && (
        <p className="text-3xl font-bold" aria-live="polite">
          {live !== null ? noteName(Math.round(live), false, true) : '…'}
        </p>
      )}
      {msg && (
        <p role="status" className="font-semibold">
          {msg}
        </p>
      )}
    </div>
  );
}
