// „Următorul turneu” de sub clasamente: Romania Padel Tour (live din padeltour.ro) și FIP (turneul găsit de robot,
// cu scorurile din widgetul oficial cât se joacă), plus ce setează Horia din admin: linkuri YouTube, turneul FIP de rezervă.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { dayOf } from './http.js';
import { hasRedis, pipeline, redis, toObject } from './redis.js';
import { hasRpt, phaseOf, rptEntries, rptNext, rptStats, tooOld } from './rpt.js';
import { fipLive } from './fiplive.js';

const CFG_KEY = 'tour:cfg';
const LAST_KEY = 'tour:last'; // ultimul răspuns bun al surselor, folosit când una dintre ele nu răspunde
const LAST_TTL = 3 * 86400; // secunde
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

// setările și ultimul răspuns bun, dintr-un singur drum; fără Redis mergem mai departe doar cu sursele
async function readStore() {
  if (!hasRedis()) return { cfg: {}, last: null, ok: true };
  try {
    const [cfg, last] = await pipeline([['HGETALL', CFG_KEY], ['GET', LAST_KEY]], 3000);
    return { cfg: toObject(cfg), last: last ? JSON.parse(last) : null, ok: true };
  } catch (e) { console.error('tour store', e.message); return { cfg: {}, last: null, ok: false }; }
}

// fip-next.json îl scrie robotul (scripts/fip-next.mjs) și vine în pachetul funcției (vercel.json → includeFiles)
async function fipFile() {
  try { return JSON.parse(await readFile(join(process.cwd(), 'public/data/fip-next.json'), 'utf8')); } catch { return null; }
}

async function fipPart({ cfg, last }, test) {
  const file = test.fip ? { event: test.fip } : await fipFile(); // test.fip: alt turneu, pentru teste locale
  const ev = file?.event;
  if (!ev?.start || !ev?.end) return null;
  const today = test.today || dayOf();
  if (tooOld(ev.end, today)) return null;
  const from = ev.qualyStart && ev.qualyStart < ev.start ? ev.qualyStart : ev.start;
  const phase = phaseOf({ start: from, end: ev.end }, today);
  let live = null, stale = false;
  // programul zilei apare de obicei cu o seară înainte: începem să citim scorurile cu o zi înainte de primul meci
  if (ev.msl && addDays(from, -1) <= today) {
    live = await fipLive(ev, test).catch((e) => { console.error('fiplive', e.message); return undefined; });
    stale = live === undefined;
    if (stale && last?.fip?.url === ev.url) live = last.fip; // scorurile n-au răspuns: rămân meciurile de data trecută, cu ora lor
  }
  return {
    phase,
    name: ev.name, url: ev.url, city: ev.city || null, country: ev.country || null, category: ev.category || null,
    start: ev.start, end: ev.end, qualyStart: ev.qualyStart || null,
    // numele întreg de pe lista de înscriși; din widgetul de scor vine prescurtat („B. Dufour”)
    partner: ev.partner || live?.matches?.find((m) => m.partner)?.partner || cfg.fipPartner || null,
    matches: live?.matches || [],
    outcome: live?.outcome || null,
    ...(stale ? { stale, at: live?.at } : {}),
    video: cfg.fipVideo || null,
  };
}

// Padel Tour: turneul și forma, independente una de alta (dacă pică una, cealaltă tot ajunge pe site)
async function rptPart(test) {
  if (!hasRpt()) return {};
  const log = (k) => (e) => { console.error(k, e.message); return undefined; };
  const rows = await rptEntries().catch(log('rpt'));
  if (!rows) return {};
  const [next, stats] = await Promise.all([rptNext(rows, test).catch(log('rpt')), rptStats(rows).catch(log('rpt stats'))]);
  return { next, stats };
}

// Ultimul turneu știut, când padeltour.ro nu răspunde: faza se recalculează după zi, iar ora rămâne cea veche.
function revive(last, today) {
  const r = last?.rpt;
  if (r === undefined || r === null) return r === null ? null : undefined;
  if (tooOld(r.end, today)) return undefined;
  return { ...r, phase: r.phase === 'done' ? 'done' : phaseOf(r, today), at: r.at || last.at, stale: true };
}

export async function tourData(test = {}) {
  const at = new Date().toISOString();
  const store = readStore();
  const [{ cfg, last, ok }, { next, stats }, fip] = await Promise.all([
    store,
    rptPart(test),
    store.then((s) => fipPart(s, test)).catch((e) => { console.error('fip', e.message); return undefined; }),
  ]);
  const rpt = next !== undefined ? next && { ...next, at } : revive(last, test.today || dayOf());

  // ținem minte ce au răspuns sursele; ce a picat acum rămâne cum era
  if (hasRedis() && ok && !Object.keys(test).length) {
    const keep = {
      rpt: next !== undefined ? rpt : last?.rpt,
      stats: stats ? { ...stats, at } : last?.stats,
      fip: fip && !fip.stale ? { ...fip, at } : last?.fip,
      at,
    };
    if (next !== undefined || stats || (fip && !fip.stale)) {
      await pipeline([['SET', LAST_KEY, JSON.stringify(keep), 'EX', LAST_TTL]], 2000).catch((e) => console.error('tour last', e.message));
    }
  }
  return {
    rpt: rpt && { ...rpt, video: cfg.rptVideo || null },
    stats: stats ? { ...stats, at } : last?.stats, // forma și victoriile de pe Padel Tour, la zi
    fip,
    cfg: { fipUrl: cfg.fipUrl || null }, // pentru robot: turneul FIP setat de mână, dacă nu l-a găsit singur
    stale: !ok || next === undefined || !stats || fip === undefined || Boolean(fip?.stale) || undefined,
    at,
  };
}
