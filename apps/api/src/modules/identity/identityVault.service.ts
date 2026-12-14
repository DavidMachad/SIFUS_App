import { randomUUID } from 'node:crypto';
import { PrismaClient as IdentityClient, type AccessPurpose } from '@sifus/identity-client';
import { aadFor, blindIndex, type FieldCipher } from '../../security/fieldEncryption';

/**
 * Cliente de la Bóveda de Identidad (base de datos separada).
 * Es el ÚNICO componente con credenciales para leer PII. Toda lectura de PII
 * exige un propósito y queda registrada (IdentityAccessLog).
 */
export class IdentityVaultService {
  constructor(
    private readonly vault: IdentityClient,
    private readonly cipher: FieldCipher,
    private readonly blindIndexKey: Buffer,
  ) {}

  /**
   * Alta: devuelve el subjectId (UUID) que será User.id en la base de salud.
   * Correo y nombre son opcionales (jugador anónimo); la fecha de nacimiento no.
   * Un correo ya registrado hace fallar la creación (restricción única).
   */
  async register(input: { email?: string; fullName?: string; birthDate?: string; passwordHash?: string; phone?: string; documentType?: 'CC' | 'TI' | 'CE' | 'PASSPORT' | 'PPT'; documentNumber?: string }): Promise<string> {
    const subjectId = randomUUID();
    const enc = (field: string, v: string) => this.cipher.encrypt(v, aadFor('identities', field, subjectId));
    const email = input.email?.trim().toLowerCase() || undefined;
    const fullName = input.fullName?.trim() || undefined;
    await this.vault.identity.create({
      data: {
        subjectId,
        emailBlindIndex: email ? blindIndex(email, this.blindIndexKey) : null,
        emailCiphertext: email ? await enc('email', email) : null,
        fullNameCiphertext: fullName ? await enc('fullName', fullName) : null,
        birthDateCiphertext: input.birthDate ? await enc('birthDate', input.birthDate) : null,
        passwordHash: input.passwordHash ?? null,
        passwordUpdatedAt: input.passwordHash ? new Date() : null,
        phoneCiphertext: input.phone ? await enc('phone', input.phone) : null,
        documentType: input.documentType ?? null,
        documentBlindIndex: input.documentNumber ? blindIndex(input.documentNumber, this.blindIndexKey) : null,
        documentCiphertext: input.documentNumber ? await enc('document', input.documentNumber) : null,
      },
    });
    return subjectId;
  }

  async findSubjectByEmail(email: string): Promise<string | null> {
    const row = await this.vault.identity.findUnique({ where: { emailBlindIndex: blindIndex(email, this.blindIndexKey) }, select: { subjectId: true } });
    return row?.subjectId ?? null;
  }

  /** Hash de contraseña de la cuenta con ese correo (null si no existe o no tiene contraseña). */
  async credentialsByEmail(email: string): Promise<{ subjectId: string; passwordHash: string } | null> {
    const row = await this.vault.identity.findUnique({
      where: { emailBlindIndex: blindIndex(email, this.blindIndexKey) },
      select: { subjectId: true, passwordHash: true, erasedAt: true },
    });
    return row?.passwordHash && !row.erasedAt ? { subjectId: row.subjectId, passwordHash: row.passwordHash } : null;
  }

  /** Cuáles de estos sujetos pueden iniciar sesión (tienen contraseña). */
  async withLogin(subjectIds: string[]): Promise<Set<string>> {
    if (subjectIds.length === 0) return new Set();
    const rows = await this.vault.identity.findMany({
      where: { subjectId: { in: subjectIds }, passwordHash: { not: null }, erasedAt: null },
      select: { subjectId: true },
    });
    return new Set(rows.map((r) => r.subjectId));
  }

  /** Re-identificación auditada: solo con propósito y referencia que la justifique. */
  async reidentify(subjectId: string, accessedBy: string, purpose: AccessPurpose, justificationRef: string): Promise<{ fullName?: string; document?: string }> {
    const id = await this.vault.identity.findUniqueOrThrow({ where: { subjectId } });
    if (id.erasedAt) throw new Error('Identidad suprimida por solicitud del titular');
    await this.vault.identityAccessLog.create({ data: { subjectId, accessedBy, purpose, justificationRef } });
    const dec = (field: string, v: string) => this.cipher.decrypt(v, aadFor('identities', field, subjectId));
    return {
      fullName: id.fullNameCiphertext ? await dec('fullName', id.fullNameCiphertext) : undefined,
      document: id.documentCiphertext ? await dec('document', id.documentCiphertext) : undefined,
    };
  }

  /**
   * Deshace un alta que no llegó a completarse en la base de salud (p. ej. falló
   * la transacción del onboarding). Solo para identidades recién creadas: para
   * personas reales se usa erase(), que deja rastro auditable.
   */
  async discard(subjectId: string): Promise<void> {
    await this.vault.identity.deleteMany({ where: { subjectId, accessLog: { none: {} }, guardian: null } });
  }

  /** Derecho de supresión: se borra la PII; los datos de salud quedan anónimos. */
  async erase(subjectId: string, requestedBy: string): Promise<void> {
    await this.vault.$transaction([
      this.vault.identityAccessLog.create({ data: { subjectId, accessedBy: requestedBy, purpose: 'DATA_SUBJECT_REQUEST', justificationRef: 'ERASURE' } }),
      this.vault.guardian.deleteMany({ where: { subjectId } }),
      this.vault.identity.update({
        where: { subjectId },
        data: {
          emailBlindIndex: null, emailCiphertext: null, fullNameCiphertext: null, birthDateCiphertext: null, passwordHash: null,
          phoneCiphertext: null, documentBlindIndex: null, documentCiphertext: null, erasedAt: new Date(),
        },
      }),
    ]);
  }
}
