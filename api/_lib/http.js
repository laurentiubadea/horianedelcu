import { createHash } from 'node:crypto';

export const SITE = (process.env.SITE_URL || 'https://horianedelcu.com').replace(/\/+$/, '');

export function send(res, status, data, headers = {}) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.end(JSON.stringify(data));
}

export function empty(res, status = 204) {
  res.statusCode = status;
  res.setHeader('Cache-Control', 'no-store');
  res.end();
}

// Vercel parsează singur JSON-ul; sendBeacon trimite text/plain, deci îl citim și ca text
export function body(req) {
  const b = req.body;
  if (b && typeof b === 'object' && !Buffer.isBuffer(b)) return b;
  try {
    return JSON.parse(Buffer.isBuffer(b) ? b.toString('utf8') : String(b || '')) || {};
  } catch {
    return {};
  }
}

export const clientIp = (req) => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress || '';

// Amprentă scurtă și nereversibilă a conexiunii (pentru limite anti-abuz). IP-ul nu se salvează nicăieri.
export const ipHash = (req) => createHash('sha256').update(`${process.env.ANALYTICS_SALT || ''}|${clientIp(req)}`).digest('base64url').slice(0, 16);

// Doar paginile noastre pot trimite (site-ul, adresele de preview Vercel, localhost la dezvoltare)
const ORIGINS = [
  /^https:\/\/(www\.)?horianedelcu\.com$/,
  /^https:\/\/horianedelcu(-[a-z0-9-]+)?\.vercel\.app$/,
  /^http:\/\/localhost(:\d+)?$/,
];
export function allowedOrigin(req) {
  const o = req.headers.origin;
  if (!o) return false;
  return ORIGINS.some((re) => re.test(o));
}

// Ziua curentă după ora României, AAAA-LL-ZZ
const DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' });
export const dayOf = (d = new Date()) => DAY.format(d);
export function lastDays(n) {
  const out = [];
  const now = Date.now();
  for (let i = n - 1; i >= 0; i--) out.push(dayOf(new Date(now - i * 86400000)));
  return [...new Set(out)];
}
