// Întrebări frecvente despre Horia, cu răspunsuri construite din datele zilnice (data/stats.json).
// Același text apare în pagină (secțiunea FAQ), în datele structurate FAQPage și în llms.txt,
// ca motoarele de căutare și asistenții AI să găsească aceleași cifre peste tot.
// Folosit de app.js (în browser) și de scripts/build-seo.mjs (la build, în Node).
(function (root) {
  const COUNTRY = {
    FRA: ['Franța', 'France'], ESP: ['Spania', 'Spain'], ROU: ['România', 'Romania'], ITA: ['Italia', 'Italy'],
    POR: ['Portugalia', 'Portugal'], BEL: ['Belgia', 'Belgium'], GBR: ['Marea Britanie', 'Great Britain'],
  };
  const ROUND = {
    W: ['câștigător', 'winner'], F: ['finală', 'final'], SF: ['semifinale', 'semi-finals'], QF: ['sferturi de finală', 'quarter-finals'],
    R16: ['optimi de finală', 'round of 16'], R32: ['șaisprezecimi de finală', 'round of 32'],
    Q1: ['calificări', 'qualifying'], Q2: ['calificări', 'qualifying'],
  };
  const ROUND_ORDER = ['W', 'F', 'SF', 'QF', 'R16', 'R32', 'Q2', 'Q1'];
  // „20 de turnee”: în română, „de” apare când ultimele două cifre sunt 00 sau 20–99
  const de = (x) => (x >= 20 && (x % 100 === 0 || x % 100 >= 20) ? 'de ' : '');
  const ord = (x) => `${x}${[11, 12, 13].includes(x % 100) ? 'th' : ['th', 'st', 'nd', 'rd'][x % 10] || 'th'}`;
  // „FIP SILVER DAMAC DUBAI II” -> „FIP Silver Damac Dubai II”
  const titleCase = (s) => String(s || '').split(/(\s+|-)/).map((w) =>
    /^(?:[A-Z]{1,3}|[IVX]+)$/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join('');
  const dv = (s, en) => (en ? String(s || '').replace(/^Masculin/, 'Men’s').replace(/^Mixt/, 'Mixed').replace(/^Feminin/, 'Women’s') : s);

  root.HN_FAQ = function (lang, d, opts) {
    const en = lang === 'en';
    const o = opts || {};
    const loc = en ? 'en-GB' : 'ro-RO';
    const n = (x) => new Intl.NumberFormat(loc).format(x);
    const nth = (x) => n(x) + ord(x).replace(/^\d+/, ''); // 1,098th
    const day = (iso, withYear = true) => new Intl.DateTimeFormat(loc, withYear
      ? { day: 'numeric', month: 'long', year: 'numeric' }
      : { day: 'numeric', month: 'long' }).format(new Date(String(iso).slice(0, 10) + 'T12:00:00Z'));
    const list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} ${en ? 'and' : 'și'} ${a[a.length - 1]}`);
    const rpt = d && d.rpt, fip = d && d.fip, upd = d && d.updatedAt;
    const year = upd ? +upd.slice(0, 4) : new Date().getFullYear();
    const out = [];
    const add = (q, a) => out.push({ q, a });

    // 1. Cine este
    {
      const bits = [];
      if (rpt && rpt.rank) bits.push(en
        ? `ranked No. ${rpt.rank} in the Romania Padel Tour ${dv(rpt.mainDivision, true)} ranking`
        : `numărul ${rpt.rank} în clasamentul Romania Padel Tour la ${rpt.mainDivision}`);
      if (fip && fip.rank) bits.push(en ? `${nth(fip.rank)} in the FIP world ranking` : `pe locul ${n(fip.rank)} în clasamentul mondial FIP`);
      add(en ? 'Who is Horia Nedelcu?' : 'Cine este Horia Nedelcu?', en
        ? `Horia Nedelcu (full name Horia Vladimir Nedelcu) is a professional padel player from Constanța, Romania, the 2026 national champion and a member of the Romanian national padel team.${bits.length ? ` He is ${list(bits)}.` : ''} He plays on the left side of the court, trains at Magic Smash Club in Bucharest and teaches there as a Padel MBA certified coach. On Instagram he is @${o.instagram || 'horia.padel'}.`
        : `Horia Nedelcu (Horia Vladimir Nedelcu) este jucător profesionist de padel, din Constanța, campion național în 2026 și membru al Echipei Naționale de padel a României.${bits.length ? ` Este ${list(bits)}.` : ''} Joacă pe partea stângă a terenului, se antrenează la Magic Smash Club din București și ține lecții acolo, ca antrenor certificat Padel MBA. Pe Instagram îl găsești ca @${o.instagram || 'horia.padel'}.`);
    }

    // 2. Clasamentul din România (+ „cel mai bun jucător”, doar cât timp e pe locul 1 în divizia de top)
    if (rpt && rpt.rank) {
      const top = d.podium && d.podium.top;
      const lead = top && top[0] && top[0].isHoria && top[1] ? top[0].points - top[1].points : null;
      if (rpt.rank === 1 && /^Masculin 1$/.test(rpt.mainDivision || '')) {
        add(en ? 'Who is the best padel player in Romania?' : 'Cine este cel mai bun jucător de padel din România?', en
          ? `By the official Romania Padel Tour ranking, Horia Nedelcu is No. 1 in ${dv(rpt.mainDivision, true)}, the top men’s division, with ${n(rpt.points)} points. He is the 2026 national champion and plays for Romania’s national padel team. Source: padeltour.ro, ${day(upd)}.`
          : `După clasamentul oficial Romania Padel Tour, Horia Nedelcu este numărul 1 la ${rpt.mainDivision}, cea mai înaltă divizie masculină, cu ${n(rpt.points)} ${de(rpt.points)}puncte. Este campion național în 2026 și joacă pentru Echipa Națională de padel a României. Sursa: padeltour.ro, ${day(upd)}.`);
      }
      add(en ? 'What is Horia Nedelcu’s ranking in Romania?' : 'Pe ce loc este Horia Nedelcu în clasamentul de padel din România?', en
        ? `He is No. ${rpt.rank} in the ${dv(rpt.mainDivision, true)} division of the Romania Padel Tour, the national padel circuit, with ${n(rpt.points)} points${lead ? `, ${n(lead)} points ahead of second place` : ''}. On the national tour he has ${rpt.wins} wins and ${rpt.losses} losses (${rpt.winRate}% of matches won) and ${rpt.titles && rpt.titles.gold} titles. Source: padeltour.ro, ${day(upd)}.`
        : `Pe locul ${rpt.rank} la ${rpt.mainDivision} în Romania Padel Tour, circuitul național de padel, cu ${n(rpt.points)} ${de(rpt.points)}puncte${lead ? `, la ${n(lead)} ${de(lead)}puncte distanță de locul 2` : ''}. Pe circuitul național are ${rpt.wins} ${de(rpt.wins)}victorii și ${rpt.losses} ${de(rpt.losses)}înfrângeri (${rpt.winRate}% meciuri câștigate) și ${rpt.titles && rpt.titles.gold} ${de(rpt.titles && rpt.titles.gold)}titluri. Sursa: padeltour.ro, ${day(upd)}.`);
    }

    // Echipa Națională
    add(en ? 'Does Horia Nedelcu play for Romania’s national padel team?' : 'Joacă Horia Nedelcu în Echipa Națională de padel a României?', en
      ? `Yes. Horia Nedelcu is a member of Romania’s national padel team${rpt && rpt.rank ? ` and No. ${rpt.rank} on the national tour (Romania Padel Tour, ${dv(rpt.mainDivision, true)})` : ''}. He is also the 2026 national champion.`
      : `Da. Horia Nedelcu face parte din Echipa Națională de padel a României${rpt && rpt.rank ? ` și este numărul ${rpt.rank} pe circuitul național (Romania Padel Tour, ${rpt.mainDivision})` : ''}. Este și campion național în 2026.`);

    // 3. Clasamentul mondial FIP
    if (fip && fip.rank) {
      const hist = fip.rankHistory || [];
      const cut = new Date(new Date(fip.rankDate + 'T12:00:00Z').getTime() - 365 * 864e5).toISOString().slice(0, 10);
      const yearAgo = hist.find((h) => h.date >= cut && h.rank);
      const climb = yearAgo && yearAgo.rank > fip.rank ? yearAgo.rank : null;
      const p = fip.partner;
      const pc = p && p.country ? (COUNTRY[p.country] ? COUNTRY[p.country][en ? 1 : 0] : p.country) : '';
      add(en ? 'What is Horia Nedelcu’s FIP world ranking?' : 'Ce loc ocupă Horia Nedelcu în clasamentul mondial FIP?', en
        ? `${nth(fip.rank)} in the FIP (International Padel Federation) world ranking of ${day(fip.rankDate)}, with ${n(fip.points)} points.${climb ? ` A year earlier he was ${nth(climb)}.` : ''}${fip.bestRankEver ? ` His best career ranking is ${nth(fip.bestRankEver)}.` : ''}${p && p.name ? ` His current FIP partner is ${p.name}${pc ? ` (${pc})` : ''}.` : ''}`
        : `Locul ${n(fip.rank)} în clasamentul mondial FIP (Federația Internațională de Padel) din ${day(fip.rankDate)}, cu ${n(fip.points)} ${de(fip.points)}puncte.${climb ? ` Cu un an înainte era pe locul ${n(climb)}.` : ''}${fip.bestRankEver ? ` Cel mai bun loc din carieră: ${n(fip.bestRankEver)}.` : ''}${p && p.name ? ` Partenerul lui actual în turneele FIP este ${p.name}${pc ? ` (${pc})` : ''}.` : ''}`);
    }

    // 4. Titluri în anul curent (Romania Padel Tour)
    if (rpt && rpt.results && rpt.results.length) {
      const wins = rpt.results.filter((r) => r.place === 1 && String(r.date).startsWith(String(year)));
      if (wins.length) {
        const items = wins.map((r) => `${r.tournament.replace(/\s+-\s+/, ' – ')} (${dv(r.division, en)}, ${day(r.date, false)})`);
        add(en ? `Which tournaments has Horia Nedelcu won in ${year}?` : `Ce turnee a câștigat Horia Nedelcu în ${year}?`, en
          ? `In ${year} he has won ${wins.length} Romania Padel Tour title${wins.length === 1 ? '' : 's'}: ${list(items)}.`
          : `În ${year} a câștigat ${wins.length} ${de(wins.length)}${wins.length === 1 ? 'titlu' : 'titluri'} în Romania Padel Tour: ${list(items)}.`);
      }
    }

    // 5. Turnee FIP în anul curent
    if (fip && fip.tournaments && fip.tournaments.length) {
      const ts = fip.tournaments.filter((x) => String(x.date).startsWith(String(year)));
      if (ts.length) {
        const best = ts.reduce((b, x) => (ROUND_ORDER.indexOf(x.round) < ROUND_ORDER.indexOf(b) ? x.round : b), 'Q1');
        const bestAt = ts.filter((x) => x.round === best).map((x) => titleCase(x.name));
        const cats = [...new Set(ts.map((x) => titleCase(x.category)))];
        const r = ROUND[best];
        add(en ? `Which FIP tournaments has Horia Nedelcu played in ${year}?` : `Ce turnee FIP a jucat Horia Nedelcu în ${year}?`, en
          ? `${ts.length} FIP events in ${year} (${list(cats)}), including ${list(ts.slice(0, 4).map((x) => titleCase(x.name)))}.${r ? ` His best result was the ${r[1]} at ${list(bestAt)}.` : ''}`
          : `${ts.length} ${de(ts.length)}turnee FIP în ${year} (${list(cats)}), între care ${list(ts.slice(0, 4).map((x) => titleCase(x.name)))}.${r ? ` Cel mai bun rezultat: ${r[0]} la ${list(bestAt)}.` : ''}`);
      }
    }

    // Ce este Romania Padel Tour (nivelurile turneelor vin din rezultatele lui, în ordine crescătoare)
    {
      const TIERS = ['Open', 'Grand Open', 'Major', 'Master Finals'];
      const seen = new Set(((rpt && rpt.results) || []).map((r) => String(r.tournament || '').split(' - ').pop().trim()));
      const tiers = TIERS.filter((x) => seen.has(x));
      add(en ? 'What is the Romania Padel Tour?' : 'Ce este Romania Padel Tour?', en
        ? `The Romania Padel Tour is Romania’s national padel circuit, with tournaments throughout the year and separate rankings per division (for example Men’s 1, the top men’s division, or Mixed 1).${tiers.length > 1 ? ` Events come in several tiers: ${list(tiers)}.` : ''} Rankings are published on padeltour.ro.`
        : `Romania Padel Tour este circuitul național de padel din România, cu turnee pe tot parcursul anului și clasamente separate pe divizii (de exemplu Masculin 1, cea mai înaltă divizie masculină, sau Mixt 1).${tiers.length > 1 ? ` Turneele au mai multe niveluri: ${list(tiers)}.` : ''} Clasamentele sunt publicate pe padeltour.ro.`);
    }

    // 6–9. Fapte stabile
    add(en ? 'Which racket does Horia Nedelcu play with?' : 'Cu ce rachetă joacă Horia Nedelcu?', en
      ? 'With the AR-X Apex PRO by H. Nedelcu, which AR-X developed together with him, starting from his style of play. It is a round racket with two carbon layers (18K outside, 3K inside), an inner fibreglass layer, a weight of about 360 g and a balance of 260–265 mm.'
      : 'Cu AR-X Apex PRO by H. Nedelcu, racheta dezvoltată de AR-X împreună cu el, pornind de la stilul lui de joc. Este o rachetă rotundă, cu două straturi de carbon (18K la exterior, 3K la interior), un strat interior de fibră de sticlă, o greutate de aproximativ 360 g și un balans de 260–265 mm.');
    add(en ? 'Where does Horia Nedelcu train and give padel lessons?' : 'Unde se antrenează Horia Nedelcu și unde ține lecții de padel?', en
      ? 'At Magic Smash Club in Bucharest, where he trains and teaches padel as a Padel MBA certified coach. To book a lesson, use the “Train with Horia” form on this site: pick a free slot from his schedule, or tell us your level, the format (one-to-one, two players or a group) and when you are free, and the team gets back to you on WhatsApp or by phone.'
      : 'La Magic Smash Club din București, unde se antrenează și ține lecții de padel, ca antrenor certificat Padel MBA. Pentru o lecție, folosește formularul „Antrenează-te cu Horia” de pe acest site: alegi o oră liberă din programul lui sau ne spui nivelul, formatul (individual, în doi sau în grup) și când poți, iar echipa lui revine pe WhatsApp sau la telefon.');
    add(en ? 'Who are Horia Nedelcu’s partners?' : 'Cine sunt partenerii lui Horia Nedelcu?', en
      ? 'Magic Smash Club (the club where he trains), MyPadel (his competition gear), AR-X (his Apex PRO by H. Nedelcu racket) and Afterglass (padel lifestyle clothing).'
      : 'Magic Smash Club (clubul unde se antrenează), MyPadel (echipamentul pentru competiții), AR-X (racheta Apex PRO by H. Nedelcu) și Afterglass (haine lifestyle de padel).');
    // Coduri de reducere (din config.js → discounts), grupate pe cod: „HORIA10 la AR-X și MyPadel”
    {
      const SHOPS = { arx: ['AR-X', 'ar-x.ro'], mypadel: ['MyPadel', 'mypadel.ro'], afterglass: ['Afterglass', 'afterglasspadel.com'] };
      const byCode = new Map();
      Object.entries(o.discounts || {}).forEach(([k, c]) => {
        const code = String(c || '').trim();
        if (!code || !SHOPS[k]) return;
        if (!byCode.has(code)) byCode.set(code, []);
        byCode.get(code).push(`${SHOPS[k][0]} (${SHOPS[k][1]})`);
      });
      if (byCode.size) {
        const parts = [...byCode].map(([code, shops]) => (en
          ? `The code ${code} gets you a discount at ${list(shops)}.`
          : `Codul ${code} îți dă reducere la ${list(shops)}.`));
        add(en ? 'Does Horia Nedelcu have discount codes?' : 'Are Horia Nedelcu coduri de reducere?', `${en ? 'Yes' : 'Da'}. ${parts.join(' ')}`);
      }
    }
    add(en ? 'How can a company sponsor Horia Nedelcu?' : 'Cum poate o companie să devină partenerul lui Horia Nedelcu?', en
      ? `Through the contact form on this site${o.email ? `, by email at ${o.email}` : ''} or on Instagram at @${o.instagram || 'horia.padel'}. For the 2027 season he is looking for category partners in automotive, nutrition, health, tech and lifestyle.`
      : `Prin formularul de contact de pe acest site${o.email ? `, pe email la ${o.email}` : ''} sau pe Instagram, la @${o.instagram || 'horia.padel'}. Pentru sezonul 2027 caută parteneri pe categorii: auto, nutriție, sănătate, tech și lifestyle.`);

    return out;
  };

  // Întrebările de pe pagina de lecții (/antrenamente și /en/training): pagină, FAQPage și llms.txt
  root.HN_LESSONS_FAQ = function (lang, d) {
    const en = lang === 'en';
    const n = (x) => new Intl.NumberFormat(en ? 'en-GB' : 'ro-RO').format(x);
    const nth = (x) => n(x) + ord(x).replace(/^\d+/, '');
    const rpt = d && d.rpt, fip = d && d.fip;
    const out = [];
    const add = (q, a) => out.push({ q, a });
    add(en ? 'Where does Horia Nedelcu give padel lessons?' : 'Unde ține Horia Nedelcu lecții de padel?', en
      ? 'At Magic Smash Club in Bucharest, the club where he also trains.'
      : 'La Magic Smash Club din București, clubul unde se și antrenează.');
    add(en ? 'How do I book a padel lesson with Horia Nedelcu?' : 'Cum rezerv o lecție de padel cu Horia Nedelcu?', en
      ? 'The form on this page shows the free slots in Horia’s schedule: pick one and your spot is booked right away, with a confirmation by email. If none of the times work, tell us your level and when you are free, and his team gets back to you on WhatsApp or by phone.'
      : 'În formularul de pe această pagină vezi orele libere din programul lui Horia: alegi una și locul e rezervat pe loc, cu confirmare pe email. Dacă nicio oră nu ți se potrivește, ne spui nivelul tău și când poți, iar echipa lui revine pe WhatsApp sau la telefon.');
    add(en ? 'What level are the lessons for?' : 'Pentru ce nivel sunt lecțiile?', en
      ? 'Any level: complete beginners, players with a few months of padel, regular players and tournament players.'
      : 'Pentru orice nivel: dacă abia începi, dacă joci de câteva luni, dacă joci regulat sau dacă joci turnee.');
    add(en ? 'What kinds of lessons are there?' : 'Ce fel de lecții sunt?', en
      ? 'One-to-one lessons, lessons for two players and group lessons for 3–4 players.'
      : 'Lecții individuale (1 la 1), lecții în doi și lecții în grup de 3–4 jucători.');
    add(en ? 'What can you work on in a lesson?' : 'Pe ce se poate lucra la o lecție?', en
      ? 'Stroke technique, positioning and tactics, net play and the smash, or tournament preparation.'
      : 'Pe tehnica loviturilor, pe poziționare și tactică, pe jocul la fileu și smash sau pe pregătirea pentru turnee.');
    {
      const bits = [];
      if (rpt && rpt.rank) bits.push(en ? `No. ${rpt.rank} in the Romania Padel Tour ${String(rpt.mainDivision || '').replace(/^Masculin/, 'Men’s')} ranking` : `numărul ${rpt.rank} în clasamentul Romania Padel Tour la ${rpt.mainDivision}`);
      if (fip && fip.rank) bits.push(en ? `${nth(fip.rank)} in the FIP world ranking` : `pe locul ${n(fip.rank)} în clasamentul mondial FIP`);
      const list = bits.join(en ? ' and ' : ' și ');
      add(en ? 'Who is Horia Nedelcu?' : 'Cine este Horia Nedelcu?', en
        ? `A professional padel player, the 2026 national champion, a member of Romania’s national padel team and a Padel MBA certified coach.${list ? ` He is ${list}.` : ''}`
        : `Jucător profesionist de padel, campion național în 2026, membru al Echipei Naționale de padel a României și antrenor certificat Padel MBA.${list ? ` Este ${list}.` : ''}`);
    }
    add(en ? 'Is Horia Nedelcu a certified padel coach?' : 'Este Horia Nedelcu antrenor de padel certificat?', en
      ? 'Yes. Horia is a Padel MBA certified coach, an international training programme for padel coaches, and he plays at the top level of Romanian padel himself.'
      : 'Da. Horia este antrenor certificat Padel MBA, un program internațional de formare pentru antrenorii de padel, și joacă el însuși la cel mai înalt nivel al padelului din România.');
    return out;
  };
})(typeof window !== 'undefined' ? window : globalThis);
