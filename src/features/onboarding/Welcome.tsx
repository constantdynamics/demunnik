/**
 * Eerste keer (max. 4 schermen): microfoon en geluid, koptelefoon en
 * vertraging, stembereik, hoe de leerlus werkt.
 */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Ear, Headphones, Mic, Repeat } from 'lucide-react';
import { Button, Card, Segmented } from '../../components/ui';
import { audio } from '../../audio/engine';
import { mic } from '../../audio/mic';
import { micProblemText } from '../../lib/platform';
import type { OutputType } from '../../domain/types';
import { useApp } from '../../store/app';
import { requestPersistence } from '../../store/repos';
import { CalibrationPanel, RangePanel } from './Calibration';

export default function Welcome() {
  const [step, setStep] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const navigate = useNavigate();
  const { settings, updateSettings } = useApp();

  const start = async () => {
    setErr(null);
    const ok = await audio.unlock();
    const m = await mic.open();
    if (!ok) return setErr('Ik kan geen geluid afspelen. Tik nog eens.');
    if (!m.ok)
      return setErr(
        micProblemText(
          m.error,
          m.error === 'geen-toestemming'
            ? 'Ik mag de microfoon niet gebruiken. Geef toestemming in je browser (slotje naast het adres) en probeer opnieuw.'
            : m.error === 'geen-microfoon'
              ? 'Ik vind geen microfoon.'
              : 'De microfoon werkt niet in deze browser. Gebruik Chrome of Safari via https.',
        ),
      );
    void requestPersistence();
    setStep(1);
  };

  const finish = () => {
    updateSettings({ onboarded: true });
    navigate('/', { replace: true });
  };

  return (
    <div className="mx-auto flex min-h-full max-w-xl flex-col gap-5 p-5 safe-top">
      <p className="text-sm font-semibold text-ink-2" aria-live="polite">
        Stap {step + 1} van 4
      </p>
      {step === 0 && (
        <>
          <h1 className="text-3xl font-bold">Welkom bij De Munnik</h1>
          <p className="text-lg">
            Hier leer je een tweede stem zingen bij je lievelingsliedjes: eerst een gegeven lijn,
            frase voor frase, en uiteindelijk vrij improviseren.
          </p>
          <p className="text-ink-2">
            Ik heb je microfoon nodig om te horen wat je zingt. Alles blijft op dit apparaat.
          </p>
          <Button variant="primary" size="lg" onClick={() => void start()}>
            <Mic aria-hidden /> Microfoon en geluid aanzetten
          </Button>
          {err && (
            <p role="alert" className="font-semibold text-miss">
              {err}
            </p>
          )}
          <button
            type="button"
            className="inline-flex min-h-12 items-center self-start px-1 text-ink-2 underline"
            onClick={() => setStep(1)}
          >
            Later
          </button>
        </>
      )}
      {step === 1 && (
        <>
          <h1 className="text-3xl font-bold">Koptelefoon op</h1>
          <p>
            Met een koptelefoon speelt de app de melodie en hoort de microfoon alleen jou. Zonder
            koptelefoon zwijgt de begeleiding terwijl je zingt.
          </p>
          <Segmented<OutputType>
            label="Waarmee luister je?"
            value={settings.outputType}
            options={[
              { value: 'bedraad', label: 'Koptelefoon met draad' },
              { value: 'bluetooth', label: 'Bluetooth' },
              { value: 'speaker', label: 'Geen koptelefoon' },
            ]}
            onChange={(v) => updateSettings({ outputType: v })}
          />
          <CalibrationPanel />
          <Button variant="primary" size="lg" onClick={() => setStep(2)}>
            Verder
          </Button>
        </>
      )}
      {step === 2 && (
        <>
          <h1 className="text-3xl font-bold">Je stembereik</h1>
          <p>
            De app zet liedjes in jouw bereik en kiest of de tweede stem boven of onder de melodie
            ligt.
          </p>
          <RangePanel />
          <Button variant="primary" size="lg" onClick={() => setStep(3)}>
            Verder
          </Button>
        </>
      )}
      {step === 3 && (
        <>
          <h1 className="text-3xl font-bold">Zo werkt het</h1>
          <Card className="flex gap-3">
            <Ear aria-hidden className="shrink-0 text-accent" />
            <p>
              <strong>Luister.</strong> De app speelt een korte frase: de melodie met jouw tweede
              stem.
            </p>
          </Card>
          <Card className="flex gap-3">
            <Headphones aria-hidden className="shrink-0 text-accent" />
            <p>
              <strong>Zing met steun.</strong> Een steunstem zingt mee en wordt na elke goede poging
              zachter, tot je het alleen doet.
            </p>
          </Card>
          <Card className="flex gap-3">
            <Repeat aria-hidden className="shrink-0 text-accent" />
            <p>
              <strong>Raak, bijna, nog eens.</strong> Na elke poging één oordeel en één tip. Drie
              keer Raak zonder steun: de frase is van jou.
            </p>
          </Card>
          <Button variant="primary" size="lg" onClick={finish}>
            Begin
          </Button>
        </>
      )}
    </div>
  );
}
