/**
 * Crea una cuenta del equipo desde la terminal (así nace el primer administrador).
 *
 *   npm run admin:create
 *   npm run admin:create -- --role EVALUATOR
 *
 * Pide correo y contraseña (la contraseña no se muestra al escribirla). Para
 * automatizar, se pueden pasar ADMIN_EMAIL y ADMIN_PASSWORD como variables de entorno.
 */
import { createInterface } from 'node:readline';
import { loadEnvFile, readConfig } from '../src/config';
import { buildContainer } from '../src/container';
import { STAFF_ROLES } from '../src/auth/permissions';
import { StaffError, type StaffRole } from '../src/modules/staff/staff.service';
import { MIN_PASSWORD_LENGTH } from '../src/security/password';

function ask(question: string, hidden = false): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      // Oculta lo que se escribe: se reemplaza la salida por nada mientras se teclea.
      (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = (s: string) => {
        if (s.includes(question)) process.stdout.write(question);
      };
    }
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(answer.trim());
    });
  });
}

const roleArg = process.argv.indexOf('--role');
const role = (roleArg >= 0 ? process.argv[roleArg + 1] : 'ADMIN')?.toUpperCase() as StaffRole;
if (!STAFF_ROLES.includes(role)) {
  console.error(`Rol no válido. Usa uno de: ${STAFF_ROLES.join(', ')}`);
  process.exit(1);
}

loadEnvFile();
const services = buildContainer(readConfig(), { notify: async () => {} });

try {
  const email = process.env.ADMIN_EMAIL ?? (await ask('Correo: '));
  let password = process.env.ADMIN_PASSWORD;
  if (!password) {
    password = await ask(`Contraseña (mínimo ${MIN_PASSWORD_LENGTH} caracteres): `, true);
    if ((await ask('Repite la contraseña: ', true)) !== password) throw new StaffError('Las contraseñas no coinciden', 400);
  }
  const fullName = process.env.ADMIN_FULL_NAME ?? ((await ask('Nombre completo (opcional, se guarda cifrado): ')) || undefined);
  const account = await services.staff.createAccount({ email, password, role, fullName });
  console.log(`\nCuenta creada: ${account.role} · código ${account.researchCode}`);
  console.log('Ya puedes entrar al panel con ese correo y contraseña.');
} catch (err) {
  console.error(`\nNo se creó la cuenta: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
} finally {
  await services.close();
}
