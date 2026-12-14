import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Sesión de DESARROLLO: token firmado con HMAC-SHA256, sin estado en la base.
 *   <base64url(subjectId.emitidoEnSegundos)>.<firma base64url>
 * No se puede revocar antes de que expire; en producción se reemplaza por la
 * autenticación real (ver docs/SECURITY.md).
 */
const TTL_SECONDS = 30 * 24 * 3600;
/** Sesiones del equipo: más cortas, porque abren el panel. */
export const STAFF_TTL_SECONDS = 12 * 3600;

/** Llave independiente por propósito: un token de jugador nunca vale como token del equipo. */
export function deriveKey(master: Buffer, purpose: string): Buffer {
  return createHmac('sha256', master).update(`sifus-session:${purpose}`).digest();
}
const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url');

export class SessionTokens {
  constructor(private readonly key: Buffer, private readonly ttlSeconds = TTL_SECONDS) {}

  private sign(payload: string): string {
    return b64url(createHmac('sha256', this.key).update(payload).digest());
  }

  issue(subjectId: string, now = new Date()): string {
    const payload = b64url(`${subjectId}.${Math.floor(now.getTime() / 1000)}`);
    return `${payload}.${this.sign(payload)}`;
  }

  /** Devuelve el subjectId si el token es válido y vigente; si no, null. */
  verify(token: string, now = new Date()): string | null {
    const [payload, signature, extra] = token.split('.');
    if (!payload || !signature || extra !== undefined) return null;
    const expected = Buffer.from(this.sign(payload));
    const given = Buffer.from(signature);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
    const [subjectId, issuedAt] = Buffer.from(payload, 'base64url').toString('utf8').split('.');
    const age = Math.floor(now.getTime() / 1000) - Number(issuedAt);
    if (!subjectId || !Number.isFinite(age) || age < 0 || age > this.ttlSeconds) return null;
    return subjectId;
  }
}
