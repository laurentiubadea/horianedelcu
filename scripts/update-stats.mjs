// Trage statisticile lui Horia de pe FIP și Padel Tour (Romania Padel Tour)
// și le scrie în public/data/stats.json. Rulat zilnic de GitHub Actions.
//
// Regula de bază: dacă o sursă pică sau și-a schimbat structura, păstrăm
// valorile vechi pentru ea și nu stricăm site-ul.

import { chromium } from 'playwright';
import { readFile, writeFile, access, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { buildSeo } from './build-seo.mjs';
import { updateAll } from './istoric.mjs';

const SOURCES = {
  fip: 'https://www.padelfip.com/player/horia-vladimir-nedelcu/',
  rpt: 'https://www.padeltour.ro/horia',
  podium: 'https://www.padeltour.ro/clasamente?d=Masculin%201',
};
const PODIUM_DIVISION = 'Masculin 1';
const OUT = fileURLToPath(new URL('../public/data/stats.json', import.meta.url));
const CONFIG = fileURLToPath(new URL('../public/config.js', import.meta.url));
const REELS_DIR = fileURLToPath(new URL('../public/img/reels/', import.meta.url));

const num = (s) => {
  if (s == null) return null;
  const n = Number(String(s).replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};
const lines = (text) => text.split('\n').map((l) => l.trim()).filter(Boolean);
const after = (arr, label, from = 0) => {
  const i = arr.findIndex((l, k) => k >= from && l.toLowerCase() === label.toLowerCase());
  return i === -1 ? null : arr[i + 1];
};
const ddmmyyyy = (s) => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s || '');
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
};

// „Victorie · 6-2 7-6 · vs Robert Coman / Armand Baboian · IN7 Club Sibiu - Master Finals · 4 dec. 2026”
// -> { win: true, score: '6-2 7-6', vs: 'Robert Coman / Armand Baboian', tournament: 'IN7 Club Sibiu - Master Finals', date: '2026-12-04' }
const RO_MON3 = ['ian', 'feb', 'mar', 'apr', 'mai', 'iun', 'iul', 'aug', 'sep', 'oct', 'noi', 'dec'];
function parseMatch(title) {
  const parts = String(title || '').split('·').map((s) => s.replace(/\s+/g, ' ').trim());
  if (parts.length < 4) return null;
  const res = parts[0].toLowerCase();
  const win = res.startsWith('victorie') ? true : res.startsWith('înfrângere') || res.startsWith('infrangere') ? false : null;
  if (win == null) return null;
  const dm = /^(\d{1,2})\s+([a-zăâîșț]+)\.?\s+(\d{4})$/i.exec(parts[parts.length - 1]);
  let date = null;
  if (dm) {
    const mi = RO_MON3.indexOf(dm[2].toLowerCase().slice(0, 3).replace('nov', 'noi'));
    if (mi !== -1) date = `${dm[3]}-${String(mi + 1).padStart(2, '0')}-${dm[1].padStart(2, '0')}`;
  }
  const vsPart = parts.find((p) => /^vs\b/i.test(p));
  const score = parts.find((p, i) => i > 0 && /^\d+-\d+/.test(p)) || null;
  const tournament = parts.length >= 5 ? parts[parts.length - 2] : null;
  return { win, score, vs: vsPart ? vsPart.replace(/^vs\s*/i, '') : null, tournament, date };
}

// mode 'visible' = textul afișat (innerText); mode 'raw' = tot textul din HTML, cu
// tab-urile ascunse incluse și fără transformările CSS (majuscule etc.)
async function getText(page, url, waitFor, mode = 'visible') {
  const r = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  if (waitFor) await page.waitForFunction(waitFor, null, { timeout: r?.status() === 429 ? 1 : 30000 }).catch((e) => { throw new Error(`HTTP ${r?.status()}, ${e.message.split('\n')[0]}`); });
  await page.waitForTimeout(1500);
  if (mode === 'visible') return page.evaluate(() => document.body.innerText);
  return page.evaluate(() => {
    const clone = document.body.cloneNode(true);
    clone.querySelectorAll('script,style,noscript,svg').forEach((n) => n.remove());
    const html = clone.innerHTML.replace(/<[^>]+>/g, '\n');
    const ta = document.createElement('textarea');
    ta.innerHTML = html;
    return ta.value;
  });
}

