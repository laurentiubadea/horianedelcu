// /api/admin?op=…: tot ce folosește dashboard-ul de admin (o singură funcție, ca să rămânem în limitele planului gratuit).
import { SITE, allowedOrigin, body, dayOf, ipHash, lastDays, send } from './_lib/http.js';
import { calToken, checkPassword, clearCookie, makeSession, sessionCookie, sessionUser } from './_lib/auth.js';
import { hasRedis, pipeline, redis, toObject } from './_lib/redis.js';
import { clean, EMAIL, phone as cleanPhone } from './_lib/clean.js';
import { mailCancelled, mailRequester, sendPush, subId } from './_lib/notify.js';
import { SLOT_ID, cleanOnce, cleanTpl, findSlot, freeSeat, getSlots, readConfig, snapshot, takeSeat } from './_lib/slots.js';
import { toHttps } from './_lib/ics.js';
import { randomBytes } from 'node:crypto';
import { gscReport, hasGsc } from './_lib/gsc.js';
import { readCfg, saveCfg, tourData } from './_lib/tour.js';

const STATUS = ['new', 'contacted', 'scheduled', 'closed'];
const POST_OPS = new Set(['login', 'logout', 'update', 'delete', 'subscribe', 'unsubscribe', 'test',
  'tpl-save', 'tpl-del', 'once-save', 'once-del', 'slot-off', 'unbook', 'book-admin', 'ical-set', 'tour-save']);
const DAY = 86400000;
const KEEP = 365 * 86400;

export default async function handler(req, res) {
  const op = String(req.query?.op || '');
  if (!hasRedis()) return send(res, 503, { error: 'storage' });

  if (POST_OPS.has(op)) {
    if (req.method !== 'POST') return send(res, 405, { error: 'method' }, { Allow: 'POST' });
    // Protecție CSRF: doar paginile noastre, cu un antet pe care un alt site nu-l poate trimite fără permisiune
    if (!allowedOrigin(req) || req.headers['x-hn'] !== '1') return send(res, 403, { error: 'origin' });
  } else if (req.method !== 'GET') {
    return send(res, 405, { error: 'method' }, { Allow: 'GET' });
  }

  try {
    if (op === 'login') return await login(req, res);
    if (op === 'logout') return send(res, 200, { ok: true }, { 'Set-Cookie': clearCookie });

    const user = sessionUser(req);
    if (!user) return send(res, 401, { error: 'auth' });

    switch (op) {
      case 'me':
        return send(res, 200, {
          user,
          vapid: process.env.VAPID_PUBLIC_KEY || null,
          channels: {
            email: Boolean(process.env.SMTP_USER && process.env.SMTP_PASS),
            push: Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY),
            whatsapp: Boolean(process.env.CALLMEBOT_PHONE && process.env.CALLMEBOT_APIKEY),
          },
          gsc: hasGsc(),
          calUrl: calUrl(req),
        });
      case 'requests':
        return await listRequests(res);
      case 'update':
        return await updateRequest(req, res, user);
      case 'delete':
        return await deleteRequest(req, res);
      case 'stats':
        return await stats(req, res);
      case 'slots':
        return await slotsView(req, res);
      case 'tpl-save':
        return await tplSave(req, res, user);
      case 'tpl-del':
        return await tplDel(req, res);
      case 'once-save':
        return await onceSave(req, res, user);
      case 'once-del':
        return await onceDel(req, res);
      case 'slot-off':
        return await slotOff(req, res, user);
      case 'unbook':
        return await unbook(req, res, user);
      case 'book-admin':
        return await bookAdmin(req, res, user);
      case 'ical-set':
        return await icalSet(req, res);
      case 'seo':
        return await seo(req, res);
      case 'tour': {
        // ce e setat + ce vede acum vizitatorul (fără cache, ca Horia să vadă imediat efectul)
        const [cfg, data] = await Promise.all([readCfg(), tourData()]);
        return send(res, 200, { cfg, data });
      }
      case 'tour-save': {
        const r = await saveCfg(body(req), user);
        return send(res, r.error ? 400 : 200, r);
      }
      case 'subscribe':
        return await subscribe(req, res, user);
      case 'unsubscribe': {
        const { endpoint } = body(req);
        if (endpoint) await redis('HDEL', 'push:subs', subId(endpoint));
        return send(res, 200, { ok: true });
      }
      case 'test': {
        const r = await sendPush({ title: 'Test reușit', body: 'Așa arată o notificare pentru o cerere nouă.', url: '/admin/', tag: 'test' }, user);
        return send(res, 200, { ok: true, result: r });
      }
      default:
        return send(res, 404, { error: 'op' });
    }
  } catch (e) {
    console.error('admin', op, e);
    return send(res, 500, { error: 'server' });
  }
}

