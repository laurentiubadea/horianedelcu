// Istoricul lui Horia, în trei fișiere CSV simple din public/data/, completate de robotul zilnic (update-stats.mjs).
// Nu se șterge nimic din ele, deci rămân și după ce sursele schimbă sau pierd datele vechi.
//
//   istoric.csv  un rând pe zi: locurile și punctele (FIP, Romania Padel Tour pe divizii), victorii, nivel, serii în curs
//   meciuri.csv  fiecare meci de pe Romania Padel Tour: turneu, fază, partener, adversari, scor, V/Î
//   turnee.csv   fiecare turneu (Padel Tour și FIP): divizie, partener, rezultat, puncte
//
// Se deschid în Excel / Google Sheets sau la horianedelcu.com/data/<fișier>.csv.
// Rezumatul (serii, recorduri, parteneri, adversari, perioade pe fiecare loc):  npm run istoric
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { score, KO } from '../api/_lib/rpt.js';

const file = (n) => fileURLToPath(new URL(`../public/data/${n}`, import.meta.url));
export const FILES = { zile: file('istoric.csv'), meciuri: file('meciuri.csv'), turnee: file('turnee.csv') };

const COLS = {
  zile: ['data', 'fip_loc', 'fip_puncte', 'fip_race', 'fip_victorii', 'fip_infrangeri',
    'rpt_loc', 'rpt_puncte', 'rpt_divizie', 'rpt_mixt_loc', 'rpt_mixt_puncte',
    'rpt_victorii', 'rpt_infrangeri', 'rpt_titluri', 'rpt_nivel', 'serie_meciuri', 'serie_titluri'],
  meciuri: ['data', 'ora', 'turneu', 'nivel', 'divizie', 'faza', 'partener', 'adversari', 'scor', 'rezultat', 'wo', 'id'],
  turnee: ['circuit', 'data', 'turneu', 'nivel', 'divizie', 'partener', 'rezultat', 'loc', 'puncte'],
};

