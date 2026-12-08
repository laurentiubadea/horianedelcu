// /api/admin?op=…: tot ce folosește dashboard-ul de admin (o singură funcție, ca să rămânem în limitele planului gratuit).
import { SITE, allowedOrigin, body, dayOf, ipHash, lastDays, send } from './_lib/http.js';
import { calToken, checkPassword, clearCookie, makeSession, sessionCookie, sessionUser } from './_lib/auth.js';
import { hasRedis, pipeline, redis, toObject } from './_lib/redis.js';
import { clean } from './_lib/clean.js';
import { sendPush, subId } from './_lib/notify.js';
import { gscReport, hasGsc } from './_lib/gsc.js';

const STATUS = ['new', 'contacted', 'scheduled', 'closed'];
const POST_OPS = new Set(['login', 'logout', 'update', 'delete', 'subscribe', 'unsubscribe', 'test']);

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
      case 'seo':
        return await seo(req, res);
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
