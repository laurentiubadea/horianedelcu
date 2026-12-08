// Generează un cont pentru dashboard-ul de admin.
//   node scripts/admin-user.mjs horia            → parolă nouă, aleatorie
//   node scripts/admin-user.mjs horia "parola"   → parola aleasă de tine
// Afișează parola și valoarea de pus în ADMIN_USERS (Vercel → Settings → Environment Variables), de forma
//   {"horia":"scrypt:…","laurentiu":"scrypt:…"}
import { randomBytes, scryptSync } from 'node:crypto';

const [user, given] = process.argv.slice(2);
if (!user || !/^[a-z0-9._-]{2,30}$/.test(user)) {
  console.error('Folosire: node scripts/admin-user.mjs <utilizator> [parolă]  (utilizator: litere mici, cifre, . _ -)');
  process.exit(1);
}
// Parolă lizibilă: 4 grupuri de câte 4 caractere, fără litere ușor de confundat
const ALPHA = 'abcdefghjkmnpqrstuvwxyz23456789';
const pass = given || [...randomBytes(16)].map((b, i) => ALPHA[b % ALPHA.length] + (i % 4 === 3 && i < 15 ? '-' : '')).join('');
const salt = randomBytes(16);
const hash = scryptSync(pass, salt, 32);
console.log(`Utilizator: ${user}`);
console.log(`Parolă:     ${pass}`);
console.log(`Hash:       "${user}":"scrypt:${salt.toString('base64url')}:${hash.toString('base64url')}"`);
