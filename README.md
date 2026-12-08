# horianedelcu: site de prezentare

Un site static (HTML, CSS și JS, fără framework) găzduit pe Vercel. Statisticile se actualizează singure în fiecare dimineață.

## Cum funcționează

1. GitHub Actions ([.github/workflows/update-stats.yml](.github/workflows/update-stats.yml)) rulează zilnic la 05:00 UTC.
2. Scriptul [scripts/update-stats.mjs](scripts/update-stats.mjs) deschide cu Playwright paginile publice:
   - FIP: https://www.padelfip.com/player/horia-vladimir-nedelcu/ (rang, puncte, cel mai bun loc, turneele punctate, istoricul săptămânal al clasamentului);
   - Romania Padel Tour: https://www.padeltour.ro/horia (loc, puncte, victorii și înfrângeri, win rate, seturi, titluri, forma recentă, istoricul turneelor);
   - podiumul Masculin 1: https://www.padeltour.ro/clasamente?d=Masculin%201 (primii 3, cu cluburile și punctele lor).
3. Tot atunci descarcă în `public/img/reels/` coperta fiecărui reel nou trecut în `config.js`.
4. Rezultatul ajunge în `public/data/stats.json`.
5. Apoi [scripts/build-seo.mjs](scripts/build-seo.mjs) pregătește site-ul pentru Google și asistenții AI (vezi mai jos). Dacă s-a schimbat ceva, GitHub face commit, iar Vercel publică automat noua versiune.
6. Dacă o sursă pică sau își schimbă structura, scriptul păstrează valorile vechi pentru ea și site-ul nu se strică. Workflow-ul apare cu roșu în GitHub doar dacă pică ambele surse.

## Ce editezi de mână

| Ce | Unde |
|---|---|
| Adresa de email, cheia formularului, cifrele Instagram, reel-urile afișate | `public/config.js` |
| Codurile de reducere de la parteneri (HORIA10, HORIA20) | `discounts` din `public/config.js`, apoi `npm run seo`. Apar pe cardurile partenerilor, cu buton „Copiază”, și în întrebările frecvente |
| Textele (RO și EN), inclusiv descrierile pozelor din galerie | `public/i18n.js`, apoi `npm run seo`: rescrie din el și textele din `index.html` (pentru vizitatorii fără JavaScript) și `en.html` |
| Întrebările frecvente | `public/faq.js` (răspunsurile își iau cifrele din `stats.json`) |
| Adresa finală a site-ului (domeniul) | `siteUrl` din `public/config.js`, apoi `npm run seo` |
| Poze | `public/img/` (WebP, sub 1600 px). În galerie, fiecare poză are titlu, descriere și text alternativ, în ambele limbi. |
| Logo-uri parteneri | `public/img/partners/` și secțiunea `#parteneri` din `index.html` |

## SEO și AEO (Google și asistenții AI)

`npm run seo` (rulat și zilnic, după statistici) generează din date:

- în `index.html`: titlul, descrierea, canonical, hreflang, Open Graph și datele structurate (Person, ProfilePage, FAQPage, ImageGallery). Tot aici scrie cifrele zilei direct în HTML, pentru că roboții AI nu rulează JavaScript;
- `en.html`: pagina în engleză, gata tradusă, servită la `/en`. Butonul RO/EN schimbă și adresa (`/` ↔ `/en`);
- secțiunea „Întrebări frecvente”, cu aceleași răspunsuri în pagină, în datele structurate și în `llms.txt`;
- `sitemap.xml` (cu imaginile), `robots.txt` (acces pentru toți roboții) și `llms.txt` (rezumatul pentru modelele AI).

Nu edita de mână zona dintre `<!-- seo:head -->` și `<!-- /seo:head -->` și nici fișierele generate: se rescriu la fiecare rulare.

După ce site-ul e pe domeniul final, trimite `sitemap.xml` în Google Search Console și în Bing Webmaster Tools (Bing alimentează ChatGPT și Copilot) și adresa site-ului în Brave (search.brave.com/submit-url, pe care îl folosește Claude).

## Securitate

- **Antete HTTP** (în `vercel.json`, pentru toate paginile): o politică de conținut (CSP) care lasă să ruleze doar scripturile site-ului. Fonturile vin doar de la Google Fonts, embed-urile doar de la Instagram, iar formularul poate trimite doar la Web3Forms. Site-ul nu poate fi pus în ramă pe alt site (anti-clickjacking), conexiunea e forțată pe HTTPS (HSTS), iar camera, microfonul și locația sunt blocate. Dacă adaugi un serviciu extern nou (de exemplu un script de analytics), trebuie trecut și în CSP, altfel browserul îl blochează.
- **Formularul de contact**:
  - Ce scrie vizitatorul e tratat ca text simplu și nu ajunge niciodată în pagină ca HTML.
  - Înainte de trimitere se scot etichetele HTML și caracterele invizibile sau de control. Numele și compania nu pot conține rânduri noi, deci nu pot adăuga antete false în emailul primit.
  - Câmpurile au lungime maximă, iar emailul e verificat strict.
  - La Web3Forms pleacă doar câmpurile cunoscute.
  - Împotriva roboților: o căsuță ascunsă, un timp minim de completare de 3 secunde și 30 de secunde de pauză între două mesaje.
- **Datele zilnice**: înainte să ajungă în pagină, `stats.json` trece printr-un filtru. Cifrele trebuie să fie numere, datele calendaristice să aibă forma 2026-12-08, iar linkurile să înceapă cu https://. Textele se afișează escapate, iar în datele structurate nu poate apărea un `<` brut.

## Email

- Căsuța: contact@horianedelcu.com, pe Zoho Mail (planul Mail Lite, centrul de date din UE). Se citește din aplicația Zoho Mail sau prin IMAP (`imappro.zoho.eu`, port 993) și SMTP (`smtppro.zoho.eu`, port 465). Adresa e trecută în `config.js` la `email`.
- DNS-ul de email stă în Vercel, lângă domeniu:
  - MX: `mx.zoho.eu` (10), `mx2.zoho.eu` (20), `mx3.zoho.eu` (50);
  - SPF: `v=spf1 include:zohomail.eu ~all`;
  - DKIM: TXT pe `zmail._domainkey`;
  - DMARC: `_dmarc`, deocamdată `p=none`;
  - verificarea Zoho: TXT `zoho-verification=…`.
  
  Dacă le ștergi, mailul nu mai intră sau ajunge în spam.
- Formularul: Web3Forms (gratuit, 250 de mesaje pe lună). Cheia a fost creată pe contact@horianedelcu.com, deci acolo ajung mesajele. Stă în `config.js` la `web3formsKey` și e făcută să fie publică.
- Fără cheie, butonul „Trimite” deschide aplicația de email a vizitatorului, cu mesajul gata completat.

## Publicare și domeniu

- Codul stă pe GitHub, în `laurentiubadea/horianedelcu`, legat de proiectul Vercel `horianedelcu`. Orice push pe `main` publică site-ul, inclusiv commit-urile zilnice ale robotului de statistici.
- Domeniul horianedelcu.com e cumpărat în Vercel, iar DNS-ul tot acolo se administrează (Vercel → Domains).
- www.horianedelcu.com trimite permanent spre horianedelcu.com, prin regula din `vercel.json`.
- Adresele `*.vercel.app` (cea temporară și cele de preview) trimit `noindex`, ca Google să nu indexeze copii ale site-ului.

## Local

```bash
npm install
npx playwright install chromium
npm run update-stats   # trage datele acum (rulează și npm run seo)
npm run seo            # doar partea de SEO, din datele existente
npm run dev            # http://localhost:4321
```
