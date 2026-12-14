/**
 * Frena la fuerza bruta: tras MAX_FAILURES intentos fallidos con la misma
 * clave (correo + IP) en la ventana, se bloquea hasta que la ventana pase.
 * En memoria: suficiente para un solo proceso; con varias réplicas, usar Redis.
 */
const MAX_FAILURES = 5;
const WINDOW_MS = 15 * 60 * 1000;

export class LoginLimiter {
  private readonly failures = new Map<string, { count: number; since: number }>();

  constructor(private readonly max = MAX_FAILURES, private readonly windowMs = WINDOW_MS) {}

  /** Milisegundos que faltan para poder intentar de nuevo (0 si se puede). */
  retryAfter(key: string, now = Date.now()): number {
    const f = this.failures.get(key);
    if (!f) return 0;
    if (now - f.since >= this.windowMs) {
      this.failures.delete(key);
      return 0;
    }
    return f.count >= this.max ? this.windowMs - (now - f.since) : 0;
  }

  fail(key: string, now = Date.now()): void {
    const f = this.failures.get(key);
    if (!f || now - f.since >= this.windowMs) this.failures.set(key, { count: 1, since: now });
    else f.count++;
  }

  succeed(key: string): void {
    this.failures.delete(key);
  }
}