// ---------- CSV ----------
const cell = (v) => (v == null || v === '' ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
function parseLine(l) {
  const out = [];
  let cur = '', q = false;
  for (let i = 0; i < l.length; i++) {
    const c = l[i];
    if (q) { if (c === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; } else if (c === '"') q = true;
    else if (c === ',') { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  return out;
}
export async function readCsv(f) {
  const lines = (await readFile(f, 'utf8').catch(() => '')).split(/\r?\n/).filter(Boolean);
  if (!lines.length) return [];
  const head = parseLine(lines[0]);
  return lines.slice(1).map((l) => { const v = parseLine(l); return Object.fromEntries(head.map((h, i) => [h, v[i] ?? ''])); });
}
async function writeCsv(f, cols, rows) {
  await writeFile(f, `${cols.join(',')}\n${rows.map((r) => cols.map((c) => cell(r[c])).join(',')).join('\n')}${rows.length ? '\n' : ''}`);
}
const byDate = (a, b) => `${a.data} ${a.ora || ''}`.localeCompare(`${b.data} ${b.ora || ''}`) || (+a._o || 0) - (+b._o || 0);

// ---------- 1. meciurile de pe Romania Padel Tour (baza publică padeltour.ro) ----------
const BASE = 'https://vifhiwaruysbgpwjrvtf.supabase.co/rest/v1';
const PLAYER = '1793ab60-bc37-4b3c-8d49-29e97cac478e';
const TEAM = 'p1:profiles!player1_id(full_name),p2:profiles!player2_id(full_name)';
const tidy = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const names = (t) => [t?.p1?.full_name, t?.p2?.full_name].map(tidy).filter(Boolean).join(' / ');
const tier = (c) => tidy(String(c || '').split(/\s+-\s+/).pop());
const FAZA = { F: 'Finala', SF: 'Semifinala', QF: 'Sferturi', R16: 'Optimi', R32: 'Șaisprezecimi', R64: 'Turul 1' };
const BUC = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const local = (iso) => { const p = Object.fromEntries(BUC.formatToParts(new Date(iso)).map((x) => [x.type, x.value])); return [`${p.year}-${p.month}-${p.day}`, `${p.hour}:${p.minute}`]; };

export async function syncRptMatches(key) {
  if (!key) throw new Error('lipsește cheia padeltour.ro');
  const q = async (p) => {
    const r = await fetch(`${BASE}/${p}`, { headers: { apikey: key, Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`padeltour ${r.status}`);
    return r.json();
  };
  const ents = await q(`tournament_entries?or=(player1_id.eq.${PLAYER},player2_id.eq.${PLAYER})&status=eq.confirmed&select=id,player1_id,category_id,${TEAM},category:tournament_categories!category_id(name),tournament:tournaments!tournament_id(name,start_date,circuit)&limit=1000`);
  if (!ents.length) return 0;
  const mine = new Map(ents.map((e) => [e.id, e]));
  const ids = [...mine.keys()].join(',');
  const ms = await q(`matches?or=(team1_entry_id.in.(${ids}),team2_entry_id.in.(${ids}))&status=in.(completed,walkover)&select=id,status,match_context,round_number,match_number,category_id,team1_entry_id,team2_entry_id,winner_entry_id,score_team1,score_team2,walkover,scheduled_at,group:tournament_groups!group_id(name),team1:tournament_entries!team1_entry_id(${TEAM}),team2:tournament_entries!team2_entry_id(${TEAM})&limit=5000`);
  // runda finală a fiecărei divizii (finala = ultima rundă a tabloului)
  const allKo = await q(`matches?category_id=in.(${[...new Set(ents.map((e) => e.category_id))].join(',')})&match_context=eq.knockout&select=category_id,round_number&limit=5000`);
  const maxKo = new Map();
  for (const m of allKo) maxKo.set(m.category_id, Math.max(maxKo.get(m.category_id) || 0, m.round_number || 0));

  const old = await readCsv(FILES.meciuri);
  const rows = new Map(old.map((r) => [r.id, r]));
  for (const m of ms) {
    const one = mine.has(m.team1_entry_id);
    const e = mine.get(one ? m.team1_entry_id : m.team2_entry_id);
    if (!e || !m.winner_entry_id) continue;
    const ctx = m.match_context;
    const faza = ctx === 'group' ? `Grupa ${tidy(m.group?.name) || ''}`.trim()
      : ctx === 'knockout' ? FAZA[KO[(maxKo.get(m.category_id) || 0) - (m.round_number || 0)]] || `Turul ${m.round_number}`
      : ctx === 'third_place' ? 'Finala mică' : 'Meci de clasament';
    const [data, ora] = m.scheduled_at ? local(m.scheduled_at) : [e.tournament?.start_date, ''];
    const wo = m.status === 'walkover' || m.walkover;
    rows.set(m.id, {
      data, ora,
      turneu: tidy(e.tournament?.name), nivel: tier(e.tournament?.circuit), divizie: tidy(e.category?.name), faza,
      partener: tidy(e.player1_id === PLAYER ? e.p2?.full_name : e.p1?.full_name),
      adversari: names(one ? m.team2 : m.team1),
      scor: wo ? 'W.O.' : score(one ? m.score_team1 : m.score_team2, one ? m.score_team2 : m.score_team1) || '',
      rezultat: m.winner_entry_id === e.id ? 'V' : 'Î',
      wo: wo ? 'da' : '',
      id: m.id,
      // ordinea în aceeași zi, când lipsește ora: grupa, apoi tabloul pe runde
      _o: (ctx === 'group' ? 0 : ctx === 'knockout' ? 100 : 200) + (m.round_number || 0) * 10 + (m.match_number || 0) / 1000,
    });
  }
  const list = [...rows.values()].sort(byDate);
  await writeCsv(FILES.meciuri, COLS.meciuri, list);
  return list.length;
}

// ---------- 2. turneele (din stats.json: lista Padel Tour și lista FIP, care e doar pe ultimele 12 luni) ----------
const tKey = (r) => [r.circuit, r.data, r.turneu, r.divizie].join('|').toLowerCase();
const title = (s) => String(s || '').toLowerCase().replace(/(^|[\s'-])\p{L}/gu, (c) => c.toUpperCase())
  .replace(/\b(Fip)\b/g, 'FIP').replace(/\b(Ii|Iii|Iv|Vi|Vii)\b/g, (x) => x.toUpperCase());
export async function syncTournaments(stats) {
  const rows = new Map((await readCsv(FILES.turnee)).map((r) => [tKey(r), r]));
  for (const r of stats?.rpt?.results || []) {
    if (!r?.date || !r.tournament) continue;
    const row = {
      circuit: 'RPT', data: r.date, turneu: tidy(r.tournament), nivel: '', divizie: tidy(r.division), partener: tidy(r.partner),
      rezultat: tidy(r.result), loc: r.place ? (r.placeTo ? `${r.place}-${r.placeTo}` : r.place) : '', puncte: r.points ?? '',
    };
    const prev = rows.get(tKey(row));
    rows.set(tKey(row), { ...row, nivel: prev?.nivel || row.nivel });
  }
  for (const r of stats?.fip?.tournaments || []) {
    if (!r?.date || !r.name) continue;
    const row = {
      circuit: 'FIP', data: r.date, turneu: title(r.name), nivel: title(r.category), divizie: 'Masculin', partener: '',
      rezultat: r.round || '', loc: '', puncte: r.points ?? '',
    };
    rows.set(tKey(row), { ...rows.get(tKey(row)), ...row });
  }
  // nivelul turneelor Padel Tour (Open, Grand Open, Major…) îl luăm din meciuri, unde îl avem
  const lvl = new Map((await readCsv(FILES.meciuri)).map((m) => [m.turneu.toLowerCase(), m.nivel]));
  for (const r of rows.values()) if (r.circuit === 'RPT' && !r.nivel) r.nivel = lvl.get(r.turneu.toLowerCase()) || '';
  const list = [...rows.values()].sort((a, b) => a.data.localeCompare(b.data) || a.circuit.localeCompare(b.circuit) || a.divizie.localeCompare(b.divizie));
  await writeCsv(FILES.turnee, COLS.turnee, list);
  return list.length;
}

// ---------- serii ----------
const played = (ms, upTo) => ms.filter((m) => m.wo !== 'da' && (!upTo || m.data <= upTo)).sort(byDate);
// cea mai lungă serie (și cea în curs) de elemente consecutive care îndeplinesc ok()
function streak(list, ok) {
  let best = { n: 0 }, cur = { n: 0 };
  for (const x of list) {
    if (ok(x)) { cur = cur.n ? { ...cur, n: cur.n + 1, last: x } : { n: 1, first: x, last: x }; if (cur.n > best.n) best = cur; } else cur = { n: 0 };
  }
  return { best, cur };
}
const sets = (s) => (String(s).match(/\d+-\d+/g) || []).map((x) => x.split('-').map(Number));
const cleanWin = (m) => m.rezultat === 'V' && sets(m.scor).every(([a, b]) => a > b);
const MAIN = (d) => /^masculin/i.test(d || '');
// titluri la rând: turneele dintr-o divizie, în ordine; seria se rupe la orice rezultat care nu e locul 1
const titleStreak = (ts, div) => streak(ts.filter((t) => t.circuit === 'RPT' && t.divizie === div).sort((a, b) => a.data.localeCompare(b.data)), (t) => String(t.loc) === '1');

// ---------- 3. rândul zilei ----------
// Dacă o sursă a picat azi, coloanele ei rămân goale (nu repetăm valoarea de ieri ca și cum ar fi nouă),
// afară de cazul în care altă rulare de azi a citit-o deja: atunci păstrăm ce a scris ea.
export async function logDay(stats, failed = {}, day = new Date().toISOString().slice(0, 10)) {
  const f = failed.fip ? {} : stats.fip || {};
  const r = failed.rpt ? {} : stats.rpt || {};
  const mixt = (r.divisions || []).find((d) => /^mixt/i.test(d.division || ''));
  const ms = played(await readCsv(FILES.meciuri), day);
  const ts = (await readCsv(FILES.turnee)).filter((t) => t.data <= day);
  const row = {
    data: day,
    fip_loc: f.rank, fip_puncte: f.points, fip_race: f.season?.race, fip_victorii: f.career?.won, fip_infrangeri: f.career?.lost,
    rpt_loc: r.rank, rpt_puncte: r.points, rpt_divizie: r.mainDivision, rpt_mixt_loc: mixt?.rank, rpt_mixt_puncte: mixt?.points,
    rpt_victorii: r.wins, rpt_infrangeri: r.losses, rpt_titluri: r.titles?.gold, rpt_nivel: r.level,
    serie_meciuri: ms.length ? streak(ms, (m) => m.rezultat === 'V').cur.n : '',
    serie_titluri: r.mainDivision && ts.length ? titleStreak(ts, r.mainDivision).cur.n : '',
  };
  const all = await readCsv(FILES.zile);
  const before = all.find((x) => x.data === day);
  for (const c of before ? COLS.zile : []) {
    if ((failed.fip && c.startsWith('fip_')) || (failed.rpt && (c.startsWith('rpt_') || c === 'serie_titluri'))) row[c] = before[c];
  }
  if (['fip_loc', 'rpt_loc', 'rpt_puncte', 'fip_puncte'].every((c) => row[c] == null || row[c] === '')) return false;
  const rows = all.filter((x) => x.data !== day);
  rows.push(row);
  await writeCsv(FILES.zile, COLS.zile, rows.sort((a, b) => a.data.localeCompare(b.data)));
  return true;
}

// Tot ce face robotul zilnic, în ordine: meciuri, turnee, ziua
export async function updateAll(stats, failed, { key, day } = {}) {
  const notes = [];
  if (key) await syncRptMatches(key).then((n) => notes.push(`${n} meciuri`), (e) => notes.push(`meciuri: ${e.message}`));
  else notes.push('meciuri: fără cheie padeltour.ro');
  notes.push(`${await syncTournaments(stats)} turnee`);
  await logDay(stats, failed, day);
  return notes.join(', ');
}

// ---------- rezumat ----------
const MON = ['ian.', 'feb.', 'mar.', 'apr.', 'mai', 'iun.', 'iul.', 'aug.', 'sep.', 'oct.', 'nov.', 'dec.'];
const fmt = (d) => (d ? `${+d.slice(8, 10)} ${MON[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}` : '?');
const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const de = (n) => (n % 100 >= 20 || (n % 100 === 0 && n > 0) ? 'de ' : '');
function span(n) {
  if (n < 60) return `${n} ${n === 1 ? 'zi' : `${de(n)}zile`}`;
  const m = Math.round(n / 30.44);
  if (m < 24) return `${m} ${de(m)}luni`;
  const y = Math.floor(m / 12), r = m % 12;
  return `${y} ani${r ? ` și ${r} ${r === 1 ? 'lună' : 'luni'}` : ''}`;
}
const pct = (w, l) => (w + l ? `${Math.round((100 * w) / (w + l))}%` : '–');
const wl = (arr) => { const w = arr.filter((m) => m.rezultat === 'V').length; return `${w}–${arr.length - w} (${pct(w, arr.length - w)})`; };
const mFrom = (m) => `${fmt(m.data)}, ${m.turneu}`;

// Perioade consecutive cu aceeași valoare; zilele fără date nu întrerup o perioadă
function runs(rows, last) {
  const out = [];
  for (const p of rows.filter((r) => r.v != null)) {
    const cur = out[out.length - 1];
    if (cur && cur.v === p.v) continue;
    if (cur) cur.to = p.data;
    out.push({ v: p.v, from: p.data, to: null });
  }
  if (out.length) out[out.length - 1].to = last;
  return out.map((r) => ({ ...r, n: Math.max(1, days(r.from, r.to)) }));
}
const totals = (rs) => { const m = new Map(); for (const r of rs) m.set(r.v, (m.get(r.v) || 0) + r.n); return [...m.entries()]; };
const BANDS = [10, 25, 50, 100, 250, 500, 1000];
const band = (x) => { const b = BANDS.find((t) => x <= t); return b ? `top ${b}` : 'peste 1000'; };
const bandRank = (v) => BANDS.findIndex((t) => `top ${t}` === v) + 1 || 99;

export async function report() {
  const [zile, meciuri, turnee] = await Promise.all([readCsv(FILES.zile), readCsv(FILES.meciuri), readCsv(FILES.turnee)]);
  const out = [];
  const say = (s = '') => out.push(s);
  const last = zile[zile.length - 1]?.data;

  // Clasamente
  if (zile.length) {
    say(`CLASAMENTE (${fmt(zile[0].data)} – ${fmt(last)})`);
    const rr = runs(zile.map((r) => ({ data: r.data, v: r.rpt_loc ? `locul ${r.rpt_loc} ${r.rpt_divizie}` : null })), last);
    if (rr.length) {
      say('  Romania Padel Tour:');
      for (const r of rr) say(`    ${r.v}: ${fmt(r.from)} – ${r.to === last ? 'prezent' : fmt(r.to)} (${span(r.n)})`);
      const top = zile.filter((r) => r.rpt_puncte).reduce((a, b) => (+b.rpt_puncte > +a.rpt_puncte ? b : a), { rpt_puncte: 0 });
      if (top.data) say(`    cele mai multe puncte: ${top.rpt_puncte} (${fmt(top.data)})`);
      const mx = runs(zile.map((r) => ({ data: r.data, v: r.rpt_mixt_loc ? `locul ${r.rpt_mixt_loc}` : null })), last);
      if (mx.length) say(`    Mixt: ${mx.map((r) => `${r.v} (${span(r.n)})`).join(', ')}`);
    }
    const fz = zile.filter((r) => r.fip_loc);
    if (fz.length) {
      const best = fz.reduce((a, b) => (+b.fip_loc < +a.fip_loc ? b : a));
      say('  FIP:');
      say(`    acum locul ${fz[fz.length - 1].fip_loc}; cel mai bun: ${best.fip_loc} (prima dată pe ${fmt(best.data)})`);
      const fr = runs(zile.map((r) => ({ data: r.data, v: r.fip_loc ? band(+r.fip_loc) : null })), last);
      say(`    timp petrecut: ${totals(fr).sort((a, b) => bandRank(a[0]) - bandRank(b[0])).map(([v, n]) => `${v} ${span(n)}`).join(', ')}`);
      for (const r of fr) say(`    ${r.v}: ${fmt(r.from)} – ${r.to === last ? 'prezent' : fmt(r.to)} (${span(r.n)})`);
    }
    say();
  }

  // Meciuri
  const ms = played(meciuri);
  if (ms.length) {
    say(`MECIURI ROMANIA PADEL TOUR (${fmt(ms[0].data)} – ${fmt(ms[ms.length - 1].data)})`);
    const years = [...new Set(ms.map((m) => m.data.slice(0, 4)))];
    say(`  total: ${wl(ms)}${years.length > 1 ? ` · ${years.map((y) => `${y}: ${wl(ms.filter((m) => m.data.startsWith(y)))}`).join(' · ')}` : ''}`);
    for (const d of [...new Set(ms.map((m) => m.divizie))]) say(`    ${d}: ${wl(ms.filter((m) => m.divizie === d))}`);
    const w = streak(ms, (m) => m.rezultat === 'V');
    say(`  cea mai lungă serie de victorii: ${w.best.n} meciuri (${mFrom(w.best.first)} → ${mFrom(w.best.last)})`);
    const wm = streak(ms.filter((m) => MAIN(m.divizie)), (m) => m.rezultat === 'V');
    if (wm.best.n !== w.best.n) say(`    doar la masculin: ${wm.best.n} meciuri (${mFrom(wm.best.first)} → ${mFrom(wm.best.last)})`);
    say(`  seria în curs: ${w.cur.n} ${w.cur.n === 1 ? 'victorie' : 'victorii'}`);
    const c = streak(ms, cleanWin);
    say(`  cea mai lungă serie fără set pierdut: ${c.best.n} meciuri${c.best.n ? ` (${mFrom(c.best.first)} → ${mFrom(c.best.last)})` : ''}`);
    const all = ms.flatMap((m) => sets(m.scor));
    const sw = all.filter(([a, b]) => a > b).length;
    const tb = ms.flatMap((m) => sets(m.scor)).filter(([a, b]) => (a === 7 && b === 6) || (a === 6 && b === 7));
    say(`  seturi: ${sw}–${all.length - sw} (${pct(sw, all.length - sw)}) · tiebreak-uri: ${tb.filter(([a]) => a === 7).length}–${tb.filter(([a]) => a === 6).length}`);
    const bagel = ms.filter((m) => m.rezultat === 'V' && sets(m.scor).length > 1 && sets(m.scor).every(([a, b]) => b === 0));
    const comeback = ms.filter((m) => m.rezultat === 'V' && sets(m.scor)[0] && sets(m.scor)[0][0] < sets(m.scor)[0][1]);
    say(`  câștigate fără niciun game cedat: ${bagel.length} · întoarse după primul set pierdut: ${comeback.length}`);
    // parteneri și adversari
    const by = (key) => { const m = new Map(); for (const x of ms) for (const k of key(x)) { if (!k) continue; const a = m.get(k) || []; a.push(x); m.set(k, a); } return [...m.entries()]; };
    say('  parteneri:');
    for (const [p, a] of by((m) => [m.partener]).sort((x, y) => y[1].length - x[1].length).slice(0, 6)) say(`    ${p}: ${wl(a)}`);
    say('  adversarii întâlniți cel mai des:');
    for (const [p, a] of by((m) => m.adversari.split(' / ')).sort((x, y) => y[1].length - x[1].length).slice(0, 6)) say(`    ${p}: ${a.length} meciuri, ${wl(a)}`);
    const wo = meciuri.filter((m) => m.wo === 'da');
    if (wo.length) say(`  meciuri pierdute sau câștigate la masa verde (W.O.): ${wo.length}, nu intră în serii și procente`);
    const losses = ms.filter((m) => m.rezultat === 'Î');
    if (losses.length) say(`  înfrângeri: ${losses.map((m) => `${fmt(m.data)} ${m.faza} vs ${m.adversari} ${m.scor}`).join('; ')}`);
    say();
  }

  // Turnee
  const rt = turnee.filter((t) => t.circuit === 'RPT');
  if (rt.length) {
    say(`TURNEE ROMANIA PADEL TOUR (${fmt(rt[0].data)} – ${fmt(rt[rt.length - 1].data)})`);
    for (const d of [...new Set(rt.map((t) => t.divizie))]) {
      const ts = rt.filter((t) => t.divizie === d);
      const tl = titleStreak(rt, d);
      const n = (f) => ts.filter(f).length;
      say(`  ${d}: ${ts.length} turnee · ${n((t) => String(t.loc) === '1')} titluri · ${n((t) => /^[12]$/.test(t.loc))} finale · ${n((t) => /^[123]$/.test(t.loc))} podiumuri · ${ts.reduce((s, t) => s + (+t.puncte || 0), 0)} puncte`);
      if (tl.best.n) say(`    cele mai multe titluri la rând: ${tl.best.n} (${fmt(tl.best.first.data)} ${tl.best.first.turneu} → ${fmt(tl.best.last.data)} ${tl.best.last.turneu}) · seria în curs: ${tl.cur.n}`);
    }
    const ys = [...new Set(rt.map((t) => t.data.slice(0, 4)))];
    if (ys.length > 1) say(`  titluri pe an: ${ys.map((y) => `${y}: ${rt.filter((t) => t.data.startsWith(y) && String(t.loc) === '1').length}`).join(', ')}`);
    say();
  }
  const ft = turnee.filter((t) => t.circuit === 'FIP');
  if (ft.length) {
    const ORD = ['W', 'F', 'SF', 'QF', 'R16', 'R32', 'R64'];
    const rank = (r) => { const i = ORD.indexOf(String(r).toUpperCase()); return i === -1 ? 50 + (+(/\d+/.exec(r) || [0])[0] ? 10 - +(/\d+/.exec(r))[0] : 9) : i; };
    const best = [...ft].sort((a, b) => rank(a.rezultat) - rank(b.rezultat))[0];
    const fz = zile.filter((r) => r.fip_victorii);
    say(`TURNEE FIP (${fmt(ft[0].data)} – ${fmt(ft[ft.length - 1].data)})`);
    say(`  ${ft.length} turnee arhivate · cel mai bun rezultat: ${best.rezultat} la ${best.turneu} (${fmt(best.data)})${fz.length ? ` · meciuri în carieră: ${fz[fz.length - 1].fip_victorii}–${fz[fz.length - 1].fip_infrangeri}` : ''}`);
    for (const c of [...new Set(ft.map((t) => t.nivel))]) say(`    ${c}: ${ft.filter((t) => t.nivel === c).length}`);
  }
  return out.join('\n');
}

// rulat direct: npm run istoric
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  console.log(await report());
}
