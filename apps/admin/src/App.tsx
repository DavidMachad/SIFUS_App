import { useCallback, useEffect, useState } from 'react';
import { api, session, setUnauthorizedHandler, type Me, type Permission } from './api';
import { LoginPage } from './pages/LoginPage';
import { PermissionsPage } from './pages/PermissionsPage';
import { StaffPage } from './pages/StaffPage';
import { StatsPage } from './pages/StatsPage';
import { UsersPage } from './pages/UsersPage';
import { HomePage } from './pages/HomePage';

type View = 'home' | 'users' | 'staff' | 'stats' | 'permissions';

/** Cada sección aparece solo si el rol tiene el permiso (el servidor lo vuelve a exigir). */
const NAV: { view: View; label: string; needs?: Permission }[] = [
  { view: 'home', label: 'Inicio' },
  { view: 'users', label: 'Usuarios y roles', needs: 'participants.view' },
  { view: 'staff', label: 'Cuentas del equipo', needs: 'staff.create' },
  { view: 'stats', label: 'Datos agregados', needs: 'aggregates.view' },
  { view: 'permissions', label: 'Permisos por rol', needs: 'permissions.view' },
];

export function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(Boolean(session.get()));
  const [view, setView] = useState<View>('home');

  const logout = useCallback(() => {
    session.clear();
    setMe(null);
    setView('home');
  }, []);

  const loadMe = useCallback(async () => {
    try {
      setMe(await api.me());
    } catch {
      logout();
    } finally {
      setLoading(false);
    }
  }, [logout]);

  useEffect(() => {
    setUnauthorizedHandler(logout);
    if (session.get()) void loadMe();
  }, [loadMe, logout]);

  if (loading) return <div className="center muted">Cargando…</div>;
  if (!me) return <LoginPage onLoggedIn={(token) => { session.set(token); setLoading(true); void loadMe(); }} />;

  const can = (p?: Permission) => !p || me.permissions.includes(p);
  const nav = NAV.filter((n) => can(n.needs)).map((n) =>
    // Quien no gestiona roles solo ve participantes: el menú lo dice así.
    n.view === 'users' && !can('roles.manage') ? { ...n, label: 'Participantes' } : n,
  );
  const current = nav.some((n) => n.view === view) ? view : 'home';

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">SIFUS <span>equipo</span></div>
        <nav>
          {nav.map((n) => (
            <button key={n.view} className={n.view === current ? 'nav active' : 'nav'} onClick={() => setView(n.view)}>
              {n.label}
            </button>
          ))}
        </nav>
        <div className="whoami">
          <div className="pill">{me.roleLabel}</div>
          <div className="muted mono">{me.researchCode}</div>
          <button className="link" onClick={logout}>Cerrar sesión</button>
        </div>
      </aside>
      <main className="content">
        {current === 'home' && <HomePage me={me} onGo={setView} />}
        {current === 'users' && <UsersPage me={me} />}
        {current === 'staff' && <StaffPage />}
        {current === 'stats' && <StatsPage />}
        {current === 'permissions' && <PermissionsPage me={me} />}
      </main>
    </div>
  );
}
