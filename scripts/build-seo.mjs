// Pregătește site-ul pentru motoarele de căutare și asistenții AI (SEO + AEO).
// Rulat la final de update-stats.mjs (zilnic, în GitHub Actions) sau manual: npm run seo
//
// Ce face, din data/stats.json + config.js + i18n.js + faq.js:
//  1. index.html: scrie <head>-ul (titlu, descriere, canonical, hreflang, Open Graph, JSON-LD),
//     cifrele zilei direct în HTML (roboții AI nu rulează JavaScript) și răspunsurile din FAQ.
//  2. en.html: aceeași pagină, gata tradusă în engleză (servită la /en).
//  3. sitemap.xml, robots.txt și llms.txt (rezumatul pentru modelele AI).

import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const P = (f) => fileURLToPath(new URL(`../public/${f}`, import.meta.url));
const BIRTH = '1996-03-04';
const ARTICLE = {
  url: 'https://ar-x.ro/en/blogs/news/horia-nedelcu-fara-scurtaturi-spre-performan%C8%9Ba-mentalitatea-din-spatele-padelului-romanesc',
  headline: 'Horia Nedelcu, fără scurtături spre performanță: mentalitatea din spatele padelului românesc',
  date: '2026-10-20',
};
const PROFILES = {
  fip: 'https://www.padelfip.com/player/horia-vladimir-nedelcu/',
  rpt: 'https://www.padeltour.ro/horia',
};

