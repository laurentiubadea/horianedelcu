// Google Search Console, doar citire: ce caută oamenii pe Google când văd site-ul în rezultate.
// Autentificare cu un cont de serviciu Google (JSON-ul lui în GSC_CREDENTIALS, ca text sau base64), fără biblioteci:
// semnăm noi tokenul JWT (RS256) și îl schimbăm pe un access token valabil o oră.
import { createSign } from 'node:crypto';

const SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
let cached = null; // { value, exp } — rămâne în memorie cât trăiește instanța funcției

function credentials() {
  const raw = String(process.env.GSC_CREDENTIALS || '').trim();
  if (!raw) return null;
  try {
    const j = JSON.parse(raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8'));
    return j.client_email && j.private_key ? j : null;
  } catch {
    return null;
  }
}
export const hasGsc = () => Boolean(credentials());
export const gscSite = () => process.env.GSC_SITE || 'sc-domain:horianedelcu.com';

const fail = (code, detail) => Object.assign(new Error(`gsc:${code}`), { code, detail });
const b64url = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

async function accessToken() {
  if (cached && cached.exp > Date.now() + 60_000) return cached.value;
  const c = credentials();
  if (!c) throw fail('config');
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64url({ alg: 'RS256', typ: 'JWT' })}.${b64url({ iss: c.client_email, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 })}`;
  let sig;
  try {
    sig = createSign('RSA-SHA256').update(unsigned).sign(c.private_key, 'base64url');
  } catch {
    throw fail('config');
  }
  const r = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${sig}` }),
    signal: AbortSignal.timeout(8000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw fail('auth', j.error);
  cached = { value: j.access_token, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000 };
  return cached.value;
}

async function query(token, body) {
  const url = `https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(gscSite())}/searchAnalytics/query`;
  const r = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  const j = await r.json().catch(() => ({}));
  // 403: contul de serviciu nu e adăugat ca utilizator în Search Console; 404: proprietatea nu există
  if (r.status === 403) throw fail('access');
  if (r.status === 404) throw fail('site');
  if (!r.ok) throw fail('api', j.error?.status || r.status);
  return j.rows || [];
}

// Zilele în ora Pacificului, ca în Search Console
const pacificDay = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(d);
const addDays = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const round = (x, d = 1) => Math.round(x * 10 ** d) / 10 ** d;
const metrics = (r = {}) => ({
  clicks: r.clicks || 0,
  impressions: r.impressions || 0,
  ctr: round((r.ctr || 0) * 100, 1),
  position: r.impressions ? round(r.position || 0, 1) : null,
});
const byClicks = (a, b) => b.clicks - a.clicks || b.impressions - a.impressions;

// Rezumatul pentru dashboard: totaluri, serie zilnică, căutări și pagini
export async function gscReport(days) {
  const token = await accessToken();
  const endDate = pacificDay();
  const startDate = addDays(endDate, -(days - 1));
  const base = { startDate, endDate, dataState: 'all', type: 'web' };
  const [total, byDate, queries, pages] = await Promise.all([
    query(token, { ...base }),
    query(token, { ...base, dimensions: ['date'], rowLimit: days + 5 }),
    query(token, { ...base, dimensions: ['query'], rowLimit: 200 }),
    query(token, { ...base, dimensions: ['page'], rowLimit: 100 }),
  ]);
  const perDay = new Map(byDate.map((r) => [r.keys[0], r]));
  const series = [];
  for (let d = startDate; d <= endDate; d = addDays(d, 1)) series.push({ day: d, ...metrics(perDay.get(d)) });
  const top = (rows, n) => rows.map((r) => ({ key: r.keys[0], ...metrics(r) })).sort(byClicks).slice(0, n);
  return {
    connected: true,
    site: gscSite(),
    days,
    startDate,
    endDate,
    totals: metrics(total[0]),
    series,
    queries: top(queries, 25),
    pages: top(pages, 15),
    fetchedAt: Date.now(),
  };
}
