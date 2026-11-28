/**
 * Track record (briefing §12): per phrase a timeline of the best take per
 * day, a simple score chart and "Luister je groei". No streaks or badges.
 */
import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Play, Square } from 'lucide-react';
import { Button, Card, EmptyState, PageHeader, VerdictMark } from '../../components/ui';
import { audio } from '../../audio/engine';
import { decodeBlob, TakePlayer } from '../../audio/playback';
import { growthTakes } from '../../domain/progress';
import { trioLabel } from '../../domain/trio';
import type { Take } from '../../domain/types';
import { formatDay } from '../../lib/clock';
import { useAsync } from '../../lib/useAsync';
import { useApp } from '../../store/app';
import { takeRepo } from '../../store/repos';

interface Group {
  key: string;
  songId: string;
  title: string;
  label: string;
  takes: Take[];
  best: Take[];
}

function unitLabel(t: Take): string {
  if (t.unitKey === 'lied') return 'Hele lied';
  if (t.unitKey === 'sectie') return 'Hele sectie';
  const m = /^p(\d+)(?:-(\d+))?$/.exec(t.unitKey);
  if (!m) return t.unitKey;
  return m[2] ? `Frase ${Number(m[1]) + 1}–${Number(m[2]) + 1}` : `Frase ${Number(m[1]) + 1}`;
}

export default function ProgressPage() {
  const { songs, settings } = useApp();
  const { data: takes } = useAsync(() => takeRepo.all(), []);
  const groups = useMemo<Group[]>(() => {
    const map = new Map<string, Take[]>();
    for (const t of takes ?? []) {
      if (t.verdict === 'niet-gehoord') continue;
      const k = `${t.songId}|${t.sectionId}|${t.unitKey}|${t.harmonyId ?? 'vrij'}|${t.mode}`;
      map.set(k, [...(map.get(k) ?? []), t]);
    }
    return [...map.entries()]
      .map(([key, list]) => {
        const first = list[0];
        const song = songs.find((s) => s.id === first.songId);
        const section = song?.sections.find((s) => s.id === first.sectionId);
        const line = song?.harmonies.find((h) => h.id === first.harmonyId);
        // A trio part (D35) is named after its voicing and position: "Driestemmig folk · onderstem".
        const lineName =
          first.mode === 'vrij'
            ? 'vrij'
            : (line?.name ??
              (first.harmonyId ? trioLabel(first.harmonyId) : null) ??
              first.harmonyId?.replace(/^engine:/, '').replace(/[-:]/g, ' ') ??
              '');
        return {
          key,
          songId: first.songId,
          title: song?.title ?? (first.songId.startsWith('opwarmer:') ? 'Opwarmer' : 'Liedje'),
          label: `${section?.label ? `${section.label} · ` : ''}${unitLabel(first)} · ${lineName}`,
          takes: list.sort((a, b) => a.at.localeCompare(b.at)),
          best: growthTakes(list),
        };
      })
      .sort((a, b) =>
        (b.takes[b.takes.length - 1]?.at ?? '').localeCompare(
          a.takes[a.takes.length - 1]?.at ?? '',
        ),
      );
  }, [takes, songs]);

  return (
    <div>
      <PageHeader title="Voortgang" />
      <div className="flex flex-col gap-4 p-4">
        {!takes ? (
          <p className="text-ink-2">Laden…</p>
        ) : !groups.length ? (
          <EmptyState
            title="Nog geen opnames"
            action={
              <Link
                to="/liedjes"
                className="inline-flex min-h-12 items-center font-semibold text-accent underline"
              >
                Kies een liedje
              </Link>
            }
          >
            Elke dag bewaar ik per frase je beste opname. Zo hoor je jezelf over weken groeien.
            Andere opnames ruim ik na {settings.keepTakesDays} dagen op, tenzij je ze vastpint.
          </EmptyState>
        ) : (
          groups.map((g) => <GroupCard key={g.key} g={g} />)
        )}
      </div>
    </div>
  );
}

