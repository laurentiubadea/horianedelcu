// Programul lui Horia: sloturile de lecții care se pot rezerva de pe site.
// Vin din trei surse și se calculează la fiecare cerere (în Redis stau doar regulile, nu fiecare oră):
//   • „Program săptămânal”: șabloane (ex. marți 18:00, grup intermediari, 4 locuri), hash `tpl`
//   • sloturi „o singură dată”, hash `slot1`
//   • calendarul iPhone „LectiiApp”, partajat ca link public iCloud (cheia `cfg:ical`), citit cel mult o dată la 5 minute
// Un slot anulat de Horia stă în hash-ul `slotx`; rezervările unui slot sunt în setul `book:<id>`.
import { createHash, randomBytes } from 'node:crypto';
import { pipeline, redis } from './redis.js';
import { TZ, zonedParts, zonedToUtc } from './tz.js';
import { expandEvents, parseIcs, toHttps } from './ics.js';

export const SLOT = {
  format: {
    solo: { ro: 'Individual', en: 'One-to-one' },
    duo: { ro: 'În doi', en: 'Pairs' },
    group: { ro: 'Grup', en: 'Group' },
  },
  level: {
    any: { ro: 'Orice nivel', en: 'Any level' },
    beg: { ro: 'Începători', en: 'Beginners' },
    int: { ro: 'Intermediari', en: 'Intermediate' },
    adv: { ro: 'Avansați', en: 'Advanced' },
  },
};
export const slotLabel = (f, k, lang = 'ro') => SLOT[f]?.[k]?.[lang] || k;
export const MAX_CAP = 8;
export const PUBLIC_DAYS = 28; // cât de departe în viitor se poate rezerva
export const CUTOFF_MIN = 60; // rezervări până cu o oră înainte
export const SLOT_ID = /^[a-z0-9-]{4,40}$/;
const DAY = 86400000;

const pad = (n) => String(n).padStart(2, '0');
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const titleOf = (s) => s.title || `${slotLabel('format', s.format)} · ${slotLabel('level', s.level)}`;

// Ziua, ora și tipul, ca text pentru emailuri și notificări
const WHEN = { ro: new Intl.DateTimeFormat('ro-RO', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }),
  en: new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) };
export const slotWhen = (ms, lang = 'ro') => WHEN[lang === 'en' ? 'en' : 'ro'].format(new Date(ms));
export const slotKind = (s, lang = 'ro') => `${slotLabel('format', s.format, lang)} · ${slotLabel('level', s.level, lang)}`;

/* ---------- validarea a ce trimite dashboard-ul ---------- */

function common(b) {
  const format = SLOT.format[b.format] ? b.format : '';
  const level = SLOT.level[b.level] ? b.level : 'any';
  const min = Number(b.min);
  let cap = Number(b.cap);
  if (!Number.isInteger(cap)) cap = format === 'group' ? 4 : format === 'duo' ? 2 : 1;
  const bad = [];
  if (!format) bad.push('format');
  if (!Number.isInteger(min) || min < 30 || min > 240 || min % 5) bad.push('min');
  if (cap < 1 || cap > MAX_CAP) bad.push('cap');
  const title = String(b.title || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
  const note = String(b.note || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 140);
  return { v: { format, level, min, cap, title, note }, bad };
}

export function cleanTpl(b) {
  const { v, bad } = common(b);
  const wd = Number(b.wd);
  const time = String(b.time || '');
  if (!(wd >= 1 && wd <= 7 && Number.isInteger(wd))) bad.push('wd');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) bad.push('time');
  const from = isDate(b.from) ? b.from : '';
  const until = isDate(b.until) ? b.until : '';
  if (until && from && until < from) bad.push('until');
  const id = /^[a-z0-9]{6,12}$/.test(String(b.id || '')) ? b.id : randomBytes(4).toString('hex');
  return { tpl: { id, wd, time, from, until, ...v }, bad };
}

export function cleanOnce(b) {
  const { v, bad } = common(b);
  const start = Math.round(Number(b.start) / 60000) * 60000;
  const now = Date.now();
  if (!Number.isFinite(start) || start < now - DAY || start > now + 400 * DAY) bad.push('start');
  const id = /^[a-z0-9]{6,12}$/.test(String(b.id || '')) ? b.id : randomBytes(4).toString('hex');
  return { once: { id, start, ...v }, bad };
}

/* ---------- calendarul iPhone „LectiiApp” ---------- */