const escText = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s) => escText(s).replace(/"/g, '&quot;');
// Rulează un fișier din public/ (scris pentru browser) și întoarce ce a pus pe window
async function load(file, ctx = {}) {
  const sandbox = { window: {}, Intl, Date, ...ctx };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(await readFile(P(file), 'utf8'), sandbox, { filename: file });
  return sandbox.window;
}
function replaceBlock(html, name, content) {
  const re = new RegExp(`(<!-- ${name}[^>]*-->)[\\s\\S]*?(\\s*<!-- /${name} -->)`);
  if (!re.test(html)) throw new Error(`Lipsește marcajul <!-- ${name} --> din index.html`);
  return html.replace(re, (_, a, b) => `${a}\n${content}${b}`);
}
// Înlocuiește textul unui element identificat printr-un atribut (id="x" sau data-k="x")
function setText(html, attr, value) {
  if (value == null) return html;
  const re = new RegExp(`(<[a-z0-9]+\\b[^>]*\\s${attr}[^>]*>)[^<]*(<)`, 'i');
  return html.replace(re, (_, a, b) => `${a}${escText(value)}${b}`);
}

export async function buildSeo() {
  const cfg = (await load('config.js')).SITE_CONFIG || {};
  const SITE = String(cfg.siteUrl || '').replace(/\/+$/, '');
  if (!SITE) throw new Error('Lipsește siteUrl în public/config.js');
  const d = JSON.parse(await readFile(P('data/stats.json'), 'utf8'));
  const { HN_FAQ } = await load('faq.js');
  const { HN_I18N } = await load('i18n.js');
  const de = (x) => (x >= 20 && (x % 100 === 0 || x % 100 >= 20) ? 'de ' : '');
  const ord = (x) => `${x}${[11, 12, 13].includes(x % 100) ? 'th' : ['th', 'st', 'nd', 'rd'][x % 10] || 'th'}`;
  const T = { ro: HN_I18N({ n: (x) => new Intl.NumberFormat('ro-RO').format(x), de, ord }).ro, en: HN_I18N({ n: (x) => new Intl.NumberFormat('en-GB').format(x), de, ord }).en };

  const { rpt, fip } = d;
  const updated = (d.updatedAt || new Date().toISOString()).slice(0, 10);
  const URLS = { ro: `${SITE}/`, en: `${SITE}/en` };
  const OG = `${SITE}/img/og.jpg`;
  const src = await readFile(P('index.html'), 'utf8');

  // ---------- texte per limbă ----------
  const L = (lang) => {
    const en = lang === 'en';
    const nf = (x) => new Intl.NumberFormat(en ? 'en-GB' : 'ro-RO').format(x);
    const nth = (x) => nf(x) + ord(x).replace(/^\d+/, '');
    const dayLong = (iso) => new Intl.DateTimeFormat(en ? 'en-GB' : 'ro-RO', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${iso}T12:00:00Z`));
    const first = rpt?.rank === 1;
    const div = en ? String(rpt?.mainDivision || '').replace(/^Masculin/, 'Men’s') : rpt?.mainDivision;
    const title = T[lang][first ? 'meta.title' : 'meta.titleAlt'];
    const fipBit = fip?.rank ? (en ? ` ${nth(fip.rank)} in the FIP world ranking.` : ` Locul ${nf(fip.rank)} în clasamentul mondial FIP.`) : '';
    // titlul de campion vine din i18n.js (tick.champ), ca să fie scris la fel peste tot
    const champ = en ? T.en['tick.champ'] : T.ro['tick.champ'].replace(/^C/, 'c');
    const description = en
      ? `Horia Nedelcu, ${first ? 'Romania’s No. 1 padel player' : `professional padel player, No. ${rpt?.rank} in Romania`}, ${champ} and a member of Romania’s national padel team.${fipBit} Results, gallery and partnerships.`
      : `Horia Nedelcu, ${first ? 'numărul 1 la padel în România' : `jucător profesionist de padel, locul ${rpt?.rank} în România`}, ${champ} și jucător al Echipei Naționale de padel.${fipBit} Rezultate, galerie și parteneriate.`;
    const faq = HN_FAQ(lang, d, { email: cfg.email, instagram: cfg.instagram, discounts: cfg.discounts });
    return { en, nf, nth, dayLong, title, description, faq, div };
  };

  // ---------- date structurate (JSON-LD) ----------
  function jsonLd(lang, l, gallery) {
    const page = URLS[lang];
    const person = {
      '@type': 'Person',
      '@id': `${SITE}/#horia`,
      name: 'Horia Nedelcu',
      alternateName: ['Horia Vladimir Nedelcu', 'Horia Padel'],
      givenName: 'Horia',
      familyName: 'Nedelcu',
      url: URLS.ro,
      image: [`${SITE}/img/horia-nedelcu-portret.webp`, `${SITE}/img/hero.webp`],
      description: l.faq[0]?.a,
      jobTitle: l.en ? 'Professional padel player' : 'Jucător profesionist de padel',
      nationality: { '@type': 'Country', name: l.en ? 'Romania' : 'România' },
      knowsAbout: ['Padel'],
      award: l.en ? 'National padel champion, 2026' : 'Campion național de padel, 2026',
      memberOf: { '@type': 'SportsTeam', name: l.en ? 'Romania national padel team' : 'Echipa Națională de padel a României', sport: 'Padel' },
      affiliation: {
        '@type': 'SportsOrganization', name: 'Magic Smash Club', url: 'https://magicsmash.ro', sport: 'Padel',
        address: { '@type': 'PostalAddress', addressLocality: l.en ? 'Bucharest' : 'București', addressCountry: 'RO' },
      },
      sponsor: [
        { '@type': 'Organization', name: 'AR-X Padel', url: 'https://ar-x.ro' },
        { '@type': 'Organization', name: 'MyPadel', url: 'https://mypadel.ro' },
        { '@type': 'Organization', name: 'Afterglass', url: 'https://afterglasspadel.com' },
      ],
      sameAs: [`https://www.instagram.com/${cfg.instagram || 'horia.padel'}/`, PROFILES.fip, PROFILES.rpt],
      subjectOf: {
        '@type': 'Article', headline: ARTICLE.headline, url: ARTICLE.url, datePublished: ARTICLE.date, inLanguage: 'ro',
        publisher: { '@type': 'Organization', name: 'AR-X Padel', url: 'https://ar-x.ro' },
      },
    };
    const graph = [
      { '@type': 'WebSite', '@id': `${SITE}/#website`, url: URLS.ro, name: 'Horia Nedelcu', inLanguage: ['ro', 'en'], about: { '@id': person['@id'] } },
      {
        '@type': 'ProfilePage', '@id': `${page}#page`, url: page, name: l.title, description: l.description, inLanguage: lang,
        dateModified: d.updatedAt, isPartOf: { '@id': `${SITE}/#website` }, mainEntity: { '@id': person['@id'] },
        primaryImageOfPage: { '@type': 'ImageObject', url: OG, width: 1200, height: 630 },
      },
      person,
      {
        '@type': 'FAQPage', '@id': `${page}#intrebari`, url: `${page}#intrebari`, inLanguage: lang, isPartOf: { '@id': `${page}#page` },
        mainEntity: l.faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
      },
      {
        '@type': 'ImageGallery', '@id': `${page}#galerie`, url: `${page}#galerie`, name: T[lang]['gallery.title'], inLanguage: lang,
        about: { '@id': person['@id'] },
        associatedMedia: gallery.map((g) => ({ '@type': 'ImageObject', contentUrl: `${SITE}${g.src}`, name: g.title, caption: g.caption, width: g.w, height: g.h })),
      },
    ];
    return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }, null, 2).replace(/</g, '\\u003c'); // niciun „<” brut: un text cules de pe web nu poate închide <script>-ul
  }

  function head(lang, l, gallery) {
    const page = URLS[lang];
    const ogAlt = l.en ? 'Horia Nedelcu with his AR-X Apex PRO racket' : 'Horia Nedelcu cu racheta AR-X Apex PRO';
    return [
      `<title>${escText(l.title)}</title>`,
      `<meta name="description" content="${escAttr(l.description)}">`,
      '<meta name="robots" content="index, follow, max-image-preview:large">',
      `<link rel="canonical" href="${page}">`,
      `<link rel="alternate" hreflang="ro" href="${URLS.ro}">`,
      `<link rel="alternate" hreflang="en" href="${URLS.en}">`,
      `<link rel="alternate" hreflang="x-default" href="${URLS.ro}">`,
      `<link rel="alternate" type="text/plain" title="llms.txt" href="${SITE}/llms.txt">`,
      '<meta property="og:type" content="profile">',
      '<meta property="og:site_name" content="Horia Nedelcu">',
      `<meta property="og:url" content="${page}">`,
      `<meta property="og:title" content="${escAttr(l.title)}">`,
      `<meta property="og:description" content="${escAttr(l.description)}">`,
      `<meta property="og:image" content="${OG}">`,
      '<meta property="og:image:width" content="1200">',
      '<meta property="og:image:height" content="630">',
      `<meta property="og:image:alt" content="${escAttr(ogAlt)}">`,
      `<meta property="og:locale" content="${l.en ? 'en_GB' : 'ro_RO'}">`,
      `<meta property="og:locale:alternate" content="${l.en ? 'ro_RO' : 'en_GB'}">`,
      '<meta property="profile:first_name" content="Horia">',
      '<meta property="profile:last_name" content="Nedelcu">',
      '<meta name="twitter:card" content="summary_large_image">',
      `<meta name="twitter:title" content="${escAttr(l.title)}">`,
      `<meta name="twitter:description" content="${escAttr(l.description)}">`,
      `<meta name="twitter:image" content="${OG}">`,
      `<script type="application/ld+json">\n${jsonLd(lang, l, gallery)}\n</script>`,
    ].map((x) => `  ${x}`).join('\n');
  }

  // Traduce textele statice marcate cu data-i18n* (aceleași chei pe care le folosește app.js)
  function translate(html, lang) {
    const D = T[lang];
    const str = (k) => (typeof D[k] === 'string' ? D[k] : null);
    return html
      .replace(/(<(\w+)\b[^>]*?\sdata-i18n="([^"]+)"[^>]*>)([^<]*)(<\/\2>)/g, (m, open, tag, k, txt, close) => (str(k) == null ? m : open + escText(str(k)) + close))
      .replace(/(<(\w+)\b[^>]*?\sdata-i18n-html="([^"]+)"[^>]*>)([\s\S]*?)(<\/\2>)/g, (m, open, tag, k, txt, close) => (str(k) == null ? m : open + str(k) + close))
      .replace(/<[a-z]+\b[^>]*\sdata-i18n-alt="([^"]+)"[^>]*>/g, (m, k) => (str(k) == null ? m : m.replace(/\salt="[^"]*"/, ` alt="${escAttr(str(k))}"`)))
      .replace(/<[a-z]+\b[^>]*\sdata-i18n-label="([^"]+)"[^>]*>/g, (m, k) => (str(k) == null ? m : m.replace(/\saria-label="[^"]*"/, ` aria-label="${escAttr(str(k))}"`)));
  }

  // Pozele din galerie, cu titlul și descrierea din pagină (pentru ImageGallery și sitemap)
  function galleryOf(html) {
    return [...html.matchAll(/<figure class="g[^"]*"[^>]*>\s*<img src="([^"]+)" alt="([^"]*)"[^>]*width="(\d+)" height="(\d+)">\s*<figcaption><b[^>]*>([^<]*)<\/b><span[^>]*>([^<]*)<\/span>/g)]
      .map((m) => ({ src: m[1], alt: m[2], w: +m[3], h: +m[4], title: m[5], caption: m[6] }));
  }

  function fill(html, lang) {
    const l = L(lang);
    const gallery = galleryOf(html);
    html = replaceBlock(html, 'seo:head', head(lang, l, gallery));
    html = replaceBlock(html, 'seo:faq', l.faq
      .map((f) => `          <details class="faq__item"><summary>${escText(f.q)}</summary><p>${escText(f.a)}</p></details>`).join('\n'));
    // cifrele zilei, direct în HTML
    const now = new Date(`${updated}T12:00:00Z`), b = new Date(`${BIRTH}T12:00:00Z`);
    const age = now.getUTCFullYear() - b.getUTCFullYear() - (now < new Date(Date.UTC(now.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate())) ? 1 : 0);
    if (rpt) {
      html = setText(html, 'data-k="rptRank"', `#${rpt.rank}`);
      html = setText(html, 'data-k="winRate"', `${rpt.winRate}%`);
      html = setText(html, 'data-k="titles"', l.nf(rpt.titles?.gold));
      html = setText(html, 'id="badge-rank"', `#${rpt.rank}`);
      html = setText(html, 'id="rpt-rank"', `#${rpt.rank}`);
      html = setText(html, 'id="rpt-division"', l.div);
    }
    if (fip) {
      html = setText(html, 'data-k="fipRank"', `#${l.nf(fip.rank)}`);
      html = setText(html, 'id="fip-rank"', `#${l.nf(fip.rank)}`);
      html = setText(html, 'id="fact-partner"', fip.partner?.name);
    }
    html = setText(html, 'id="fact-age"', String(age));
    // codurile de reducere din config.js, direct pe cardurile partenerilor
    for (const [k, c] of Object.entries(cfg.discounts || {})) if (String(c || '').trim()) html = setText(html, `id="dc-${k}"`, String(c).trim());
    html = setText(html, 'id="updated"', `${T[lang].updated} ${l.dayLong(updated)}`);
    return { html, l, gallery };
  }

  // și pagina în română își ia textele din i18n.js: o schimbare de text se face într-un singur loc
  const ro = fill(translate(src, 'ro'), 'ro');
  let enHtml = translate(src, 'en').replace('<html lang="ro">', '<html lang="en">')
    .replace(/(id="lang"[^>]*>)EN(<)/, '$1RO$2');
  const en = fill(enHtml, 'en');
  await writeFile(P('index.html'), ro.html);
  await writeFile(P('en.html'), en.html);

  // ---------- sitemap.xml ----------
  const images = [...new Set([...ro.html.matchAll(/<img src="(\/img\/(?!partners\/)[^"]+)"/g)].map((m) => `${SITE}${m[1]}`).concat(OG))];
  const alt = ['ro', 'en'].map((x) => `    <xhtml:link rel="alternate" hreflang="${x}" href="${URLS[x]}"/>`).join('\n')
    + `\n    <xhtml:link rel="alternate" hreflang="x-default" href="${URLS.ro}"/>`;
  const urlEntry = (u, withImages) => `  <url>\n    <loc>${u}</loc>\n    <lastmod>${updated}</lastmod>\n${alt}${withImages ? '\n' + images.map((i) => `    <image:image><image:loc>${i}</image:loc></image:image>`).join('\n') : ''}\n  </url>`;
  await writeFile(P('sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${urlEntry(URLS.ro, true)}
${urlEntry(URLS.en, false)}
</urlset>
`);

  // ---------- robots.txt ----------
  await writeFile(P('robots.txt'), `# Toți roboții (motoare de căutare și asistenți AI) au acces la tot site-ul public.
# Excepții: dashboard-ul privat de admin și API-ul.
User-agent: *
Allow: /
Disallow: /admin/
Disallow: /api/

Sitemap: ${SITE}/sitemap.xml
`);

  // ---------- llms.txt ----------
  const le = en.l;
  const facts = [
    rpt && `National ranking: No. ${rpt.rank} in Romania Padel Tour ${le.div} (${le.nf(rpt.points)} points); ${rpt.wins} wins, ${rpt.losses} losses (${rpt.winRate}% of matches won); ${rpt.titles?.gold} national tour titles. Source: ${PROFILES.rpt}`,
    fip && `World ranking: ${le.nth(fip.rank)} in the FIP ranking of ${le.dayLong(fip.rankDate)} (${fip.points} points); best career ranking ${le.nth(fip.bestRankEver || fip.rank)}${fip.partner?.name ? `; current FIP partner ${fip.partner.name}` : ''}. Source: ${PROFILES.fip}`,
    'Plays on the left side of the court.',
    'Club: Magic Smash Club, Bucharest, where he trains and gives padel lessons.',
    'Racket: AR-X Apex PRO by H. Nedelcu, co-developed with AR-X (https://ar-x.ro/products/ar-x-apex-by-h-nedelcu).',
    'Partners: Magic Smash Club (club), MyPadel (competition gear), AR-X (rackets), Afterglass (padel lifestyle clothing).',
    `Partnerships for the 2027 season: contact form at ${URLS.en}#contact${cfg.email ? `, email ${cfg.email}` : ''}, Instagram @${cfg.instagram || 'horia.padel'}.`,
  ].filter(Boolean);
  await writeFile(P('llms.txt'), `# Horia Nedelcu

> ${le.faq[0].a}

This is Horia Nedelcu's official website, in Romanian (${URLS.ro}) and English (${URLS.en}). Rankings and results are updated automatically every day from the official FIP and Romania Padel Tour rankings. Last update: ${le.dayLong(updated)}.

## Key facts (as of ${le.dayLong(updated)})

${facts.map((f) => `- ${f}`).join('\n')}

## Questions and answers

${le.faq.map((f) => `### ${f.q}\n\n${f.a}`).join('\n\n')}

## Official sources

- [FIP player profile](${PROFILES.fip}): world ranking and international results
- [Romania Padel Tour profile](${PROFILES.rpt}): national ranking and results
- [Interview with AR-X Padel](${ARTICLE.url}) (Romanian, ${le.dayLong(ARTICLE.date)}): his story, in his own words
- [Instagram @${cfg.instagram || 'horia.padel'}](https://www.instagram.com/${cfg.instagram || 'horia.padel'}/)

## Pages

- [Home (Romanian)](${URLS.ro})
- [Home (English)](${URLS.en})
`);

  return { site: SITE, updated, faq: ro.l.faq.length, images: images.length, gallery: ro.gallery.length };
}

// rulat direct: node scripts/build-seo.mjs
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const r = await buildSeo();
  console.log(`SEO OK · ${r.site} · ${r.faq} întrebări · ${r.gallery} poze în galerie · ${r.images} imagini în sitemap · date din ${r.updated}`);
}
