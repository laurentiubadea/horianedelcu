// „Următorul turneu” de sub clasamente: Romania Padel Tour (live din padeltour.ro) și FIP (turneul găsit de robot,
// cu scorurile din widgetul oficial cât se joacă), plus ce setează Horia din admin: linkuri YouTube, turneul FIP de rezervă.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { dayOf } from './http.js';
import { hasRedis, redis, toObject } from './redis.js';
import { hasRpt, rptNext } from './rpt.js';
import { fipLive } from './fiplive.js';

const CFG_KEY = 'tour:cfg';
const KEEP_DONE_DAYS = 2;
const addDays = (iso, d) => new Date(Date.parse(`${iso}T12:00:00Z`) + d * 86400000).toISOString().slice(0, 10);

// Transmisiunea poate fi pe orice site (YouTube, Facebook, site-ul clubului…), dar doar https, cu un domeniu
// adevărat și fără „utilizator@” în adresă (https://youtube.com@alt-site.ro ar duce de fapt pe alt-site.ro).
// Pe site, lângă buton apare domeniul, ca vizitatorul să știe unde ajunge.
const SAFE = /^https:\/\/[^\s"'<>`\\]{4,300}$/i;
const FIP_EVENT = /^https:\/\/(?:www\.)?padelfip\.com\/(?:[a-z]{2}\/)?events\/[a-z0-9-]+\/?$/i;
export function cleanVideo(s) {
  const v = String(s || '').trim();
  if (!SAFE.test(v)) return '';
  try {
    const u = new URL(v);
    const host = u.hostname;
    const ok = u.protocol === 'https:' && !u.username && !u.password && !u.port
      && /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(host); // nume de domeniu, nu IP sau localhost
    return ok ? v : '';
  } catch { return ''; }
}
export const cleanFipUrl = (s) => { const v = String(s || '').trim(); return FIP_EVENT.test(v) ? v.replace(/\/?$/, '/') : ''; };

export async function readCfg() {
  if (!hasRedis()) return {};
  try { return toObject(await redis('HGETALL', CFG_KEY)); } catch { return {}; }
}

export async function saveCfg(b, user) {
  const v = {
    rptVideo: cleanVideo(b.rptVideo),
    fipVideo: cleanVideo(b.fipVideo),
    fipUrl: cleanFipUrl(b.fipUrl),
    fipPartner: String(b.fipPartner || '').replace(/<[^>]*>/g, '').replace(/[<>"`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60),
    by: user,
    at: new Date().toISOString(),
  };
  const bad = ['rptVideo', 'fipVideo', 'fipUrl'].filter((k) => String(b[k] || '').trim() && !v[k]);
  if (bad.length) return { error: 'invalid', fields: bad };
  await redis('HSET', CFG_KEY, ...Object.entries(v).flat());
  return { ok: true, cfg: v };
}

// fip-next.json îl scrie robotul (scripts/fip-next.mjs) și vine în pachetul funcției (vercel.json → includeFiles)
async function fipFile() {
  try { return JSON.parse(await readFile(join(process.cwd(), 'public/data/fip-next.json'), 'utf8')); } catch { return null; }
}

async function fipPart(cfg, test) {
  const file = test.fip ? { event: test.fip } : await fipFile(); // test.fip: alt turneu, pentru teste locale
  const ev = file?.event;
  if (!ev?.start || !ev?.end) return null;
  const today = test.today || dayOf();
  if (ev.end < addDays(today, -KEEP_DONE_DAYS)) return null;
  const from = ev.qualyStart && ev.qualyStart < ev.start ? ev.qualyStart : ev.start;
  const phase = ev.end < today ? 'done' : from <= today ? 'live' : 'upcoming';
  let live = null;
  // programul zilei apare de obicei cu o seară înainte: începem să citim scorurile cu o zi înainte de primul meci
  if (ev.msl && addDays(from, -1) <= today) live = await fipLive(ev, test).catch((e) => { console.error('fiplive', e.message); return null; });
  return {
    phase,
    name: ev.name, url: ev.url, city: ev.city || null, country: ev.country || null, category: ev.category || null,
    start: ev.start, end: ev.end, qualyStart: ev.qualyStart || null,
    // numele întreg de pe lista de înscriși; din widgetul de scor vine prescurtat („B. Dufour”)
    partner: ev.partner || live?.matches?.find((m) => m.partner)?.partner || cfg.fipPartner || null,
    matches: live?.matches || [],
    outcome: live?.outcome || null,
    video: cfg.fipVideo || null,
  };
}

export async function tourData(test = {}) {
  const cfg = await readCfg();
  const [rpt, fip] = await Promise.all([
    hasRpt() ? rptNext(test).catch((e) => { console.error('rpt', e.message); return undefined; }) : undefined,
    fipPart(cfg, test).catch((e) => { console.error('fip', e.message); return undefined; }),
  ]);
  return {
    rpt: rpt === undefined ? undefined : rpt && { ...rpt, video: cfg.rptVideo || null },
    fip,
    cfg: { fipUrl: cfg.fipUrl || null }, // pentru robot: turneul FIP setat de mână, dacă nu l-a găsit singur
    at: new Date().toISOString(),
  };
}
