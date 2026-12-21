(() => {
  const CFG = window.SITE_CONFIG || {};
  const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // „20 de turnee”, „1.860 de puncte”: în română, „de” apare când ultimele două cifre sunt 00 sau 20–99
  const de = (x) => (x >= 20 && (x % 100 === 0 || x % 100 >= 20) ? 'de ' : '');
  const ord = (x) => `${x}${[11, 12, 13].includes(x % 100) ? 'th' : ['th', 'st', 'nd', 'rd'][x % 10] || 'th'}`;

  // ---------- i18n (textele sunt în i18n.js) ----------
  // n e definit mai jos; îl apelăm leneș, abia la randare
  const T = window.HN_I18N({ n: (...a) => n(...a), de, ord });
  // Limba vine din adresă: / = română, /en = engleză (fiecare are pagina ei, pentru motoarele de căutare).
  // Pe / respectăm doar alegerea făcută explicit de vizitator cu butonul RO/EN.
  const STATIC_LANG = document.documentElement.lang; // limba în care e scris HTML-ul static al paginii
  const onEn = /^\/en\/?$/.test(location.pathname);
  let lang = onEn ? 'en' : (localStorage.getItem('lang') === 'en' ? 'en' : 'ro');
  const syncUrl = () => {
    const want = lang === 'en' ? '/en' : '/';
    if (location.pathname !== want && /^\/(en\/?)?(index\.html)?$/.test(location.pathname)) history.replaceState(null, '', want + location.search + location.hash);
  };
  const t = (k, ...a) => { const v = T[lang][k] ?? T.ro[k] ?? k; return typeof v === 'function' ? v(...a) : v; };
  const loc = () => (lang === 'ro' ? 'ro-RO' : 'en-GB');
  const n = (x, o) => (x == null ? '–' : new Intl.NumberFormat(loc(), o).format(x));
  const compact = (x) => new Intl.NumberFormat(loc(), { notation: 'compact', maximumFractionDigits: 1 }).format(x);
  const date = (iso, o = { day: 'numeric', month: 'short', year: 'numeric' }) =>
    iso ? new Intl.DateTimeFormat(loc(), o).format(new Date(iso + (iso.length === 10 ? 'T12:00:00' : ''))) : '';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (s) => document.querySelector(s);
  // "FIP SILVER DAMAC DUBAI II" -> "FIP Silver Damac Dubai II" (siglele scurte și cifrele romane rămân mari)
  // particulele din nume de locuri rămân mici: „Punta del Este”, „São João da Madeira”
  const PARTICLES = /^(?:DE|DEL|DA|DAS|DO|DOS|DI|DU|LA|LE|LES|DES|EL|Y)$/;
  const titleCase = (s) => String(s || '').split(/(\s+|-)/).map((w, i) =>
    i > 0 && PARTICLES.test(w) ? w.toLowerCase()
      : /^(?:[A-Z]{1,3}|[IVX]+)$/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join('');
  const TROPHY = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 3h10v2h3v3a4 4 0 0 1-4 4h-.3A5 5 0 0 1 13 14.9V18h3v3H8v-3h3v-3.1A5 5 0 0 1 8.3 12H8a4 4 0 0 1-4-4V5h3V3Zm0 4H6v1a2 2 0 0 0 1 1.7V7Zm10 0v2.7A2 2 0 0 0 18 8V7h-1Z"/></svg>';

  let DATA = null;

  // ---------- datele zilnice trec printr-un filtru înainte să ajungă în pagină ----------
  // stats.json e scris de robotul nostru din pagini publice (FIP, Padel Tour). Dacă una dintre ele ar conține
  // vreodată ceva ciudat, aici se oprește: cifrele devin numere (sau dispar), datele trebuie să arate ca 2026-12-08,
  // linkurile trebuie să înceapă cu https://, iar textele sunt scurtate. La afișare, textele trec oricum prin esc().
  const NUM_KEYS = new Set(['rank', 'points', 'totalPoints', 'tournamentsPlayed', 'wins', 'losses', 'winRate', 'level', 'gold', 'silver', 'bronze',
    'won', 'lost', 'rate', 'place', 'placeTo', 'fipRank', 'fipPoints', 'rptRank', 'rptPoints', 'move', 'year', 'bestRank', 'race', 'bestRankEver']);
  const DATE_KEYS = new Set(['date', 'updatedAt', 'rankDate', 'asOf']);
  function sanitize(v, k) {
    if (Array.isArray(v)) return v.slice(0, 500).map((x) => sanitize(x, k));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([kk, x]) => [kk, sanitize(x, kk)]));
    if (NUM_KEYS.has(k)) { const x = Number(v); return v == null || v === '' || !Number.isFinite(x) ? null : x; }
    if (DATE_KEYS.has(k)) return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}(T[\d:.]+Z?)?$/.test(v) ? v : null;
    if (k === 'url') return typeof v === 'string' && /^https:\/\/[^\s"'<>`]+$/.test(v) ? v : null;
    if (k === 'sequence') return v === 'W' ? 'W' : 'L';
    if (typeof v === 'string') return v.slice(0, 200);
    return typeof v === 'boolean' || v == null ? v : null;
  }

  // ---------- numere care urcă (o singură dată, când tile-ul intră în ecran) ----------
  const counted = new WeakSet();
  function countTo(el, to) {
    const pre = el.dataset.prefix || '', suf = el.dataset.suffix || '';
    const fmt = (v) => pre + n(Math.round(v)) + suf;
    if (REDUCE || counted.has(el) || !el.dataset.armed) { el.textContent = fmt(to); return; }
    counted.add(el);
    // rangurile coboară spre valoare (999 → 477, 9 → 1), ca un clasament în care urci;
    // păstrăm același număr de cifre, ca textul să nu iasă din card. Restul cresc de la 0.
    const from = pre === '#' ? 10 ** String(Math.round(to)).length - 1 : 0;
    const dur = 1600, t0 = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - p, 4); // ease-out
      el.textContent = fmt(from + (to - from) * e);
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function applyStatic() {
    document.documentElement.lang = lang;
    document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
    // texte cu evidențieri (<mark>): vin doar din dicționarul nostru, deci pot intra ca HTML
    document.querySelectorAll('[data-i18n-html]').forEach((el) => { el.innerHTML = t(el.dataset.i18nHtml); });
    document.querySelectorAll('[data-i18n-alt]').forEach((el) => { el.alt = t(el.dataset.i18nAlt); });
    document.querySelectorAll('[data-i18n-label]').forEach((el) => { el.setAttribute('aria-label', t(el.dataset.i18nLabel)); });
    $('#lang').textContent = lang === 'ro' ? 'EN' : 'RO';
    $('#lang').setAttribute('aria-label', lang === 'ro' ? 'Switch to English' : 'Schimbă în română');
    // pagina despre lecții are câte o adresă pe limbă
    document.querySelectorAll('a[href="/antrenamente"], a[href="/en/training"]').forEach((a) => a.setAttribute('href', lang === 'en' ? '/en/training' : '/antrenamente'));
  }

  // ---------- render ----------
  function render() {
    applyStatic();
    renderSocial();
    renderContact();
    renderTicker();
    renderReels();
    renderPodium();
    renderFaq();
    renderNext();
    // titlul din tab: HTML-ul static îl are deja corect; îl schimbăm doar când pagina e în altă limbă
    if (DATA || lang !== STATIC_LANG) document.title = t(!DATA || DATA.rpt?.rank === 1 ? 'meta.title' : 'meta.titleAlt');
    if (!DATA) return;
    $('#updated').textContent = `${t('updated')} ${date(DATA.updatedAt.slice(0, 10), { day: 'numeric', month: 'long', year: 'numeric' })}`;
    renderRpt();
    renderFip();
    renderResults();
  }

  // cifrele mari și cardul Romania Padel Tour (se reface singur când vin rezultate noi, fără restul paginii)
  function renderRpt() {
    const { rpt, fip } = DATA;
    const kv = { rptRank: rpt?.rank, winRate: rpt?.winRate, titles: rpt?.titles?.gold, fipRank: fip?.rank };
    document.querySelectorAll('[data-k]').forEach((el) => {
      const v = kv[el.dataset.k];
      if (v == null) return;
      el.dataset.value = v;
      if (counted.has(el) || REDUCE) countTo(el, v);
    });

    if (rpt) {
      $('#rpt-rank').textContent = `#${rpt.rank}`;
      $('#rpt-division').textContent = dv(rpt.mainDivision);
      const cells = [
        [t('s.points'), n(rpt.points)],
        [t('s.record'), `${rpt.wins}–${rpt.losses}`],
        [t('s.winrate'), `${rpt.winRate}%`],
        rpt.sets && [t('s.sets'), `${rpt.sets.rate}%<small>${rpt.sets.won}–${rpt.sets.lost}</small>`],
        [t('s.tournaments'), n(rpt.tournamentsPlayed)],
        [t('s.titles'), n(rpt.titles?.gold)],
      ].filter(Boolean);
      $('#rpt-stats').innerHTML = cells.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join('');
      if (rpt.form?.sequence?.length) {
        $('#rpt-form').hidden = false;
        // cu detaliile meciului (scor, adversari, turneu, data), fiecare bulină devine un buton cu tooltip
        const ms = rpt.form.matches || [];
        hideFormTip();
        $('#rpt-form-dots').innerHTML = rpt.form.sequence
          .map((r, i) => {
            const txt = lang === 'ro' ? (r === 'W' ? 'V' : 'Î') : r;
            const inner = ms[i] ? `<button class="form__dot" type="button" data-i="${i}" aria-label="${esc(matchText(ms[i]).join(', '))}">${txt}</button>` : txt;
            return `<li class="${r === 'W' ? 'w' : 'l'}" style="--i:${i}">${inner}</li>`;
          })
          .join('');
      }
    }
  }

  function renderFip() {
    const { fip } = DATA;
    if (fip) {
      $('#fip-rank').textContent = `#${n(fip.rank)}`;
      const mv = $('#fip-move');
      mv.textContent = fip.move ? `${fip.move > 0 ? '↑' : '↓'} ${Math.abs(fip.move)} ${t('s.week')}` : '';
      mv.classList.toggle('is-down', fip.move < 0);
      const cells = [
        [t('s.fipPoints'), n(fip.points)],
        [t('s.best'), `#${n(fip.bestRankEver ?? fip.career?.bestRank)}`],
        [t('s.counted'), n(fip.tournaments?.length)],
      ];
      $('#fip-stats').innerHTML = cells.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join('');
      if (fip.partner?.name) $('#fact-partner').textContent = fip.partner.name;
      drawChart(fip.rankHistory || []);
    }
  }

  // Forma, victoriile și seturile vin și de la /api/turnee, la un minut după ce organizatorul pune rezultatul;
  // stats.json le are abia de la următoarea rulare a robotului. Le folosim pe cele mai noi.
  function freshRpt() {
    const s = TOUR.stats;
    if (!DATA?.rpt || !s?.at || !(Date.parse(s.at) > Date.parse(DATA.updatedAt)) || !s.form?.sequence?.length || s.wins == null || s.losses == null) return false;
    const { wins, losses, winRate, sets, form } = s;
    const { rpt } = DATA;
    // nimic nou: nu refacem bulinele (și nu închidem tooltipul deschis)
    if (JSON.stringify([wins, losses, form]) === JSON.stringify([rpt.wins, rpt.losses, rpt.form])) return false;
    Object.assign(rpt, { wins, losses, form, winRate: winRate ?? rpt.winRate, sets: sets || rpt.sets });
    return true;
  }

  // ---------- forma recentă: tooltip cu detaliile meciului ----------
  // pe desktop la hover, pe telefon la atingere, de la tastatură la focus; Esc sau un click în altă parte îl închid
  const matchText = (m) => [
    `${t(m.win ? 'form.win' : 'form.loss')}${m.score ? ` · ${m.score}` : ''}`,
    m.vs ? `vs ${m.vs}` : '',
    [m.tournament ? m.tournament.replace(/\s+-\s+/, ' – ') : '', date(m.date)].filter(Boolean).join(' · '),
  ].filter(Boolean);
  const formTip = $('#form-tip');
  let tipFor = null, tipPinned = false;
  function showFormTip(btn, pinned = false) {
    const m = DATA?.rpt?.form?.matches?.[+btn.dataset.i];
    if (!m) return;
    const [head, vs, meta] = matchText(m);
    formTip.innerHTML = `<b class="${m.win ? 'w' : 'l'}">${esc(head)}</b>${vs ? `<span>${esc(vs)}</span>` : ''}${meta ? `<small>${esc(meta)}</small>` : ''}`;
    const track = formTip.parentElement.getBoundingClientRect(), dot = btn.getBoundingClientRect();
    const w = formTip.offsetWidth, h = formTip.offsetHeight;
    const cx = dot.left + dot.width / 2;
    const left = Math.min(Math.max(cx - w / 2, 8), innerWidth - 8 - w); // rămâne în ecran, chiar la ultima bulină
    formTip.style.left = `${left - track.left}px`;
    formTip.style.top = `${dot.top - track.top - h - 10}px`;
    formTip.style.setProperty('--x', `${cx - left}px`); // vârful săgeții, deasupra bulinei
    formTip.classList.add('on');
    tipFor = btn; tipPinned = pinned;
  }
  function hideFormTip() { formTip.classList.remove('on'); tipFor = null; tipPinned = false; }
  const dots = $('#rpt-form-dots');
  dots.addEventListener('pointerover', (e) => { const b = e.target.closest('.form__dot'); if (b && e.pointerType === 'mouse' && tipFor !== b) showFormTip(b); });
  dots.addEventListener('pointerout', (e) => { const b = e.target.closest('.form__dot'); if (b && e.pointerType === 'mouse' && !tipPinned && !b.contains(e.relatedTarget)) hideFormTip(); });
  dots.addEventListener('click', (e) => {
    const b = e.target.closest('.form__dot');
    if (!b) return;
    if (tipFor === b && tipPinned) hideFormTip(); else showFormTip(b, true);
  });
  dots.addEventListener('focusin', (e) => { const b = e.target.closest('.form__dot'); if (b && b.matches(':focus-visible')) showFormTip(b); });
  dots.addEventListener('focusout', () => { if (!tipPinned) hideFormTip(); });
  document.addEventListener('click', (e) => { if (tipFor && !e.target.closest('.form__dot')) hideFormTip(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && tipFor) hideFormTip(); });
  addEventListener('resize', () => tipFor && hideFormTip());

  // ---------- întrebări frecvente (aceleași răspunsuri ca în datele structurate și în llms.txt) ----------
  function renderFaq() {
    const box = $('#faq-list');
    if (!box || !window.HN_FAQ) return;
    // HTML-ul static are deja răspunsurile complete, în limba paginii; le refacem doar când avem date noi sau altă limbă
    if (!DATA && lang === STATIC_LANG) return;
    const open = new Set([...box.querySelectorAll('details')].map((d, i) => (d.open ? i : -1)));
    box.innerHTML = window.HN_FAQ(lang, DATA, { email: CFG.email, instagram: CFG.instagram, discounts: CFG.discounts })
      .map((f, i) => `<details class="faq__item"${open.has(i) ? ' open' : ''}><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`)
      .join('');
  }

  function renderTicker() {
    const r = DATA?.rpt, f = DATA?.fip;
    // fără „#1 în România”: locul apare deja pe insigna din hero și în statistici, iar banda îl repeta la nesfârșit
    const items = [
      r && t('tick.win', r.winRate),
      t('tick.team'),
      r?.titles && t('tick.titles', r.titles.gold),
      r?.form && t('tick.form', r.form.won, r.form.lost),
      t('tick.champ'),
      t('tick.coach'),
      r?.sets && t('tick.sets', r.sets.won, r.sets.lost),
      f && t('tick.fip', n(f.rank)),
    ].filter(Boolean);
    const group = `<div class="ticker__group">${items.map((x) => `<span class="ticker__item">${esc(x)}</span>`).join('')}</div>`;
    // două copii identice: animația mută pista cu -50%, deci bucla e fără cusătură
    $('#ticker').innerHTML = group + group + group + group;
  }

  function renderSocial() {
    const s = CFG.social;
    if (!s) return;
    $('#social').innerHTML = [
      [t('soc.views'), compact(s.views90d)],
      [t('soc.non'), `${s.nonFollowersShare}%`],
      [t('soc.reel'), compact(s.bestReel)],
    ].map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('') +
      `<p class="pitch__note">${esc(t('soc.asof', date(s.asOf, { month: 'long', year: 'numeric' })))}</p>`;
  }

  function renderContact() {
    if (CFG.email) {
      $('#contact-email-row').hidden = false;
      const a = $('#contact-email');
      a.textContent = CFG.email;
      a.href = `mailto:${CFG.email}`;
    }
  }

  // „Masculin 1” → „Men’s 1” în engleză (datele vin în română de pe Padel Tour)
  const dv = (s) => (lang === 'en'
    ? String(s || '').replace(/^Masculin/, 'Men’s').replace(/^Feminin/, 'Women’s').replace(/^Mixt/, 'Mixed').replace(/^Divizia/, 'Division')
    : s);

  // ---------- podium Masculin 1 ----------
  const initials = (name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  function renderPodium() {
    const p = DATA?.podium;
    const sec = $('#podium');
    if (!p?.top?.length) { sec.hidden = !!DATA; return; }
    sec.hidden = false;
    $('#podium-kicker').textContent = `Romania Padel Tour · ${dv(p.division)}`;
    if (p.url) $('#podium-src').href = p.url;
    // ordinea în care urcă treptele: 3, apoi 2, apoi 1
    const order = { 1: 2, 2: 1, 3: 0 };
    $('#podium-list').innerHTML = p.top.slice(0, 3).map((x) => {
      const name = x.isHoria ? 'Horia Nedelcu' : x.name;
      const avatar = x.isHoria
        ? '<img src="/img/horia-face.webp" alt="" width="96" height="96">'
        : `<span aria-hidden="true">${esc(initials(x.name))}</span>`;
      return `<li class="pod pod--${x.rank}${x.isHoria ? ' is-me' : ''}" style="--o:${order[x.rank] ?? 0}">
        <div class="pod__who"><span class="pod__avatar">${avatar}</span>
          <b class="pod__name">${esc(name)}</b>${x.club ? `<span class="pod__club">${esc(x.club)}</span>` : ''}</div>
        <div class="pod__step"><span class="pod__rank" aria-label="${esc(t('r.place', x.rank))}">${x.rank}</span>
          <span class="pod__pts">${n(x.points)} <small>${t('r.pts')}</small></span></div></li>`;
    }).join('');
    const [first, second] = p.top;
    const me = p.top.find((x) => x.isHoria);
    const myDiv = DATA.rpt?.divisions?.find((d) => d.division === p.division);
    $('#podium-lead').innerHTML = first?.isHoria && second ? t('podium.lead', first.points - second.points)
      : me ? t('podium.pos', me.rank)
      : myDiv ? t('podium.pos', myDiv.rank) : '';
  }

  // ---------- rezultate: filtre + sortare ----------
  const LIMIT = 6;
  const expanded = { rpt: false, fip: false };
  const FILTER = { rpt: { div: 'all', res: 'all', sort: 'date-desc' }, fip: { cat: 'all', sort: 'date-desc' } };
  const SORTS = ['date-desc', 'date-asc', 'pts', 'best'];
  // ordinea rundelor FIP, de la cel mai bun rezultat: W, F, SF, QF, R16, R32…, apoi calificările (Q2 înaintea lui Q1)
  const roundRank = (r) => {
    const s = String(r || '').toUpperCase();
    if (/^(W|WIN|CHAMP)/.test(s)) return 0;
    if (/^F(INAL)?$/.test(s)) return 1;
    if (/^S(F|EMI)/.test(s)) return 2;
    if (/^Q(F|UARTER)/.test(s)) return 3;
    let m = /^R(\d+)$/.exec(s);
    if (m) return 2 + Math.log2(+m[1] / 4);
    m = /^Q(\d+)$/.exec(s);
    return m ? 20 - +m[1] : 30;
  };
  const byDate = (a, b) => (b.date || '').localeCompare(a.date || '');
  const SORT_FN = {
    'date-desc': () => byDate,
    'date-asc': () => (a, b) => -byDate(a, b),
    pts: () => (a, b) => b.points - a.points || byDate(a, b),
    best: (key) => (key === 'rpt'
      ? (a, b) => (a.place || 99) - (b.place || 99) || b.points - a.points || byDate(a, b)
      : (a, b) => roundRank(a.round) - roundRank(b.round) || b.points - a.points || byDate(a, b)),
  };
  const allRows = (key) => (key === 'rpt' ? DATA?.rpt?.results : DATA?.fip?.tournaments) || [];
  function visibleRows(key) {
    const f = FILTER[key];
    const rows = allRows(key).filter((r) => (key === 'rpt'
      ? (f.div === 'all' || r.division === f.div) && (f.res === 'all' || (f.res === 'win' ? r.place === 1 : r.place && r.place <= 3))
      : f.cat === 'all' || r.category === f.cat));
    return rows.sort(SORT_FN[f.sort](key));
  }
  // valorile pentru filtre, în ordinea frecvenței (FIP: Gold > Silver > Bronze)
  const TIER = ['MAJOR', 'PLATINUM', 'GOLD', 'SILVER', 'BRONZE', 'PROMISES'];
  const tierOf = (c) => { const i = TIER.findIndex((x) => String(c).toUpperCase().includes(x)); return i === -1 ? 99 : i; };
  function options(key) {
    const field = key === 'rpt' ? 'division' : 'category';
    const counts = new Map();
    allRows(key).forEach((r) => counts.set(r[field], (counts.get(r[field]) || 0) + 1));
    const vals = [...counts.keys()].filter(Boolean);
    return key === 'rpt' ? vals.sort((a, b) => counts.get(b) - counts.get(a)) : vals.sort((a, b) => tierOf(a) - tierOf(b));
  }
  const chip = (f, v, label, on, extra = '') => `<button class="chip${extra}" type="button" data-f="${f}" data-v="${esc(v)}" aria-pressed="${on}">${esc(label)}</button>`;
  // bara de filtre se reconstruiește doar la schimbarea limbii/datelor; la click doar se sincronizează
  function renderTools(key) {
    const box = $(`#${key}-tools`);
    const rows = allRows(key);
    if (rows.length < 2) { box.innerHTML = ''; return; }
    const f = FILTER[key];
    const opts = options(key);
    let groups;
    if (key === 'rpt') {
      groups = `<div class="chips" role="group" aria-label="${esc(t('f.division'))}">${chip('div', 'all', t('f.all'), f.div === 'all')}${opts.length > 1 ? opts.map((v) => chip('div', v, dv(v), f.div === v)).join('') : ''}</div>
        <div class="chips" role="group" aria-label="${esc(t('f.result'))}">${chip('res', 'win', t('f.titles'), f.res === 'win', ' chip--win')}${chip('res', 'podium', t('f.podium'), f.res === 'podium')}</div>`;
    } else {
      groups = opts.length > 1
        ? `<div class="chips" role="group" aria-label="${esc(t('f.category'))}">${chip('cat', 'all', t('f.all'), f.cat === 'all')}${opts.map((v) => chip('cat', v, titleCase(v), f.cat === v)).join('')}</div>`
        : '';
    }
    const id = `${key}-sort`;
    box.innerHTML = `${groups}<div class="tools__right"><span class="tools__count" aria-live="polite"></span>
      <label class="sort"><span class="sr-only">${esc(t('sort.label'))}</span><select id="${id}">${SORTS.map((s) => `<option value="${s}"${f.sort === s ? ' selected' : ''}>${esc(t(`sort.${s}`))}</option>`).join('')}</select></label></div>`;
  }
  function syncTools(key, shown) {
    const box = $(`#${key}-tools`);
    const f = FILTER[key];
    box.querySelectorAll('.chip').forEach((b) => b.setAttribute('aria-pressed', String(f[b.dataset.f] === b.dataset.v)));
    const c = box.querySelector('.tools__count');
    if (c) c.textContent = t('results.count', shown, allRows(key).length);
  }
  ['rpt', 'fip'].forEach((key) => {
    const box = $(`#${key}-tools`);
    box.addEventListener('click', (e) => {
      const b = e.target.closest('.chip');
      if (!b) return;
      const f = FILTER[key], { f: field, v } = b.dataset;
      // „Titluri”/„Podium” se comportă ca un comutator: al doilea click le scoate
      f[field] = field === 'res' && f.res === v ? 'all' : v;
      renderList(key, { filtered: true });
    });
    box.addEventListener('change', (e) => {
      if (!e.target.matches('select')) return;
      FILTER[key].sort = e.target.value;
      renderList(key, { filtered: true });
    });
  });

  function rowHtml(key, r, cls) {
    if (key === 'rpt') {
      const badge = r.place === 1
        ? `<span class="badge badge--win">${TROPHY}${t('r.win')}</span>`
        : `<span class="badge${r.place === 3 ? ' badge--bronze' : ''}">${r.placeTo ? t('r.places', r.place, r.placeTo) : r.place ? t('r.place', r.place) : esc(r.result)}</span>`;
      return `<li${cls}><span class="r-date">${date(r.date)}</span>
        <span class="r-name">${esc(r.tournament)}<span class="r-meta">${esc(dv(r.division))} · ${t('r.with')} ${esc(r.partner)}</span></span>
        ${badge}<span class="r-pts">+${n(r.points)} ${t('r.pts')}</span></li>`;
    }
    return `<li${cls}><span class="r-date">${date(r.date)}</span>
      <span class="r-name">${esc(titleCase(r.name))}<span class="r-meta">${esc(titleCase(r.location))} · ${esc(titleCase(r.category))}</span></span>
      <span class="badge">${esc(r.round)}</span><span class="r-pts">+${n(r.points)} ${t('r.pts')}</span></li>`;
  }
  function renderList(key, { fresh = false, filtered = false } = {}) {
    if (!allRows(key).length) return;
    const ul = $(`#${key}-results`);
    const rows = visibleRows(key);
    const items = expanded[key] ? rows : rows.slice(0, LIMIT);
    const cls = (i) => (fresh && i >= LIMIT ? ` class="fresh" style="--i:${i - LIMIT}"` : '');
    ul.innerHTML = items.length
      ? items.map((r, i) => rowHtml(key, r, cls(i))).join('')
      : `<li class="results__empty">${esc(t('results.empty'))}</li>`;
    // la schimbarea filtrului, lista nouă apare cu o estompare scurtă, fără mișcare
    if (filtered && !REDUCE && ul.animate) ul.animate([{ opacity: 0.3 }, { opacity: 1 }], { duration: 200, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' });
    syncTools(key, rows.length);
    const b = $(`#${key}-more`);
    b.hidden = rows.length <= LIMIT;
    b.textContent = expanded[key] ? t('results.less') : t('results.more');
    b.onclick = () => { expanded[key] = !expanded[key]; renderList(key, { fresh: expanded[key] }); };
  }
  function renderResults() {
    ['rpt', 'fip'].forEach((key) => { renderTools(key); renderList(key); });
  }

  // ---------- următorul turneu, sub fiecare clasament (Romania Padel Tour și FIP) ----------
  // Vine de la /api/turnee. Cât un turneu e în desfășurare, îl reîncărcăm la un minut (altfel la 5), doar cu pagina vizibilă.
  // Dacă o sursă nu a răspuns, cheia ei lipsește din răspuns: păstrăm ce aveam și mai încercăm peste câteva secunde.
  const TOUR = { rpt: undefined, fip: undefined, stats: null, at: null }; // undefined = încă nu știm; null = niciun turneu în vedere
  const TZ = 'Europe/Bucharest';
  const okUrl = (u) => (typeof u === 'string' && /^https:\/\/[^\s"'<>`]+$/.test(u) ? u : null);
  const host = (u) => { try { return new URL(u).hostname.replace(/^(?:www|m)\./, ''); } catch { return ''; } };
  const isDay = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
  const todayRo = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date()); // AAAA-LL-ZZ
  const daysTo = (iso) => Math.round((Date.parse(`${iso}T12:00:00Z`) - Date.parse(`${todayRo()}T12:00:00Z`)) / 864e5);
  const dayRange = (a, b) => {
    const f = new Intl.DateTimeFormat(loc(), { day: 'numeric', month: 'short', year: 'numeric' });
    const d1 = new Date(`${a}T12:00:00`), d2 = new Date(`${b}T12:00:00`);
    return !isDay(b) || a === b || !f.formatRange ? f.format(d1) : f.formatRange(d1, d2);
  };
  const tk = (k, ...a) => (T.ro[k] != null ? t(k, ...a) : null); // rundele vin din date: doar cheile pe care le avem
  const caps = (s) => (s === s.toUpperCase() ? titleCase(s) : s);
  function roundLabel(m) {
    if (m.stage === 'group') return m.group ? t('nt.group', m.group) : t('nt.groups');
    if (m.stage === '3rd') return t('nt.r.3rd');
    if (m.stage === 'place') return t('nt.r.place');
    const q = /^Q(\d+)$/.exec(m.round || '');
    if (q) return t('nt.r.q', +q[1]);
    return tk(`nt.r.${m.round}`) || m.round || '';
  }
  // unde a ajuns: „Calificat în semifinale”, „Eliminat în grupă”, „A câștigat turneul”…
  const OUT_TONE = { winner: 'win', final: 'podium', third: 'podium', fourth: 'out', out: 'out', group: 'out' };
  function outcome(o, ms) {
    if (!o?.kind) return null;
    let txt;
    if (o.kind === 'out') txt = /^Q\d*$/.test(o.round || '') ? t('nt.o.outQ') : t('nt.o.out', tk(`nt.to.${o.round}`) || o.round || '');
    else if (o.kind === 'next') {
      if (!ms.some((m) => m.res)) return null; // n-a jucat încă: „calificat” n-ar avea sens
      const to = tk(`nt.to.${o.round}`);
      txt = to ? t('nt.o.next', to) : t('nt.o.nextAny');
    } else txt = tk(`nt.o.${o.kind}`);
    return txt && { txt, tone: OUT_TONE[o.kind] || 'go' };
  }
  // ora: Padel Tour dă momentul exact (îl arătăm în ora României); FIP dă ora locală a turneului
  function whenText(m) {
    const p = [];
    if (m.at) {
      const d = new Date(m.at);
      p.push(new Intl.DateTimeFormat(loc(), { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' }).format(d));
      p.push(new Intl.DateTimeFormat(loc(), { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(d));
    } else if (isDay(m.date)) {
      p.push(date(m.date, { weekday: 'short', day: 'numeric', month: 'short' }));
      if (m.after) p.push(t('nt.after'));
      else if (/^\d{2}:\d{2}$/.test(m.time || '')) p.push(t('nt.local', m.nb ? t('nt.nb', m.time) : m.time));
    }
    if (m.court) p.push(caps(m.court));
    return p.join(' · ');
  }
  function matchRow(m) {
    const done = m.res === 'W' || m.res === 'L';
    const cls = m.live ? 'live' : done ? m.res.toLowerCase() : 'up';
    const sub = m.live
      ? `<span class="nm__when">${esc(t('nt.onCourt'))}${m.court ? ` · ${esc(caps(m.court))}` : ''}</span>`
      : done ? '' : `<span class="nm__when">${esc(whenText(m))}</span>`;
    const res = done
      ? `<span class="nm__res" title="${esc(t(m.res === 'W' ? 'form.win' : 'form.loss'))}"><span aria-hidden="true">${t(m.res === 'W' ? 'nt.w' : 'nt.l')}</span><span class="sr-only">${esc(t(m.res === 'W' ? 'form.win' : 'form.loss'))}</span></span>`
      : '';
    return `<li class="nm nm--${cls}"><span class="nm__round">${esc(roundLabel(m))}</span>
      <span class="nm__vs"><span class="nm__opp">vs ${esc(m.opp || '–')}</span>${sub}</span>
      ${m.score ? `<span class="nm__score">${String(m.score).split(/\s+/).map((x) => `<span>${esc(x)}</span>`).join('')}</span>` : ''}${res}</li>`;
  }
  function nextHtml(key, d) {
    const fip = key === 'fip';
    const live = d.phase === 'live';
    let when = dayRange(d.start, d.end);
    if (d.phase === 'upcoming') {
      const from = fip && isDay(d.qualyStart) && d.qualyStart < d.start ? d.qualyStart : d.start;
      const k = daysTo(from);
      if (k >= 0 && k <= 30) when += ` · ${k === 0 ? t('nt.today') : k === 1 ? t('nt.tomorrow') : t('nt.in', k)}`;
    }
    const meta = (fip
      ? [[d.city, d.country].filter(Boolean).join(', '),
        d.phase === 'upcoming' && isDay(d.qualyStart) && d.qualyStart < d.start && t('nt.qualy', date(d.qualyStart, { day: 'numeric', month: 'short' }))]
      : [d.club, d.city && d.city !== d.club ? d.city : null, d.tier, Number(d.points) > 0 && `${n(+d.points)} ${t('r.pts')}`]
    ).filter(Boolean);
    const blocks = fip ? [{ partner: d.partner, matches: d.matches, outcome: d.outcome }] : d.divisions || [];
    const body = blocks.map((x) => {
      const ms = Array.isArray(x.matches) ? x.matches : [];
      const line = [
        !fip && x.name && `<b>${esc(dv(x.name))}</b>`,
        x.partner && `${t('nt.with')} ${esc(x.partner)}`,
        Number(x.seed) > 0 && Number(x.seed) <= 4 && esc(t('nt.seed', +x.seed)),
        Number(x.pairs) > 1 && esc(t('nt.pairs', +x.pairs)),
        x.record && ms.some((m) => m.res) && esc(t('nt.record', +x.record.won || 0, +x.record.lost || 0)),
      ].filter(Boolean).join(' · ');
      const o = outcome(x.outcome, ms);
      return `<div class="next__div">${line ? `<p class="next__line">${line}</p>` : ''}
        ${o ? `<p class="next__out next__out--${o.tone}">${o.tone === 'win' ? TROPHY : ''}${esc(o.txt)}</p>` : ''}
        ${ms.length ? `<ol class="next__matches">${ms.map(matchRow).join('')}</ol>`
          : `<p class="next__empty">${esc(t(d.phase === 'upcoming' ? 'nt.soon' : 'nt.noMatches'))}</p>`}</div>`;
    }).join('');
    const video = okUrl(d.video), url = okUrl(d.url);
    const links = [
      video && `<a class="btn btn--sm btn--live" href="${esc(video)}" target="_blank" rel="noopener">${PLAY}${esc(t(d.phase === 'done' ? 'nt.replay' : 'nt.watch'))}${host(video) ? `<small>${esc(host(video))}</small>` : ''}</a>`,
      url && `<a class="source" href="${esc(url)}" target="_blank" rel="noopener">${esc(t(fip ? 'nt.page' : 'nt.draw'))}</a>`,
    ].filter(Boolean).join('');
    const later = !fip && Array.isArray(d.later) ? d.later.filter((l) => l?.name && isDay(l.start)) : [];
    const got = d.at || TOUR.at; // d.at: ora datelor, dacă sursa n-a răspuns acum și arătăm ce știam
    const at = live && got && !Number.isNaN(Date.parse(got))
      ? new Intl.DateTimeFormat(loc(), { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(got)) : null;
    return `<header class="next__head">${live
      ? `<span class="next__pill"><i aria-hidden="true"></i>${esc(t('nt.live'))}</span>`
      : `<span class="next__kicker">${esc(t(d.phase === 'done' ? 'nt.done' : 'nt.next'))}</span>`}
        <span class="next__when">${esc(when)}</span></header>
      <h4 class="next__name">${esc(fip ? titleCase(d.name) : d.name)}</h4>
      ${meta.length ? `<p class="next__meta">${meta.map(esc).join(' · ')}</p>` : ''}
      ${body}
      ${links ? `<p class="next__links">${links}</p>` : ''}
      ${later.length ? `<p class="next__later">${esc(t('nt.later'))}: ${later.map((l) => {
        const u = okUrl(l.url), nm = esc(l.name);
        return `${u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${nm}</a>` : nm} <span>${esc(dayRange(l.start, l.end))}</span>`;
      }).join(' · ')}</p>` : ''}
      ${at ? `<p class="next__auto">${esc(t('nt.auto', at))}</p>` : ''}`;
  }
  function renderNext() {
    ['rpt', 'fip'].forEach((key) => {
      const box = $(`#${key}-next`);
      if (!box) return;
      const d = TOUR[key];
      const ok = d && typeof d === 'object' && d.name && isDay(d.start);
      // null = sursa a răspuns și nu e niciun turneu în vedere: lăsăm un rând scurt în loc de un card gol
      const none = d === null;
      box.hidden = !ok && !none;
      box.classList.toggle('is-live', Boolean(ok && d.phase === 'live'));
      box.classList.toggle('is-none', Boolean(!ok && none));
      box.innerHTML = ok ? nextHtml(key, d)
        : none ? `<header class="next__head"><span class="next__kicker">${esc(t('nt.next'))}</span></header><p class="next__empty">${esc(t('nt.none'))}</p>` : '';
    });
  }
  let tourTimer = null, tourFails = 0, tourAt = 0, tourBusy = false;
  const TOUR_RETRY = [4, 10, 20, 40]; // secunde între încercări când ceva n-a răspuns, apoi la un minut
  const tourLive = () => TOUR.rpt?.phase === 'live' || TOUR.fip?.phase === 'live';
  const nextTour = () => {
    clearTimeout(tourTimer);
    if (document.hidden) return;
    tourTimer = setTimeout(loadTour, 1000 * (TOUR_RETRY[tourFails - 1] || (tourFails || tourLive() ? 60 : 300)));
  };
  function loadTour() {
    clearTimeout(tourTimer);
    if (tourBusy) return;
    tourBusy = true;
    let ok = false;
    fetch('/api/turnee', { signal: AbortSignal.timeout?.(20000) }) // peste maxDuration-ul funcției nu mai vine nimic
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d || typeof d !== 'object') return;
        ok = 'rpt' in d && 'fip' in d;
        ['rpt', 'fip'].forEach((k) => { if (k in d) TOUR[k] = d[k] && typeof d[k] === 'object' ? d[k] : null; });
        if (d.stats && typeof d.stats === 'object') TOUR.stats = { ...sanitize(d.stats, ''), at: typeof d.stats.at === 'string' ? d.stats.at : null };
        TOUR.at = typeof d.at === 'string' ? d.at : null;
        renderNext();
        if (freshRpt()) renderRpt();
      })
      .catch(() => {})
      .finally(() => {
        tourBusy = false;
        tourFails = ok ? 0 : tourFails + 1;
        if (ok) tourAt = Date.now();
        nextTour();
      });
  }
  // la întoarcerea în pagină (altă filă, telefonul deblocat, butonul „înapoi”) luăm din nou datele, dacă au peste un minut
  const backToTour = () => {
    if (document.hidden) clearTimeout(tourTimer);
    else if (Date.now() - tourAt > 60000) loadTour();
    else nextTour();
  };
  document.addEventListener('visibilitychange', backToTour);
  addEventListener('pageshow', (e) => { if (e.persisted) backToTour(); });
  addEventListener('online', backToTour);

  // ---------- reels (copertă locală; embed-ul Instagram se încarcă abia la click) ----------
  const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5Z"/></svg>';
  function renderReels() {
    const reels = (CFG.reels || []).filter((r) => /^[\w-]+$/.test(r?.id || ''));
    $('#reels-block').hidden = !reels.length;
    if (!reels.length) return;
    $('#reels').innerHTML = reels.map((r, i) => {
      const label = r[lang] || r.ro || '';
      const aria = `${esc(t(r.ig ? 'reels.ig' : 'reels.play', label))}${r.by ? ` (@${esc(r.by)})` : ''}`;
      const inner = `<img src="/img/reels/${r.id}.jpg" alt="" loading="lazy" width="540" height="960">
        <span class="reel__play">${PLAY}</span>
        <span class="reel__cap"><b>${esc(label)}</b>${r.by ? `<small>@${esc(r.by)}</small>` : ''}</span>`;
      // muzică licențiată: Instagram nu-l redă pe alte site-uri, așa că îl deschidem direct acolo
      return r.ig
        ? `<li style="--i:${i}"><a class="reel" href="https://www.instagram.com/reel/${r.id}/" target="_blank" rel="noopener" aria-label="${aria}">${inner}</a></li>`
        : `<li style="--i:${i}"><button class="reel" type="button" data-id="${r.id}" aria-label="${aria}">${inner}</button></li>`;
    }).join('');
    // fără copertă (încă nedescărcată): rămâne fundalul albastru al cardului
    $('#reels').querySelectorAll('img').forEach((img) => img.addEventListener('error', () => img.remove(), { once: true }));
  }
  const modal = $('#reel-modal'), frame = $('#reel-frame');
  $('#reels').addEventListener('click', (e) => {
    const b = e.target.closest('button.reel');
    if (!b || !modal.showModal) return;
    frame.innerHTML = `<iframe src="https://www.instagram.com/reel/${b.dataset.id}/embed/" title="Instagram Reel" allow="autoplay; encrypted-media; picture-in-picture; clipboard-write; fullscreen"></iframe>`;
    modal.showModal();
  });
  $('#reel-close').addEventListener('click', () => modal.close());
  modal.addEventListener('click', (e) => { if (e.target === modal) modal.close(); }); // click pe fundal
  modal.addEventListener('close', () => { frame.innerHTML = ''; frame.style.removeProperty('--h'); }); // oprește video-ul
  // embed-ul Instagram își anunță înălțimea prin postMessage; o folosim ca să nu apară bare de scroll
  addEventListener('message', (e) => {
    if (e.origin !== 'https://www.instagram.com') return;
    let d = e.data;
    try { if (typeof d === 'string') d = JSON.parse(d); } catch { return; }
    if (d?.type === 'MEASURE' && d.details?.height > 200) frame.style.setProperty('--h', `${Math.round(d.details.height)}px`);
  });

  // ---------- grafic clasament FIP (o serie, axa inversată: locul 1 sus) ----------
  let chartData = [];
  let chartDrawn = false; // linia se „desenează” o singură dată, când graficul intră în ecran
  function drawChart(hist) {
    const pts = hist.filter((h) => h.rank > 0 && h.date);
    if (pts.length < 4) return;
    chartData = pts;
    $('#fip-chart-wrap').hidden = false;
    const worst = pts.reduce((a, b) => (b.rank > a.rank ? b : a));
    const last = pts[pts.length - 1];
    const months = Math.max(1, Math.round((new Date(last.date) - new Date(worst.date)) / (30.44 * 864e5)));
    $('#fip-chart-cap').innerHTML = t('chart.cap', n(worst.rank), n(last.rank), months);

    const el = $('#fip-chart');
    el.setAttribute('aria-label', `${t('chart.label')}: ${n(worst.rank)} → ${n(last.rank)}`);
    const W = el.clientWidth || 500, H = el.clientHeight || 190;
    const m = { t: 12, r: 46, b: 22, l: 42 };
    const iw = W - m.l - m.r, ih = H - m.t - m.b;
    const t0 = +new Date(pts[0].date), t1 = +new Date(last.date);
    const maxR = Math.ceil(Math.max(...pts.map((p) => p.rank)) / 500) * 500;
    const x = (d) => m.l + ((+new Date(d) - t0) / (t1 - t0 || 1)) * iw;
    const y = (r) => m.t + ((r - 1) / (maxR - 1)) * ih;
    const ticks = [1, ...Array.from({ length: maxR / 500 }, (_, i) => (i + 1) * 500)];
    const path = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.date).toFixed(1)},${y(p.rank).toFixed(1)}`).join('');
    const area = `${path}L${x(last.date).toFixed(1)},${m.t + ih}L${m.l},${m.t + ih}Z`;
    const years = [...new Set(pts.map((p) => p.date.slice(0, 4)))];
    const xt = years.map((yr) => ({ x: x(pts.find((q) => q.date.startsWith(yr)).date), label: yr }));
    const ex = x(last.date), ey = y(last.rank);

    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id="fade" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#2347e8" stop-opacity=".22"/><stop offset="1" stop-color="#2347e8" stop-opacity="0"/></linearGradient></defs>
      <g class="grid">${ticks.map((v) => `<line x1="${m.l}" x2="${m.l + iw}" y1="${y(v)}" y2="${y(v)}"/>`).join('')}</g>
      <g class="axis">${ticks.map((v) => `<text x="${m.l - 8}" y="${y(v) + 4}" text-anchor="end">${v === 1 ? '#1' : n(v)}</text>`).join('')}
        ${xt.map((p) => `<text x="${p.x}" y="${H - 4}" text-anchor="start">${p.label}</text>`).join('')}</g>
      <path class="area" d="${area}"/>
      <path class="line" d="${path}"/>
      <circle class="end-ring" cx="${ex}" cy="${ey}" r="5"/>
      <circle class="end" cx="${ex}" cy="${ey}" r="5"/>
      <text class="end-label" x="${ex + 10}" y="${ey + 4}">#${n(last.rank)}</text>
      <line class="cross" y1="${m.t}" y2="${m.t + ih}" x1="-10" x2="-10" visibility="hidden"/>
      <circle class="hover-dot" r="5" cx="-10" cy="-10" visibility="hidden"/>
    </svg><div class="tip"></div>`;

    if (!chartDrawn && !REDUCE) {
      const line = el.querySelector('.line');
      const len = line.getTotalLength();
      line.style.strokeDasharray = `${len} ${len}`;
      line.style.strokeDashoffset = len;
      el.classList.add('pre');
      el.dataset.len = len;
    }

    const svg = el.querySelector('svg'), cross = svg.querySelector('.cross'), dot = svg.querySelector('.hover-dot'), tip = el.querySelector('.tip');
    const hide = () => { cross.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); tip.classList.remove('on'); };
    const move = (clientX) => {
      const r = el.getBoundingClientRect();
      const px = ((clientX - r.left) / r.width) * W;
      let best = pts[0], bd = Infinity;
      for (const p of pts) { const d = Math.abs(x(p.date) - px); if (d < bd) { bd = d; best = p; } }
      const cx = x(best.date), cy = y(best.rank);
      cross.setAttribute('x1', cx); cross.setAttribute('x2', cx); cross.setAttribute('visibility', 'visible');
      dot.setAttribute('cx', cx); dot.setAttribute('cy', cy); dot.setAttribute('visibility', 'visible');
      tip.innerHTML = `<b>#${n(best.rank)}</b> · ${n(best.points)} ${t('r.pts')}<br><span>${date(best.date)}</span>`;
      tip.style.left = `${(cx / W) * 100}%`;
      tip.style.top = `${(cy / H) * 100}%`;
      tip.classList.add('on');
    };
    el.onpointermove = (e) => move(e.clientX);
    el.onpointerdown = (e) => move(e.clientX);
    el.onpointerleave = hide;
    if (inView(el)) playChart();
  }
  function playChart() {
    const el = $('#fip-chart');
    if (chartDrawn || !el || !el.classList.contains('pre')) return;
    chartDrawn = true;
    const line = el.querySelector('.line');
    line.getBoundingClientRect(); // forțează starea inițială înainte de tranziție
    requestAnimationFrame(() => { line.style.strokeDashoffset = '0'; el.classList.remove('pre'); });
  }
  const inView = (el) => { const r = el.getBoundingClientRect(); return r.top < innerHeight * 0.85 && r.bottom > 0; };
  let rz;
  addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => chartData.length && drawChart(chartData), 150); });

  // ---------- apariții la scroll (o singură dată) ----------
  document.querySelectorAll('[data-stagger]').forEach((g) => [...g.children].forEach((c, i) => c.style.setProperty('--i', i)));
  const io = 'IntersectionObserver' in window && new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      if (!en.isIntersecting) return;
      const el = en.target;
      io.unobserve(el);
      el.classList.add('in');
      if (el.id === 'kpis') el.querySelectorAll('[data-k]').forEach((d) => { d.dataset.armed = '1'; countTo(d, +(d.dataset.value || d.textContent.replace(/\D/g, ''))); });
      if (el.querySelector('#fip-chart')) setTimeout(playChart, 350);
      // după ce s-a terminat intrarea, scoatem atributele: hover-ul își recapătă tranzițiile proprii, fără întârzieri
      setTimeout(() => { el.removeAttribute('data-reveal'); el.removeAttribute('data-stagger'); el.classList.remove('in'); }, 2200);
    });
  }, { rootMargin: '0px 0px -12% 0px' });
  if (io && !REDUCE) document.querySelectorAll('[data-reveal]').forEach((el) => io.observe(el));
  else document.querySelectorAll('[data-reveal]').forEach((el) => el.classList.add('in'));
  // forma recentă are propria apariție (bulinele apar pe rând)
  const formObs = io && new IntersectionObserver((es) => es.forEach((en) => { if (en.isIntersecting) { en.target.classList.add('in'); formObs.unobserve(en.target); } }), { rootMargin: '0px 0px -10% 0px' });
  if (formObs) formObs.observe($('#rpt-form')); else $('#rpt-form').classList.add('in');
  // ---------- pe telefon formularul de antrenament stă strâns sub „Cere o lecție” (pe desktop e mereu deschis) ----------
  const trainBox = document.querySelector('.train'), trainBtn = document.querySelector('.train__toggle');
  if (trainBox && trainBtn) {
    let shownT;
    const setTrain = (open) => {
      trainBox.classList.toggle('is-open', open);
      trainBtn.setAttribute('aria-expanded', String(open));
      clearTimeout(shownT);
      if (open) {
        document.getElementById('tform')?.classList.add('in');
        shownT = setTimeout(() => trainBox.classList.add('is-shown'), REDUCE ? 0 : 340);
      } else trainBox.classList.remove('is-shown');
    };
    trainBtn.addEventListener('click', () => setTrain(!trainBox.classList.contains('is-open')));
    if (location.hash === '#tform') setTrain(true);
  }
  // podiumul: treptele urcă o singură dată, când ajunge în ecran
  const podObs = !REDUCE && io && new IntersectionObserver((es) => es.forEach((en) => { if (en.isIntersecting) { en.target.classList.add('in'); podObs.unobserve(en.target); } }), { rootMargin: '0px 0px -18% 0px' });
  if (podObs) podObs.observe($('#podium-list')); else $('#podium-list').classList.add('in');

  // ---------- formular ----------
  // Ce scrie vizitatorul e tratat ca text simplu: nu ajunge niciodată în pagină ca HTML, iar înainte de trimitere
  // scoatem caracterele de control și invizibile, etichetele HTML și rândurile noi din câmpurile de o linie
  // (un rând nou în nume sau companie ar putea adăuga antete false în subiectul emailului).
  const LIMITS = { name: 100, email: 254, company: 120, message: 4000 };
  const INVISIBLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B-\u200F\u2028-\u202E\u2060-\u2069\uFEFF]/g;
  const clean = (s, max, multiline = false) => {
    let v = String(s ?? '').normalize('NFC').replace(/\r\n?/g, '\n').replace(INVISIBLE, '');
    v = multiline ? v.replace(/\n{4,}/g, '\n\n\n') : v.replace(/\s+/g, ' ');
    return v.replace(/<\/?[a-z!?][^>]*>/gi, '').trim().slice(0, max);
  };
  // adresă de email obișnuită: fără spații, ghilimele sau paranteze unghiulare, cu domeniu și extensie
  const EMAIL = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,24}$/;
  const MIN_FILL_MS = 3000, COOLDOWN_MS = 30000;
  let formStart = 0, lastSent = 0;
  $('#cform').addEventListener('focusin', () => { formStart ||= Date.now(); });
  $('#cform').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget, st = $('#cform-status');
    const raw = new FormData(f);
    // capcane pentru roboți: căsuța ascunsă bifată, sau formular completat fără focus / în mai puțin de 3 secunde.
    // Le răspundem ca și cum ar fi mers, ca să nu afle ce i-a dat de gol.
    const d = {
      name: clean(raw.get('name'), LIMITS.name),
      email: clean(raw.get('email'), LIMITS.email).replace(/\s/g, ''),
      company: clean(raw.get('company'), LIMITS.company),
      message: clean(raw.get('message'), LIMITS.message, true),
    };
    if (!d.name || !EMAIL.test(d.email) || d.message.length < 2) { st.textContent = t('form.invalid'); return; }
    if (raw.get('botcheck') || !formStart || Date.now() - formStart < MIN_FILL_MS) { f.reset(); st.textContent = t('form.ok'); return; }
    if (Date.now() - lastSent < COOLDOWN_MS) { st.textContent = t('form.wait'); return; }
    const subject = `Site · ${d.company ? d.company + ' · ' : ''}${d.name}`;
    if (!CFG.web3formsKey) {
      if (!CFG.email) { st.textContent = t('form.err'); return; }
      st.textContent = t('form.mailto');
      const body = `${d.message}\n\n${d.name}${d.company ? ', ' + d.company : ''}\n${d.email}`;
      location.href = `mailto:${CFG.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
      return;
    }
    const btn = f.querySelector('button[type=submit]');
    btn.disabled = true; st.textContent = t('form.sending');
    try {
      const r = await fetch('https://api.web3forms.com/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        // trimitem doar câmpurile cunoscute, deja curățate (nimic din ce ar putea adăuga cineva în formular)
        body: JSON.stringify({
          access_key: CFG.web3formsKey, subject, from_name: 'horianedelcu site', replyto: d.email,
          name: d.name, email: d.email, company: d.company, message: d.message,
        }),
      });
      const j = await r.json();
      if (!j.success) throw new Error(j.message);
      lastSent = Date.now();
      f.reset(); st.textContent = t('form.ok');
      window.HN_BEACON?.({ e: 'contact' });
    } catch {
      st.textContent = t('form.err');
    } finally { btn.disabled = false; }
  });

  // ---------- coduri de reducere la parteneri (din config.js); butonul copiază codul ----------
  const DEALS = CFG.discounts || {};
  document.querySelectorAll('.deal').forEach((box) => {
    const code = String(DEALS[box.dataset.deal] || '').trim();
    box.hidden = !code;
    if (code) box.querySelector('.deal__code').textContent = code;
  });
  $('#parteneri').addEventListener('click', async (e) => {
    const b = e.target.closest('.deal__copy');
    if (!b) return;
    const codeEl = b.closest('.deal').querySelector('.deal__code');
    const code = codeEl.textContent.trim();
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      // fără acces la clipboard (browser vechi, pagină fără https): selectăm codul, ca vizitatorul să-l copieze singur
      const r = document.createRange(); r.selectNodeContents(codeEl);
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
      return;
    }
    const label = b.querySelector('[data-i18n]');
    b.classList.add('is-done');
    label.textContent = t('deal.copied');
    $('#deal-status').textContent = t('deal.done', code);
    clearTimeout(b._reset);
    b._reset = setTimeout(() => { b.classList.remove('is-done'); label.textContent = t('deal.copy'); }, 1800);
  });

  // ---------- galerie: filtru + lightbox ----------
  const gallery = $('#gallery');
  const figs = [...gallery.querySelectorAll('.g')];
  $('#gallery-filter').addEventListener('click', (e) => {
    const b = e.target.closest('[data-f]');
    if (!b || b.getAttribute('aria-pressed') === 'true') return;
    const f = b.dataset.f;
    $('#gallery-filter').querySelectorAll('[data-f]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    figs.forEach((fig) => { fig.hidden = f !== 'all' && fig.dataset.cat !== f; });
    if (!REDUCE) gallery.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' });
  });

  const lb = $('#lb');
  let lbList = [], lbAt = 0;
  function lbShow(i) {
    lbAt = (i + lbList.length) % lbList.length;
    const fig = lbList[lbAt], img = fig.querySelector('img');
    $('#lb-img').src = img.currentSrc || img.src;
    $('#lb-img').alt = img.alt;
    $('#lb-t').textContent = fig.querySelector('figcaption b').textContent;
    $('#lb-d').textContent = fig.querySelector('figcaption span').textContent;
    $('#lb-n').textContent = `${lbAt + 1} / ${lbList.length}`;
  }
  gallery.addEventListener('click', (e) => {
    const fig = e.target.closest('.g');
    if (!fig) return;
    lbList = figs.filter((f) => !f.hidden);
    lbShow(lbList.indexOf(fig));
    lb.showModal();
  });
  $('#lb-prev').addEventListener('click', () => lbShow(lbAt - 1));
  $('#lb-next').addEventListener('click', () => lbShow(lbAt + 1));
  $('#lb-close').addEventListener('click', () => lb.close());
  lb.addEventListener('click', (e) => { if (e.target === lb) lb.close(); }); // click pe fundal
  lb.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') lbShow(lbAt - 1);
    if (e.key === 'ArrowRight') lbShow(lbAt + 1);
  });
  // pe telefon: swipe stânga/dreapta pe poză
  let sx = null, sy = 0;
  $('#lb-img').addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  $('#lb-img').addEventListener('touchend', (e) => {
    if (sx == null) return;
    const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
    sx = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) lbShow(lbAt + (dx < 0 ? 1 : -1));
  });

  // ---------- nav, limbă ----------
  $('#lang').addEventListener('click', () => {
    lang = lang === 'ro' ? 'en' : 'ro';
    localStorage.setItem('lang', lang);
    syncUrl();
    render();
  });
  syncUrl();
  const b = new Date('1996-03-04'), now = new Date();
  $('#fact-age').textContent = now.getFullYear() - b.getFullYear() - (now < new Date(now.getFullYear(), 2, 4) ? 1 : 0);

  render();
  loadTour();
  fetch('/data/stats.json', { cache: 'no-cache' })
    .then((r) => r.json())
    .then((d) => {
      if (!d || typeof d !== 'object') return;
      DATA = sanitize(d, '');
      if (!DATA.updatedAt) DATA.updatedAt = new Date().toISOString();
      freshRpt(); // dacă /api/turnee a răspuns deja
      render();
      // dacă tile-urile erau deja vizibile când au sosit datele, pornim numărătoarea acum
      const k = $('#kpis');
      if (k.classList.contains('in') || !k.hasAttribute('data-reveal')) k.querySelectorAll('[data-k]').forEach((d2) => { d2.dataset.armed = '1'; countTo(d2, +d2.dataset.value); });
    })
    .catch(() => {});
})();
