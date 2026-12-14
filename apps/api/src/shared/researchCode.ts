import { randomBytes } from 'node:crypto';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sin 0/O ni 1/I

/** Código seudónimo sin datos personales: SIFUS-XXXXXXXX (participantes) o STAFF-XXXXXXXX (equipo). */
export function newResearchCode(prefix: 'SIFUS' | 'STAFF' = 'SIFUS'): string {
  return `${prefix}-${Array.from(randomBytes(8), (b) => ALPHABET[b % ALPHABET.length]).join('')}`;
}