// ---------- FIP ----------
function parseFip(text) {
  const L = lines(text);
  const iRank = L.findIndex((l) => l === 'Fip Ranking');
  if (iRank === -1) throw new Error('FIP: nu găsesc blocul "Fip Ranking"');
  const rankDate = ddmmyyyy(L[iRank + 1]);
  const rank = num(L[iRank + 2]);
  const move = /^[+-]\d+$/.test(L[iRank + 4]) ? Number(L[iRank + 4]) : 0;
  const points = num(after(L, 'Points', iRank));

  const iSeason = L.findIndex((l, k) => k > iRank && /^\d{4}$/.test(l) && L[k + 1] === 'Best Rank');
  const iCareer = L.findIndex((l, k) => k > iRank && l.toLowerCase() === 'career');
  const wl = (s) => {
    const m = /^(\d+)-(\d+)$/.exec(s || '');
    return m ? { won: +m[1], lost: +m[2] } : null;
  };

  const partnerName = after(L, 'Paired with');
  const iPartner = L.indexOf('Paired with');

  // Turneele care contează în clasament (Best 11)
  const tournaments = [];
  const iT = L.findIndex((l) => l.startsWith('Best ') && l.endsWith('tournaments'));
  const iEnd = L.findIndex((l, k) => k > iT && l === 'RESULTS');
  if (iT !== -1 && iEnd !== -1) {
    const body = L.slice(iT + 7, iEnd); // sare peste capul tabelului
    for (let k = 0; k + 5 < body.length; k += 6) {
      const [location, name, category, date, round, pts] = body.slice(k, k + 6);
      if (!ddmmyyyy(date)) break;
      tournaments.push({ location, name, category, date: ddmmyyyy(date), round, points: num(pts) });
    }
  }

  if (!rank || !points) throw new Error('FIP: rang/puncte lipsă');
  return {
    url: SOURCES.fip,
    rankDate,
    rank,
    move,
    points,
    season: iSeason === -1 ? null : {
      year: Number(L[iSeason]),
      bestRank: num(after(L, 'Best Rank', iSeason)),
      ...wl(after(L, 'W-l', iSeason)),
      race: num(after(L, 'Race', iSeason)),
    },
    career: iCareer === -1 ? null : {
      bestRank: num(after(L, 'Best Rank', iCareer)),
      ...wl(after(L, 'W-l', iCareer)),
    },
    partner: partnerName ? { name: partnerName, country: L[iPartner + 2] || null } : null,
    tournaments,
  };
}

