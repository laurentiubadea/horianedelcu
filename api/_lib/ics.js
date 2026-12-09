// Calendarul public din iPhone (iCloud „Calendar public”, ex. „LectiiApp”) sau linkul secret iCal din Google,
// citit fără dependențe. parseIcs: textul .ics → evenimentele brute; expandEvents: evenimentele (cu repetări,
// excepții și instanțe mutate) → aparițiile dintr-un interval. toHttps: validează linkul lipit în admin.
import { TZ, validTz, zonedParts, zonedToUtc } from './tz.js';

const DAY = 86400000;
const MAX_EVENTS = 2000; // evenimente citite dintr-un calendar
const MAX_LINES = 200000; // rânduri citite (după despăturire)
const MAX_STEPS = 200000; // pași de repetare, pentru toate evenimentele la un loc (un calendar rău intenționat nu blochează funcția)
const DEFAULT_MIN = 60 * 60000; // fără DTEND/DURATION, evenimentul ține o oră

const WD = { MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6, SU: 7 };

// Fusuri cu nume de Windows (Outlook) → IANA, doar cele din jurul nostru; restul cad pe ora României
const WINDOWS_TZ = {
  'GTB Standard Time': 'Europe/Bucharest',
  'FLE Standard Time': 'Europe/Helsinki',
  'E. Europe Standard Time': 'Europe/Chisinau',
  'W. Europe Standard Time': 'Europe/Berlin',
  'Central Europe Standard Time': 'Europe/Budapest',
  'Central European Standard Time': 'Europe/Warsaw',
  'Romance Standard Time': 'Europe/Paris',
  'GMT Standard Time': 'Europe/London',
  'Coordinated Universal Time': 'UTC',
  UTC: 'UTC',
};

/* ---------- citirea textului ---------- */

// Rândurile lungi sunt „împăturite”: continuarea începe cu un spațiu sau un tab
const unfold = (text) => String(text || '').replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');

// NUME;PARAM=val;PARAM="val cu : și ;":valoare
function parseLine(line) {
  const n = line.length;
  let i = 0;
  while (i < n && line[i] !== ';' && line[i] !== ':') i++;
  const name = line.slice(0, i).trim().toUpperCase();
  const params = {};
  while (i < n && line[i] === ';') {
    i++;
    let k = '';
    while (i < n && line[i] !== '=' && line[i] !== ';' && line[i] !== ':') k += line[i++];
    let v = '';
    if (line[i] === '=') {
      i++;
      while (i < n && line[i] !== ';' && line[i] !== ':') {
        if (line[i] === '"') {
          i++;
          while (i < n && line[i] !== '"') v += line[i++];
          i++;
        } else v += line[i++];
      }
    }
    if (k) params[k.trim().toUpperCase()] = v;
  }
  if (line[i] !== ':' || !name) return null;
  return { name, params, value: line.slice(i + 1) };
}

// Textul din SUMMARY/DESCRIPTION/LOCATION: \n, \, \; și \\ se scriu cu backslash
const unescape = (s) => String(s || '').replace(/\\([nN,;\\])/g, (m, c) => (c === 'n' || c === 'N' ? '\n' : c));

// TZID → fus IANA valid (prefixe gen /mozilla.org/20050126_1/Europe/Bucharest, nume Windows), altfel ora României
function zone(tzid) {
  if (!tzid) return TZ;
  let t = String(tzid).trim();
  if (WINDOWS_TZ[t]) t = WINDOWS_TZ[t];
  if (validTz(t)) return t;
  const m = /([A-Za-z]+\/[A-Za-z0-9_+-]+(?:\/[A-Za-z0-9_+-]+)?)$/.exec(t);
  return m && validTz(m[1]) ? m[1] : TZ;
}

const DT = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/;

