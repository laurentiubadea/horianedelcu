// /api/cal?t=<cheie>: lecțiile programate din admin, ca abonament de calendar (iPhone, Google, Outlook).
// Telefonul cere singur linkul din când în când, deci o lecție salvată în admin apare în calendar fără alt pas.
// Fără cheia corectă răspunsul e 404, ca linkul să nu poată fi ghicit.
import { timingSafeEqual } from 'node:crypto';
import { calToken } from './_lib/auth.js';
import { SITE } from './_lib/http.js';
import { hasRedis, redis } from './_lib/redis.js';
import { label, labels } from './_lib/fields.js';

const notFound = (res) => {
  res.statusCode = 404;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end('Not found');
};

// Rezervările din program, grupate pe slot (aceeași oră de început, ca o lecție mutată să rămână separat)
function groupBySlot(items) {
  const g = {};
  for (const r of items) {
    if (!(r.slot && r.slotId)) continue;
    const k = `${r.slotId}|${r.lessonAt}`;
    (g[k] ||= []).push(r);
  }
  return g;
}

// Textul din câmpurile iCalendar: \ ; , și rândurile noi se scriu cu backslash
const esc = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
// 20261211T160000Z
const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
// Rândurile mai lungi de 75 de octeți se împart; continuarea începe cu un spațiu
function fold(line) {
  if (Buffer.byteLength(line) <= 75) return line;
  const out = [];
  let cur = '';
  let len = 0;
  let max = 75;
  for (const ch of line) {
    const n = Buffer.byteLength(ch);
    if (len + n > max) {
      out.push(cur);
      cur = '';
      len = 0;
      max = 74;
    }
    cur += ch;
    len += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}

function event(r, now) {
  const start = Number(r.lessonAt);
  const min = Number.isInteger(r.lessonMin) ? r.lessonMin : 60;
  const admin = `${SITE}/admin/#r=${r.id}`;
  const desc = [
    `Telefon: ${r.phone || '–'}`,
    `Nivel: ${label('level', r.level)}`,
    `Format: ${label('format', r.format)}`,
    `Obiective: ${labels('goals', r.goals) || '–'}`,
    r.note ? `Notă: ${r.note}` : '',
    '',
    `Cererea în admin: ${admin}`,
  ].filter((x, i, a) => x !== '' || (i > 0 && a[i - 1] !== '')).join('\n');
  return [
    'BEGIN:VEVENT',
    `UID:${r.id}@horianedelcu.com`,
    `DTSTAMP:${stamp(now)}`,
    `LAST-MODIFIED:${stamp(r.updatedAt || r.at || now)}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(start + min * 60000)}`,
    `SUMMARY:${esc(`Padel · ${r.name} (${label('format', r.format)})`)}`,
    `LOCATION:${esc('Magic Smash Club, București')}`,
    `DESCRIPTION:${esc(desc)}`,
    `URL:${admin}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${esc(`Lecție de padel cu ${r.name} peste o oră`)}`,
    'TRIGGER:-PT60M',
    'END:VALARM',
    'END:VEVENT',
  ];
}

// Un slot din program cu toți cei înscriși: un singur eveniment (ex. „Grup · Intermediari (3/4)”)
function slotEvent(list, now) {
  const s = list[0].slot;
  const start = Number(list[0].lessonAt);
  const people = list.map((r) => `• ${r.name} · ${r.phone || '–'}${r.note ? ` · ${r.note}` : ''}`);
  const desc = [`Înscriși (${list.length}/${s.cap}):`, ...people, '', `Programul în admin: ${SITE}/admin/#program`].join('\n');
  const last = Math.max(...list.map((r) => r.updatedAt || r.at || now));
  return [
    'BEGIN:VEVENT',
    `UID:slot-${s.id}-${start.toString(36)}@horianedelcu.com`,
    `DTSTAMP:${stamp(now)}`,
    `LAST-MODIFIED:${stamp(last)}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(start + (Number(list[0].lessonMin) || s.min) * 60000)}`,
    `SUMMARY:${esc(s.cap > 1 ? `Padel · ${s.title} (${list.length}/${s.cap})` : `Padel · ${s.title} · ${list[0].name}`)}`,
    `LOCATION:${esc(`Magic Smash Club, București${s.note ? ` · ${s.note}` : ''}`)}`,
    `DESCRIPTION:${esc(desc)}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${esc(`Lecție de padel peste o oră: ${s.title}`)}`,
    'TRIGGER:-PT60M',
    'END:VALARM',
    'END:VEVENT',
  ];
}

export default async function handler(req, res) {
  const t = String(req.query?.t || '');
  if (!process.env.SESSION_SECRET || !/^[a-f0-9]{32}$/.test(t) || !timingSafeEqual(Buffer.from(t), Buffer.from(calToken()))) return notFound(res);
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.statusCode = 405;
    res.setHeader('Allow', 'GET');
    return res.end();
  }
  if (!hasRedis()) {
    res.statusCode = 503;
    return res.end();
  }
  try {
    const ids = (await redis('ZRANGE', 'reqs', 0, 499, 'REV')) || [];
    const raw = ids.length ? await redis('MGET', ...ids.map((id) => `req:${id}`)) : [];
    const now = Date.now();
    const items = raw.filter(Boolean).map((x) => JSON.parse(x)).filter((r) => Number(r.lessonAt) > 0);
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//horianedelcu.com//HN Admin//RO',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      `X-WR-CALNAME:${esc('Lecții padel')}`,
      'X-WR-TIMEZONE:Europe/Bucharest',
      'REFRESH-INTERVAL;VALUE=DURATION:PT15M',
      'X-PUBLISHED-TTL:PT15M',
      ...items.filter((r) => !(r.slot && r.slotId)).flatMap((r) => event(r, now)),
      ...Object.values(groupBySlot(items)).flatMap((list) => slotEvent(list, now)),
      'END:VCALENDAR',
    ];
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', 'inline; filename="lectii-padel.ics"');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex');
    res.end(`${lines.map(fold).join('\r\n')}\r\n`);
  } catch (e) {
    console.error('cal', e);
    res.statusCode = 500;
    res.end();
  }
}
