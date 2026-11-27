import { Link } from 'react-router-dom';
import { Card, PageHeader } from '../../components/ui';
import { WARMUPS } from '../../domain/warmups';

export default function Warmup() {
  return (
    <div>
      <PageHeader title="Opwarmen" back="/" />
      <div className="flex flex-col gap-3 p-4">
        <p className="text-ink-2">
          Korte oor- en intervaloefeningen in jouw bereik. Een <strong>bordun</strong> is een
          aangehouden grondtoon waartegen je intervallen leert horen.
        </p>
        {WARMUPS.map((w) => (
          <Link key={w.id} to={`/oefenen/opwarmer:${w.id}/oefening`}>
            <Card className="min-h-16">
              <h2 className="font-bold">{w.title}</h2>
              <p className="text-ink-2">{w.explain}</p>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