// O dată/oră din calendar → { ms, allDay, tz, local:{y,mo,d,h,mi,s} }
function parseTime(value, params = {}) {
  const m = DT.exec(String(value || '').trim());
  if (!m) return null;
  const local = { y: +m[1], mo: +m[2], d: +m[3], h: +(m[4] || 0), mi: +(m[5] || 0), s: Math.min(59, +(m[6] || 0)) };
  if (local.mo < 1 || local.mo > 12 || local.d < 1 || local.d > 31 || local.h > 23 || local.mi > 59) return null;
  if (!m[4] || String(params.VALUE || '').toUpperCase() === 'DATE') {
    const day = { ...local, h: 0, mi: 0, s: 0 };
    return { ms: zonedToUtc(day.y, day.mo, day.d, 0, 0, 0, TZ), allDay: true, tz: TZ, local: day };
  }
  if (m[7]) return { ms: Date.UTC(local.y, local.mo - 1, local.d, local.h, local.mi, local.s), allDay: false, tz: 'UTC', local };
  const tz = zone(params.TZID); // fără TZID („oră plutitoare”): ora României
  return { ms: zonedToUtc(local.y, local.mo, local.d, local.h, local.mi, local.s, tz), allDay: false, tz, local };
}

// DURATION: P1W, PT1H30M, P1DT2H…
function parseDuration(v) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(String(v || '').trim());
  if (!m || m[1] === '-') return null;
  const ms = ((+(m[2] || 0) * 7 + +(m[3] || 0)) * 24 * 3600 + +(m[4] || 0) * 3600 + +(m[5] || 0) * 60 + +(m[6] || 0)) * 1000;
  return ms > 0 ? ms : null;
}

// RRULE → { freq, interval, count, until (ms), byday:[{n, wd}], bymonthday:[…], supported }
function parseRrule(raw, start) {
  const o = {};
  for (const part of String(raw || '').split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0) o[part.slice(0, eq).trim().toUpperCase()] = part.slice(eq + 1).trim();
  }
  const freq = String(o.FREQ || '').toUpperCase();
  const rule = { freq, interval: Math.max(1, Math.min(1000, parseInt(o.INTERVAL, 10) || 1)), count: null, until: null, byday: [], bymonthday: [], supported: true };
  if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(freq)) rule.supported = false;
  // Ce nu știm să repetăm corect: arătăm doar prima apariție, ca să nu inventăm ore greșite
  for (const k of ['BYMONTH', 'BYSETPOS', 'BYWEEKNO', 'BYYEARDAY', 'BYHOUR', 'BYMINUTE', 'BYSECOND']) if (o[k]) rule.supported = false;
  if (o.COUNT) {
    const c = parseInt(o.COUNT, 10);
    if (c > 0) rule.count = Math.min(c, 100000);
  }
  if (o.UNTIL) {
    const m = DT.exec(o.UNTIL);
    if (m) {
      const [y, mo, d] = [+m[1], +m[2], +m[3]];
      if (!m[4]) rule.until = zonedToUtc(y, mo, d, 23, 59, 59, start.tz); // doar data: inclusiv ziua aceea
      else if (m[7]) rule.until = Date.UTC(y, mo - 1, d, +m[4], +m[5], +m[6]);
      else rule.until = zonedToUtc(y, mo, d, +m[4], +m[5], +m[6], start.tz);
    }
  }
  if (o.BYDAY) {
    for (const x of o.BYDAY.split(',')) {
      const m = /^([+-]?\d{1,2})?(MO|TU|WE|TH|FR|SA|SU)$/i.exec(x.trim());
      if (!m) { rule.supported = false; continue; }
      rule.byday.push({ n: m[1] ? parseInt(m[1], 10) : 0, wd: m[2].toUpperCase() });
    }
    if (freq === 'YEARLY') rule.supported = false;
  }
  if (o.BYMONTHDAY) {
    for (const x of o.BYMONTHDAY.split(',')) {
      const d = parseInt(x, 10);
      if (d && d >= -31 && d <= 31) rule.bymonthday.push(d);
      else rule.supported = false;
    }
    if (freq === 'YEARLY' || freq === 'WEEKLY') rule.supported = false;
  }
  return rule;
}

const newEvent = () => ({ uid: '', summary: '', description: '', location: '', status: '', start: null, end: null, durationMs: null, rruleRaw: '', exdates: [], exdays: [], rid: null, seq: 0 });

function finish(ev) {
  if (!ev.start) return null;
  const { rruleRaw, ...out } = ev;
  out.uid = out.uid || `nouid-${ev.start.ms}-${ev.summary}`.slice(0, 300);
  out.rrule = rruleRaw ? parseRrule(rruleRaw, ev.start) : null;
  return out;
}