// ---------- Padel Tour (Romania Padel Tour) ----------
function parseRpt(text) {
  const L = lines(text);
  const up = (s) => s.toUpperCase();
  const val = (label) => {
    const i = L.findIndex((l) => up(l) === up(label));
    return i === -1 ? null : L[i - 1];
  };

  // Clasamente pe categorii: "#1", "Masculin 1", "11 turnee", "6800 pts"
  const divisions = [];
  const iCat = L.findIndex((l) => up(l) === 'CLASAMENTE PE CATEGORII');
  if (iCat !== -1) {
    for (let k = iCat + 1; k + 3 < L.length && /^#\d+$/.test(L[k]); k += 4) {
      divisions.push({
        rank: num(L[k]),
        division: L[k + 1],
        tournaments: num(L[k + 2]),
        points: num(L[k + 3]),
      });
    }
  }

  // Titluri: "TITLURI", 12, "AUR", 0, "ARGINT", 3, "BRONZ", apoi lista turneelor câștigate
  const iTit = L.findIndex((l) => up(l) === 'TITLURI');
  const titles = iTit === -1 ? null : {
    gold: num(L[iTit + 1]),
    silver: num(L[iTit + 3]),
    bronze: num(L[iTit + 5]),
  };
  const recentTitles = [];
  if (iTit !== -1) {
    for (let k = iTit + 7; k + 1 < L.length && recentTitles.length < 8; k += 2) {
      if (/^Arată toate/i.test(L[k]) || up(L[k]) === L[k]) break;
      recentTitles.push({ tournament: L[k], division: L[k + 1] });
    }
  }

  const wins = num(val('VICTORII'));
  const losses = num(val('ÎNFRÂNGERI'));
  const winRate = num(val('WIN RATE'));
  const totalPoints = num(val('PUNCTE TOTALE'));
  const played = num(val('TURNEE JUCATE'));
  const level = num(val('NIVEL PT'));

  // Statistici avansate
  const pair = (s) => {
    const m = /^(\d+)\s*[–-]\s*(\d+)/.exec(s || '');
    return m ? [+m[1], +m[2]] : null;
  };
  const iForm = L.findIndex((l) => /^Tendință ultimele/i.test(l));
  const form = iForm === -1 ? null : (() => {
    const wl = pair(L[iForm + 1]);
    const seq = [];
    for (let k = iForm + 2; k < L.length && /^[VÎ]$/.test(L[k]); k++) seq.push(L[k] === 'V' ? 'W' : 'L');
    return wl ? { won: wl[0], lost: wl[1], sequence: seq } : null;
  })();

  const iSets = L.findIndex((l) => /^Procent seturi câștigate/i.test(l));
  const sets = iSets === -1 ? null : (() => {
    const wl = pair(L[iSets + 2]);
    return { rate: num(L[iSets + 1]), won: wl?.[0] ?? null, lost: wl?.[1] ?? null };
  })();

  const divisionRecords = [];
  const iDiv = L.findIndex((l) => /^Procent victorii în fiecare divizie/i.test(l));
  if (iDiv !== -1) {
    for (let k = iDiv + 1; k + 2 < L.length && pair(L[k + 1]); k += 3) {
      const wl = pair(L[k + 1]);
      divisionRecords.push({ division: L[k], won: wl[0], lost: wl[1], rate: num(L[k + 2]) });
    }
  }

  // Istoric turnee: nume, divizie, "cu Partener", dată, rezultat, "+N pts", "↗"
  const results = [];
  const iHist = L.findIndex((l) => up(l) === 'ISTORIC TURNEE PLATFORMĂ');
  if (iHist !== -1) {
    // fiecare turneu începe cu „nume, divizie, cu Partener, dată”; restul rândurilor diferă: un turneu în desfășurare
    // n-are încă rezultat sau puncte, deci îl sărim fără să pierdem ce urmează după el
    const isItem = (k) => /^cu /.test(L[k] || '') && roDate(L[k + 1]);
    const heads = [];
    for (let k = iHist + 3, gap = 0; k < L.length && gap < 12; k++, gap++) if (isItem(k)) { heads.push(k); gap = 0; }
    for (const [j, k] of heads.entries()) {
      const tail = L.slice(k + 2, Math.min(heads[j + 1] ? heads[j + 1] - 2 : k + 5, k + 5)).filter((l) => l !== '↗');
      const [tournament, division, withP, date] = L.slice(k - 2, k + 2);
      const pts = tail.find((l) => /pts$/.test(l));
      const result = tail.find((l) => l !== pts);
      if (!pts || !result) continue;
      // „Câștigător”, „Finalist”, „Locul 3”, „Locurile 9–16” (interval: păstrăm ambele capete)
      const range = /(\d+)\s*[–-]\s*(\d+)/.exec(result);
      const single = /(\d+)/.exec(result);
      results.push({
        tournament,
        division,
        partner: withP.replace(/^cu /, ''),
        date: roDate(date),
        result: result.replace(/^[^\p{L}\d]+/u, '').trim(),
        place: /Câștig/i.test(result) ? 1 : /Finalist/i.test(result) ? 2 : range ? +range[1] : single ? +single[1] : null,
        placeTo: range ? +range[2] : null,
        points: num(pts),
      });
    }
  }

  if (!divisions.length || wins == null) throw new Error('Padel Tour: structura paginii s-a schimbat');
  const main = divisions[0];
  return {
    url: SOURCES.rpt,
    mainDivision: main.division,
    rank: main.rank,
    points: main.points,
    totalPoints,
    tournamentsPlayed: played,
    wins,
    losses,
    winRate,
    level,
    titles,
    recentTitles,
    divisions,
    form,
    sets,
    divisionRecords,
    results,
  };
}

