/**
 * Vandaag: one big "Verder waar je was", today's warm-up, recent songs and a
 * piece of the track record.
 */
import { Link } from 'react-router-dom';
import { Flame, Play } from 'lucide-react';
import { Card, VerdictMark, VERDICT_WORD } from '../../components/ui';
import { nextStep } from '../../domain/progress';
import { sectionPhrases, songView, suggestedLine } from '../../domain/songview';
import { warmupOfDay } from '../../domain/warmups';
import { clock, dayKey, formatDay } from '../../lib/clock';
import { useAsync } from '../../lib/useAsync';
import { useApp } from '../../store/app';
import { progressRepo, takeRepo } from '../../store/repos';

export default function Today() {
  const { songs, profile, settings } = useApp();
  const range = { lowest: profile.lowest, highest: profile.highest };
  const { data } = useAsync(async () => {
    const [progress, recent] = await Promise.all([progressRepo.all(), takeRepo.recent(40)]);
    return { progress, recent };
  }, []);
  const today = dayKey(clock.now());
  const warm = warmupOfDay(today);
  const progress = (data?.progress ?? []).filter((p) => !p.songId.startsWith('opwarmer:'));
  const last = [...progress].sort((a, b) => (b.lastAt ?? '').localeCompare(a.lastAt ?? ''))[0];

  let resume: { to: string; title: string; detail: string } | null = null;
  const lastSong = last
    ? songs.find((s) => s.id === last.songId)
    : songs.find((s) => s.melody.length);
  if (lastSong && lastSong.melody.length) {
    const view = songView(lastSong, range);
    const lineId = last?.harmonyId ?? suggestedLine(view)?.id;
    const sections = view.song.sections.map((s) => ({
      id: s.id,
      label: s.label,
      phraseCount: sectionPhrases(view, s, settings.phraseLength).length,
    }));
    const step = nextStep(sections, (sid, uk) =>
      progress.find(
        (p) =>
          p.songId === lastSong.id &&
          p.sectionId === sid &&
          p.unitKey === uk &&
          p.harmonyId === lineId,
      ),
    );
    const q = new URLSearchParams({
      eenheid: step.unitKey,
      modus: step.mode,
      ...(lineId ? { lijn: lineId } : {}),
    });
    resume = {
      to: `/oefenen/${lastSong.id}/${step.sectionId}?${q.toString()}`,
      title: last ? 'Verder waar je was' : `Begin met ${lastSong.title}`,
      detail: `${lastSong.title} · ${step.reason}`,
    };
  }
  const recentBest = (data?.recent ?? []).filter((t) => t.bestOfDay).slice(0, 3);
  const recentSongIds = [...new Set((data?.recent ?? []).map((t) => t.songId))]
    .filter((id) => !id.startsWith('opwarmer:'))
    .slice(0, 4);

  return (
    <div className="flex flex-col gap-5 p-4">
      <header className="safe-top pt-2">
        <p className="text-ink-2">
          {new Date().toLocaleDateString('nl-NL', {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
          })}
        </p>
        <h1 className="text-3xl font-bold">De Munnik</h1>
      </header>

      {resume ? (
        <Link
          to={resume.to}
          className="flex min-h-24 items-center gap-4 rounded-ui bg-accent p-5 text-on-accent"
        >
          <Play aria-hidden size={36} />
          <span>
            <span className="block text-2xl font-bold">{resume.title}</span>
            <span className="block">{resume.detail}</span>
          </span>
        </Link>
      ) : (
        <Link
          to="/liedjes"
          className="flex min-h-24 items-center gap-4 rounded-ui bg-accent p-5 text-on-accent"
        >
          <Play aria-hidden size={36} />
          <span className="text-2xl font-bold">Kies een liedje</span>
        </Link>
      )}

      <Link
        to={`/oefenen/opwarmer:${warm.id}/oefening`}
        className="flex min-h-16 items-center gap-3 rounded-ui border border-line bg-surface p-4"
      >
        <Flame aria-hidden className="text-accent" />
        <span className="flex-1">
          <span className="block font-bold">Opwarmer van vandaag: {warm.title}</span>
          <span className="block text-ink-2">{warm.explain}</span>
        </span>
      </Link>
      <Link
        to="/opwarmen"
        className="-mt-3 inline-flex min-h-12 items-center self-start px-1 text-ink-2 underline"
      >
        Alle opwarmers
      </Link>

      {recentSongIds.length > 0 && (
        <section aria-labelledby="recent">
          <h2 id="recent" className="mb-2 text-lg font-bold">
            Recente liedjes
          </h2>
          <ul className="flex flex-col gap-2">
            {recentSongIds.map((id) => {
              const s = songs.find((x) => x.id === id);
              if (!s) return null;
              return (
                <li key={id}>
                  <Link
                    to={`/liedjes/${id}`}
                    className="flex min-h-12 items-center rounded-ui border border-line bg-surface px-4 py-2 font-semibold"
                  >
                    {s.title}
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section aria-labelledby="track">
        <h2 id="track" className="mb-2 text-lg font-bold">
          Track record
        </h2>
        {recentBest.length ? (
          <Card className="flex flex-col gap-2">
            {recentBest.map((t) => (
              <Link
                key={t.id}
                to={`/terugluisteren/${t.id}`}
                className="flex min-h-12 items-center gap-3"
              >
                <VerdictMark verdict={t.verdict} size={22} />
                <span className="flex-1">
                  {songs.find((s) => s.id === t.songId)?.title ??
                    (t.songId.startsWith('opwarmer:') ? 'Opwarmer' : 'Liedje')}{' '}
                  · {formatDay(t.day)}
                </span>
                <span className="text-ink-2">
                  {VERDICT_WORD[t.verdict]} {t.score.total}
                </span>
              </Link>
            ))}
            <Link
              to="/voortgang"
              className="inline-flex min-h-12 items-center font-semibold text-accent underline"
            >
              Luister je groei
            </Link>
          </Card>
        ) : (
          <p className="text-ink-2">
            Hier verschijnt elke dag je beste opname, zodat je jezelf over weken hoort groeien.
          </p>
        )}
      </section>
    </div>
  );
}
