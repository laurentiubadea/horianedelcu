// POST /api/training: o cerere de antrenament din formularul de pe site.
// Se salvează întâi (ca să nu se piardă), apoi pleacă notificările: email, push în admin, WhatsApp.
import { createHash, randomBytes } from 'node:crypto';
import { allowedOrigin, body, dayOf, ipHash, send } from './_lib/http.js';
import { clean, EMAIL, phone, pick } from './_lib/clean.js';
import { KEYS } from './_lib/fields.js';
import { hasRedis, pipeline, redis } from './_lib/redis.js';
import { notifyNewRequest } from './_lib/notify.js';

const KEEP = 365 * 86400; // cererile se șterg singure după 12 luni (promis în nota de confidențialitate)
const PER_IP_HOUR = 4;
const PER_DAY = 50;

export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'method' }, { Allow: 'POST' });
  if (!allowedOrigin(req)) return send(res, 403, { error: 'origin' });
  if (!hasRedis()) return send(res, 503, { error: 'storage' });

  const b = body(req);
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
