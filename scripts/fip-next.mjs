// Găsește următorul turneu FIP al lui Horia și îl scrie în public/data/fip-next.json.
// Rulat zilnic de robotul de pe PC (scripts/robot-pc.mjs) și, când padelfip.com îl lasă, de GitHub Actions (fip-next.yml).
//
// Cum: ia turneele CUPRA FIP Tour din calendar (de ieri până peste 60 de zile) și caută numele lui în lista de
// înscriși a fiecăruia (tabul „Player List” de pe padelfip.com). Aproape de turneu, când lista rămâne doar PDF,
// îl caută în tablouri (calificări și tabloul principal). Dacă Horia a pus în admin linkul unui turneu FIP,
// acela are prioritate. Pe pagina turneului ia și codul widgetului de scor, din care site-ul citește meciurile live.
//
// Regula de bază, ca la statistici: dacă FIP pică sau își schimbă pagina, păstrăm ce era și nu stricăm nimic.

import { chromium } from 'playwright';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// FIP_OUT / FIP_URL / TODAY: doar pentru teste locale
const OUT = process.env.FIP_OUT || fileURLToPath(new URL('../public/data/fip-next.json', import.meta.url));
const SITE = (process.env.SITE_URL || 'https://horianedelcu.com').replace(/\/+$/, '');
const SLUG = 'horia-vladimir-nedelcu';
const ME = /nedelcu/i;
const AHEAD_DAYS = 60;
const DRAW_DAYS = 10; // cu atâtea zile înainte căutăm și în tablouri