async function login(req, res) {
  const key = `rl:login:${ipHash(req)}`;
  const [n] = await pipeline([['INCR', key], ['EXPIRE', key, 900, 'NX']]);
  if (n > 8) return send(res, 429, { error: 'rate' });
  const { user, pass } = body(req);
  const u = String(user || '').trim().toLowerCase();
  if (!process.env.SESSION_SECRET || !checkPassword(u, pass)) return send(res, 401, { error: 'login' });
  await redis('DEL', key);
  return send(res, 200, { ok: true, user: u }, { 'Set-Cookie': sessionCookie(makeSession(u)) });
}

async function listRequests(res) {
  const ids = await redis('ZRANGE', 'reqs', 0, 299, 'REV');
  if (!ids?.length) return send(res, 200, { items: [] });
  const raw = await redis('MGET', ...ids.map((id) => `req:${id}`));
  const gone = ids.filter((_, i) => !raw[i]);
  if (gone.length) await redis('ZREM', 'reqs', ...gone);
  const items = raw.filter(Boolean).map((x) => JSON.parse(x));
  return send(res, 200, { items });
}

async function updateRequest(req, res, user) {
  const b = body(req);
  const id = String(b.id || '');
  if (!/^[a-z0-9]{8,20}$/.test(id)) return send(res, 400, { error: 'id' });
  const cur = await redis('GET', `req:${id}`);
  if (!cur) return send(res, 404, { error: 'missing' });
  const r = JSON.parse(cur);
  if (b.status !== undefined) {
    if (!STATUS.includes(b.status)) return send(res, 400, { error: 'status' });
    if (b.status !== r.status) r.log = [...(r.log || []), { at: Date.now(), by: user, status: b.status }].slice(-20);
    r.status = b.status;
  }
  if (b.note !== undefined) r.note = clean(b.note, 2000, true);
  // Lecția programată: apare în calendarul abonat (/api/cal). null sau '' o scoate.
  if (b.lessonAt !== undefined) {
    if (b.lessonAt === null || b.lessonAt === '') {
      delete r.lessonAt;
      delete r.lessonMin;
    } else {
      const at = Number(b.lessonAt);
      const now = Date.now();
      if (!Number.isFinite(at) || at < now - 60 * 86400000 || at > now + 400 * 86400000) return send(res, 400, { error: 'lesson' });
      r.lessonAt = Math.round(at / 60000) * 60000;
      if (r.status === 'new' || r.status === 'contacted') {
        r.log = [...(r.log || []), { at: now, by: user, status: 'scheduled' }].slice(-20);
        r.status = 'scheduled';
      }
    }
  }
  if (b.lessonMin !== undefined && r.lessonAt) {
    const m = Number(b.lessonMin);
    if (!Number.isInteger(m) || m < 30 || m > 240) return send(res, 400, { error: 'lessonMin' });
    r.lessonMin = m;
  }
  if (r.lessonAt && !r.lessonMin) r.lessonMin = 60;
  r.updatedAt = Date.now();
  r.updatedBy = user;
  await redis('SET', `req:${id}`, JSON.stringify(r), 'KEEPTTL');
  return send(res, 200, { item: r });
}

// Linkul de abonare la calendar, pe domeniul pe care e deschis dashboard-ul (webcal:// deschide direct Calendarul pe iPhone)
function calUrl(req) {
  if (!process.env.SESSION_SECRET) return null;
  const h = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  const host = /^[a-z0-9.-]+(:\d+)?$/i.test(h) ? h : new URL(SITE).host;
  return `webcal://${host}/api/cal?t=${calToken()}`;
}