const RO_MONTHS = ['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie', 'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie'];
function roDate(s) {
  const m = /^(\d{1,2})\s+([a-zăâîșț]+)\s+(\d{4})$/i.exec(s || '');
  if (!m) return null;
  const mo = RO_MONTHS.indexOf(m[2].toLowerCase());
  return mo === -1 ? null : `${m[3]}-${String(mo + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

// ---------- Podium: primii 3 din clasamentul diviziei Masculin 1 ----------
// Fiecare rând din clasament e un link către profilul jucătorului, cu celulele:
// loc (sau medalie), „[inițială] 🇷🇴 Nume”, club, turnee, puncte.
async function getPodium(page) {
  const rowsOf = () => [...document.querySelectorAll('a[href^="/"]')]
    .filter((a) => a.children.length >= 4 && /^\d+$/.test(a.lastElementChild?.innerText.trim() || ''));
  await page.goto(SOURCES.podium, { waitUntil: 'domcontentloaded', timeout: 60000 });
  // pagina arată întâi clasamentul național (8 coloane, cu Divizie/Județ/Vârstă) și abia apoi pe cel
  // al diviziei (5 coloane: loc, jucător, club, turnee, puncte): așteptăm tabelul diviziei
  await page.waitForFunction(`(() => { const r = (${rowsOf})(); return r.length >= 3 && r.slice(0, 3).every((a) => a.children.length === 5); })()`, null, { timeout: 30000 });
  await page.waitForTimeout(800);
  const rows = await page.evaluate(`(${rowsOf})().slice(0, 3).map((a) => ({
    href: a.getAttribute('href'),
    cells: [...a.children].map((c) => c.innerText.trim().replace(/\\s+/g, ' ')),
  }))`);
  const me = new URL(SOURCES.rpt).pathname;
  const top = rows.map((r, i) => {
    if (r.cells.length !== 5) throw new Error('Podium: tabelul diviziei are alte coloane');
    const [pos, who, club, played, pts] = r.cells;
    const flag = /\p{Regional_Indicator}{2}/u.exec(who)?.[0];
    return {
      rank: /^\d+$/.test(pos) ? Number(pos) : i + 1, // primii trei au medalii în loc de număr
      name: who.replace(/^.*\p{Regional_Indicator}{2}\s*/u, '').replace(/^\p{Lu}\s+(?=\p{Lu})/u, '').trim(),
      country: flag ? String.fromCharCode(...[...flag].map((ch) => ch.codePointAt(0) - 0x1f1e6 + 65)) : null,
      club: club && club !== '—' ? club : null,
      tournaments: played ? num(played) : null,
      points: num(pts),
      isHoria: r.href === me,
    };
  });
  if (top.length < 3 || top.some((p) => !p.name || !p.points)) throw new Error('Podium: structura clasamentului s-a schimbat');
  return { division: PODIUM_DIVISION, url: SOURCES.podium, top };
}

// ---------- Coperte pentru reel-urile din config.js (doar cele care lipsesc) ----------
// Site-ul arată coperta locală; reel-ul oficial de pe Instagram se încarcă abia la click.
async function fetchReelPosters(ctx) {
  const sandbox = { window: {} };
  vm.runInNewContext(await readFile(CONFIG, 'utf8'), sandbox);
  const reels = (sandbox.window.SITE_CONFIG?.reels || []).filter((r) => /^[\w-]+$/.test(r?.id || ''));
  await mkdir(REELS_DIR, { recursive: true });
  const added = [];
  for (const { id } of reels) {
    const file = `${REELS_DIR}${id}.jpg`;
    if (await access(file).then(() => true, () => false)) continue;
    const p = await ctx.newPage();
    try {
      await p.goto(`https://www.instagram.com/reel/${id}/embed/`, { waitUntil: 'domcontentloaded', timeout: 45000 });
      const src = await (await p.waitForSelector('img.EmbeddedMediaImage', { timeout: 20000 })).getAttribute('src');
      // o redimensionăm la 540×960 printr-o captură de ecran: fără dependențe în plus
      await p.setViewportSize({ width: 540, height: 960 });
      await p.setContent(`<body style="margin:0;background:#0a1640"><img src="${src.replace(/&/g, '&amp;').replace(/"/g, '%22')}" style="display:block;width:540px;height:960px;object-fit:cover">`);
      await p.waitForFunction(() => document.images[0]?.complete && document.images[0].naturalWidth > 0, null, { timeout: 20000 });
      await p.screenshot({ path: file, type: 'jpeg', quality: 80 });
      added.push(id);
    } catch (e) {
      throw new Error(`Reel ${id}: ${e.message.split('\n')[0]}`);
    } finally {
      await p.close();
    }
  }
  return added;
}

