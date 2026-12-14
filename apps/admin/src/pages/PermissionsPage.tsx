import { useEffect, useState } from 'react';
import { api, ApiError, type Me, type PermissionMatrix } from '../api';

/** La matriz viene del servidor: es la misma que aplica en cada ruta. */
export function PermissionsPage({ me }: { me: Me }) {
  const [matrix, setMatrix] = useState<PermissionMatrix | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.permissions().then(setMatrix).catch((err) => setError(err instanceof ApiError ? err.message : 'No pudimos cargar los permisos.'));
  }, []);

  if (error) return <p className="error">{error}</p>;
  if (!matrix) return <p className="muted">Cargando…</p>;

  return (
    <section>
      <h1>Permisos por rol</h1>
      <p className="lead">Cómo interactúa cada rol con SIFUS. El servidor aplica esta matriz en cada petición; tu columna está resaltada.</p>
      <div className="card table-wrap">
        <table className="matrix">
          <thead>
            <tr>
              <th>Permiso</th>
              {matrix.roles.map((r) => <th key={r.role} className={r.role === me.role ? 'mine' : undefined}>{r.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {matrix.permissions.map((p) => (
              <tr key={p.key}>
                <td>{p.label}</td>
                {matrix.roles.map((r) => {
                  const has = r.permissions.includes(p.key);
                  return (
                    <td key={r.role} className={`check ${r.role === me.role ? 'mine' : ''}`} aria-label={has ? 'Sí' : 'No'}>
                      {has ? '✓' : '–'}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