async function deleteRequest(req, res) {
  const id = String(body(req).id || '');
  if (!/^[a-z0-9]{8,20}$/.test(id)) return send(res, 400, { error: 'id' });
  const cur = await redis('GET', `req:${id}`);
  if (cur) {
    const r = JSON.parse(cur);
    if (r.slotId) await freeSeat(r.slotId, r.id, r.phone);
  }
  await pipeline([['DEL', `req:${id}`], ['ZREM', 'reqs', id]]);
  return send(res, 200, { ok: true });
}

async function subscribe(req, res, user) {
  const { sub } = body(req);
  const ok = sub && /^https:\/\/[^\s]{10,800}$/.test(String(sub.endpoint || '')) && typeof sub.keys?.p256dh === 'string' && typeof sub.keys?.auth === 'string';
  if (!ok) return send(res, 400, { error: 'sub' });
  const safe = { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh.slice(0, 200), auth: sub.keys.auth.slice(0, 100) } };
  const ua = String(req.headers['user-agent'] || '');
  let device = 'Desktop';
  if (/iPhone|iPad/.test(ua)) device = 'iPhone/iPad';
  else if (/Android/.test(ua)) device = 'Android';
  await redis('HSET', 'push:subs', subId(sub.endpoint), JSON.stringify({ sub: safe, user, device, at: Date.now() }));
  return send(res, 200, { ok: true });
}

// Statisticile pe ultimele 7/30/90 de zile: serie zilnică + topuri pe toată perioada
async function stats(req, res) {
  const n = [7, 30, 90].includes(Number(req.query?.days)) ? Number(req.query.days) : 30;
  const days = lastDays(n);
  const out = await pipeline(days.flatMap((d) => [['HGETALL', `a:${d}`], ['PFCOUNT', `a:${d}:uv`]]));
  const series = [];
  const top = { p: {}, r: {}, c: {}, d: {}, l: {} };
  const totals = { pv: 0, uv: 0, training: 0, contact: 0 };
  days.forEach((d, i) => {
    const h = toObject(out[i * 2]);
    const uv = Number(out[i * 2 + 1]) || 0;
    const row = { day: d, pv: Number(h.pv) || 0, uv, training: Number(h['e:training']) || 0, contact: Number(h['e:contact']) || 0 };
    series.push(row);
    totals.pv += row.pv;
    totals.uv += row.uv;
    totals.training += row.training;
    totals.contact += row.contact;
    for (const [k, v] of Object.entries(h)) {
      const [g, ...rest] = k.split(':');
      if (top[g]) top[g][rest.join(':')] = (top[g][rest.join(':')] || 0) + Number(v);
    }
  });
  const sorted = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 12);
  return send(res, 200, {
    days: n,
    today: dayOf(),
    series,
    totals,
    pages: sorted(top.p),
    sources: sorted(top.r),
    countries: sorted(top.c),
    devices: sorted(top.d),
    langs: sorted(top.l),
  });
}

// Google Search Console: ce caută oamenii pe Google. Răspunsul stă 3 ore în Redis
// (datele Google se actualizează de câteva ori pe zi și au oricum 2–3 zile întârziere).
async function seo(req, res) {
  if (!hasGsc()) return send(res, 200, { connected: false });
  const n = [7, 28, 90].includes(Number(req.query?.days)) ? Number(req.query.days) : 28;
  const key = `gsc:v1:${n}`;
  const hit = await redis('GET', key);
  if (hit) return send(res, 200, JSON.parse(hit));
  try {
    const report = await gscReport(n);
    await redis('SET', key, JSON.stringify(report), 'EX', 10800);
    return send(res, 200, report);
  } catch (e) {
    if (!e.code) throw e;
    console.error('gsc', e.code, e.detail || '');
    return send(res, 200, { connected: true, error: e.code });
  }
}

/* ---------- Program: sloturile care se pot rezerva de pe site ---------- */

