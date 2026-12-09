// Canalele de notificare. Fiecare canal se oprește singur (întoarce 'skip') dacă nu are variabilele setate,
// iar o eroare pe un canal nu le oprește pe celelalte.
import { createHash } from 'node:crypto';
import { SITE } from './http.js';
import { label, labels, summary } from './fields.js';
import { slotTitle, slotWhen } from './slots.js';
import { redis, toObject } from './redis.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const firstName = (n) => String(n || '').trim().split(/\s+/)[0].slice(0, 30);
const digits = (p) => String(p || '').replace(/\D/g, '');
const when = (ts) => new Intl.DateTimeFormat('ro-RO', { timeZone: 'Europe/Bucharest', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(ts));

export function timeout(promise, ms, name) {
  let t;
  return Promise.race([promise, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`${name}: timeout`)), ms); })]).finally(() => clearTimeout(t));
}

/* ---------- Email (Zoho SMTP, din contact@) ---------- */

let transport;
async function mailer() {
  const { SMTP_USER, SMTP_PASS } = process.env;
  if (!SMTP_USER || !SMTP_PASS) return null;
  if (!transport) {
    const nodemailer = (await import('nodemailer')).default;
    const port = Number(process.env.SMTP_PORT || 465);
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'smtppro.zoho.eu',
      port,
      secure: port === 465,
      auth: { user: SMTP_USER, pass: SMTP_PASS },
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 12000,
    });
  }
  return transport;
}

async function sendMail(msg) {
  const t = await mailer();
  if (!t) return 'skip';
  const from = process.env.SMTP_USER;
  await t.sendMail({ from: { name: 'Horia Nedelcu', address: from }, ...msg });
  return 'ok';
}

const btn = (href, text, bg = '#0a1640', fg = '#ffffff') =>
  `<a href="${esc(href)}" style="display:inline-block;margin:0 8px 8px 0;padding:11px 18px;border-radius:999px;background:${bg};color:${fg};font-weight:700;text-decoration:none;font-size:14px">${esc(text)}</a>`;

const shell = (inner) => `<!doctype html><html><body style="margin:0;padding:24px;background:#f6f7fb;font-family:Inter,Segoe UI,Arial,sans-serif;color:#0b0d14">
<div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:16px;padding:28px;border:1px solid #dfe3ee">${inner}</div></body></html>`;

// Mailul complet către contact@ (cu Reply-To la cel care a scris, ca „Răspunde” să meargă direct la el)
export function mailOwner(r) {
  const s = summary(r, 'ro');
  const bk = Boolean(r.slot);
  const hi = bk
    ? `Salut, ${firstName(r.name)}! Am primit rezervarea ta pentru ${slotWhen(r.slot.start)}. Ne vedem la Magic Smash Club!`
    : `Salut, ${firstName(r.name)}! Am primit cererea ta de antrenament de pe horianedelcu.com.`;
  const what = bk ? 'Rezervare nouă' : 'Cerere nouă de antrenament';
  const wa = `https://wa.me/${digits(r.phone)}?text=${encodeURIComponent(hi)}`;
  const admin = `${SITE}/admin/#r=${r.id}`;
  const rows = s.full.split('\n').map((line) => {
    const i = line.indexOf(': ');
    return `<tr><td style="padding:6px 12px 6px 0;color:#5d6478;vertical-align:top;white-space:nowrap">${esc(line.slice(0, i))}</td><td style="padding:6px 0;white-space:pre-wrap">${esc(line.slice(i + 2))}</td></tr>`;
  }).join('');
  return sendMail({
    to: process.env.NOTIFY_EMAIL || process.env.SMTP_USER,
    replyTo: { name: r.name, address: r.email },
    subject: bk ? `Rezervare: ${r.name} · ${slotWhen(r.slot.start)}` : `Cerere antrenament: ${r.name} · ${label('level', r.level)}`,
    text: `${what} (${when(r.at)})\n\n${s.full}\n\nWhatsApp: ${wa}\nAdmin: ${admin}\n\nRăspunde la acest email ca să-i scrii direct lui ${firstName(r.name)}.`,
    html: shell(`<p style="margin:0 0 4px;color:#5d6478;font-size:13px">${esc(when(r.at))} · ${r.lang === 'en' ? 'site EN' : 'site RO'}</p>
<h1 style="margin:0 0 18px;font-size:22px">${what}</h1>
<div style="margin-bottom:14px">${btn(wa, 'Scrie pe WhatsApp', '#25d366', '#0b0d14')}${btn(`tel:${r.phone}`, 'Sună')}${btn(admin, 'Deschide în admin', '#d4ff3f', '#0a1640')}</div>
<table style="border-collapse:collapse;font-size:15px;line-height:1.45">${rows}</table>
<p style="margin:18px 0 0;color:#5d6478;font-size:13px">Răspunde la acest email ca să-i scrii direct lui ${esc(firstName(r.name))}.</p>`),
  });
}

