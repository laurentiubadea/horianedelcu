// GET  /api/training: sloturile din programul lui Horia care se pot rezerva (fără nume, doar locuri libere).
// POST /api/training: o cerere de antrenament din formularul de pe site, sau, cu slotId, rezervarea unui loc.
// Se salvează întâi (ca să nu se piardă), apoi pleacă notificările: email, push în admin, WhatsApp.
import { createHash, randomBytes } from 'node:crypto';
import { allowedOrigin, body, dayOf, ipHash, send } from './_lib/http.js';
import { clean, EMAIL, phone, pick } from './_lib/clean.js';
import { KEYS } from './_lib/fields.js';
import { hasRedis, pipeline, redis } from './_lib/redis.js';
import { notifyNewRequest } from './_lib/notify.js';
import { CUTOFF_MIN, PUBLIC_DAYS, findSlot, freeSeat, publicSlots, snapshot, takeSeat } from './_lib/slots.js';

const KEEP = 365 * 86400; // cererile se șterg singure după 12 luni (promis în nota de confidențialitate)
const PER_IP_HOUR = 4;
const PER_DAY = 50;

export default async function handler(req, res) {
  if (req.method === 'GET') {
    if (!hasRedis()) return send(res, 200, { slots: [] });
    try {
      // 20 s doar în CDN-ul Vercel (browserul primește no-store): o pagină vizitată des nu întreabă Redis la fiecare vizită;
      // locul liber îl verifică oricum rezervarea, atomic
      return send(res, 200, { slots: await publicSlots(), days: PUBLIC_DAYS }, { 'Vercel-CDN-Cache-Control': 'max-age=20, stale-while-revalidate=40' });
    } catch (e) {
      console.error('slots', e);
      return send(res, 200, { slots: [] });
    }
  }
  if (req.method !== 'POST') return send(res, 405, { error: 'method' }, { Allow: 'GET, POST' });
  if (!allowedOrigin(req)) return send(res, 403, { error: 'origin' });
  if (!hasRedis()) return send(res, 503, { error: 'storage' });

  const b = body(req);
  if (b.slotId) return book(req, res, b);
  // Capcane pentru boți: câmpul ascuns completat sau formular trimis în mai puțin de 3 secunde.
  // Răspundem „ok” ca botul să nu afle că a fost oprit.
  if (b.botcheck || !(Number(b.t) >= 3000)) return send(res, 200, { ok: true });

  const r = {
    name: clean(b.name, 100),
    phone: phone(b.phone),
    email: clean(b.email, 254),
    level: KEYS.level.includes(b.level) ? b.level : '',
    format: KEYS.format.includes(b.format) ? b.format : '',
    when: pick(b.when, KEYS.when),
    goals: pick(b.goals, KEYS.goals),
    message: clean(b.message, 2000, true),
    lang: b.lang === 'en' ? 'en' : 'ro',
  };
  const bad = [];
  if (r.name.length < 2) bad.push('name');
  if (!r.phone) bad.push('phone');
  if (!EMAIL.test(r.email)) bad.push('email');
  if (!r.level) bad.push('level');
  if (!r.format) bad.push('format');
  if (!r.when.length) bad.push('when');
  if (b.consent !== true) bad.push('consent');
  if (bad.length) return send(res, 400, { error: 'invalid', fields: bad });

  try {
    const ip = ipHash(req);
    const day = dayOf();
    const dup = createHash('sha256').update(r.phone).digest('base64url').slice(0, 16);
    const [perIp, , perDay, , fresh] = await pipeline([
      ['INCR', `rl:train:${ip}`], ['EXPIRE', `rl:train:${ip}`, 3600, 'NX'],
      ['INCR', `rl:train:day:${day}`], ['EXPIRE', `rl:train:day:${day}`, 172800, 'NX'],
      ['SET', `dup:train:${dup}`, '1', 'EX', 600, 'NX'],
    ]);
    if (perIp > PER_IP_HOUR || perDay > PER_DAY) return send(res, 429, { error: 'rate' });
    // Același telefon în ultimele 10 minute (dublu-click, reîncercare): e deja salvată, nu mai notificăm
    if (fresh === null) return send(res, 200, { ok: true });

    r.at = Date.now();
    r.id = `${r.at.toString(36)}${randomBytes(3).toString('hex')}`;
    r.status = 'new';
    r.note = '';
    await pipeline([
      ['SET', `req:${r.id}`, JSON.stringify(r), 'EX', KEEP],
      ['ZADD', 'reqs', r.at, r.id],
      ['HINCRBY', `a:${day}`, 'e:training', 1],
    ]);

    r.notify = await notifyNewRequest(r);
    await redis('SET', `req:${r.id}`, JSON.stringify(r), 'KEEPTTL').catch(() => {});
    return send(res, 200, { ok: true });
  } catch (e) {
    console.error('training', e);
    return send(res, 500, { error: 'server' });
  }
}

