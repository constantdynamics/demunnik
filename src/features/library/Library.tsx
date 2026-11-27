import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { PageHeader } from '../../components/ui';
import { keyLabel } from '../../domain/theory';
import { useApp } from '../../store/app';

export default function Library() {
  const songs = useApp((s) => s.songs);
  const builtin = songs.filter((s) => s.origin === 'ingebouwd');
  const own = songs.filter((s) => s.origin === 'eigen');
  return (
    <div>
      <PageHeader
        title="Liedjes"
        right={
          <Link
            to="/liedjes/nieuw"
            className="inline-flex min-h-12 items-center gap-2 rounded-ui bg-accent px-4 font-semibold text-on-accent"
          >
            <Plus aria-hidden size={20} /> Nieuw
          </Link>
        }
      />
      <div className="flex flex-col gap-6 p-4">
        <section aria-labelledby="eigen">
          <h2 id="eigen" className="mb-2 text-lg font-bold">
            Jouw liedjes
          </h2>
          {own.length ? (
            <SongList songs={own} />
          ) : (
            <p className="text-ink-2">
              Nog geen eigen liedjes. Voeg er een toe door de melodie in te zingen, een
              akkoordenblad te plakken of een MIDI- of MusicXML-bestand te openen.
            </p>
          )}
        </section>
        <section aria-labelledby="ingebouwd">
          <h2 id="ingebouwd" className="mb-2 text-lg font-bold">
            Meegeleverd
          </h2>
          <SongList songs={builtin} />
        </section>
      </div>
    </div>
  );
}

function SongList({ songs }: { songs: ReturnType<typeof useApp.getState>['songs'] }) {
  return (
    <ul className="flex flex-col gap-2">
      {songs.map((s) => (
        <li key={s.id}>
          <Link
            to={`/liedjes/${s.id}`}
            className="flex min-h-16 flex-col justify-center rounded-ui border border-line bg-surface px-4 py-3"
          >
            <span className="text-lg font-bold">{s.title}</span>
            <span className="text-ink-2">
              {s.artist ? `${s.artist} · ` : ''}
              {keyLabel(s.key)} · {s.meter[0]}/{s.meter[1]}
              {!s.melody.length ? ' · nog geen melodie' : ''}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
