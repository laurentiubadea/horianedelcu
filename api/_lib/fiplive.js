// Meciurile lui Horia la un turneu FIP, din widgetul oficial de scor (matchscorerlive.com), pe care padelfip.com
// îl afișează în tabul „Order of Play”. Widgetul e HTML simplu, fără protecția Cloudflare a site-ului FIP,
// deci îl putem citi direct de aici, la un minut, cât se joacă.
// Codul turneului (ex. FIP-2026-4807) îl găsește robotul zilnic (scripts/fip-next.mjs) pe pagina turneului.
import { dayOf } from './http.js';

const MSL = 'https://widget.matchscorerlive.com';
const MON = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
const KO = ['F', 'SF', 'QF', 'R16', 'R32', 'R64'];
const ME = /nedelcu/i;

const text = (h) => String(h || '').replace(/<[^>]+>/g, ' ')
  .replace(/&#x([0-9a-f]+);/gi, (_, x) => String.fromCodePoint(parseInt(x, 16)))
  .replace(/&#(\d+);/g, (_, x) => String.fromCodePoint(+x))
  .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ').trim();

async function page(code, day) {
  const r = await fetch(`${MSL}/screen/oopbyday/${encodeURIComponent(code)}/${day}?t=tol`, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; horianedelcu.com)', Accept: 'text/html' },
    signal: AbortSignal.timeout(7000),
  });
  if (!r.ok) throw new Error(`msl ${r.status}`);
  return r.text();
}

// zilele turneului din bara de sus: [{ n: 1, date: '2026-11-25' }, …]
function days(html, year, startMonth) {
  const out = [];
  for (const m of html.matchAll(/oopbyday\/[^/"]+\/(\d+)[^"]*"[\s\S]{0,200}?play-day-date">\s*([A-Z]{3})\s+(\d{1,2})/g)) {
    const mon = MON[m[2]];
    if (!mon) continue;
    const y = mon < startMonth - 6 ? year + 1 : year; // turneu peste Anul Nou
    out.push({ n: +m[1], date: `${y}-${String(mon).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}` });
  }
  return out;
}

// „Not before 11:00 AM” → „11:00”; „Followed by” → after
function when(label) {
  const s = text(label);
  const m = /(not before|starts? at|at)\s+(\d{1,2}):(\d{2})\s*(AM|PM)?/i.exec(s);
  if (m) {
    let h = +m[2];
    if (m[4]) h = (h % 12) + (/pm/i.test(m[4]) ? 12 : 0);
    return { time: `${String(h).padStart(2, '0')}:${m[3]}`, nb: /not before/i.test(m[1]) };
  }
  if (/followed/i.test(s)) return { after: true };
  return {};
}

function roundOf(id, label) {
  const md = /^MD0*(\d+)$/.exec(id || '');
  if (md) return KO[Math.floor(Math.log2(+md[1]))] || null; // 1 = finala, 2–3 = semifinale, 4–7 = sferturi…
  if (/^MQ/.test(id || '') || /qual/i.test(label)) {
    const n = /(\d+)/.exec(label || '');
    return n ? `Q${n[1]}` : 'Q';
  }
  if (/semi/i.test(label)) return 'SF';
  if (/quarter/i.test(label)) return 'QF';
  if (/final/i.test(label)) return 'F';
  const r = /(\d+)/.exec(label || '');
  return r ? `R${r[1]}` : null;
}

function teamOf(rowHtml) {
  const players = [...rowHtml.matchAll(/<span>\s*([^<]{1,8})\s*<\/span>\s*<span[^>]*>\s*([^<]+?)\s*<\/span>/g)].map((m) => `${text(m[1])} ${text(m[2])}`);
  const sets = [...rowHtml.matchAll(/<td class="set[^"]*">([^<]*)<\/td>/g)].map((m) => text(m[1])).filter((x) => x && x !== '-');
  return { players, sets, winner: /class="[^"]*\bwinner\b/.test(rowHtml) || /fa-check/.test(rowHtml) };
}