// Rezervarea unui loc într-un slot din program. Formatul și ziua vin din slot, nu din formular.
async function book(req, res, b) {
  if (b.botcheck || !(Number(b.t) >= 3000)) return send(res, 200, { ok: true });
  const r = {
    name: clean(b.name, 100),
    phone: phone(b.phone),
    email: clean(b.email, 254),
    level: KEYS.level.includes(b.level) ? b.level : '',
    when: [],
    goals: pick(b.goals, KEYS.goals),
    message: clean(b.message, 2000, true),
    lang: b.lang === 'en' ? 'en' : 'ro',
  };
  const bad = [];
  if (r.name.length < 2) bad.push('name');
  if (!r.phone) bad.push('phone');
  if (!EMAIL.test(r.email)) bad.push('email');
  if (!r.level) bad.push('level');
  if (b.consent !== true) bad.push('consent');
  if (bad.length) return send(res, 400, { error: 'invalid', fields: bad });

  try {
    const ip = ipHash(req);
    const day = dayOf();
    const [perIp, , perDay] = await pipeline([
      ['INCR', `rl:train:${ip}`], ['EXPIRE', `rl:train:${ip}`, 3600, 'NX'],
      ['INCR', `rl:train:day:${day}`], ['EXPIRE', `rl:train:day:${day}`, 172800, 'NX'],
    ]);
    if (perIp > PER_IP_HOUR || perDay > PER_DAY) return send(res, 429, { error: 'rate' });

    const slot = await findSlot(String(b.slotId));
    const now = Date.now();
    if (!slot || slot.off || slot.start < now + CUTOFF_MIN * 60000 || slot.start > now + (PUBLIC_DAYS + 1) * 86400000) return send(res, 409, { error: 'gone' });

    r.at = now;
    r.id = `${r.at.toString(36)}${randomBytes(3).toString('hex')}`;
    const got = await takeSeat(slot, r.id, r.phone);
    if (got === 0) return send(res, 409, { error: 'full' });
    // același telefon e deja înscris (dublu-click, reîncercare): e deja salvată, nu mai notificăm
    if (got === -1) return send(res, 200, { ok: true, again: true });

    Object.assign(r, {
      format: slot.format, status: 'new', note: '', kind: 'booking',
      slotId: slot.id, slot: snapshot(slot), lessonAt: slot.start, lessonMin: slot.min,
    });
    try {
      await pipeline([
        ['SET', `req:${r.id}`, JSON.stringify(r), 'EX', KEEP],
        ['ZADD', 'reqs', r.at, r.id],
        ['HINCRBY', `a:${day}`, 'e:training', 1],
      ]);
    } catch (e) {
      await freeSeat(slot.id, r.id, r.phone).catch(() => {});
      throw e;
    }
    r.notify = await notifyNewRequest(r);
    await redis('SET', `req:${r.id}`, JSON.stringify(r), 'KEEPTTL').catch(() => {});
    return send(res, 200, { ok: true, left: Math.max(0, slot.cap - slot.n - 1) });
  } catch (e) {
    console.error('book', e);
    return send(res, 500, { error: 'server' });
  }
}
