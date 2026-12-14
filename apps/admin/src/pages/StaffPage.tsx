import { useState, type FormEvent } from 'react';
import { api, ApiError, ROLE_LABELS, STAFF_ROLES, type Role } from '../api';

const MIN_PASSWORD = 10;

export function StaffPage() {
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<Role>('EVALUATOR');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setCreated(null);
    if (password.length < MIN_PASSWORD) return setError(`La contraseña debe tener al menos ${MIN_PASSWORD} caracteres.`);
    setBusy(true);
    try {
      const res = await api.createStaff({ email, password, role, fullName: fullName.trim() || undefined });
      setCreated(`Cuenta creada: ${ROLE_LABELS[res.role]} · ${res.researchCode}. Comparte la contraseña por un canal seguro.`);
      setEmail('');
      setFullName('');
      setPassword('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No pudimos crear la cuenta.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      <h1>Cuentas del equipo</h1>
      <p className="lead">Crea el acceso al panel para evaluadores, investigadores y administradores. El correo y el nombre se guardan cifrados en la bóveda de identidad.</p>
      <form className="card form" onSubmit={submit}>
        <label>
          Correo
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
        </label>
        <label>
          Nombre completo <span className="muted">(opcional)</span>
          <input value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="off" />
        </label>
        <label>
          Rol
          <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {STAFF_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
          </select>
        </label>
        <label>
          Contraseña inicial <span className="muted">(mínimo {MIN_PASSWORD} caracteres)</span>
          <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        {created && <p className="notice" role="status">{created}</p>}
        <button className="primary" disabled={busy}>{busy ? 'Creando…' : 'Crear cuenta'}</button>
      </form>
    </section>
  );
}