/**
 * Textul unui calendar .ics → evenimentele brute (VEVENT), fără VTIMEZONE/VALARM:
 * [{ uid, summary, description, location, status, start, end, durationMs, rrule, exdates:[ms], exdays:['AAAA-LL-ZZ'], rid, seq }]
 * start/end: { ms, allDay, tz, local:{y,mo,d,h,mi,s} }; rid = RECURRENCE-ID în ms (sau null).
 */
export function parseIcs(text) {
  const lines = unfold(text);
  const out = [];
  const stack = [];
  let ev = null;
  for (let i = 0; i < lines.length && i < MAX_LINES; i++) {
    if (!lines[i]) continue;
    const p = parseLine(lines[i]);
    if (!p) continue;
    if (p.name === 'BEGIN') {
      const c = p.value.trim().toUpperCase();
      stack.push(c);
      if (c === 'VEVENT') ev = newEvent();
      continue;
    }
    if (p.name === 'END') {
      const c = p.value.trim().toUpperCase();
      const at = stack.lastIndexOf(c);
      if (at >= 0) stack.length = at;
      if (c === 'VEVENT' && ev) {
        const done = finish(ev);
        if (done) out.push(done);
        ev = null;
        if (out.length >= MAX_EVENTS) break;
      }
      continue;
    }
    // doar proprietățile evenimentului însuși (nu ale alarmelor din el, nu ale fusurilor orare)
    if (!ev || stack[stack.length - 1] !== 'VEVENT') continue;
    switch (p.name) {
      case 'UID': ev.uid = p.value.trim().slice(0, 300); break;
      case 'SUMMARY': ev.summary = unescape(p.value).trim().slice(0, 300); break;
      case 'DESCRIPTION': ev.description = unescape(p.value).trim().slice(0, 4000); break;
      case 'LOCATION': ev.location = unescape(p.value).trim().slice(0, 300); break;
      case 'STATUS': ev.status = p.value.trim().toUpperCase(); break;
      case 'SEQUENCE': ev.seq = parseInt(p.value, 10) || 0; break;
      case 'DTSTART': ev.start = parseTime(p.value, p.params); break;
      case 'DTEND': ev.end = parseTime(p.value, p.params); break;
      case 'DURATION': ev.durationMs = parseDuration(p.value); break;
      case 'RRULE': if (!ev.rruleRaw) ev.rruleRaw = p.value.trim(); break;
      case 'RECURRENCE-ID': { const t = parseTime(p.value, p.params); ev.rid = t ? t.ms : null; break; }
      case 'EXDATE':
        for (const v of p.value.split(',')) {
          const t = parseTime(v, p.params);
          if (!t) continue;
          if (t.allDay) ev.exdays.push(ymdOf(t.local));
          else if (ev.exdates.length < 1000) ev.exdates.push(t.ms);
        }
        break;
      default:
    }
  }
  return out;
}

/* ---------- repetări ---------- */

