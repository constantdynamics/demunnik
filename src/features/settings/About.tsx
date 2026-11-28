import { Card, PageHeader } from '../../components/ui';
import { appVersion, isAndroidApp } from '../../lib/platform';

export default function About() {
  return (
    <div>
      <PageHeader title="Over De Munnik" back="/instellingen" />
      <div className="flex flex-col gap-4 p-4">
        <Card>
          <h2 className="text-lg font-bold">Privacy</h2>
          <p>
            Alles blijft op dit apparaat: je liedjes, je voortgang en je opnames. Er zijn geen
            accounts, geen statistieken en geen uploads. De app maakt tijdens gebruik geen
            verbinding met andere servers; lettertype en alle onderdelen zitten in de app zelf.
            Exporteren is een bewuste actie, en dat bestand bevat je stem.
          </p>
        </Card>
        <Card>
          <h2 className="text-lg font-bold">Auteursrecht</h2>
          <p>
            Meegeleverd zijn alleen liedjes uit het publieke domein (Amazing Grace), plus een
            akkoordensjabloon voor Guantanamera zonder de beschermde melodie. Eigen liedjes voer je
            zelf in, voor eigen gebruik; ze blijven lokaal en worden nooit gedeeld. De app haalt
            zelf nooit melodieën, akkoorden, teksten of audio van internet.
          </p>
        </Card>
        <Card>
          <h2 className="text-lg font-bold">Stem</h2>
          <p>
            Warm op voor je zingt en neem pauzes. De app geeft nooit het advies om harder te zingen
            en doet geen medische of stemtherapeutische claims.
          </p>
        </Card>
        <Card>
          <h2 className="text-lg font-bold">Licenties en credits</h2>
          <ul className="list-disc pl-5">
            <li>
              React, React Router, Zustand, Dexie, Zod, Tonal, pitchy, @tonejs/midi, fflate, Lucide
              (MIT/ISC/Apache-2.0)
            </li>
            <li>Lettertype Atkinson Hyperlegible Next (SIL Open Font License)</li>
            <li>
              Amazing Grace: melodie New Britain (1829), tekst John Newton (1779), publiek domein
            </li>
          </ul>
          <p className="mt-2 text-sm text-ink-2">
            Zie CREDITS.md in de broncode voor de volledige lijst.
          </p>
        </Card>
        <Card>
          <h2 className="text-lg font-bold">Versie</h2>
          <p>
            De Munnik {appVersion()}
            {isAndroidApp() ? ' (Android-app)' : ''}
          </p>
        </Card>
      </div>
    </div>
  );
}
