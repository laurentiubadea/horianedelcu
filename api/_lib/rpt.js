// Următorul turneu al lui Horia pe Romania Padel Tour și, cât se joacă, meciurile lui unul câte unul.
// Datele vin din baza de date publică a padeltour.ro (aceeași pe care o citește pagina lor de turneu în browser),
// prin cheia „publishable” a site-ului lor, care e făcută să fie publică. O ținem totuși în PADELTOUR_KEY,
// ca să o putem schimba fără cod dacă o rotesc.
import { dayOf } from './http.js';

const BASE = 'https://vifhiwaruysbgpwjrvtf.supabase.co/rest/v1';
const PLAYER = process.env.PADELTOUR_PLAYER || '1793ab60-bc37-4b3c-8d49-29e97cac478e'; // profilul padeltour.ro/horia
const MON = ['ian', 'feb', 'mar', 'apr', 'mai', 'iun', 'iul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const KEEP_DONE_DAYS = 2; // un turneu încheiat rămâne afișat (cu rezultatul) încă 2 zile

export const hasRpt = () => Boolean(process.env.PADELTOUR_KEY);

// O cerere eșuată (rețea, timp depășit, 429, 5xx) se reia o dată. Timpii sunt scurți ca să încapă totul
// în maxDuration (vercel.json): două etape de cereri, fiecare cel mult ~7,3 secunde.
async function q(path) {
  const key = process.env.PADELTOUR_KEY;
  for (let left = 1; ; left--) {
    try {
      const r = await fetch(`${BASE}/${path}`, {
        headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(3500),
      });
      if (!r.ok) throw Object.assign(new Error(`padeltour ${r.status}`), { final: r.status < 500 && r.status !== 429 });
      return await r.json();
    } catch (e) {
      if (!left || e.final) throw e;
      await new Promise((ok) => setTimeout(ok, 300));
    }
  }
}
// datele de decor (capul de serie, numărul de perechi): dacă lipsesc, blocul apare fără ele
const extra = (path) => q(path).catch((e) => { console.error('rpt extra', e.message); return []; });

const addDays = (iso, d) => new Date(Date.parse(`${iso}T12:00:00Z`) + d * 86400000).toISOString().slice(0, 10);
const tidy = (s) => (s == null ? null : String(s).replace(/\s+/g, ' ').trim() || null);
const names = (t) => [t?.p1?.full_name, t?.p2?.full_name].map(tidy).filter(Boolean).join(' / ');
const tUrl = (t) => (t.club?.slug && t.slug && t.start_date
  ? `https://www.padeltour.ro/turnee/${t.club.slug}/${t.slug}/${MON[+t.start_date.slice(5, 7) - 1]}${t.start_date.slice(0, 4)}`
  : 'https://www.padeltour.ro/turnee');
// „Padel Tour - Grand Open” → „Grand Open”
const tierOf = (t) => (String(t.circuit || '').split(/\s+-\s+/).pop() || '').trim() || null;

// „6 7(7)” / „2 6(2)” → „6-2 7-6(2)”, din perspectiva lui Horia (mine = scorul echipei lui)
export function score(mine, theirs) {
  const a = String(mine || '').trim().split(/\s+/).filter(Boolean);
  const b = String(theirs || '').trim().split(/\s+/).filter(Boolean);
  if (!a.length || !b.length) return null;
  return a.map((s, i) => {
    const [, ga, ta] = /^(\d+)(?:\((\d+)\))?$/.exec(s) || [, s];
    const [, gb, tb] = /^(\d+)(?:\((\d+)\))?$/.exec(b[i] || '') || [, b[i] || '?'];
    const tie = ta != null && tb != null ? `(${Math.min(+ta, +tb)})` : '';
    return `${ga}-${gb}${tie}`;
  }).join(' ');
}

const TEAM = 'p1:profiles!player1_id(full_name),p2:profiles!player2_id(full_name)';
const MATCH_SEL = [
  'id,status,match_context,round_number,match_number,group_id,team1_entry_id,team2_entry_id,winner_entry_id,score_team1,score_team2,walkover,scheduled_at',
  'court:courts!court_id(name)',
  `team1:tournament_entries!team1_entry_id(${TEAM})`,
  `team2:tournament_entries!team2_entry_id(${TEAM})`,
].join(',');

// Rundele eliminatorii: ultima rundă e finala, cea dinainte semifinala etc.
export const KO = ['F', 'SF', 'QF', 'R16', 'R32', 'R64'];

async function division(entry, t) {
  const cat = entry.category;
  const [matches, groups, entries, frozen] = await Promise.all([
    q(`matches?category_id=eq.${cat.id}&select=${MATCH_SEL}&order=scheduled_at.asc.nullslast,match_number.asc&limit=200`),
    q(`group_entries?entry_id=eq.${entry.id}&select=played,won,lost,group:tournament_groups!group_id(id,name)`),
    extra(`tournament_entries?category_id=eq.${cat.id}&status=eq.confirmed&select=id,player1_id,player2_id&limit=200`),
    extra(`tournament_frozen_points?tournament_id=eq.${t.id}&category_id=eq.${cat.id}&select=player_id,points&limit=1000`),
  ]);
  const me = entry.id;
  const partner = entry.player1_id === PLAYER ? entry.p2?.full_name : entry.p1?.full_name;

  // cap de serie: locul perechii după suma punctelor (cum sortează și padeltour.ro lista de înscriși)
  let seed = null;
  if (frozen.length) {
    const pts = new Map(frozen.map((f) => [f.player_id, Number(f.points) || 0]));
    const sum = (e) => (pts.get(e.player1_id) || 0) + (pts.get(e.player2_id) || 0);
    const mine = entries.find((e) => e.id === me);
    if (mine) seed = 1 + entries.filter((e) => e.id !== me && sum(e) > sum(mine)).length;
  }

  const maxKo = Math.max(0, ...matches.filter((m) => m.match_context === 'knockout').map((m) => m.round_number || 0));
  const g = groups[0] || null;
  const groupName = g?.group?.name || null;
  const groupNames = new Map();
  if (g?.group?.id) groupNames.set(g.group.id, g.group.name);

  const mine = matches
    .filter((m) => m.status !== 'skipped' && (m.team1_entry_id === me || m.team2_entry_id === me))
    .map((m) => {
      const one = m.team1_entry_id === me;
      const stage = m.match_context === 'group' ? 'group' : m.match_context === 'knockout' ? 'ko'
        : m.match_context === 'third_place' ? '3rd' : 'place';
      const wo = m.status === 'walkover' || m.walkover;
      const done = m.status === 'completed' || m.status === 'walkover';
      return {
        stage,
        round: stage === 'ko' ? KO[maxKo - (m.round_number || 0)] || null : null,
        group: stage === 'group' ? groupNames.get(m.group_id) || groupName : null,
        opp: names(one ? m.team2 : m.team1) || null,
        score: wo ? 'W.O.' : done ? score(one ? m.score_team1 : m.score_team2, one ? m.score_team2 : m.score_team1) : null,
        res: m.winner_entry_id ? (m.winner_entry_id === me ? 'W' : 'L') : null,
        at: m.scheduled_at || null,
        court: tidy(m.court?.name)?.split(/\s+-\s+/)[0] || null, // „Court 1 - Black Mondo” → „Court 1”
        _s: stage === 'group' ? 0 : stage === 'ko' ? 1 : 2,
        _n: (m.round_number || 0) * 1000 + (m.match_number || 0),
      };
    })
    // grupa întâi (după oră), apoi tabloul pe runde, apoi finala mică / meciurile de clasament
    .sort((a, b) => a._s - b._s || (a.at && b.at ? a.at.localeCompare(b.at) : 0) || a._n - b._n);

  // Unde a ajuns: câștigător, finalist, eliminat în grupă, calificat mai departe sau încă în grupă
  let outcome = null;
  const ko = mine.filter((m) => m.stage === 'ko');
  const third = mine.find((m) => m.stage === '3rd');
  const lastKo = ko[ko.length - 1];
  if (lastKo) {
    if (lastKo.res === 'W' && lastKo.round === 'F') outcome = { kind: 'winner' };
    else if (lastKo.res === 'L') {
      if (lastKo.round === 'F') outcome = { kind: 'final' };
      else if (third?.res) outcome = { kind: third.res === 'W' ? 'third' : 'fourth' };
      else if (third) outcome = { kind: 'bronze' }; // pierdut în semifinală, urmează finala mică
      else outcome = { kind: 'out', round: lastKo.round };
    } else if (!lastKo.res) outcome = { kind: 'next', round: lastKo.round }; // calificat, meciul urmează
    else outcome = { kind: 'next', round: KO[KO.indexOf(lastKo.round) - 1] || null }; // a câștigat, runda următoare încă nedesenată
  } else {
    const gm = mine.filter((m) => m.stage === 'group');
    const left = gm.filter((m) => !m.res).length;
    const bracketSet = matches.some((m) => m.match_context === 'knockout' && (m.team1_entry_id || m.team2_entry_id));
    const placement = mine.some((m) => m.stage === 'place');
    if (cat.format === 'round_robin') outcome = gm.length && !left ? { kind: 'rrDone' } : null;
    else if (gm.length && !left && (bracketSet || placement)) outcome = { kind: 'group' }; // tabloul s-a tras fără el
    else if (gm.length && !left) outcome = { kind: 'groupDone' }; // grupa s-a terminat, se așteaptă tabloul
  }

  return {
    name: cat.name,
    partner: tidy(partner),
    seed,
    pairs: entries.length || null,
    group: groupName,
    record: g && g.played ? { won: g.won, lost: g.lost } : null,
    matches: mine.map(({ _s, _n, ...m }) => m),
    outcome,
  };
}

// înscrierile confirmate ale lui Horia, cu turneul și divizia fiecăreia
export function rptEntries() {
  const sel = [
    'id,status,player1_id,player2_id,created_at',
    'category:tournament_categories!category_id(id,name,format)',
    'tournament:tournaments!tournament_id(id,name,slug,start_date,end_date,status,location,circuit,ranking_points_pool,club:clubs!club_id(slug,name,city))',
    TEAM,
  ].join(',');
  return q(`tournament_entries?or=(player1_id.eq.${PLAYER},player2_id.eq.${PLAYER})&status=eq.confirmed&select=${sel}&order=created_at.desc&limit=500`);
}

// Forma (ultimele 10 meciuri), victoriile, înfrângerile și seturile, calculate din meciuri la fel ca pe profilul
// lui de pe padeltour.ro: fără W.O. Robotul le scrie și el în stats.json, dar abia la următoarea rulare;
// de aici ajung pe site la un minut după ce organizatorul pune rezultatul.
export async function rptStats(rows) {
  if (!rows.length) return null;
  const mine = new Map(rows.map((e) => [e.id, e]));
  const ids = [...mine.keys()].join(',');
  const ms = await q(`matches?or=(team1_entry_id.in.(${ids}),team2_entry_id.in.(${ids}))&status=eq.completed&select=${MATCH_SEL}&limit=2000`);
  const STAGE = { group: 0, knockout: 1 };
  const list = ms.filter((m) => m.winner_entry_id && !m.walkover).map((m) => {
    const one = mine.has(m.team1_entry_id);
    const e = mine.get(one ? m.team1_entry_id : m.team2_entry_id);
    const day = m.scheduled_at ? dayOf(new Date(m.scheduled_at)) : e.tournament?.start_date || '';
    return {
      win: m.winner_entry_id === e.id,
      // fără punctele din tiebreak, ca în stats.json
      score: score(one ? m.score_team1 : m.score_team2, one ? m.score_team2 : m.score_team1)?.replace(/\(\d+\)/g, '') || null,
      vs: names(one ? m.team2 : m.team1) || null,
      tournament: tidy(e.tournament?.name),
      date: day || null,
      // ordinea: ziua, ora; la aceeași oră (sau fără oră) grupa, apoi tabloul pe runde
      _k: [day, m.scheduled_at || '', STAGE[m.match_context] ?? 2, String(m.round_number || 0).padStart(3, '0'), String(m.match_number || 0).padStart(4, '0')].join('|'),
    };
  }).sort((a, b) => (a._k < b._k ? -1 : a._k > b._k ? 1 : 0)).map(({ _k, ...m }) => m);
  if (!list.length) return null;
  const wins = list.filter((m) => m.win).length;
  let won = 0, lost = 0;
  for (const m of list) for (const s of (m.score || '').split(' ')) {
    const [a, b] = s.split('-').map(Number);
    if (a > b) won++; else if (b > a) lost++;
  }
  const last = list.slice(-10);
  const lastWins = last.filter((m) => m.win).length;
  return {
    wins,
    losses: list.length - wins,
    winRate: Math.round((100 * wins) / list.length),
    sets: won + lost ? { rate: Math.round((100 * won) / (won + lost)), won, lost } : null,
    form: { won: lastWins, lost: last.length - lastWins, sequence: last.map((m) => (m.win ? 'W' : 'L')), matches: last },
  };
}

// În ce fază e turneul, după zilele lui (o folosește și tour.js, când reia ultimul răspuns bun)
export const phaseOf = (t, today) => (t.end < today || t.status === 'completed' ? 'done' : t.start <= today ? 'live' : 'upcoming');
export const tooOld = (end, today) => end < addDays(today, -KEEP_DONE_DAYS);

// rows: ce întoarce rptEntries(); test: { today: 'AAAA-LL-ZZ', only: idTurneu } simulează altă zi / alt turneu
export async function rptNext(rows, test = {}) {
  const today = test.today || dayOf();

  // turneele lui care nu s-au încheiat (sau s-au încheiat de cel mult 2 zile), cu toate diviziile la care joacă
  const byT = new Map();
  for (const e of rows) {
    const t = e.tournament;
    if (!t || !t.start_date || !t.end_date || tooOld(t.end_date, today) || t.status === 'cancelled') continue;
    if (test.only && t.id !== test.only) continue;
    if (!byT.has(t.id)) byT.set(t.id, { t, entries: [] });
    byT.get(t.id).entries.push(e);
  }
  const list = [...byT.values()].map((x) => {
    const { t } = x;
    return { ...x, phase: phaseOf({ start: t.start_date, end: t.end_date, status: t.status }, today) };
  }).sort((a, b) => a.t.start_date.localeCompare(b.t.start_date));

  // prioritate: turneul în desfășurare, apoi cel abia încheiat (cu rezultatul), apoi următorul
  const pick = list.find((x) => x.phase === 'live') || list.find((x) => x.phase === 'done') || list.find((x) => x.phase === 'upcoming');
  if (!pick) return null;
  const { t } = pick;
  const divisions = await Promise.all(pick.entries
    .sort((a, b) => a.category.name.localeCompare(b.category.name))
    .map((e) => division(e, t)));

  return {
    phase: pick.phase,
    name: t.name,
    club: t.club?.name || null,
    city: t.club?.city || null,
    venue: t.location || null,
    start: t.start_date,
    end: t.end_date,
    tier: tierOf(t),
    points: Number(t.ranking_points_pool) || null,
    url: tUrl(t),
    divisions,
    later: list.filter((x) => x !== pick && x.phase === 'upcoming').slice(0, 2)
      .map(({ t: u }) => ({ name: u.name, city: u.club?.city || null, start: u.start_date, end: u.end_date, url: tUrl(u) })),
  };
}