function GroupCard({ g }: { g: Group }) {
  const player = useRef(new TakePlayer());
  const [playingDay, setPlayingDay] = useState<string | null>(null);
  const stopRef = useRef(false);
  const playGrowth = async () => {
    stopRef.current = false;
    await audio.unlock();
    for (const t of g.best) {
      if (stopRef.current) break;
      const blob = await takeRepo.audio(t.audioRef);
      if (!blob) continue;
      const buf = await decodeBlob(t.audioRef, blob);
      setPlayingDay(t.day);
      await player.current.play(
        buf,
        t.audioStartMs ?? -350,
        t.scoring.melody,
        t.scoring.target,
        t.trio ? 'trio' : 'duet',
        t.scoring.a4,
        0,
        t.trio ? { part: t.trio.part, others: t.scoring.others ?? [] } : undefined,
      );
      await new Promise((r) => setTimeout(r, 500));
    }
    setPlayingDay(null);
  };
  const stop = () => {
    stopRef.current = true;
    player.current.stop();
    setPlayingDay(null);
  };
  const days = g.best;
  const dayIndex = (t: Take) => days.findIndex((x) => x.id === t.id) + 1;
  return (
    <Card className="flex flex-col gap-3">
      <div>
        <h2 className="text-lg font-bold">{g.title}</h2>
        <p className="text-ink-2">{g.label}</p>
      </div>
      <ScoreChart points={days.map((t) => ({ label: formatDay(t.day), value: t.score.total }))} />
      <ol className="flex flex-col gap-1">
        {days.map((t) => (
          <li
            key={t.id}
            className={`flex min-h-12 items-center gap-3 rounded-ui px-2 ${playingDay === t.day ? 'bg-surface-2' : ''}`}
          >
            <VerdictMark verdict={t.verdict} size={20} />
            <Link
              to={`/terugluisteren/${t.id}`}
              className="flex-1 underline-offset-2 hover:underline"
            >
              Dag {dayIndex(t)} · {formatDay(t.day)}
            </Link>
            <span className="text-ink-2">{t.score.total}</span>
          </li>
        ))}
      </ol>
      {days.length > 0 &&
        (playingDay ? (
          <Button onClick={stop}>
            <Square aria-hidden size={18} /> Stop · nu dag{' '}
            {days.findIndex((d) => d.day === playingDay) + 1} ({formatDay(playingDay)})
          </Button>
        ) : (
          <Button variant="primary" onClick={() => void playGrowth()}>
            <Play aria-hidden size={18} /> Luister je groei
          </Button>
        ))}
    </Card>
  );
}

export function ScoreChart({ points }: { points: { label: string; value: number }[] }) {
  if (points.length < 2) return null;
  const w = 320;
  const h = 120;
  const pad = 24;
  const x = (i: number) => pad + (i * (w - pad * 2)) / Math.max(1, points.length - 1);
  const y = (v: number) => h - pad - (v / 100) * (h - pad * 2);
  const path = points
    .map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`)
    .join(' ');
  return (
    <figure>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="h-32 w-full"
        role="img"
        aria-label={`Score per dag: ${points.map((p) => `${p.label} ${p.value}`).join(', ')}`}
      >
        {[60, 80].map((v) => (
          <g key={v}>
            <line
              x1={pad}
              x2={w - pad}
              y1={y(v)}
              y2={y(v)}
              stroke="var(--line)"
              strokeDasharray="4 4"
            />
            <text x={2} y={y(v) + 4} fontSize="10" fill="var(--text-2)">
              {v}
            </text>
          </g>
        ))}
        <path d={path} fill="none" stroke="var(--accent)" strokeWidth="2.5" />
        {points.map((p, i) => (
          <circle key={i} cx={x(i)} cy={y(p.value)} r="4" fill="var(--accent)" />
        ))}
      </svg>
      <figcaption className="sr-only">
        Lijn met je beste score per dag; 80 is Raak, 60 is Bijna.
      </figcaption>
    </figure>
  );
}
