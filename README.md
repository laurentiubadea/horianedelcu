# horianedelcu: site de prezentare

Un site static (HTML, CSS și JS, fără framework) găzduit pe Vercel. Statisticile se actualizează singure, de mai multe ori pe zi.

## Cum funcționează

1. GitHub Actions ([.github/workflows/update-stats.yml](.github/workflows/update-stats.yml)) rulează la 3 ore (GitHub pornește rulările programate cu întârziere, uneori de câteva ore). Dacă sursele nu spun nimic nou față de rularea anterioară din aceeași zi, nu face commit. De pe GitHub, padelfip.com nu se deschide din decembrie 2026, așa că partea de FIP o aduce [robotul de pe PC](#robotul-de-pe-pc).
2. Scriptul [scripts/update-stats.mjs](scripts/update-stats.mjs) deschide cu Playwright paginile publice:
   - FIP: https://www.padelfip.com/player/horia-vladimir-nedelcu/ (rang, puncte, cel mai bun loc, turneele punctate, istoricul săptămânal al clasamentului);
   - Romania Padel Tour: https://www.padeltour.ro/horia (loc, puncte, victorii și înfrângeri, win rate, seturi, titluri, forma recentă, istoricul turneelor);
   - podiumul Masculin 1: https://www.padeltour.ro/clasamente?d=Masculin%201 (primii 3, cu cluburile și punctele lor).
3. Tot atunci descarcă în `public/img/reels/` coperta fiecărui reel nou trecut în `config.js`.
4. Rezultatul ajunge în `public/data/stats.json`.
   Tot atunci se completează arhiva din `public/data/`: `istoric.csv`, `meciuri.csv`, `turnee.csv` (vezi „Istoricul pe termen lung” mai jos).
5. Apoi [scripts/build-seo.mjs](scripts/build-seo.mjs) pregătește site-ul pentru Google și asistenții AI (vezi mai jos). Dacă s-a schimbat ceva, GitHub face commit, iar Vercel publică automat noua versiune.
6. Dacă o sursă pică sau își schimbă structura, scriptul păstrează valorile vechi pentru ea și site-ul nu se strică. Workflow-ul apare cu roșu în GitHub doar dacă pică ambele surse.

## Istoricul pe termen lung

Robotul zilnic completează trei fișiere CSV în `public/data/` ([scripts/istoric.mjs](scripts/istoric.mjs)). Nu se șterge nimic din ele, deci rămân și după ce sursele schimbă sau pierd datele vechi. Se deschid în Excel sau Google Sheets, sau direct pe site (de exemplu https://horianedelcu.com/data/meciuri.csv). Cresc cu câteva zeci de KB pe an.

| Fișier | Ce ține |
|---|---|
| `istoric.csv` | un rând pe zi: locul și punctele FIP (plus Race și victorii–înfrângeri în carieră), locul și punctele pe Romania Padel Tour la masculin și la mixt, victorii, înfrângeri, titluri, nivelul padeltour.ro, seria de victorii și seria de titluri în curs. Dacă o sursă pică într-o zi, coloanele ei rămân goale. |
| `meciuri.csv` | fiecare meci de pe Romania Padel Tour: data și ora, turneul, divizia, faza, partenerul, adversarii, scorul, V/Î, W.O. Vine din baza publică padeltour.ro; cheia ei publică robotul o preia din pagina lor, deci nu e nevoie de niciun secret în GitHub. |
| `turnee.csv` | fiecare turneu, Padel Tour și FIP: divizia, partenerul, rezultatul și punctele. Lista FIP de pe padelfip.com acoperă doar ultimele 12 luni, de aceea o arhivăm. |

`npm run istoric` face rezumatul: cât timp a stat pe fiecare loc în România și în ce zonă a clasamentului FIP, cea mai lungă serie de victorii și de meciuri fără set pierdut, seturi și tiebreak-uri, titluri la rând pe fiecare divizie, finale și podiumuri, rezultatele cu fiecare partener și cu adversarii întâlniți cel mai des, plus rezumatul FIP. Istoricul clasamentului FIP pornește din martie 2025, meciurile Padel Tour din ianuarie 2026 (de când există platforma), clasamentul din România din 8 decembrie 2026. La turneele vechi, unde padeltour.ro nu are ora meciurilor, ordinea meciurilor din aceeași zi e aproximativă, deci și începutul sau sfârșitul unei serii poate fi decalat cu un meci.

## Ce editezi de mână

| Ce | Unde |
|---|---|
| Adresa de email, cheia formularului, cifrele Instagram, reel-urile afișate | `public/config.js` |
| Codurile de reducere de la parteneri (HORIA10, HORIA20) | `discounts` din `public/config.js`, apoi `npm run seo`. Apar pe cardurile partenerilor, cu buton „Copiază”, și în întrebările frecvente |
| Textele (RO și EN), inclusiv descrierile pozelor din galerie | `public/i18n.js`, apoi `npm run seo`: rescrie din el și textele din `index.html` (pentru vizitatorii fără JavaScript), `en.html`, `antrenamente.html` și `en/training.html` |
| Întrebările frecvente | `public/faq.js`: `HN_FAQ` pentru pagina principală, `HN_LESSONS_FAQ` pentru pagina despre lecții (răspunsurile își iau cifrele din `stats.json`) |
| Pagina despre lecții | structura în `public/antrenamente.html` (în afara zonelor `seo:`), textele în `i18n.js` (cheile `lp.*`), apoi `npm run seo`. Formularul nu se editează aici: se copiază din `index.html` |
| Adresa finală a site-ului (domeniul) | `siteUrl` din `public/config.js`, apoi `npm run seo` |
| Poze | `public/img/` (WebP, sub 1600 px). În galerie, fiecare poză are titlu, descriere și text alternativ, în ambele limbi. |
| Logo-uri parteneri | `public/img/partners/` și secțiunea `#parteneri` din `index.html` |

## SEO și AEO (Google și asistenții AI)

`npm run seo` (rulat și zilnic, după statistici) generează din date:

- în `index.html`: titlul, descrierea, canonical, hreflang, Open Graph și datele structurate (Person, ProfilePage, FAQPage, ImageGallery). Tot aici scrie cifrele zilei direct în HTML, pentru că roboții AI nu rulează JavaScript;
- `en.html`: pagina în engleză, gata tradusă, servită la `/en`. Butonul RO/EN schimbă și adresa (`/` ↔ `/en`);
- pagina despre lecții, făcută pentru căutări ca „lecții padel București”: `antrenamente.html` (`/antrenamente`) și `en/training.html` (`/en/training`). Are titlul și descrierea ei, hreflang între cele două limbi, datele structurate WebPage, BreadcrumbList, Service (lecțiile, oferite la Magic Smash Club) și FAQPage, plus formularul de cerere copiat din `index.html`. Profilul lui Horia de pe pagina principală trimite spre ea (`makesOffer`);
- secțiunea „Întrebări frecvente”, cu aceleași răspunsuri în pagină, în datele structurate și în `llms.txt`;
- `sitemap.xml` (cu imaginile), `robots.txt` (acces pentru toți roboții) și `llms.txt` (rezumatul pentru modelele AI).

Nu edita de mână zona dintre `<!-- seo:head -->` și `<!-- /seo:head -->` și nici fișierele generate: se rescriu la fiecare rulare.

**Indexare:**
- Google: `sitemap.xml` e trimis în Search Console (proprietatea de tip Domeniu `horianedelcu.com`). Pentru o pagină nouă sau schimbată mult: Inspectarea adresei URL → Solicită indexarea.
- Bing, Yandex, Seznam, Naver: prin IndexNow. `scripts/indexnow.mjs` trimite adresele din sitemap, cu cheia din `public/<cheie>.txt`. Rulează zilnic după un commit cu date noi, sau manual cu `node scripts/indexnow.mjs`, după ce pagina e live. Bing alimentează și ChatGPT și Copilot.
- Bing Webmaster Tools (opțional, pentru rapoarte): import direct din Google Search Console.
- Brave (îl folosește Claude): search.brave.com/submit-url.

## Meniul și scripturile paginilor

- `public/site.js` e comun ambelor pagini: antetul, meniul de pe telefon, secțiunea curentă marcată în meniu, formularul de antrenament și statisticile de trafic. `public/app.js` rulează doar pe pagina principală (cifre, grafic, galerie, schimbarea limbii pe loc, formularul de contact).
- Pe ecrane sub 880 px, linkurile din antet se strâng în butonul ☰. Meniul se deschide pe tot ecranul și se construiește din linkurile antetului, deci un link nou adăugat în antet apare automat și acolo. Sub 560 px, butonul de limbă trece în meniu.
- În antet e marcată secțiunea în care se află vizitatorul (pe calculator cu o linie sub link, în meniul de pe telefon cu neon).

## Securitate

- **Antete HTTP** (în `vercel.json`, pentru toate paginile): o politică de conținut (CSP) care lasă să ruleze doar scripturile site-ului. Fonturile vin doar de la Google Fonts, embed-urile doar de la Instagram, iar formularul poate trimite doar la Web3Forms. Site-ul nu poate fi pus în ramă pe alt site (anti-clickjacking), conexiunea e forțată pe HTTPS (HSTS), iar camera, microfonul și locația sunt blocate. Dacă adaugi un serviciu extern nou (de exemplu un script de analytics), trebuie trecut și în CSP, altfel browserul îl blochează.
- **Formularul de contact**:
  - Ce scrie vizitatorul e tratat ca text simplu și nu ajunge niciodată în pagină ca HTML.
  - Înainte de trimitere se scot etichetele HTML și caracterele invizibile sau de control. Numele și compania nu pot conține rânduri noi, deci nu pot adăuga antete false în emailul primit.
  - Câmpurile au lungime maximă, iar emailul e verificat strict.
  - La Web3Forms pleacă doar câmpurile cunoscute.
  - Împotriva roboților: o căsuță ascunsă, un timp minim de completare de 3 secunde și 30 de secunde de pauză între două mesaje.
- **Formularul de antrenament și admin-ul**: serverul acceptă cereri doar de pe paginile site-ului și doar cu opțiunile din listă. Admin-ul folosește un cookie de sesiune semnat (HttpOnly, Secure, SameSite=Strict), parole stocate doar ca hash scrypt, maximum 8 încercări de login la 15 minute, iar orice modificare cere un antet propriu (protecție CSRF). `/admin` și `/api` nu se indexează.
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

## Antrenamente, admin și statistici

Secțiunea „Antrenează-te cu Horia” (`#antrenamente`) are un formular cu nivel, format, disponibilitate și obiective. Fluxul unei cereri:

1. `api/training.js` verifică datele (aceleași reguli ca în pagină, plus o listă fixă de opțiuni) și capcanele pentru roboți. Limite anti-abuz: 12 cereri sau rezervări salvate pe oră de pe aceeași conexiune și 150 pe zi în total. Se numără doar cele salvate, nu încercările: o oră ocupată sau un câmp greșit nu consumă din limită. Peste limită, vizitatorul vede câte minute mai are de așteptat. Același telefon retrimis în 10 minute nu mai generează notificări, cât timp prima cerere există; dacă a fost ștearsă din admin, cea nouă intră normal. Timpul de completare (capcana pentru roboți) se măsoară de la încărcarea paginii, ca să nu prindă completarea automată de pe iPhone.
2. Cererea se salvează întâi în Upstash Redis (`req:<id>`, cu ștergere automată după 12 luni), ca să nu se piardă chiar dacă o notificare eșuează.
3. Pleacă notificările, în paralel (`api/_lib/notify.js`). Rezultatul fiecăreia se vede pe cerere, în admin:
   - email complet la contact@ prin SMTP-ul Zoho, cu „Răspunde” direct la cel care a scris, plus o confirmare automată pentru el (doar cu opțiunile bifate);
   - notificare push pe telefoanele unde e instalat dashboard-ul;
   - mesaj WhatsApp prin CallMeBot (serviciu gratuit, neoficial), doar cu „cerere nouă” și linkul spre admin, fără datele omului.

   Un canal fără variabilele lui în Vercel e sărit, fără să le blocheze pe celelalte.

**Dashboard-ul** e la `/admin` (aplicație instalabilă pe iPhone: Safari → Partajează → Adaugă pe ecranul principal):

- **Cereri**: filtre, butoane WhatsApp / Sună / Email, status (Nouă, Contactat, Programat, Închis), lecția programată (zi, oră și durată, după ora României; o cerere Nouă sau Contactat trece singură la Programat), notă internă, ștergere la cerere.
- **Program**: orele care se pot rezerva de pe site (vezi mai jos), cine e înscris la fiecare, programul săptămânal și legătura cu Calendarul iPhone „LectiiApp”.
- **Trafic**: vizitatori, pagini, cereri și mesaje pe 7/30/90 de zile, plus sursele, țările, dispozitivele, paginile și limba.
- **Google**: din Search Console, pe 7/28/90 de zile: clicuri, afișări, rata de click, poziția medie, afișările pe zi, căutările cu care oamenii găsesc site-ul și paginile lor. Până la conectare, tab-ul arată „Neconectat”.
- **Setări**: notificări push pe dispozitivul curent, abonarea la calendar, starea fiecărui canal, ieșire din cont.

**Programul** (tab-ul „Program” din admin, `api/_lib/slots.js`): orele în care clienții pot rezerva direct de pe site. Vin din trei surse și se calculează la fiecare cerere (în Redis stau doar regulile):

- **ore săptămânale** (ex. marți 18:00, grup intermediari, 90 min, 4 locuri), cu dată de început și de sfârșit opționale, în hash-ul `tpl`;
- **ore o singură dată**, în `slot1`;
- **Calendarul iPhone „LectiiApp”**: un calendar iCloud partajat ca „Calendar public”, al cărui link se lipește o dată în Program. Orice eveniment pus acolo devine oră liberă pe site în câteva minute (linkul e citit cel mult o dată la 5 minute; `api/_lib/ics.js` înțelege repetările, excepțiile și ora de vară). Tipul se deduce din titlu: „Clasă intermediari 4 pers”, „Individual orice nivel”, „În doi începători”; „Locație” devine nota pentru clienți. Sunt acceptate doar linkuri iCloud, Google Calendar și Outlook.

Pe site (`GET /api/training`, 20 s în CDN-ul Vercel), clienții văd orele din următoarele 4 săptămâni, cu locurile libere, și pot rezerva până cu o oră înainte. Formatul și ziua vin din slot; fără ore în program, formularul rămâne o cerere obișnuită. Un loc se ia atomic (script Lua în Redis: setul `book:<slot>` plus `bookp:<slot>` pentru telefoane), deci două persoane nu pot prinde ultimul loc în același timp, iar același telefon nu se poate înscrie de două ori la aceeași oră. Rezervarea apare în Cereri (cu tag „Rezervare”), clientul primește confirmare pe email cu fișier de calendar, iar în abonamentul de calendar o oră apare o singură dată, cu toți cei înscriși.

Din Program: adaugi un client care a sunat (ocupă un loc, cu confirmare pe email opțională), scoți pe cineva, anulezi o singură oră (rezervările ei se anulează, cu email către clienți dacă vrei) sau o reactivezi. Ziua și ora unei ore săptămânale (sau ștergerea ei) nu se pot schimba cât timp are rezervări în viitor; titlul, nota și locurile, da.

**Calendarul** (`api/cal.js`): lecțiile programate sunt servite ca abonament iCalendar, la `/api/cal?t=<cheie>`. Pe iPhone, butonul „Abonează-te în Calendar” din Setări deschide linkul `webcal://`, iar Calendarul îl reîmprospătează singur. Fiecare lecție are alertă cu o oră înainte și link înapoi la cerere. Cheia e derivată din `SESSION_SECRET` (HMAC), iar fără ea răspunsul e 404. Dacă linkul ajunge la cine nu trebuie, schimbi `SESSION_SECRET`: se schimbă și cheia, dar toată lumea iese din cont și abonamentul se reface din Setări.

Conturile sunt în variabila `ADMIN_USERS`. Un cont nou sau o parolă nouă: `node scripts/admin-user.mjs <utilizator> [parolă]`, apoi actualizezi `ADMIN_USERS` în Vercel și faci redeploy. Sesiunea ține 180 de zile. Aplicația de pe ecranul principal are login separat de Safari.

**Statisticile** sunt proprii (`api/hit.js`), fără cookie-uri și fără banner de consimțământ. Nu se salvează IP-uri. Un vizitator unic se numără printr-o amprentă zilnică (sare secretă + zi + IP + browser, trecută prin SHA-256), care se schimbă în fiecare zi. Nu se numără roboții, browserele automate și vizitele voastre (cu sesiune de admin sau de pe un dispozitiv pe care ați deschis dashboard-ul). Pentru linkuri din bio sau din campanii, adaugă `?utm_source=instagram` (sau `ig`, `fb`, `wa`, `qr`…) ca sursa să apară corect.

Variabilele din Vercel (Settings → Environment Variables):

| Variabilă | Ce face |
|---|---|
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | Upstash Redis, puse automat de integrarea din Marketplace |
| `ADMIN_USERS`, `SESSION_SECRET` | conturile de admin și cheia care semnează sesiunea |
| `ANALYTICS_SALT` | sarea secretă pentru numărarea vizitatorilor |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | cheile pentru notificările push |
| `SMTP_USER`, `SMTP_PASS` (opțional `SMTP_HOST`, `SMTP_PORT`, `NOTIFY_EMAIL`) | trimiterea emailurilor din contact@ (parolă de aplicație din Zoho) |
| `CALLMEBOT_PHONE`, `CALLMEBOT_APIKEY` | WhatsApp; pentru mai mulți destinatari, valori separate prin virgulă, în aceeași ordine |
| `GSC_CREDENTIALS` (opțional `GSC_SITE`, implicit `sc-domain:horianedelcu.com`) | cheia JSON a contului de serviciu Google care citește Search Console (ca text sau base64) |
| `PADELTOUR_KEY` | cheia publică („publishable”) a bazei de date padeltour.ro, pentru blocul „Următorul turneu” (vezi mai jos) |

Activarea CallMeBot se face o singură dată, de pe telefonul care primește mesajele: adaugi numărul CallMeBot în agendă și îi trimiți pe WhatsApp mesajul de activare din instrucțiunile de pe callmebot.com. Răspunsul conține cheia (apikey).

### Google Search Console

Tab-ul Google citește datele printr-un cont de serviciu Google cu acces doar de citire (`api/_lib/gsc.js`, fără biblioteci externe). Răspunsul stă 3 ore în Redis. Pași, o singură dată:

1. În Search Console adaugi proprietatea de tip **Domeniu** `horianedelcu.com`. Înregistrarea TXT de verificare se pune în DNS-ul din Vercel (`vercel dns add horianedelcu.com @ TXT "google-site-verification=…"`), apoi apeși Verifică. Tot acolo trimiți `https://horianedelcu.com/sitemap.xml`.
2. În Google Cloud, într-un proiect cu **Google Search Console API** activat: IAM → Service Accounts → cont nou, **fără niciun rol**, apoi Keys → Add key → JSON.
3. În Search Console → Setări → Utilizatori și permisiuni adaugi emailul contului de serviciu (`…@….iam.gserviceaccount.com`) cu permisiunea **Restricționat**.
4. Pui conținutul JSON-ului în Vercel ca `GSC_CREDENTIALS` (Production și Preview, marcat Sensitive) și faci redeploy.

Dacă tab-ul arată o eroare, mesajul spune care pas lipsește (acces, cheie sau proprietate).

**Cum e conectat acum (8 decembrie 2026):** contul de serviciu `horianedelcu-gsc@scanverto.iam.gserviceaccount.com`, din proiectul Google Cloud scanverto. Nu are niciun rol în Google Cloud. Pasul 3 nu a mers, din cauza unui bug Google: conturile de serviciu noi primesc „e-mailul nu a fost găsit”. De aceea contul s-a verificat singur ca **proprietar** al domeniului, prin Site Verification API, cu metoda DNS_TXT, apoi a adăugat proprietatea `sc-domain:horianedelcu.com`.

În DNS stau acum două înregistrări TXT `google-site-verification=…`: una pentru contul lui Laurențiu, una pentru contul de serviciu. **Nu le șterge:** Google reverifică periodic, iar fără ele se pierde accesul. Contul de serviciu se poate scoate oricând din Search Console → Setări → Utilizatori și permisiuni.

## Următorul turneu (sub clasamente)

Sub fiecare clasament din #statistici apare următorul turneu al lui Horia. Cât se joacă, blocul devine **LIVE** și arată meciurile lui unul câte unul (adversari, scor, V/Î, ora și terenul meciurilor care urmează) și unde a ajuns: „Calificat în semifinale”, „Eliminat în grupă”, „A câștigat turneul”. După final, rezultatul mai rămâne 2 zile. Datele se reîncarcă singure la un minut cât e un turneu live, la 5 minute în rest și când vizitatorul se întoarce în pagină.

Tot de aici vin, la zi, forma (ultimele 10 meciuri), victoriile și înfrângerile și seturile din cardul Romania Padel Tour. Sunt calculate din meciuri ca pe padeltour.ro, fără W.O. Punctele, locul, titlurile și lista de turnee vin de la robot.

- **Romania Padel Tour** ([api/_lib/rpt.js](api/_lib/rpt.js)): datele vin din baza de date publică a padeltour.ro (Supabase), aceeași pe care o citește site-ul lor în browser, cu cheia lor „publishable”, ținută în `PADELTOUR_KEY`. Dacă o schimbă, noua cheie e în codul paginilor padeltour.ro (`sb_publishable_…`). Fără cheie, blocul nu apare.
- **FIP**: turneul îl găsește [scripts/fip-next.mjs](scripts/fip-next.mjs), rulat zilnic de [robotul de pe PC](#robotul-de-pe-pc). Îl pornește de 3 ori pe zi și [.github/workflows/fip-next.yml](.github/workflows/fip-next.yml), dar de acolo padelfip.com nu răspunde acum; când nu poate citi, nu strică nimic. Ia turneele CUPRA FIP Tour din următoarele 60 de zile și caută numele lui Horia în lista de înscriși (aproape de turneu și în tablouri). Rezultatul ajunge în `public/data/fip-next.json`. Tot de pe pagina turneului ia codul widgetului oficial de scor (matchscorerlive.com), din care [api/_lib/fiplive.js](api/_lib/fiplive.js) citește meciurile live. FIP publică listele de înscriși cu aproximativ două săptămâni înainte, iar tablourile cu câteva zile înainte.
- [api/turnee.js](api/turnee.js) adună totul. Răspunsul stă în CDN-ul Vercel un minut cât e un turneu live (sau începe azi ori mâine) și 5 minute în rest, deci sursele sunt întrebate cel mult o dată pe minut, oricâți vizitatori ar fi. Dacă o sursă nu răspunde, cererea se reia o dată, apoi se folosește ultimul răspuns bun (Redis, `tour:last`, 3 zile), cu ora lui. Pagina reîncearcă și ea după 4, 10, 20 și 40 de secunde.
- **Din admin** (tabul **Turnee**): linkul transmisiunii live (orice link https: YouTube, Facebook, site-ul clubului etc.), care apare ca buton „Urmărește live” cu domeniul alături, și, dacă robotul nu găsește turneul FIP, linkul paginii lui de pe padelfip.com (plus partenerul). Se salvează în Redis (`tour:cfg`).

Test local: `node scripts/fip-next.mjs` (cu `FIP_URL=<link turneu>`, `TODAY=AAAA-LL-ZZ` și `FIP_OUT=<fișier>` pentru simulări).

## Robotul de pe PC

De pe GitHub, padelfip.com nu se deschide (toate rulările din 9 decembrie 2026 încoace au eșuat la FIP), dar de pe un PC obișnuit da. De aceea [scripts/robot-pc.mjs](scripts/robot-pc.mjs) rulează zilnic pe PC-ul lui Laurențiu, prin Task Scheduler (sarcina **Horia - robot FIP**, la 12:00): citește locul FIP, Padel Tour și următorul turneu FIP, apoi publică doar dacă s-a schimbat ceva.

- Dacă PC-ul e oprit la 12:00, rulează după ce e pornit și utilizatorul e conectat. Merge și pe baterie, fără nicio fereastră.
- Lucrează în propria copie de cod, `%LOCALAPPDATA%\HoriaRobot\site`, pe care o aduce la zi la fiecare rulare. **Nu modifica nimic acolo**: se șterge.
- Jurnalul e în `%LOCALAPPDATA%\HoriaRobot\robot.log`.
- padelfip.com blochează câteva minute adresa care cere prea mult (eroarea 1015). Robotul face pauze și se oprește singur; nu porni mai multe rulări deodată.
- Rulare manuală: `Start-ScheduledTask 'Horia - robot FIP'`. Oprire definitivă: `Unregister-ScheduledTask 'Horia - robot FIP'`, apoi se șterge folderul.

Instalare pe alt PC (Windows, cu Git și Node, conectat o dată la GitHub), din PowerShell:

```powershell
$dir = "$env:LOCALAPPDATA\HoriaRobot"; New-Item -ItemType Directory -Force $dir | Out-Null
git clone --depth 1 https://github.com/laurentiubadea/horianedelcu.git "$dir\site"
New-Item -ItemType File "$dir\site\.git\robot-pc" | Out-Null
git -C "$dir\site" config robot.email "<adresa noreply de GitHub>"
$node = (Get-Command node).Source
$a = New-ScheduledTaskAction -Execute "$env:WINDIR\System32\conhost.exe" -Argument "--headless `"$node`" `"$dir\site\scripts\robot-pc.mjs`"" -WorkingDirectory "$dir\site"
$t = New-ScheduledTaskTrigger -Daily -At 12:00
$s = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RunOnlyIfNetworkAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 1)
Register-ScheduledTask -TaskName 'Horia - robot FIP' -Action $a -Trigger $t -Settings $s -Description 'Actualizeaza zilnic datele FIP pe horianedelcu.com'
```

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
npm run dev            # http://localhost:4321 (doar paginile statice)
vercel env pull .env.local && vercel dev   # cu formularul de antrenament, admin și statistici
```
