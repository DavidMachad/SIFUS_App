import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, ROLE_LABELS, ROLES, type Me, type Role, type RoleChange, type UserPage, type UserRow } from '../api';

const PAGE_SIZE = 25;

export function UsersPage({ me }: { me: Me }) {
  const manages = me.permissions.includes('roles.manage');
  const [role, setRole] = useState<Role | ''>('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<UserPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [history, setHistory] = useState<{ user: UserRow; items: RoleChange[] } | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await api.users({ role: role || undefined, search: search.trim() || undefined, page, pageSize: PAGE_SIZE }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No pudimos cargar los usuarios.');
    }
  }, [role, search, page]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 250); // espera a que termine de escribir
    return () => clearTimeout(t);
  }, [load]);

  const changeRole = async (user: UserRow, to: Role) => {
    if (to === user.role) return;
    const leavesStudy = user.role === 'PARTICIPANT' && to !== 'PARTICIPANT';
    const msg = `¿Cambiar a ${user.displayName ?? user.researchCode} de ${ROLE_LABELS[user.role]} a ${ROLE_LABELS[to]}?` +
      (leavesStudy ? '\n\nDejará de contar como participante en los análisis de investigación.' : '') +
      (to !== 'PARTICIPANT' && !user.hasLogin ? '\n\nEsta persona no tiene contraseña: no podrá entrar al panel hasta tener una cuenta del equipo.' : '');
    if (!window.confirm(msg)) return;
    setError(null);
    setNotice(null);
    try {
      await api.changeRole(user.id, to);
      setNotice(`${user.displayName ?? user.researchCode} ahora es ${ROLE_LABELS[to]}.`);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No pudimos cambiar el rol.');
    }
  };

  const showHistory = async (user: UserRow) => {
    try {
      setHistory({ user, items: (await api.roleHistory(user.id)).items });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No pudimos cargar el historial.');
    }
  };

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <section>
      <h1>{manages ? 'Usuarios y roles' : 'Participantes'}</h1>
      <p className="lead">
        {manages
          ? 'Asigna a cada persona el rol con el que interactúa con SIFUS. Cada cambio queda registrado.'
          : 'Busca a un participante por su código o su apodo. No se muestran datos personales.'}
      </p>

      <div className="filters">
        <input placeholder="Buscar por código o apodo" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
        {manages && (
          <select value={role} onChange={(e) => { setRole(e.target.value as Role | ''); setPage(1); }}>
            <option value="">Todos los roles</option>
            {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
          </select>
        )}
      </div>

      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="notice" role="status">{notice}</p>}

      <div className="card table-wrap">
        <table>
          <thead>
            <tr>
              <th>Código</th>
              <th>Apodo</th>
              <th>Rol</th>
              {manages && <th>Acceso al panel</th>}
              <th>Creado</th>
              {manages && <th />}
            </tr>
          </thead>
          <tbody>
            {data?.items.map((u) => (
              <tr key={u.id}>
                <td className="mono">{u.researchCode}</td>
                <td>{u.displayName ?? <span className="muted">—</span>}</td>
                <td>
                  {manages ? (
                    <select value={u.role} disabled={u.id === me.id} title={u.id === me.id ? 'No puedes cambiar tu propio rol' : undefined}
                      onChange={(e) => void changeRole(u, e.target.value as Role)}>
                      {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
                    </select>
                  ) : ROLE_LABELS[u.role]}
                </td>
                {manages && <td>{u.hasLogin ? 'Con contraseña' : <span className="muted">Sin cuenta</span>}</td>}
                <td>{new Date(u.createdAt).toLocaleDateString('es-CO')}</td>
                {manages && <td><button className="link" onClick={() => void showHistory(u)}>Historial</button></td>}
              </tr>
            ))}
            {data && data.items.length === 0 && (
              <tr><td colSpan={6} className="muted">No hay usuarios con esos filtros.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {data && (
        <div className="pager">
          <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Anterior</button>
          <span className="muted">Página {page} de {pages} · {data.total} usuarios</span>
          <button disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Siguiente</button>
        </div>
      )}

      {history && (
        <div className="card">
          <div className="row-between">
            <h2>Historial de roles · {history.user.displayName ?? history.user.researchCode}</h2>
            <button className="link" onClick={() => setHistory(null)}>Cerrar</button>
          </div>
          {history.items.length === 0 ? (
            <p className="muted">Sin cambios de rol.</p>
          ) : (
            <ul className="tasks">
              {history.items.map((h) => (
                <li key={h.changedAt}>
                  {new Date(h.changedAt).toLocaleString('es-CO')}: {ROLE_LABELS[h.fromRole]} → <strong>{ROLE_LABELS[h.toRole]}</strong>{' '}
                  <span className="muted">por {h.actor.researchCode}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