const ymdOf = (p) => `${p.y}-${String(p.mo).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
// Calendarul ca număr de zi (fără fus orar): aritmetică simplă pe date
const dnOf = (y, mo, d) => Math.floor(Date.UTC(y, mo - 1, d) / DAY);
const partsOf = (dn) => { const t = new Date(dn * DAY); return { y: t.getUTCFullYear(), mo: t.getUTCMonth() + 1, d: t.getUTCDate() }; };
const wdOf = (dn) => ((new Date(dn * DAY).getUTCDay() + 6) % 7) + 1; // 1 = luni … 7 = duminică
const monthLen = (y, mo) => new Date(Date.UTC(y, mo, 0)).getUTCDate();

// Zilele (în ordine) în care se repetă regula, de la ziua de start până la maxDn; fiecare pas consumă din buget
function* candidates(rule, L, maxDn, budget) {
  const s = dnOf(L.y, L.mo, L.d);
  const iv = rule.interval;
  if (rule.freq === 'DAILY') {
    const days = new Set(rule.byday.map((b) => WD[b.wd]));
    for (let dn = s; dn <= maxDn; dn += iv) {
      if (--budget.n < 0) return;
      if (days.size && !days.has(wdOf(dn))) continue;
      if (rule.bymonthday.length) {
        const { y, mo, d } = partsOf(dn);
        const len = monthLen(y, mo);
        if (!rule.bymonthday.some((md) => (md > 0 ? md : len + md + 1) === d)) continue;
      }
      yield dn;
    }
    return;
  }
  if (rule.freq === 'WEEKLY') {
    const wd0 = wdOf(s);
    const days = rule.byday.length ? [...new Set(rule.byday.map((b) => WD[b.wd]))].sort((a, b) => a - b) : [wd0];
    for (let w = s - (wd0 - 1); w <= maxDn; w += 7 * iv) {
      for (const k of days) {
        if (--budget.n < 0) return;
        const dn = w + k - 1;
        if (dn < s) continue;
        if (dn > maxDn) return;
        yield dn;
      }
    }
    return;
  }
  if (rule.freq === 'MONTHLY') {
    let y = L.y;
    let mo = L.mo;
    for (;;) {
      if (--budget.n < 0) return;
      const first = dnOf(y, mo, 1);
      if (first > maxDn) return;
      const len = monthLen(y, mo);
      let list = [];
      if (rule.byday.length) {
        for (const b of rule.byday) {
          const all = [];
          for (let d = 1; d <= len; d++) if (wdOf(first + d - 1) === WD[b.wd]) all.push(d);
          if (!b.n) list.push(...all);
          else {
            const pick = b.n > 0 ? all[b.n - 1] : all[all.length + b.n];
            if (pick) list.push(pick);
          }
        }
        if (rule.bymonthday.length) list = list.filter((d) => rule.bymonthday.some((md) => (md > 0 ? md : len + md + 1) === d));
      } else if (rule.bymonthday.length) {
        for (const md of rule.bymonthday) {
          const d = md > 0 ? md : len + md + 1;
          if (d >= 1 && d <= len) list.push(d);
        }
      } else if (L.d <= len) list.push(L.d); // 31 nu există în fiecare lună: lunile scurte se sar
      for (const d of [...new Set(list)].sort((a, b) => a - b)) {
        const dn = first + d - 1;
        if (dn < s) continue;
        if (dn > maxDn) return;
        yield dn;
      }
      mo += iv;
      while (mo > 12) { mo -= 12; y++; }
    }
  }
  if (rule.freq === 'YEARLY') {
    for (let y = L.y; ; y += iv) {
      if (--budget.n < 0) return;
      if (L.mo === 2 && L.d === 29 && monthLen(y, 2) < 29) continue;
      const dn = dnOf(y, L.mo, L.d);
      if (dn > maxDn) return;
      if (dn >= s) yield dn;
    }
  }
}

function durationOf(ev, fallback = DEFAULT_MIN) {
  if (ev.end && !ev.start.allDay) {
    const d = ev.end.ms - ev.start.ms;
    if (d > 0) return Math.min(d, 7 * DAY);
  }
  if (ev.durationMs > 0) return Math.min(ev.durationMs, 7 * DAY);
  return fallback;
}

// EXDATE ca Set, ținut deoparte (evenimentele pot veni dintr-un cache JSON, deci nu le modificăm)
const EX = new WeakMap();
function excluded(ev, ms, dn) {
  if (!EX.has(ev)) EX.set(ev, new Set(ev.exdates || []));
  if (EX.get(ev).has(ms)) return true;
  return (ev.exdays || []).length > 0 && ev.exdays.includes(ymdOf(partsOf(dn)));
}

// Aparițiile unei serii în fereastră. Ora de pe ceas rămâne aceeași (18:00) și peste schimbarea orei de vară.
function expandSeries(ev, dur, moved, fromMs, toMs, budget, push) {
  const r = ev.rrule;
  const L = ev.start.local;
  const tz = ev.start.tz;
  const s = dnOf(L.y, L.mo, L.d);
  const take = (dn, ms) => { if (!moved.has(ms) && !excluded(ev, ms, dn)) push(ev, ms, dur, ms); };
  if (!r.supported) { take(s, ev.start.ms); return; }
  const lo = zonedParts(fromMs, tz);
  const fromDn = dnOf(lo.y, lo.mo, lo.d) - Math.ceil(dur / DAY) - 1;
  const hi = zonedParts(toMs, tz);
  let maxDn = dnOf(hi.y, hi.mo, hi.d) + 1;
  if (r.until != null) {
    const u = zonedParts(r.until, tz);
    maxDn = Math.min(maxDn, dnOf(u.y, u.mo, u.d));
  }
  let n = 0;
  let first = true;
  for (const dn of candidates(r, L, maxDn, budget)) {
    // DTSTART e mereu prima apariție, chiar dacă regula ar începe în altă zi
    if (first && dn !== s) {
      n++;
      if (ev.start.ms < toMs && (r.until == null || ev.start.ms <= r.until)) take(s, ev.start.ms);
    }
    first = false;
    n++;
    if (r.count && n > r.count) break;
    if (dn < fromDn) continue;
    const { y, mo, d } = partsOf(dn);
    const ms = zonedToUtc(y, mo, d, L.h, L.mi, L.s, tz);
    if (r.until != null && ms > r.until) break;
    if (ms >= toMs) break;
    take(dn, ms);
  }
  if (first && ev.start.ms < toMs && (r.until == null || ev.start.ms <= r.until)) take(s, ev.start.ms); // regulă fără nicio apariție
}

/**
 * Aparițiile care se suprapun cu [fromMs, toMs), sortate:
 * [{ uid, rid, start, end, summary, description, location }]
 * rid = ora inițială a apariției (ms), stabilă chiar dacă instanța a fost mutată: bună ca identificator.
 * Sar peste: evenimentele de o zi întreagă, cele anulate (STATUS:CANCELLED), datele din EXDATE.
 */
export function expandEvents(events, fromMs, toMs, { max = 1000 } = {}) {
  const out = [];
  const budget = { n: MAX_STEPS };
  const masters = new Map();
  const overrides = new Map();
  for (const ev of events || []) {
    if (!ev?.start) continue;
    if (ev.rid != null) {
      if (!overrides.has(ev.uid)) overrides.set(ev.uid, []);
      overrides.get(ev.uid).push(ev);
    } else if (!masters.has(ev.uid) || ev.seq > masters.get(ev.uid).seq) masters.set(ev.uid, ev);
  }
  const push = (ev, start, dur, rid, base = ev) => {
    const end = start + dur;
    if (start < toMs && end > fromMs) {
      out.push({ uid: ev.uid, rid, start, end, summary: ev.summary || base.summary, description: ev.description || base.description, location: ev.location || base.location });
    }
  };
  for (const [uid, ev] of masters) {
    if (ev.start.allDay || ev.status === 'CANCELLED') continue;
    const dur = durationOf(ev);
    const ovs = overrides.get(uid) || [];
    // ultima versiune a fiecărei instanțe modificate
    const byRid = new Map();
    for (const o of ovs) if (!byRid.has(o.rid) || o.seq >= byRid.get(o.rid).seq) byRid.set(o.rid, o);
    const moved = new Set(byRid.keys());
    if (!ev.rrule) {
      if (!moved.has(ev.start.ms)) push(ev, ev.start.ms, dur, ev.start.ms);
    } else expandSeries(ev, dur, moved, fromMs, toMs, budget, push);
    for (const o of byRid.values()) {
      if (o.status === 'CANCELLED' || o.start.allDay) continue;
      push(o, o.start.ms, durationOf(o, dur), o.rid, ev);
    }
  }
  // instanțe modificate fără serie publicată
  for (const [uid, ovs] of overrides) {
    if (masters.has(uid)) continue;
    for (const o of ovs) if (o.status !== 'CANCELLED' && !o.start.allDay) push(o, o.start.ms, durationOf(o), o.rid);
  }
  out.sort((a, b) => a.start - b.start || (a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0));
  return out.slice(0, max);
}

/* ---------- linkul lipit în admin ---------- */

const HOSTS = [/^([a-z0-9-]+\.)*icloud\.com$/, /^calendar\.google\.com$/, /^outlook\.live\.com$/, /^outlook\.office365\.com$/];

// webcal:// → https://; doar calendarele iCloud, Google și Outlook (serverul nu cere orice adresă de pe internet)
export function toHttps(url) {
  const s = String(url || '').trim().replace(/^webcals?:\/\//i, 'https://');
  if (!s || s.length > 2000) return null;
  let u;
  try { u = new URL(s); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
  if (!HOSTS.some((re) => re.test(u.hostname.toLowerCase()))) return null;
  u.hash = '';
  return u.toString();
}