const iso = (d) => d.toISOString().slice(0, 10);
const today = process.env.TODAY || iso(new Date());
const addDays = (s, n) => iso(new Date(Date.parse(`${s}T12:00:00Z`) + n * 86400000));
const dmy = (s) => { const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(s || ''); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };
const title = (s) => String(s || '').toLowerCase().replace(/(^|[\s'-])\p{L}/gu, (c) => c.toUpperCase())
  .replace(/(?<=\S\s)(De|Del|Da|Das|Do|Dos|Di|Du|La|Le|Les|Des|El|Y)(?=\s)/g, (w) => w.toLowerCase()).trim(); // „Punta del Este”

const old = JSON.parse(await readFile(OUT, 'utf8').catch(() => '{}'));

// turneul FIP pus de mână în admin (dacă există)
let manual = process.env.FIP_URL || null;
if (!manual) try {
  const r = await fetch(`${SITE}/api/turnee`, { signal: AbortSignal.timeout(15000) });
  manual = (await r.json())?.cfg?.fipUrl || null;
} catch (e) {
  console.log('Nu am putut citi setările din admin:', e.message);
}

const browser = await chromium.launch();
const ctx = await browser.newContext({
  userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
  locale: 'en-GB',
});
// padelfip.com are limită de cereri (Cloudflare, eroarea 1015: blochează adresa câteva minute). Nu descărcăm ce nu citim,
// facem pauză între turnee și, dacă ne refuză, ne oprim pe loc în loc să insistăm.
await ctx.route('**/*', (r) => (['image', 'media', 'font'].includes(r.request().resourceType()) ? r.abort() : r.continue()));
const PAUSE = 3000;
const page = await ctx.newPage();
async function open(url) {
  const r = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  if (r?.status() === 429) throw new Error('BLOCAT: prea multe cereri către padelfip.com (429)');
  return r?.status();
}

async function calendar(year) {
  const status = await open(`https://www.padelfip.com/calendar-cupra-fip-tour/?events-year=${year}`);
  await page.waitForSelector('article a[href*="/events/"]', { timeout: 30000 }).catch((e) => { throw new Error(`HTTP ${status}, ${e.message.split('\n')[0]}`); });
  return page.evaluate(() => [...document.querySelectorAll('article')].map((a) => ({
    url: a.querySelector('a[href*="/events/"]')?.href || null,
    cls: a.className,
    text: a.innerText.replace(/\s+/g, ' ').trim(),
  })));
}

function parseCard(c) {
  const d = /From (\d{2}\/\d{2}\/\d{4}) to (\d{2}\/\d{2}\/\d{4})/.exec(c.text);
  if (!c.url || !d) return null;
  const name = c.text.replace(/^\|\s*/, '').split(/\s+From\s+/)[0].trim();
  // „… to 08/11/2026 AYIA NAPA / CYPRUS - CYPRUS GO TO EVENT …”
  const place = /to \d{2}\/\d{2}\/\d{4}\s+(.+?)\s+GO TO EVENT/i.exec(c.text)?.[1] || '';
  const [where, country] = place.split(/\s+-\s+/);
  const city = where?.split(/\s*\/\s*/)[0];
  const cat = /fip-tour-(\w+)/.exec(c.cls)?.[1];
  return {
    name, url: c.url, start: dmy(d[1]), end: dmy(d[2]),
    city: city ? title(city) : null, country: country ? title(country) : null,
    category: cat ? `FIP ${cat.toUpperCase()}` : null,
  };
}

// Pagina turneului: date, cod widget de scor, și dacă Horia e înscris (lista HTML sau, aproape de turneu, tablourile)
async function inspect(ev, { lookInDraws }) {
  await open(ev.url);
  await page.waitForFunction(() => typeof window.padelfip_ajax !== 'undefined', null, { timeout: 30000 });
  return page.evaluate(async ({ slug, lookInDraws }) => {
    const ME = /nedelcu/i;
    const txt = document.body.innerText;
    const html = document.documentElement.outerHTML;
    const out = {
      msl: /matchscorerlive\.com\/screen\/[a-z]+\/(FIP-\d{4}-\d+)/i.exec(html)?.[1] || null,
      qualy: /Starting Date of Qualification:\s*(\d{2}\/\d{2}\/\d{4})/i.exec(txt)?.[1] || null,
      main: /Starting Date of Main Draw:\s*(\d{2}\/\d{2}\/\d{4})/i.exec(txt)?.[1] || null,
      head: (() => { const h = document.querySelector('h1'); return h ? h.parentElement.innerText.replace(/\s+/g, ' ').slice(0, 200) : ''; })(),
      found: null, partner: null, list: null, pairs: 0,
    };
    const post = document.querySelector('[data-post-id]')?.getAttribute('data-post-id')
      || /postid-(\d+)/.exec(document.body.className)?.[1];
    if (!post) return out;
    const nonce = await new Promise((ok) => {
      const r = window.padelfip_ajax.nonceReady;
      if (r && r.then) r.then((n) => ok(n || window.padelfip_ajax.nonce), () => ok(window.padelfip_ajax.nonce)); else ok(window.padelfip_ajax.nonce);
    });
    const call = async (data) => {
      const r = await fetch(window.padelfip_ajax.ajax_url, { method: 'POST', body: new URLSearchParams({ ...data, security: nonce }) });
      if (r.status === 429) throw new Error('BLOCAT: prea multe cereri către padelfip.com (429)');
      const t = await r.text();
      try { const j = JSON.parse(t); return j?.data?.html ?? j?.html ?? ''; } catch { return ''; }
    };
    const box = document.createElement('div');

    // 1. lista de înscriși (HTML)
    box.innerHTML = await call({ action: 'load_entrylist_tab', post_id: post, entrylist: '' });
    for (const tr of box.querySelectorAll('.entrylist-category-content[data-gender="M"] tr, .entrylist-table tr')) {
      const cells = [...tr.querySelectorAll('td.tb-player')];
      if (cells.length < 2) continue;
      out.pairs++;
      const i = cells.findIndex((c) => c.querySelector(`a[href*="/player/${slug}"]`) || ME.test(c.innerText));
      if (i === -1) continue;
      out.found = 'entry';
      out.partner = cells[1 - i].querySelector('.entryName')?.innerText.trim() || null;
      out.list = Number(tr.querySelector('.rank-entry')?.innerText) || null;
      break;
    }
    if (out.found || !lookInDraws) return out;

    // 2. tablourile (calificări, apoi tabloul principal)
    for (const drawType of ['MD', 'MQ']) {
      box.innerHTML = await call({ action: 'handle_ajax_request', drawType, gender: 'M', juniorCat: '', postID: post });
      for (const team of box.querySelectorAll('.singleMatch__team')) {
        const names = [...team.querySelectorAll('.singleMatch__team--itemName')].map((p) => p.childNodes[0]?.textContent.trim() || '');
        const i = names.findIndex((n) => ME.test(n));
        if (i === -1) continue;
        out.found = drawType === 'MD' ? 'draw' : 'qualy';
        out.partner = names[1 - i] || null;
        return out;
      }
    }
    return out;
  }, { slug: SLUG, lookInDraws });
}

let event = null;
let scanned = 0;
let failures = 0;
try {
  const years = [+today.slice(0, 4)];
  if (addDays(today, AHEAD_DAYS).slice(0, 4) !== String(years[0])) years.push(years[0] + 1);
  const cards = [];
  for (const y of years) cards.push(...(await calendar(y)).map(parseCard).filter(Boolean));
  let candidates = cards
    .filter((e, i) => cards.findIndex((x) => x.url === e.url) === i)
    .filter((e) => e.end >= addDays(today, -1) && e.start <= addDays(today, AHEAD_DAYS))
    .sort((a, b) => a.start.localeCompare(b.start));
  if (manual) {
    const m = cards.find((e) => e.url.replace(/\/?$/, '/') === manual) || { name: null, url: manual };
    candidates = [{ ...m, manual: true }, ...candidates.filter((e) => e.url !== m.url)];
  }
  console.log(`Turnee de verificat: ${candidates.length}${manual ? ' (primul, setat din admin)' : ''}`);

  let inRow = 0; // erori la rând
  for (const ev of candidates) {
    if (scanned++) await page.waitForTimeout(PAUSE);
    try {
      const r = await inspect(ev, { lookInDraws: ev.manual || ev.start <= addDays(today, DRAW_DAYS) });
      console.log(`  ${ev.start || '?'} ${ev.name || ev.url}: ${r.found || 'nu'} (${r.pairs} perechi în listă)${r.msl ? ` · ${r.msl}` : ''}`);
      inRow = 0;
      if (!r.found && !ev.manual) continue;
      if (!r.msl) {
        // widgetul de scor e uneori pus în pagină după încărcare
        await page.waitForSelector('[src*="matchscorerlive"], [data-src*="matchscorerlive"]', { state: 'attached', timeout: 15000 }).catch(() => {});
        r.msl = await page.evaluate(() => /matchscorerlive\.com\/screen\/[a-z]+\/(FIP-\d{4}-\d+)/i.exec(document.documentElement.outerHTML)?.[1] || null);
      }
      // pentru un turneu setat de mână, datele lipsă le luăm de pe pagina lui („FIP BRONZE CYPRUS IV Ayia Napa / Cyprus 05/11/2026 - 08/11/2026”)
      const hd = /^(.+?)\s+([^/]+?)\s*\/\s*(.+?)\s+(\d{2}\/\d{2}\/\d{4})\s*-\s*(\d{2}\/\d{2}\/\d{4})/.exec(r.head || '');
      event = {
        name: ev.name || hd?.[1] || null,
        url: ev.url,
        city: ev.city || (hd ? title(hd[2]) : null),
        country: ev.country || (hd ? title(hd[3]) : null),
        category: ev.category || /^(FIP \w+)/.exec(ev.name || hd?.[1] || '')?.[1] || null,
        start: ev.start || dmy(r.main) || dmy(hd?.[4]),
        end: ev.end || dmy(hd?.[5]),
        qualyStart: dmy(r.qualy),
        partner: r.partner ? title(r.partner) : null,
        msl: r.msl,
        source: r.found || 'manual',
      };
      if (!event.start || !event.end) { event = null; continue; }
      break;
    } catch (e) {
      failures++;
      console.log(`  ${ev.name || ev.url}: eroare (${e.message.split('\n')[0]})`);
      if (/BLOCAT/.test(e.message) || ++inRow === 3) { console.log('Mă opresc aici, încerc la rularea următoare.'); break; }
    }
  }
} catch (e) {
  failures++;
  console.log('Calendarul FIP nu a putut fi citit:', e.message.split('\n')[0]);
}
await browser.close();

// Dacă ceva a eșuat și nu am găsit nimic, păstrăm turneul de ieri cât timp încă se joacă
if (!event && failures && old.event && old.event.end >= today) {
  console.log('Păstrez turneul anterior (au fost erori la verificare).');
  event = old.event;
}
const next = { event };
if (JSON.stringify(next) === JSON.stringify({ event: old.event ?? null })) {
  console.log(`Nimic nou (${scanned} turnee verificate).`);
} else {
  await writeFile(OUT, `${JSON.stringify(next, null, 2)}\n`);
  console.log('Scris:', JSON.stringify(event));
}