// toate meciurile dintr-o zi a programului: teren, oră, rundă, echipe, seturi, stare
function boxes(html, date) {
  const out = [];
  for (const court of html.split(/<div class="schedule-header/).slice(1)) {
    const courtName = text(/class="oop-court">([\s\S]*?)<\/div>/.exec(court)?.[1]);
    for (const tb of court.split(/<table/).slice(1)) {
      const head = /class="court-name">([\s\S]*?)<\/span>/.exec(tb)?.[1] || '';
      const round = text(/class="round-name[^"]*">([\s\S]*?)<\/div>\s*<\/small>/.exec(tb)?.[1]);
      const rows = tb.split(/<tr/).filter((r) => /class="team"|class="team /.test(r) || /class="[^"]*\bteam\b/.test(r));
      if (rows.length < 2) continue;
      const id = /data-id="([^"]+)"/.exec(tb)?.[1] || null;
      const status = text(/live-status-summary[\s\S]*?<span[^>]*>([\s\S]*?)<\/span>/.exec(tb)?.[1]);
      out.push({ id, date, court: courtName || null, ...when(head), round: roundOf(id, round), t1: teamOf(rows[0]), t2: teamOf(rows[1]), status });
    }
  }
  return out;
}

// test: { today: 'AAAA-LL-ZZ' }
export async function fipLive(ev, test = {}) {
  if (!ev?.msl || !ev.start) return null;
  const today = test.today || dayOf();
  const first = await page(ev.msl, 1);
  const list = days(first, +ev.start.slice(0, 4), +ev.start.slice(5, 7));
  if (!list.length) return { matches: [], outcome: null };
  const tomorrow = new Date(Date.parse(`${today}T12:00:00Z`) + 86400000).toISOString().slice(0, 10);
  const want = list.filter((d) => d.date <= tomorrow); // și ziua de mâine, dacă programul e deja publicat
  const pages = await Promise.all(want.map((d) => (d.n === 1 ? first : page(ev.msl, d.n).catch(() => ''))));

  const byId = new Map();
  pages.forEach((html, i) => {
    for (const b of boxes(html, want[i].date)) {
      const mineIs1 = b.t1.players.some((p) => ME.test(p));
      const mineIs2 = b.t2.players.some((p) => ME.test(p));
      if (!mineIs1 && !mineIs2) continue;
      const me = mineIs1 ? b.t1 : b.t2, op = mineIs1 ? b.t2 : b.t1;
      const done = /complet|finish|retir|walk|w\.o/i.test(b.status) || me.winner || op.winner;
      const live = !done && /live|progress|playing|on court/i.test(b.status);
      const sets = me.sets.map((s, k) => `${s}-${op.sets[k] ?? '?'}`).join(' ');
      byId.set(b.id || `${b.date}-${b.court}-${b.time}`, {
        stage: /^Q\d*$/.test(b.round || '') ? 'q' : 'md', // Q1, Q2… (nu QF)
        round: b.round,
        opp: op.players.join(' / ') || null,
        partner: me.players.find((p) => !ME.test(p)) || null,
        score: sets || (/walk|w\.o/i.test(b.status) ? 'W.O.' : null),
        res: me.winner ? 'W' : op.winner ? 'L' : null,
        live,
        date: b.date,
        time: b.time || null,
        nb: Boolean(b.nb),
        after: Boolean(b.after),
        court: b.court,
      });
    }
  });
  const matches = [...byId.values()].sort((a, b) => a.date.localeCompare(b.date) || (a.stage === b.stage ? 0 : a.stage === 'q' ? -1 : 1));

  let outcome = null;
  const last = matches[matches.length - 1];
  if (last) {
    if (last.res === 'W' && last.round === 'F') outcome = { kind: 'winner' };
    else if (last.res === 'L') outcome = last.round === 'F' ? { kind: 'final' } : { kind: 'out', round: last.round };
    else if (!last.res) outcome = { kind: 'next', round: last.round };
    else if (last.stage === 'md') outcome = { kind: 'next', round: KO[KO.indexOf(last.round) - 1] || null };
    else outcome = { kind: 'next', round: null }; // a câștigat în calificări, runda următoare nu e încă în program
  }
  return { matches, outcome };
}
