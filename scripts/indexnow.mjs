// Anunță prin IndexNow (Bing, Yandex, Seznam, Naver…) că paginile din sitemap.xml s-au schimbat,
// ca să le recitească repede. Google nu folosește IndexNow: el citește sitemap.xml din Search Console.
// Rulat zilnic de GitHub Actions după un commit cu date noi, sau manual: node scripts/indexnow.mjs
// Cheia nu e secretă: dovedește doar că anunțul vine de la proprietarul site-ului (fișierul public/<cheie>.txt).
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const KEY = '8b6879fcf092de0905abb5bfa0a59bd5';
const P = (f) => fileURLToPath(new URL(`../public/${f}`, import.meta.url));

const sitemap = await readFile(P('sitemap.xml'), 'utf8');
const urlList = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
const host = new URL(urlList[0]).host;
const r = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify({ host, key: KEY, keyLocation: `https://${host}/${KEY}.txt`, urlList }),
  signal: AbortSignal.timeout(15000),
});
// 200 și 202 înseamnă primit; 403 = cheia nu se găsește pe site; 422 = adrese din alt domeniu; 429 = prea des
console.log(`IndexNow ${r.status} · ${urlList.length} adrese: ${urlList.join(' ')}`);
if (r.status !== 200 && r.status !== 202) process.exitCode = 1;