// ---------- main ----------
const old = JSON.parse(await readFile(OUT, 'utf8').catch(() => '{}'));
const out = { ...old, sources: SOURCES };
const errors = [];
const failed = { fip: false, rpt: false };

const browser = await chromium.launch();
const ctx = await browser.newContext({
  userAgent:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
  locale: 'ro-RO',
});
const page = await ctx.newPage();
// Cheia publică a bazei padeltour.ro (o folosește pagina lor în browser): o luăm de acolo pentru arhiva de meciuri,
// ca să nu fie nevoie de un secret în GitHub. Local merge și cu PADELTOUR_KEY din mediu.
let padeltourKey = process.env.PADELTOUR_KEY || null;
page.on('request', (r) => { if (!padeltourKey && r.url().includes('.supabase.co/rest/')) padeltourKey = r.headers().apikey || null; });

try {
  out.fip = parseFip(await getText(page, SOURCES.fip, () => /fip ranking/i.test(document.body.textContent), 'raw'));
  // Istoricul săptămânal oficial al clasamentului (același endpoint pe care îl folosește graficul de pe FIP)
  try {
    const hist = await page.evaluate(async () => {
      const cfg = window.FipRankingHistory;
      if (!cfg) return null;
      const r = await fetch(`${cfg.endpoint}?player_id=${encodeURIComponent(cfg.playerID)}`, { headers: { Accept: 'application/json' } });
      return r.ok ? r.json() : null;
    });
    const series = hist?.series?.find((s) => s.snapshots?.length) || null;
    if (series) {
      out.fip.rankHistory = series.snapshots.map((s) => ({ date: s.date, rank: s.rank, points: s.points }));
      out.fip.bestRankEver = series.best_rank ?? null;
    } else if (old.fip?.rankHistory) {
      out.fip.rankHistory = old.fip.rankHistory;
    }
  } catch (e) {
    if (old.fip?.rankHistory) out.fip.rankHistory = old.fip.rankHistory;
    errors.push('FIP istoric: ' + e.message);
  }
} catch (e) {
  failed.fip = true;
  errors.push(`FIP indisponibil: ${e.message}`);
}
try {
  await getText(page, SOURCES.rpt, () => /VICTORII/i.test(document.body.innerText) && /Tendință ultimele/i.test(document.body.innerText));
  // Deschide listele scurtate ("Arată toate (14)") ca să avem tot istoricul de turnee
  await page.evaluate(() => {
    document.querySelectorAll('button, a').forEach((b) => {
      if (/^Arată toate \(\d+\)$/.test(b.textContent.trim())) b.click();
    });
  });
  await page.waitForTimeout(1500);
  out.rpt = parseRpt(await page.evaluate(() => document.body.innerText));
  if (!out.rpt.results.length && old.rpt?.results?.length) {
    out.rpt.results = old.rpt.results;
    errors.push('Padel Tour: lista de turnee nu a putut fi citită, o păstrăm pe cea veche');
  }
  // Detaliile ultimelor meciuri (rezultat, scor, adversari, turneu, data), din titlurile bulinelor „Formă recentă”.
  // Ordinea e aceeași ca pe padeltour.ro: primul = cel mai vechi, ultimul = cel mai recent.
  if (out.rpt?.form?.sequence?.length) {
    try {
      const titles = await page.evaluate(() => {
        const head = [...document.querySelectorAll('p, h3, h4, span, div')]
          .find((e) => e.children.length === 0 && /^Tendință ultimele/i.test(e.textContent.trim()));
        const box = head && head.closest('section');
        return box ? [...box.querySelectorAll('ol li[title]')].map((li) => li.getAttribute('title')) : [];
      });
      const matches = titles.map(parseMatch);
      if (matches.length === out.rpt.form.sequence.length && matches.every(Boolean)) out.rpt.form.matches = matches;
      else errors.push(`Padel Tour: detaliile meciurilor (${matches.filter(Boolean).length}/${out.rpt.form.sequence.length}) nu au putut fi citite`);
    } catch (e) {
      errors.push('Padel Tour meciuri: ' + e.message);
    }
  }
} catch (e) {
  failed.rpt = true;
  errors.push(`Padel Tour indisponibil: ${e.message}`);
}
try {
  out.podium = await getPodium(page);
} catch (e) {
  errors.push(e.message.split('\n')[0]);
}
try {
  const added = await fetchReelPosters(ctx);
  if (added.length) console.log(`Coperte reel noi: ${added.join(', ')}`);
} catch (e) {
  errors.push(e.message);
}
await browser.close();