// Confirmarea către cel care a trimis cererea. Conține doar opțiunile bifate (texte fixe), nimic scris de el,
// ca formularul să nu poată fi folosit pentru a trimite mesaje arbitrare altor oameni.
export function mailRequester(r) {
  if (r.slot) return mailBooked(r);
  const en = r.lang === 'en';
  const lines = [
    [en ? 'Level' : 'Nivel', label('level', r.level, r.lang)],
    ['Format', label('format', r.format, r.lang)],
    [en ? 'Available' : 'Disponibil', labels('when', r.when, r.lang)],
  ];
  if (r.goals?.length) lines.push([en ? 'Goals' : 'Obiective', labels('goals', r.goals, r.lang)]);
  const intro = en
    ? 'Thanks for your request to train with Horia. We have received it and will get back to you on WhatsApp or by phone to set up the details.'
    : 'Mulțumim pentru cererea de antrenament cu Horia. Am primit-o și revenim pe WhatsApp sau la telefon ca să stabilim detaliile.';
  const outro = en ? 'Want to add something? Just reply to this email.' : 'Vrei să adaugi ceva? Răspunde la acest email.';
  return sendMail({
    to: r.email,
    subject: en ? 'We got your training request · Horia Nedelcu' : 'Am primit cererea ta de antrenament · Horia Nedelcu',
    text: `${en ? 'Hi!' : 'Salut!'}\n\n${intro}\n\n${lines.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\n${outro}\n\nHoria Nedelcu · ${SITE}`,
    html: shell(`<p style="margin:0 0 14px;font-size:16px">${en ? 'Hi!' : 'Salut!'}</p>
<p style="margin:0 0 16px;font-size:15px;line-height:1.55">${esc(intro)}</p>
<table style="border-collapse:collapse;font-size:15px;line-height:1.45;margin-bottom:16px">${lines.map(([k, v]) => `<tr><td style="padding:5px 12px 5px 0;color:#5d6478">${esc(k)}</td><td style="padding:5px 0">${esc(v)}</td></tr>`).join('')}</table>
<p style="margin:0 0 18px;font-size:15px">${esc(outro)}</p>
<p style="margin:0;font-weight:700">Horia Nedelcu</p><p style="margin:2px 0 0"><a href="${SITE}${en ? '/en' : '/'}" style="color:#2347e8">${SITE.replace(/^https?:\/\//, '')}</a></p>`),
  });
}

// Lecția ca fișier de calendar atașat, ca omul s-o pună în calendarul lui dintr-o atingere
function lessonIcs(r, cancel = false) {
  const st = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const e = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//horianedelcu.com//Lectii//RO', `METHOD:${cancel ? 'CANCEL' : 'PUBLISH'}`,
    'BEGIN:VEVENT', `UID:${r.id}@horianedelcu.com`, `DTSTAMP:${st(Date.now())}`, `SEQUENCE:${cancel ? 1 : 0}`,
    `DTSTART:${st(r.slot.start)}`, `DTEND:${st(r.slot.start + r.slot.min * 60000)}`,
    `SUMMARY:${e(`${r.lang === 'en' ? 'Padel with' : 'Padel cu'} Horia Nedelcu · ${slotTitle(r.slot, r.lang)}`)}`, `LOCATION:${e('Magic Smash Club, București')}`,
    cancel ? 'STATUS:CANCELLED' : 'STATUS:CONFIRMED', 'END:VEVENT', 'END:VCALENDAR',
  ].join('\r\n');
}