// Tot programul: de acum o săptămână până peste 6 săptămâni, cu rezervările fiecărui slot
async function slotsView(req, res) {
  const now = Date.now();
  const cfg = await readConfig();
  const slots = await getSlots(now - 7 * DAY, now + 42 * DAY, { members: true, force: req.query?.sync === '1', cfg });
  const st = await redis('GET', 'ical:status');
  const tpls = Object.values(cfg.tpls).sort((a, b) => a.wd - b.wd || a.time.localeCompare(b.time));
  // cine e înscris la fiecare oră (doar ce trebuie pentru listă; detaliile sunt pe cardul cererii)
  const ids = [...new Set(slots.flatMap((s) => s.booked || []))];
  const raw = ids.length ? await redis('MGET', ...ids.map((x) => `req:${x}`)) : [];
  const people = {};
  (raw || []).forEach((x, i) => {
    if (!x) return;
    try {
      const r = JSON.parse(x);
      people[ids[i]] = { name: r.name, phone: r.phone, status: r.status, manual: Boolean(r.manual) };
    } catch { /* cerere stricată: o sărim */ }
  });
  return send(res, 200, { slots, tpls, people, ical: { url: cfg.url, status: st ? JSON.parse(st) : null } });
}

// Sloturile viitoare cu rezervări care ar dispărea dacă se schimbă ziua/ora (sau se șterge) un șablon / slot unic
async function bookedFuture(match) {
  const now = Date.now();
  const list = await getSlots(now, now + 400 * DAY);
  return list.filter((x) => match(x) && x.n > 0);
}

async function tplSave(req, res, user) {
  const { tpl, bad } = cleanTpl(body(req));
  if (bad.length) return send(res, 400, { error: 'invalid', fields: bad });
  const old = JSON.parse((await redis('HGET', 'tpl', tpl.id)) || 'null');
  if (old && (old.wd !== tpl.wd || old.time !== tpl.time || (tpl.until && tpl.until !== old.until) || (tpl.from && tpl.from !== old.from))) {
    const hit = await bookedFuture((x) => x.tplId === tpl.id);
    if (hit.length) return send(res, 409, { error: 'booked', n: hit.length });
  }
  const t = { ...tpl, updatedAt: Date.now(), by: user };
  await redis('HSET', 'tpl', t.id, JSON.stringify(t));
  return send(res, 200, { ok: true, tpl: t });
}

async function tplDel(req, res) {
  const id = String(body(req).id || '');
  if (!/^[a-z0-9]{6,12}$/.test(id)) return send(res, 400, { error: 'id' });
  const hit = await bookedFuture((x) => x.tplId === id);
  if (hit.length) return send(res, 409, { error: 'booked', n: hit.length });
  await redis('HDEL', 'tpl', id);
  return send(res, 200, { ok: true });
}

async function onceSave(req, res, user) {
  const { once, bad } = cleanOnce(body(req));
  if (bad.length) return send(res, 400, { error: 'invalid', fields: bad });
  const old = JSON.parse((await redis('HGET', 'slot1', once.id)) || 'null');
  if (old && old.start !== once.start && Number(await redis('SCARD', `book:o${once.id}`)) > 0) return send(res, 409, { error: 'booked', n: 1 });
  const o = { ...once, updatedAt: Date.now(), by: user };
  await redis('HSET', 'slot1', o.id, JSON.stringify(o));
  return send(res, 200, { ok: true, once: o });
}

async function onceDel(req, res) {
  const id = String(body(req).id || '');
  if (!/^[a-z0-9]{6,12}$/.test(id)) return send(res, 400, { error: 'id' });
  if (Number(await redis('SCARD', `book:o${id}`)) > 0) return send(res, 409, { error: 'booked', n: 1 });
  await redis('HDEL', 'slot1', id);
  return send(res, 200, { ok: true });
}

// Anulează o rezervare: locul se eliberează, lecția iese din calendar, iar clientul poate primi un email
async function cancelBooking(r, user, notify) {
  await freeSeat(r.slotId, r.id, r.phone);
  const now = Date.now();
  if (r.status !== 'closed') r.log = [...(r.log || []), { at: now, by: user, status: 'closed' }].slice(-20);
  r.status = 'closed';
  r.cancelled = { at: now, by: user };
  delete r.lessonAt;
  delete r.lessonMin;
  r.updatedAt = now;
  r.updatedBy = user;
  if (notify) r.cancelMail = await mailCancelled(r).catch((e) => `err: ${String(e.message || e).slice(0, 80)}`);
  await redis('SET', `req:${r.id}`, JSON.stringify(r), 'KEEPTTL');
  return r;
}

