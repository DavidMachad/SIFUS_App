import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { SessionTokens } from '../src/security/session';

describe('SessionTokens', () => {
  const sessions = new SessionTokens(randomBytes(32));
  const id = '4b6f1c1e-6a4e-4c9a-9a51-0f2f7d1f2b10';
  const t0 = new Date('2026-12-01T00:00:00Z');

  it('emite y verifica un token', () => {
    expect(sessions.verify(sessions.issue(id, t0), t0)).toBe(id);
  });

  it('rechaza un token manipulado o firmado con otra llave', () => {
    const token = sessions.issue(id, t0);
    const [payload, sig] = token.split('.');
    const forged = Buffer.from(`otro-sujeto.${Math.floor(t0.getTime() / 1000)}`).toString('base64url');
    expect(sessions.verify(`${forged}.${sig}`, t0)).toBeNull();
    expect(sessions.verify(`${payload}.${sig}x`, t0)).toBeNull();
    expect(new SessionTokens(randomBytes(32)).verify(token, t0)).toBeNull();
    expect(sessions.verify('basura', t0)).toBeNull();
  });

  it('vence a los 30 días', () => {
    const token = sessions.issue(id, t0);
    expect(sessions.verify(token, new Date('2026-12-30T00:00:00Z'))).toBe(id);
    expect(sessions.verify(token, new Date('2027-01-01T00:00:00Z'))).toBeNull();
  });
});