// Confirmarea unei rezervări. Doar texte fixe și detaliile slotului (scrise de Horia), nimic scris de client.
function mailBooked(r) {
  const en = r.lang === 'en';
  const lines = [
    [en ? 'When' : 'Când', slotWhen(r.slot.start, r.lang)],
    [en ? 'Duration' : 'Durata', `${r.slot.min} min`],
    [en ? 'Lesson' : 'Lecția', slotTitle(r.slot, r.lang)],
    [en ? 'Where' : 'Unde', `Magic Smash Club, ${en ? 'Bucharest' : 'București'}${r.slot.note ? ` · ${r.slot.note}` : ''}`],
  ];
  const intro = en
    ? 'Thanks! Your spot is booked. If anything changes, we will let you know on WhatsApp or by phone.'
    : 'Mulțumim! Locul tău e rezervat. Dacă se schimbă ceva, te anunțăm pe WhatsApp sau la telefon.';
  const outro = en ? 'Can’t make it anymore? Just reply to this email and we will free up the spot.' : 'Nu mai poți ajunge? Răspunde la acest email și eliberăm locul.';
  return sendMail({
    to: r.email,
    subject: en ? 'Your spot is booked · Horia Nedelcu' : 'Locul tău e rezervat · Horia Nedelcu',
    text: `${en ? 'Hi!' : 'Salut!'}\n\n${intro}\n\n${lines.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\n${outro}\n\nHoria Nedelcu · ${SITE}`,
    html: shell(`<p style="margin:0 0 14px;font-size:16px">${en ? 'Hi!' : 'Salut!'}</p>
<p style="margin:0 0 16px;font-size:15px;line-height:1.55">${esc(intro)}</p>
<table style="border-collapse:collapse;font-size:15px;line-height:1.45;margin-bottom:16px">${lines.map(([k, v]) => `<tr><td style="padding:5px 12px 5px 0;color:#5d6478">${esc(k)}</td><td style="padding:5px 0;font-weight:600">${esc(v)}</td></tr>`).join('')}</table>
<p style="margin:0 0 18px;font-size:15px">${esc(outro)}</p>
<p style="margin:0;font-weight:700">Horia Nedelcu</p><p style="margin:2px 0 0"><a href="${SITE}${en ? '/en' : '/'}" style="color:#2347e8">${SITE.replace(/^https?:\/\//, '')}</a></p>`),
    icalEvent: { filename: 'lectie-padel.ics', method: 'PUBLISH', content: lessonIcs(r) },
  });
}

// Anunțul către client când Horia anulează lecția (rezervarea sau tot slotul)
export function mailCancelled(r) {
  if (!r.slot || !r.email) return Promise.resolve('skip');
  const en = r.lang === 'en';
  const text = en
    ? `Unfortunately the lesson on ${slotWhen(r.slot.start, 'en')} (${slotTitle(r.slot, 'en')}) has been cancelled. We will get in touch to find another time.`
    : `Din păcate, lecția din ${slotWhen(r.slot.start)} (${r.slot.title}) a fost anulată. Te contactăm ca să găsim altă oră.`;
  return sendMail({
    to: r.email,
    subject: en ? 'Lesson cancelled · Horia Nedelcu' : 'Lecția a fost anulată · Horia Nedelcu',
    text: `${en ? 'Hi!' : 'Salut!'}\n\n${text}\n\nHoria Nedelcu · ${SITE}`,
    html: shell(`<p style="margin:0 0 14px;font-size:16px">${en ? 'Hi!' : 'Salut!'}</p>
<p style="margin:0 0 18px;font-size:15px;line-height:1.55">${esc(text)}</p>
<p style="margin:0;font-weight:700">Horia Nedelcu</p><p style="margin:2px 0 0"><a href="${SITE}${en ? '/en' : '/'}" style="color:#2347e8">${SITE.replace(/^https?:\/\//, '')}</a></p>`),
    icalEvent: { filename: 'lectie-padel.ics', method: 'CANCEL', content: lessonIcs(r, true) },
  });
}