// Din titlul evenimentului: „Clasă intermediari 4 pers”, „Individual orice nivel”, „În doi începători”
export function guess(text) {
  const t = String(text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  let format = '';
  if (/individual|1\s*(la|on|-|:)\s*1|privat|private/.test(t)) format = 'solo';
  else if (/\bin doi\b|\bduo\b|pereche|\bpairs?\b|2 jucatori|2 players/.test(t)) format = 'duo';
  else if (/grup|clasa|\bclass\b|group|clinic/.test(t)) format = 'group';
  let level = 'any';
  if (/incepat|beginner/.test(t)) level = 'beg';
  else if (/intermed/.test(t)) level = 'int';
  else if (/avansat|advanced|turnee|competit/.test(t)) level = 'adv';
  const m = t.match(/(\d{1,2})\s*(pers|persoane|jucatori|locuri|loc\b|players|spots|places)/) || t.match(/max\.?\s*(\d{1,2})/);
  let cap = m ? Math.min(MAX_CAP, Math.max(1, Number(m[1]))) : 0;
  if (!format) format = cap >= 3 ? 'group' : cap === 2 ? 'duo' : 'solo';
  if (!cap) cap = format === 'group' ? 4 : format === 'duo' ? 2 : 1;
  return { format, level, cap };
}

const ICAL_TTL = 300;

// Evenimentele din link, păstrate 5 minute în Redis ca site-ul să nu ceară iCloud la fiecare vizită
async function icalEvents(url, force = false) {
  if (!force) {
    const hit = await redis('GET', 'ical:v1');
    if (hit) {
      const c = JSON.parse(hit);
      if (c.url === url) return c.events;
    }
  }
  const status = { at: Date.now(), ok: false, n: 0, err: '' };
  let events = [];
  try {
    const https = toHttps(url);
    if (!https) throw new Error('link');
    const r = await fetch(https, { headers: { Accept: 'text/calendar, */*;q=0.5', 'User-Agent': 'HN-Admin/1.0' }, redirect: 'follow', signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(`http ${r.status}`);
    // după redirecționări trebuie să rămânem tot pe un domeniu de calendar permis
    if (!toHttps(r.url)) throw new Error('link');
    const text = (await r.text()).slice(0, 3_000_000);
    if (!/BEGIN:VCALENDAR/.test(text)) throw new Error('format');
    events = parseIcs(text);
    status.ok = true;
    status.n = events.length;
  } catch (e) {
    status.err = String(e.message || e).slice(0, 80);
    // la eroare păstrăm ultima variantă bună, dacă există
    const old = await redis('GET', 'ical:last');
    if (old) {
      const c = JSON.parse(old);
      if (c.url === url) events = c.events;
    }
  }
  const pack = JSON.stringify({ url, events });
  const cmds = [['SET', 'ical:v1', pack, 'EX', ICAL_TTL], ['SET', 'ical:status', JSON.stringify(status)]];
  if (status.ok) cmds.push(['SET', 'ical:last', pack]);
  await pipeline(cmds);
  return events;
}

/* ---------- toate sloturile dintr-un interval ---------- */

function tplSlots(t, from, to) {
  const out = [];
  const [hh, mm] = t.time.split(':').map(Number);
  const p = zonedParts(from);
  const end = to + DAY;
  for (let x = Date.UTC(p.y, p.mo - 1, p.d); x < end; x += DAY) {
    const dt = new Date(x);
    const wd = ((dt.getUTCDay() + 6) % 7) + 1;
    if (wd !== t.wd) continue;
    const y = dt.getUTCFullYear();
    const mo = dt.getUTCMonth() + 1;
    const d = dt.getUTCDate();
    const date = `${y}-${pad(mo)}-${pad(d)}`;
    if ((t.from && date < t.from) || (t.until && date > t.until)) continue;
    const start = zonedToUtc(y, mo, d, hh, mm);
    if (start < from || start >= to) continue;
    out.push({ id: `w${t.id}-${y}${pad(mo)}${pad(d)}${pad(hh)}${pad(mm)}`, src: 'week', tplId: t.id, start, min: t.min,
      format: t.format, level: t.level, cap: t.cap, title: t.title, note: t.note });
  }
  return out;
}

// „Clasă intermediari 4 pers” → „Clasă intermediari” (locurile se văd oricum lângă oră)
const CAP_WORDS = /\s*[-–,(]?\s*(?:max\.?\s*)?\d{1,2}\s*(?:pers(?:\.|oane)?|persons?|jucători|jucatori|locuri|loc|players|spots|places)\b\.?\)?/giu;
const icalTitle = (s) => String(s || '').replace(CAP_WORDS, '').replace(/\s+/g, ' ').trim().slice(0, 60); // gol → titlul implicit (format · nivel)

function icalSlots(events, from, to) {
  return expandEvents(events, from, to).map((o) => {
    const g = guess(`${o.summary} ${o.description || ''}`);
    const min = Math.max(15, Math.min(480, Math.round((o.end - o.start) / 60000)));
    const id = `i${createHash('sha256').update(`${o.uid}|${o.rid ?? o.start}`).digest('hex').slice(0, 14)}`;
    return { id, src: 'ical', start: o.start, min, ...g, title: icalTitle(o.summary), note: String(o.location || '').slice(0, 140) };
  });
}

export async function readConfig() {
  const [tpl, once, off, url] = await pipeline([['HGETALL', 'tpl'], ['HGETALL', 'slot1'], ['HGETALL', 'slotx'], ['GET', 'cfg:ical']]);
  const obj = (flat) => {
    const o = {};
    for (let i = 0; i + 1 < (flat || []).length; i += 2) {
      try { o[flat[i]] = JSON.parse(flat[i + 1]); } catch { /* valoare stricată: o ignorăm */ }
    }
    return o;
  };
  return { tpls: obj(tpl), once: obj(once), off: obj(off), url: url || '' };
}

// Sloturile dintre `from` și `to`, sortate, cu numărul de rezervări (și lista lor, pentru dashboard)
export async function getSlots(from, to, { force = false, members = false, cfg } = {}) {
  const c = cfg || await readConfig();
  let list = Object.values(c.tpls).flatMap((t) => tplSlots(t, from, to));
  for (const o of Object.values(c.once)) {
    if (o.start >= from && o.start < to) list.push({ ...o, id: `o${o.id}`, src: 'once', onceId: o.id });
  }
  if (c.url) {
    try {
      list.push(...icalSlots(await icalEvents(c.url, force), from, to));
    } catch (e) {
      console.error('ical', e);
    }
  }
  list = list.map((s) => ({ ...s, end: s.start + s.min * 60000, custom: Boolean(s.title), title: titleOf(s), off: Boolean(c.off[s.id]) }));
  list.sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
  if (list.length) {
    const res = await pipeline(list.map((s) => (members ? ['SMEMBERS', `book:${s.id}`] : ['SCARD', `book:${s.id}`])));
    list.forEach((s, i) => {
      if (members) {
        s.booked = res[i] || [];
        s.n = s.booked.length;
      } else s.n = Number(res[i]) || 0;
    });
  }
  return list;
}

// Ce vede vizitatorul: doar sloturile active, de peste o oră până la 4 săptămâni, fără nume
export async function publicSlots() {
  const now = Date.now();
  const list = await getSlots(now + CUTOFF_MIN * 60000, now + PUBLIC_DAYS * DAY);
  return list.filter((s) => !s.off).map((s) => ({
    id: s.id, start: s.start, min: s.min, title: s.custom ? s.title : '', format: s.format, level: s.level, cap: s.cap,
    left: Math.max(0, s.cap - s.n), note: s.note || '',
  }));
}

export async function findSlot(id, opts = {}) {
  if (!SLOT_ID.test(String(id || ''))) return null;
  const now = Date.now();
  const list = await getSlots(now - 2 * DAY, now + (PUBLIC_DAYS + 30) * DAY, opts);
  return list.find((s) => s.id === id) || null;
}

/* ---------- rezervări: un loc se ia atomic, ca două persoane să nu prindă ultimul loc în același timp ---------- */

export const phoneKey = (p) => createHash('sha256').update(String(p)).digest('base64url').slice(0, 16);
const TAKE = `if redis.call('SISMEMBER', KEYS[2], ARGV[3]) == 1 then return -1 end
if redis.call('SCARD', KEYS[1]) >= tonumber(ARGV[1]) then return 0 end
redis.call('SADD', KEYS[1], ARGV[2])
redis.call('SADD', KEYS[2], ARGV[3])
redis.call('EXPIRE', KEYS[1], ARGV[4])
redis.call('EXPIRE', KEYS[2], ARGV[4])
return 1`;

// 1 = rezervat, 0 = complet, -1 = același telefon e deja înscris la slotul ăsta
export async function takeSeat(slot, reqId, phone) {
  const ttl = Math.max(86400, Math.ceil((slot.end - Date.now()) / 1000) + 400 * 86400);
  return Number(await redis('EVAL', TAKE, '2', `book:${slot.id}`, `bookp:${slot.id}`, String(slot.cap), reqId, phoneKey(phone), String(ttl)));
}

export async function freeSeat(slotId, reqId, phone) {
  if (!SLOT_ID.test(String(slotId || ''))) return;
  await pipeline([['SREM', `book:${slotId}`, reqId], ['SREM', `bookp:${slotId}`, phoneKey(phone)]]);
}

// Ce se păstrează pe cerere despre slot (rămâne corect chiar dacă slotul se schimbă sau dispare)
export const snapshot = (s) => ({ id: s.id, start: s.start, min: s.min, title: s.title, custom: s.custom !== false, format: s.format, level: s.level, cap: s.cap, note: s.note || '' });
// Titlul în limba clientului: cel scris de Horia rămâne cum e, cel implicit („Grup · Începători”) se traduce
export const slotTitle = (s, lang = 'ro') => (s.custom === false ? slotKind(s, lang) : s.title);