// Anulează (sau reactivează) un slot anume, din orice sursă. Rezervările lui se anulează odată cu el.
async function slotOff(req, res, user) {
  const b = body(req);
  const id = String(b.id || '');
  if (!SLOT_ID.test(id)) return send(res, 400, { error: 'id' });
  if (!b.off) {
    await redis('HDEL', 'slotx', id);
    return send(res, 200, { ok: true });
  }
  await redis('HSET', 'slotx', id, JSON.stringify({ at: Date.now(), by: user }));
  const ids = (await redis('SMEMBERS', `book:${id}`)) || [];
  const raw = ids.length ? await redis('MGET', ...ids.map((x) => `req:${x}`)) : [];
  let n = 0;
  for (const x of raw) {
    if (!x) continue;
    await cancelBooking(JSON.parse(x), user, b.notify === true);
    n++;
  }
  await redis('DEL', `book:${id}`, `bookp:${id}`);
  return send(res, 200, { ok: true, cancelled: n });
}

async function unbook(req, res, user) {
  const b = body(req);
  const id = String(b.id || '');
  if (!/^[a-z0-9]{8,20}$/.test(id)) return send(res, 400, { error: 'id' });
  const cur = await redis('GET', `req:${id}`);
  if (!cur) return send(res, 404, { error: 'missing' });
  const r = JSON.parse(cur);
  if (!r.slotId || r.cancelled) return send(res, 400, { error: 'not-booked' });
  return send(res, 200, { item: await cancelBooking(r, user, b.notify === true) });
}

// Horia trece în program pe cineva care l-a sunat: ocupă un loc, fără notificări către el însuși
async function bookAdmin(req, res, user) {
  const b = body(req);
  const slot = await findSlot(String(b.slotId || ''));
  if (!slot || slot.off) return send(res, 404, { error: 'slot' });
  const r = {
    name: clean(b.name, 100), phone: cleanPhone(b.phone), email: clean(b.email, 254),
    level: '', format: slot.format, when: [], goals: [], message: '', lang: 'ro',
  };
  const bad = [];
  if (r.name.length < 2) bad.push('name');
  if (!r.phone) bad.push('phone');
  if (r.email && !EMAIL.test(r.email)) bad.push('email');
  if (bad.length) return send(res, 400, { error: 'invalid', fields: bad });
  const now = Date.now();
  r.at = now;
  r.id = `${now.toString(36)}${randomBytes(3).toString('hex')}`;
  const got = await takeSeat(slot, r.id, r.phone);
  if (got === 0) return send(res, 409, { error: 'full' });
  if (got === -1) return send(res, 409, { error: 'again' });
  Object.assign(r, {
    status: 'scheduled', note: clean(b.note, 2000, true), kind: 'booking', manual: true, slotId: slot.id, slot: snapshot(slot),
    lessonAt: slot.start, lessonMin: slot.min, updatedAt: now, updatedBy: user, log: [{ at: now, by: user, status: 'scheduled' }],
  });
  r.notify = { confirm: r.email && b.confirm === true ? await mailRequester(r).catch((e) => `err: ${String(e.message || e).slice(0, 80)}`) : 'skip' };
  await pipeline([['SET', `req:${r.id}`, JSON.stringify(r), 'EX', KEEP], ['ZADD', 'reqs', r.at, r.id]]);
  return send(res, 200, { item: r });
}

// Linkul public al calendarului iPhone „LectiiApp” (sau gol, ca să-l scoată)
async function icalSet(req, res) {
  const raw = String(body(req).url || '').trim();
  if (!raw) {
    await redis('DEL', 'cfg:ical', 'ical:v1', 'ical:last', 'ical:status');
    return send(res, 200, { ok: true, url: '' });
  }
  const url = toHttps(raw);
  if (!url) return send(res, 400, { error: 'link' });
  await redis('SET', 'cfg:ical', url);
  const now = Date.now();
  await getSlots(now, now + DAY, { force: true });
  const st = await redis('GET', 'ical:status');
  return send(res, 200, { ok: true, url, status: st ? JSON.parse(st) : null });
}
