// Partea comună tuturor paginilor (acasă și /antrenamente): antetul și meniul de pe telefon, secțiunea
// curentă marcată în meniu, formularul de antrenament și statisticile de trafic proprii.
// Pe pagina principală rulează după app.js, deci limba (<html lang>) și adresa sunt deja stabilite.
(() => {
  const T = window.HN_I18N({ n: (x) => x, de: () => '', ord: (x) => x });
  const lang = () => (document.documentElement.lang === 'en' ? 'en' : 'ro');
  const t = (k) => { const v = T[lang()][k] ?? T.ro[k] ?? k; return typeof v === 'string' ? v : k; };
  const $ = (s, el = document) => el.querySelector(s);
  const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- statistici de trafic proprii (api/hit.js) ----------
  // Fără cookie-uri și fără date personale: pagina, de unde a venit vizitatorul, limba și lățimea ecranului.
  // Nu numărăm vizitele noastre (dashboard-ul de admin setează hn_notrack) și nici browserele automate.
  const NOTRACK = (() => { try { return localStorage.getItem('hn_notrack') === '1'; } catch { return false; } })();
  function beacon(data) {
    if (NOTRACK || navigator.webdriver || !/^https?:$/.test(location.protocol)) return;
    const body = JSON.stringify(data);
    try {
      if (!navigator.sendBeacon?.('/api/hit', body)) fetch('/api/hit', { method: 'POST', body, keepalive: true }).catch(() => {});
    } catch {}
  }
  window.HN_BEACON = beacon; // app.js îl folosește pentru mesajele trimise din formularul de contact
  {
    const q = new URLSearchParams(location.search);
    beacon({ p: location.pathname, r: document.referrer, s: q.get('utm_source') || q.get('ref') || '', l: lang(), w: innerWidth });
  }

  // ---------- antet: fundal la scroll ----------
  const nav = $('.nav');
  const onScroll = () => nav.classList.toggle('is-scrolled', scrollY > 40);
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();
  const year = $('#year');
  if (year) year.textContent = new Date().getFullYear();

  // ---------- secțiunea curentă, marcată în meniu ----------
  const sameLinks = () => [...document.querySelectorAll('.nav__links a, .mnav__links a')].filter((a) => a.getAttribute('href').startsWith('#'));
  let current = '';
  const mark = () => sameLinks().forEach((a) => {
    if (a.getAttribute('href') === `#${current}`) a.setAttribute('aria-current', 'location');
    else if (a.getAttribute('aria-current') === 'location') a.removeAttribute('aria-current');
  });
  const sections = [...new Set(sameLinks().map((a) => document.getElementById(a.getAttribute('href').slice(1))).filter(Boolean))];
  if (sections.length && 'IntersectionObserver' in window) {
    const visible = new Map();
    const spy = new IntersectionObserver((entries) => {
      entries.forEach((e) => visible.set(e.target.id, e.isIntersecting));
      // prima secțiune (în ordinea paginii) care trece prin banda din mijlocul ecranului
      current = sections.find((s) => visible.get(s.id))?.id || '';
      mark();
    }, { rootMargin: '-45% 0px -50% 0px' });
    sections.forEach((s) => spy.observe(s));
  }

  // ---------- meniul de pe telefon (☰): ecran întreg, construit din linkurile antetului ----------
  const burger = $('#burger');
  let menu;
  function buildMenu() {
    menu = document.createElement('dialog');
    menu.className = 'mnav';
    menu.id = 'mnav';
    document.body.append(menu);
    menu.addEventListener('click', (e) => {
      if (e.target.closest('.mnav__close')) return closeMenu();
      const langBtn = e.target.closest('.mnav__lang');
      if (langBtn && langBtn.tagName === 'BUTTON') {
        $('#lang')?.click(); // pagina principală schimbă limba pe loc
        return closeMenu();
      }
      const a = e.target.closest('a');
      if (!a) return;
      const href = a.getAttribute('href');
      if (!href.startsWith('#')) return closeMenu(); // altă pagină: navigarea merge normal
      e.preventDefault();
      closeMenu(() => {
        const target = document.getElementById(href.slice(1));
        target?.scrollIntoView({ behavior: REDUCE ? 'auto' : 'smooth' });
        history.pushState(null, '', href);
      });
    });
    menu.addEventListener('cancel', (e) => { e.preventDefault(); closeMenu(); }); // Esc
  }
  function fillMenu() {
    const links = [...document.querySelectorAll('.nav__links a')];
    const contact = $('.nav__right .btn');
    const langEl = $('#lang');
    const isBtn = langEl?.tagName === 'BUTTON';
    menu.setAttribute('aria-label', t('nav.menu'));
    menu.innerHTML = `
      <div class="wrap mnav__top">
        <a class="nav__brand" href="${$('.nav__brand').getAttribute('href')}"><span class="nav__mono">HN</span> Horia Nedelcu</a>
        <button class="mnav__close" type="button" aria-label="${t('nav.close')}"><span></span><span></span></button>
      </div>
      <nav class="wrap mnav__links" aria-label="${t('nav.menu')}"></nav>
      <div class="wrap mnav__foot"></div>`;
    const list = $('.mnav__links', menu);
    links.forEach((a, i) => {
      const c = a.cloneNode(true);
      c.removeAttribute('data-i18n');
      c.style.setProperty('--i', i);
      list.append(c);
    });
    const foot = $('.mnav__foot', menu);
    if (contact) {
      const c = contact.cloneNode(true);
      c.classList.remove('btn--sm');
      c.removeAttribute('data-i18n');
      foot.append(c);
    }
    if (langEl) {
      const l = document.createElement(isBtn ? 'button' : 'a');
      l.className = 'mnav__lang';
      if (isBtn) l.type = 'button';
      else l.href = langEl.getAttribute('href');
      l.textContent = langEl.textContent.trim() === 'RO' ? 'Română' : 'English';
      l.lang = langEl.textContent.trim() === 'RO' ? 'ro' : 'en';
      foot.append(l);
    }
    mark();
  }
  function openMenu() {
    if (!menu) buildMenu();
    fillMenu();
    menu.classList.remove('is-closing');
    menu.showModal();
    document.documentElement.classList.add('menu-open');
    burger.setAttribute('aria-expanded', 'true');
    $('.mnav__close', menu).focus();
  }
  function closeMenu(after) {
    if (!menu?.open) return after?.();
    const done = () => {
      menu.close();
      menu.classList.remove('is-closing');
      document.documentElement.classList.remove('menu-open');
      burger.setAttribute('aria-expanded', 'false');
      after?.();
    };
    if (REDUCE) return done();
    menu.classList.add('is-closing');
    setTimeout(done, 160);
  }
  burger?.addEventListener('click', openMenu);
  // dacă ecranul se lărgește (rotire tabletă), meniul de telefon nu mai are rost
  matchMedia('(min-width: 881px)').addEventListener?.('change', (e) => { if (e.matches) closeMenu(); });

  // ---------- formularul de antrenament (trimis la /api/training: se salvează, apoi pleacă notificările) ----------
  const tf = $('#tform');
  if (!tf) return;
  // Ce scrie vizitatorul e tratat ca text simplu (aceleași reguli ca la formularul de contact și ca pe server)
  const INVISIBLE = [[0x00, 0x08], [0x0b, 0x0c], [0x0e, 0x1f], [0x7f, 0x9f], [0x200b, 0x200f], [0x2028, 0x202e], [0x2060, 0x2069], [0xfeff, 0xfeff]];
  const visible = (ch) => { const n = ch.codePointAt(0); return !INVISIBLE.some(([a, b]) => n >= a && n <= b); };
  const clean = (s, max, multiline = false) => {
    let v = [...String(s ?? '').normalize('NFC').replace(/\r\n?/g, '\n')].filter((ch) => ch === '\n' || ch === '\t' || visible(ch)).join('');
    v = multiline ? v.replace(/\t/g, ' ').replace(/\n{4,}/g, '\n\n\n') : v.replace(/\s+/g, ' ');
    return v.replace(/<\/?[a-z!?][^>]*>/gi, '').trim().slice(0, max);
  };
  const EMAIL = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,24}$/;
  // Telefonul în format internațional, ca pe server: 07xx xxx xxx devine +407xxxxxxxx
  const phoneNorm = (s) => {
    let v = String(s ?? '').replace(/[^\d+]/g, '');
    if (v.startsWith('00')) v = `+${v.slice(2)}`;
    else if (/^0\d{9}$/.test(v)) v = `+40${v.slice(1)}`;
    else if (/^40\d{9}$/.test(v)) v = `+${v}`;
    return /^\+\d{8,15}$/.test(v) ? v : '';
  };
  let tStart = 0, tSent = false;
  const markInvalid = (bad) => tf.querySelectorAll('[data-field]').forEach((el) => el.classList.toggle('is-invalid', Boolean(bad[el.dataset.field])));
  tf.addEventListener('focusin', () => { tStart ||= Date.now(); });
  // corectarea unui câmp îi scoate marcajul roșu
  tf.addEventListener('input', (e) => e.target.closest('.is-invalid')?.classList.remove('is-invalid'));
  tf.addEventListener('submit', async (e) => {
    e.preventDefault();
    const st = $('#tform-status');
    const raw = new FormData(tf);
    const d = {
      name: clean(raw.get('name'), 100),
      phone: phoneNorm(raw.get('phone')),
      email: clean(raw.get('email'), 254).replace(/\s/g, ''),
      level: String(raw.get('level') ?? ''),
      format: String(raw.get('format') ?? ''),
      when: raw.getAll('when').map(String),
      goals: raw.getAll('goals').map(String),
      message: clean(raw.get('message'), 2000, true),
      consent: raw.get('consent') === 'on',
      lang: lang(),
    };
    const bad = { name: d.name.length < 2, phone: !d.phone, email: !EMAIL.test(d.email), level: !d.level, format: !d.format, when: !d.when.length, consent: !d.consent };
    markInvalid(bad);
    st.className = 'tform__status';
    if (Object.values(bad).some(Boolean)) {
      st.textContent = t('tf.invalid'); st.classList.add('is-err');
      tf.querySelector('.is-invalid input, .is-invalid textarea')?.focus();
      return;
    }
    if (tSent) { st.textContent = t('tf.rate'); return; }
    // capcanele pentru roboți le verifică serverul (căsuța ascunsă și timpul de completare)
    d.botcheck = raw.get('botcheck') ? '1' : '';
    d.t = tStart ? Date.now() - tStart : 0;
    const btn = tf.querySelector('button[type=submit]');
    btn.disabled = true; st.textContent = t('tf.sending');
    try {
      const r = await fetch('/api/training', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d) });
      const j = await r.json().catch(() => ({}));
      if (r.status === 429) { st.textContent = t('tf.rate'); return; }
      if (r.status === 400 && Array.isArray(j.fields)) {
        markInvalid(Object.fromEntries(j.fields.map((k) => [k, true])));
        st.textContent = t('tf.invalid'); st.classList.add('is-err');
        return;
      }
      if (!r.ok || !j.ok) throw new Error(j.error || r.status);
      tSent = true; tStart = 0;
      tf.reset();
      st.textContent = t('tf.ok'); st.classList.add('is-ok');
    } catch {
      st.textContent = t('tf.err'); st.classList.add('is-err');
    } finally { btn.disabled = false; }
  });
})();