// Istoric (un punct pe zi), pentru graficul de evoluție
const today = new Date().toISOString().slice(0, 10);

// Robotul rulează de mai multe ori pe zi, ca rezultatele să ajungă repede pe site. Dacă azi a mai scris o dată
// și sursele spun același lucru, nu atinge nimic: fără commit și fără deploy degeaba.
const same = (o) => JSON.stringify({ ...o, updatedAt: 0, lastErrors: 0, history: 0 });
// Excepție: dacă rularea dinainte nu a putut citi o sursă (GitHub nu ajunge la FIP) și acum a mers, scriem, ca să
// intre în arhivă cifrele citite chiar azi.
const had = (src) => (old.lastErrors || []).some((e) => e.startsWith(`${src} indisponibil`));
const recovered = (had('FIP') && !failed.fip) || (had('Padel Tour') && !failed.rpt);
if (old.updatedAt?.slice(0, 10) === today && !recovered && same(old) === same(out)) {
  console.log('Nimic nou față de rularea anterioară de azi.', errors.length ? `Avertismente: ${errors.join(' | ')}` : '');
  process.exit(failed.fip && failed.rpt ? 1 : 0);
}
const history = (old.history || []).filter((h) => h.date !== today);
history.push({
  date: today,
  fipRank: out.fip?.rank ?? null,
  fipPoints: out.fip?.points ?? null,
  rptRank: out.rpt?.rank ?? null,
  rptPoints: out.rpt?.points ?? null,
});
out.history = history.sort((a, b) => a.date.localeCompare(b.date)).slice(-730);
out.updatedAt = new Date().toISOString();
if (errors.length) out.lastErrors = errors;
else delete out.lastErrors;

await writeFile(OUT, JSON.stringify(out, null, 2) + '\n');

// Istoricul pe termen lung: meciuri.csv, turnee.csv și un rând pe zi în istoric.csv (vezi scripts/istoric.mjs)
try {
  console.log('Istoric:', await updateAll(out, failed, { key: padeltourKey, day: today }));
} catch (e) {
  errors.push(`istoric: ${e.message}`);
}

// SEO + AEO: cifrele zilei în HTML-ul static, pagina /en, FAQ, sitemap, llms.txt
try {
  const seo = await buildSeo();
  console.log(`SEO: ${seo.faq} întrebări, ${seo.images} imagini în sitemap`);
} catch (e) {
  errors.push(`SEO: ${e.message}`);
}
const podium = out.podium?.top?.map((p) => `${p.rank}. ${p.name} ${p.points}`).join(', ');
console.log(`OK · FIP #${out.fip?.rank} (${out.fip?.points} pct) · RPT #${out.rpt?.rank} ${out.rpt?.mainDivision} · ${out.rpt?.wins}-${out.rpt?.losses} · Podium: ${podium}`);
if (errors.length) {
  console.error('Avertismente:', errors.join(' | '));
  // Eșuăm doar dacă AMBELE surse principale au picat, ca să vedem alerta în GitHub
  if (failed.fip && failed.rpt) process.exit(1);
}
