import { createHmac, scryptSync, timingSafeEqual } from 'node:crypto';

// Conturile de admin: ADMIN_USERS = {"horia":"scrypt:<sare>:<hash>", "laurentiu":"…"} (generate cu scripts/admin-user.mjs)
const MAX_AGE = 180 * 86400; // 180 de zile: pe telefon rămâi logat
const users = () => {
  try {
    return JSON.parse(process.env.ADMIN_USERS || '{}') || {};
  } catch {
    return {};
  }
};

export function checkPassword(user, pass) {
  const rec = users()[String(user || '').trim().toLowerCase()];
  // Calculăm hash-ul și când utilizatorul nu există, ca timpul de răspuns să nu-l trădeze
  const [alg, salt, hash] = String(rec || 'scrypt:AAAAAAAAAAAAAAAAAAAAAA:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA').split(':');
  if (alg !== 'scrypt' || !salt || !hash) return false;
  const want = Buffer.from(hash, 'base64url');
  const got = scryptSync(String(pass || '').slice(0, 200), Buffer.from(salt, 'base64url'), want.length || 32);
  return Boolean(rec) && want.length === got.length && timingSafeEqual(want, got);
}

const sign = (data) => createHmac('sha256', process.env.SESSION_SECRET).update(data).digest('base64url');

export function makeSession(user) {
  const data = Buffer.from(JSON.stringify({ u: user, e: Date.now() + MAX_AGE * 1000 })).toString('base64url');
  return `${data}.${sign(data)}`;
}

// Utilizatorul din cookie-ul semnat, sau null
export function sessionUser(req) {
  if (!process.env.SESSION_SECRET) return null;
  const m = String(req.headers.cookie || '').match(/(?:^|;\s*)hn_s=([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/);
  if (!m) return null;
  const [data, mac] = m[1].split('.');
  const a = Buffer.from(mac);
  const b = Buffer.from(sign(data));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const s = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    return s.e > Date.now() && users()[s.u] ? s.u : null;
  } catch {
    return null;
  }
}

export const sessionCookie = (token) => `hn_s=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${MAX_AGE}`;
export const clearCookie = 'hn_s=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0';

// Cheia linkului de calendar (/api/cal?t=…): derivată din SESSION_SECRET, deci se schimbă doar odată cu el
export const calToken = () => createHmac('sha256', process.env.SESSION_SECRET).update('cal-v1').digest('hex').slice(0, 32);
