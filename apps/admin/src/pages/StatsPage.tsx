import { useEffect, useState } from 'react';
import { api, ApiError, ROLE_LABELS, type Role, type Stats } from '../api';

const SETTING_LABELS: Record<string, string> = { EDUCATIONAL: 'Educativo', WORKPLACE: 'Laboral', COMMUNITY: 'Comunitario', HEALTHCARE: 'Salud' };
const ARCHETYPE_LABELS: Record<string, string> = { EXPLORER: 'Explorador', GUARDIAN: 'Guardián', SAGE: 'Sabio', ARTISAN: 'Artesano', WAYFARER: 'Caminante' };

function Count({ n, min }: { n: number | null | undefined; min: number }) {
  // No se dice «< 5»: una celda puede ocultarse aunque sea grande, para proteger a otra.
  if (n === null) return <span className="muted" title={`Oculto para proteger la identidad (grupo de menos de ${min} o necesario para no deducirlo)`}>oculto</span>;
  return <strong>{n ?? 0}</strong>;
}

function Table({ title, rows, labels, min }: { title: string; rows: Record<string, number | null>; labels: Record<string, string>; min: number }) {
  const entries = Object.entries(rows);
  return (
    <div className="card">
      <h2>{title}</h2>
      {entries.length === 0 ? <p className="muted">Sin datos todavía.</p> : (
        <table>
          <tbody>
            {entries.map(([k, n]) => <tr key={k}><td>{labels[k] ?? k}</td><td className="num"><Count n={n} min={min} /></td></tr>)}
          </tbody>
        </table>
      )}
    </div>
  );
}

export function StatsPage() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.stats().then(setStats).catch((err) => setError(err instanceof ApiError ? err.message : 'No pudimos cargar los datos.'));
  }, []);

  if (error) return <p className="error">{error}</p>;
  if (!stats) return <p className="muted">Cargando…</p>;

  return (
    <section>
      <h1>Datos agregados</h1>
      <p className="lead">Conteos del programa. Los grupos de menos de {stats.minCell} personas se ocultan. A veces se oculta también otro grupo, para que el pequeño no pueda deducirse restando del total.</p>
      <div className="grid">
        <div className="card stat">
          <div className="muted">Personajes creados</div>
          <div className="big"><Count n={stats.onboardingCompleted} min={stats.minCell} /></div>
        </div>
        <Table title="Usuarios por rol" rows={stats.usersByRole as Record<string, number | null>} labels={ROLE_LABELS as Record<Role, string>} min={stats.minCell} />
        <Table title="Participantes por entorno" rows={stats.participantsBySetting} labels={SETTING_LABELS} min={stats.minCell} />
        <Table title="Participantes por arquetipo" rows={stats.participantsByArchetype} labels={ARCHETYPE_LABELS} min={stats.minCell} />
      </div>
    </section>
  );
}
