import type { Me } from '../api';

type View = 'home' | 'users' | 'staff' | 'stats' | 'permissions';

/** Qué hace cada rol en SIFUS, en palabras simples. */
const ROLE_GUIDE: Record<Me['role'], { summary: string; tasks: { text: string; view?: View }[] }> = {
  ADMIN: {
    summary: 'Gestionas quién hace qué en SIFUS. No ves datos personales: solo códigos seudónimos y apodos.',
    tasks: [
      { text: 'Asignar o cambiar el rol de cada usuario', view: 'users' },
      { text: 'Crear cuentas para evaluadores, investigadores y otros administradores', view: 'staff' },
      { text: 'Consultar los datos agregados del programa', view: 'stats' },
    ],
  },
  EVALUATOR: {
    summary: 'Tomas las mediciones presenciales (antropometría, FMS, fuerza) que forman la línea de base oficial.',
    tasks: [
      { text: 'Buscar a un participante por su código o apodo', view: 'users' },
      { text: 'Registrar mediciones presenciales (próximamente en el panel)' },
    ],
  },
  RESEARCHER: {
    summary: 'Analizas los datos seudonimizados del estudio. Nunca ves personas individuales en el panel.',
    tasks: [
      { text: 'Consultar los datos agregados (grupos de menos de 5 se ocultan)', view: 'stats' },
      { text: 'Para análisis completos, conectarte al esquema analytics con el rol sifus_researcher' },
    ],
  },
  PARTICIPANT: { summary: 'Los participantes usan la app de jugador, no este panel.', tasks: [] },
};

export function HomePage({ me, onGo }: { me: Me; onGo: (v: View) => void }) {
  const guide = ROLE_GUIDE[me.role];
  return (
    <section>
      <h1>Hola, {me.roleLabel.toLowerCase()}</h1>
      <p className="lead">{guide.summary}</p>
      <div className="card">
        <h2>Lo que puedes hacer</h2>
        <ul className="tasks">
          {guide.tasks.map((t) => (
            <li key={t.text}>
              {t.view ? <button className="link" onClick={() => onGo(t.view!)}>{t.text}</button> : <span className="muted">{t.text}</span>}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