/* ---------- Notificări push către dashboard-ul de admin (PWA) ---------- */

export const subId = (endpoint) => createHash('sha256').update(String(endpoint)).digest('base64url').slice(0, 22);

export async function sendPush(payload, onlyUser) {
  const { VAPID_PUBLIC_KEY: pub, VAPID_PRIVATE_KEY: priv } = process.env;
  if (!pub || !priv) return 'skip';
  const all = toObject(await redis('HGETALL', 'push:subs'));
  const ids = Object.keys(all).filter((id) => {
    if (!onlyUser) return true;
    try { return JSON.parse(all[id]).user === onlyUser; } catch { return false; }
  });
  if (!ids.length) return 'none';
  const { sendNotification } = await import('web-push');
  const vapidDetails = { subject: process.env.VAPID_SUBJECT || 'mailto:contact@horianedelcu.com', publicKey: pub, privateKey: priv };
  const body = JSON.stringify(payload);
  const res = await Promise.allSettled(ids.map((id) => sendNotification(JSON.parse(all[id]).sub, body, { vapidDetails, TTL: 86400, urgency: 'high', timeout: 8000 })));
  // Abonamentele expirate (telefon resetat, notificări oprite) se șterg
  const dead = ids.filter((_, i) => res[i].status === 'rejected' && [404, 410].includes(res[i].reason?.statusCode));
  if (dead.length) await redis('HDEL', 'push:subs', ...dead);
  return `${res.filter((x) => x.status === 'fulfilled').length}/${ids.length}`;
}

/* ---------- WhatsApp prin CallMeBot (gratuit, neoficial) ---------- */
// CALLMEBOT_PHONE și CALLMEBOT_APIKEY pot avea mai mulți destinatari, separați prin virgulă, în aceeași ordine.
// Mesajul conține doar „cerere nouă” și linkul spre admin: datele omului nu trec prin serviciul terț.

export async function sendWhatsApp(text) {
  const phones = String(process.env.CALLMEBOT_PHONE || '').split(',').map((x) => x.trim()).filter(Boolean);
  const keys = String(process.env.CALLMEBOT_APIKEY || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (!phones.length || phones.length !== keys.length) return 'skip';
  const res = await Promise.allSettled(phones.map(async (phone, i) => {
    const u = `https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(phone)}&text=${encodeURIComponent(text)}&apikey=${encodeURIComponent(keys[i])}`;
    const r = await fetch(u, { signal: AbortSignal.timeout(10000) });
    const t = (await r.text()).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (!r.ok || !/queued|sent/i.test(t)) throw new Error(t.slice(0, 80) || `http ${r.status}`);
  }));
  const ok = res.filter((x) => x.status === 'fulfilled').length;
  if (!ok) throw new Error(res[0].reason?.message || 'callmebot');
  return `${ok}/${phones.length}`;
}

// Toate canalele pentru o cerere nouă, în paralel; rezultatul fiecăruia se salvează pe cerere
export async function notifyNewRequest(r) {
  const s = summary(r, 'ro');
  const jobs = {
    email: timeout(mailOwner(r), 15000, 'email'),
    confirm: timeout(mailRequester(r), 15000, 'confirm'),
    push: timeout(sendPush({ title: r.slot ? 'Rezervare nouă' : 'Cerere nouă de antrenament', body: `${firstName(r.name)} · ${s.short}`, url: `/admin/#r=${r.id}`, tag: r.id }), 12000, 'push'),
    whatsapp: timeout(sendWhatsApp(`${r.slot ? 'Rezervare nouă' : 'Cerere nouă de antrenament'} pe horianedelcu.com. Detalii: ${SITE}/admin/#r=${r.id}`), 12000, 'whatsapp'),
  };
  const keys = Object.keys(jobs);
  const res = await Promise.allSettled(Object.values(jobs));
  return Object.fromEntries(keys.map((k, i) => [k, res[i].status === 'fulfilled' ? res[i].value : `err: ${String(res[i].reason?.message || res[i].reason).slice(0, 120)}`]));
}
