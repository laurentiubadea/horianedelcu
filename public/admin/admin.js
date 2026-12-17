// Dashboard-ul de admin: cererile de antrenament, traficul site-ului și notificările push.
// Rulează ca aplicație pe ecranul principal (PWA). Toate datele vin din /api/admin.
(() => {
  'use strict';

  // Vizitele noastre nu intră în statistici (și serverul le ignoră când există sesiune)
  try { localStorage.setItem('hn_notrack', '1'); } catch {}

  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const nf = new Intl.NumberFormat('ro-RO');

  const STATUS = { new: 'Nouă', contacted: 'Contactat', scheduled: 'Programat', closed: 'Închis' };
  const FILTERS = [
    ['open', 'De rezolvat', (r) => r.status === 'new' || r.status === 'contacted'],
    ['scheduled', 'Programate', (r) => r.status === 'scheduled'],
    ['closed', 'Închise', (r) => r.status === 'closed'],
    ['all', 'Toate', () => true],
  ];
  const L = {
    level: { start: 'Începător', months: 'Joacă de câteva luni', regular: 'Joacă regulat', tour: 'Joacă turnee' },
    format: { solo: 'Individual (1 la 1)', duo: '2 jucători', group: 'Grup (3–4)' },
    when: { morning: 'Dimineața (L–V)', evening: 'Seara (L–V)', weekend: 'Weekend' },
    goals: { tech: 'Tehnica loviturilor', tactics: 'Poziționare și tactică', net: 'Fileu și smash', tour: 'Pregătire de turneu' },
  };
  const lbl = (f, k) => L[f]?.[k] || k;
  const lbls = (f, ks) => (ks || []).map((k) => lbl(f, k)).join(', ');
  // +40733222111 → +40 733 222 111 (restul numerelor rămân cum au venit)
  const phone = (p) => String(p || '').replace(/^\+40(\d{3})(\d{3})(\d{3})$/, '+40 $1 $2 $3');

  // Lecțiile se scriu și se afișează mereu după ora României, oriunde ar fi telefonul
  const TZ = 'Europe/Bucharest';
  const lessonFmt = new Intl.DateTimeFormat('ro-RO', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const BUC = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const bucParts = (ms) => Object.fromEntries(BUC.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  const wallUTC = (p) => Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  // ms → „2026-12-11T18:00” pentru <input type="datetime-local">
  const toInput = (ms) => { const p = bucParts(ms); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`; };
  // „2026-12-11T18:00” (ora României) → ms
  function fromInput(v) {
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(v || ''));
    if (!m) return NaN;
    const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
    let ts = guess - (wallUTC(bucParts(guess)) - guess);
    const off = wallUTC(bucParts(ts)) - ts;
    ts = guess - off;
    return ts;
  }

  const state = { me: null, items: [], filter: 'open', loadedAt: 0, days: 30, stats: null, gdays: 28, seo: null, prog: null, progAt: 0 };
  const ALL_VIEWS = ['requests', 'program', 'stats', 'google', 'tour', 'settings'];

  /* ---------- API ---------- */
  async function api(op, data, query = '') {
    const opts = data === undefined
      ? { cache: 'no-store' }
      : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-HN': '1' }, body: JSON.stringify(data) };
    const r = await fetch(`/api/admin?op=${op}${query}`, { credentials: 'same-origin', ...opts });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401 && op !== 'login') { showLogin(); throw new Error('auth'); }
    if (!r.ok) throw Object.assign(new Error(j.error || `http ${r.status}`), { status: r.status, data: j });
    return j;
  }

  let toastT;
  function toast(text) {
    const t = $('#toast');
    t.textContent = text;
    t.classList.add('show');
    clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.remove('show'), 2600);
  }

  /* ---------- Navigare ---------- */
  const VIEWS = { cereri: 'requests', program: 'program', trafic: 'stats', google: 'google', turnee: 'tour', setari: 'settings' };
  function route() {
    if (!state.me) return;
    const h = location.hash.slice(1);
    const deep = h.match(/^r=([a-z0-9]+)$/);
    const view = deep ? 'requests' : VIEWS[h] || 'requests';
    for (const v of ALL_VIEWS) $(`#v-${v}`).hidden = v !== view;
    for (const a of document.querySelectorAll('.tabs a')) {
      if (a.dataset.view === view) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    if (view === 'requests') {
      if (deep) openRequest(deep[1]);
      else if (Date.now() - state.loadedAt > 20000) loadRequests();
    }
    if (view === 'program') loadProgram();
    if (view === 'stats') loadStats();
    if (view === 'google') loadSeo();
    if (view === 'tour') loadTour();
    if (view === 'settings') renderSettings();
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', route);

  function showLogin() {
    state.me = null;
    $('#boot').hidden = true;
    $('#tabs').hidden = true;
    $('#who').textContent = '';
    for (const v of ALL_VIEWS) $(`#v-${v}`).hidden = true;
    $('#v-login').hidden = false;
    setTimeout(() => $('#login [name=user]').focus(), 50);
  }

  function signedIn(me) {
    state.me = me;
    $('#boot').hidden = true;
    $('#v-login').hidden = true;
    $('#tabs').hidden = false;
    $('#who').textContent = me.user;
    registerSW();
    route();
  }

  $('#login').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const msg = $('#login-msg');
    const btn = f.querySelector('button');
    msg.textContent = '';
    btn.disabled = true;
    try {
      await api('login', { user: f.user.value, pass: f.pass.value });
      f.pass.value = '';
      signedIn(await api('me'));
    } catch (err) {
      msg.textContent = err.status === 429 ? 'Prea multe încercări. Mai încearcă peste 15 minute.' : err.status === 401 ? 'Utilizator sau parolă greșite.' : 'Nu merge acum. Verifică internetul și încearcă din nou.';
    } finally {
      btn.disabled = false;
    }
  });

  /* ---------- Cereri ---------- */
  const rtf = new Intl.RelativeTimeFormat('ro', { numeric: 'auto' });
  const dtf = new Intl.DateTimeFormat('ro-RO', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  function ago(ts) {
    const s = (Date.now() - ts) / 1000;
    if (s < 60) return 'acum';
    if (s < 3600) return rtf.format(-Math.round(s / 60), 'minute');
    if (s < 86400) return rtf.format(-Math.round(s / 3600), 'hour');
    if (s < 7 * 86400) return rtf.format(-Math.round(s / 86400), 'day');
    return dtf.format(ts);
  }

  async function loadRequests() {
    const btn = $('#refresh');
    btn.classList.add('spin');
    try {
      const { items } = await api('requests');
      state.items = items;
      state.loadedAt = Date.now();
      renderRequests();
    } catch (e) {
      if (e.message !== 'auth') toast('Nu s-au putut încărca cererile.');
    } finally {
      btn.classList.remove('spin');
    }
  }
  $('#refresh').addEventListener('click', loadRequests);

  function updateBadge() {
    const n = state.items.filter((r) => r.status === 'new').length;
    const c = $('#new-count');
    c.hidden = !n;
    c.textContent = n;
    if ('setAppBadge' in navigator) (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {});
  }

  function renderRequests() {
    updateBadge();
    $('#filters').innerHTML = FILTERS.map(([k, name, fn]) => `<button type="button" class="chip" data-f="${k}" aria-pressed="${state.filter === k}">${name} <b>${state.items.filter(fn).length}</b></button>`).join('');
    const fn = FILTERS.find(([k]) => k === state.filter)[2];
    const list = state.items.filter(fn);
    $('#list').innerHTML = list.length
      ? list.map(card).join('')
      : `<div class="empty">${state.items.length ? 'Nicio cerere aici.' : 'Încă nu a venit nicio cerere. Când vine una, primești notificare.'}</div>`;
  }

  $('#filters').addEventListener('click', (e) => {
    const b = e.target.closest('[data-f]');
    if (!b) return;
    state.filter = b.dataset.f;
    renderRequests();
  });

  function waLink(r) {
    const first = String(r.name || '').trim().split(/\s+/)[0];
    const text = r.slot && !r.cancelled
      ? `Salut, ${first}! Am primit rezervarea ta pentru ${lessonFmt.format(r.slot.start)} (${r.slot.title}). Ne vedem la Magic Smash Club!`
      : `Salut, ${first}! Am primit cererea ta de antrenament de pe horianedelcu.com.`;
    return `https://wa.me/${String(r.phone).replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;
  }

  function notifyLine(n) {
    if (!n) return '';
    const name = { email: 'email', confirm: 'confirmare', push: 'push', whatsapp: 'WhatsApp' };
    const mark = (v) => (String(v).startsWith('err') ? '✕' : v === 'skip' || v === 'none' ? '–' : '✓');
    return Object.entries(n).map(([k, v]) => `<span title="${esc(v)}">${name[k] || esc(k)} ${mark(v)}</span>`).join(' · ');
  }

  function card(r) {
    const meta = r.slot ? [r.manual ? 'Adăugat de voi' : 'Rezervare', r.slot.title].join(' · ') : [lbl('level', r.level), lbl('format', r.format)].filter(Boolean).join(' · ');
    const booked = r.slotId && !r.cancelled;
    return `<details class="req${r.status === 'new' ? ' is-new' : ''}" id="r-${esc(r.id)}" data-id="${esc(r.id)}">
  <summary>
    <div class="req-head"><span class="req-name">${esc(r.name)}</span><span class="pill pill--${esc(r.status)}">${STATUS[r.status] || esc(r.status)}</span></div>
    <div class="req-head"><span class="req-meta">${esc(meta)}</span><span class="req-time">${esc(ago(r.at))}</span></div>
    ${r.cancelled ? `<div class="req-lesson is-off">Rezervare anulată · ${esc(lessonFmt.format(r.slot.start))}</div>` : r.lessonAt ? `<div class="req-lesson">${r.slot ? 'Rezervat' : 'Lecție'}: ${esc(lessonFmt.format(r.lessonAt))}</div>` : ''}
  </summary>
  <div class="req-body">
    <div class="row">
      <a class="btn btn--wa" href="${esc(waLink(r))}" target="_blank" rel="noopener">WhatsApp</a>
      <a class="btn" href="tel:${esc(r.phone)}">Sună</a>
      ${r.email ? `<a class="btn" href="mailto:${esc(r.email)}?subject=${encodeURIComponent('Antrenament cu Horia Nedelcu')}">Email</a>` : ''}
    </div>
    <dl class="facts">
      <dt>Telefon</dt><dd>${esc(phone(r.phone))}</dd>
      ${r.email ? `<dt>Email</dt><dd>${esc(r.email)}</dd>` : ''}
      ${r.slot ? `<dt>Lecția</dt><dd>${esc(lessonFmt.format(r.slot.start))} · ${r.slot.min} min · ${esc(r.slot.title)}</dd>` : ''}
      ${r.level && r.slot ? `<dt>Nivel</dt><dd>${esc(lbl('level', r.level))}</dd>` : ''}
      ${r.when?.length ? `<dt>Disponibil</dt><dd>${esc(lbls('when', r.when))}</dd>` : ''}
      ${r.goals?.length ? `<dt>Obiective</dt><dd>${esc(lbls('goals', r.goals))}</dd>` : ''}
      <dt>${r.manual ? 'Adăugat' : 'Trimisă'}</dt><dd>${esc(dtf.format(r.at))} · ${r.manual ? `de ${esc(r.log?.[0]?.by || r.updatedBy || '')}` : `site ${r.lang === 'en' ? 'EN' : 'RO'}`}</dd>
    </dl>
    ${r.message ? `<p class="message">${esc(r.message)}</p>` : ''}
    <div class="status" role="group" aria-label="Status">
      ${Object.entries(STATUS).map(([k, v]) => `<button type="button" data-status="${k}" aria-pressed="${r.status === k}">${v}</button>`).join('')}
    </div>
    ${booked ? `<div class="lesson">
      <p class="small muted">Locul e ocupat în Program și lecția apare singură în Calendarul iPhone-ului. Dacă anulezi, locul se eliberează pe site.</p>
      <label class="check"><input type="checkbox" data-notify checked><span>Anunță clientul pe email</span></label>
      <div class="row"><button type="button" class="btn btn--danger" data-unbook-req>Anulează rezervarea</button><a class="btn btn--ghost" href="#program">Vezi în Program</a></div>
    </div>` : r.cancelled ? `<p class="small muted">Rezervarea a fost anulată${r.cancelled.by ? ` de ${esc(r.cancelled.by)}` : ''} pe ${esc(dtf.format(r.cancelled.at))}.${r.cancelMail ? ` Email de anulare: ${String(r.cancelMail).startsWith('err') ? 'nu a plecat' : 'trimis'}.` : ''}</p>` : `<div class="lesson">
      <label for="l-${esc(r.id)}">Lecția (apare singură în Calendarul iPhone-ului)</label>
      <div class="lesson-row">
        <input type="datetime-local" id="l-${esc(r.id)}" step="900" value="${r.lessonAt ? esc(toInput(r.lessonAt)) : ''}">
        <select aria-label="Durata">${[...new Set([60, 90, 120, r.lessonMin || 60])].sort((a, b) => a - b).map((m) => `<option value="${m}"${(r.lessonMin || 60) === m ? ' selected' : ''}>${m} min</option>`).join('')}</select>
      </div>
      <div class="row"><button type="button" class="btn btn--primary" data-lesson>Salvează lecția</button>${r.lessonAt ? '<button type="button" class="btn btn--ghost" data-unlesson>Anulează lecția</button>' : ''}</div>
    </div>`}
    <div class="note">
      <label for="n-${esc(r.id)}">Notă internă (doar voi o vedeți)</label>
      <textarea id="n-${esc(r.id)}" maxlength="2000" placeholder="ex. programat joi 18:00, teren 3">${esc(r.note)}</textarea>
      <div><button type="button" class="btn" data-save>Salvează nota</button></div>
    </div>
    <div class="req-foot">
      <span>Notificări: ${notifyLine(r.notify)}${r.updatedBy ? ` · modificat de ${esc(r.updatedBy)}` : ''}</span>
      <button type="button" class="btn btn--danger" data-delete>Șterge</button>
    </div>
  </div>
</details>`;
  }

  function openRequest(id) {
    const go = () => {
      let el = document.getElementById(`r-${id}`);
      if (!el && state.filter !== 'all') {
        state.filter = 'all';
        renderRequests();
        el = document.getElementById(`r-${id}`);
      }
      if (!el) return toast('Cererea nu mai există.');
      el.open = true;
      el.scrollIntoView({ block: 'start', behavior: 'smooth' });
    };
    loadRequests().then(go);
  }

  function replaceItem(item) {
    const i = state.items.findIndex((x) => x.id === item.id);
    if (i >= 0) state.items[i] = item;
  }

  $('#list').addEventListener('click', async (e) => {
    const box = e.target.closest('.req');
    if (!box) return;
    const id = box.dataset.id;
    const sBtn = e.target.closest('[data-status]');
    if (sBtn) {
      try {
        const { item } = await api('update', { id, status: sBtn.dataset.status });
        replaceItem(item);
        renderRequests();
        const el = document.getElementById(`r-${id}`);
        if (el) el.open = true;
        toast(`Status: ${STATUS[item.status]}`);
      } catch (err) {
        if (err.message !== 'auth') toast('Nu s-a putut salva.');
      }
      return;
    }
    const lBtn = e.target.closest('[data-lesson], [data-unlesson]');
    if (lBtn) {
      const clear = lBtn.hasAttribute('data-unlesson');
      const at = clear ? null : fromInput(box.querySelector('.lesson input').value);
      if (!clear && !Number.isFinite(at)) return toast('Alege ziua și ora lecției.');
      try {
        const { item } = await api('update', clear ? { id, lessonAt: null } : { id, lessonAt: at, lessonMin: Number(box.querySelector('.lesson select').value) });
        replaceItem(item);
        renderRequests();
        const el = document.getElementById(`r-${id}`);
        if (el) el.open = true;
        toast(clear ? 'Lecția a fost scoasă din calendar.' : `Lecție: ${lessonFmt.format(item.lessonAt)}. Apare în calendar.`);
      } catch (err) {
        if (err.message !== 'auth') toast(err.status === 400 ? 'Data lecției nu pare bună.' : 'Nu s-a putut salva.');
      }
      return;
    }
    if (e.target.closest('[data-unbook-req]')) {
      const r = state.items.find((x) => x.id === id);
      const notify = box.querySelector('[data-notify]')?.checked === true;
      if (!confirm(`Anulezi rezervarea lui ${r?.name || ''}? Locul se eliberează pe site${notify ? ' și primește un email de anulare' : ''}.`)) return;
      try {
        const { item } = await api('unbook', { id, notify });
        replaceItem(item);
        renderRequests();
        state.progAt = 0;
        toast('Rezervarea a fost anulată.');
      } catch (err) {
        if (err.message !== 'auth') toast(err.status === 400 ? 'Rezervarea era deja anulată.' : 'Nu s-a putut anula.');
      }
      return;
    }
    if (e.target.closest('[data-save]')) {
      try {
        const { item } = await api('update', { id, note: box.querySelector('textarea').value });
        replaceItem(item);
        toast('Nota a fost salvată.');
      } catch (err) {
        if (err.message !== 'auth') toast('Nu s-a putut salva.');
      }
      return;
    }
    if (e.target.closest('[data-delete]')) {
      const r = state.items.find((x) => x.id === id);
      if (!confirm(`Ștergi definitiv cererea lui ${r?.name || ''}? Datele lui dispar și nu se mai pot recupera.`)) return;
      try {
        await api('delete', { id });
        state.items = state.items.filter((x) => x.id !== id);
        renderRequests();
        toast('Cererea a fost ștearsă.');
      } catch (err) {
        if (err.message !== 'auth') toast('Nu s-a putut șterge.');
      }
    }
  });

  /* ---------- Program: orele care se pot rezerva de pe site ---------- */
  const SL = {
    format: { solo: 'Individual', duo: 'În doi', group: 'Grup' },
    level: { any: 'Orice nivel', beg: 'Începători', int: 'Intermediari', adv: 'Avansați' },
  };
  const SRC = { week: 'săptămânal', once: 'o singură dată', ical: 'din iPhone' };
  const WD = ['Luni', 'Marți', 'Miercuri', 'Joi', 'Vineri', 'Sâmbătă', 'Duminică'];
  const hm = new Intl.DateTimeFormat('ro-RO', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const dayHead = new Intl.DateTimeFormat('ro-RO', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });
  const shortDate = new Intl.DateTimeFormat('ro-RO', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const upper = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const kindOf = (s) => `${SL.format[s.format] || s.format} · ${SL.level[s.level] || s.level}`;
  const places = (n) => (n === 1 ? '1 loc' : `${n} locuri`);

  async function loadProgram(sync = false) {
    const btn = $('#p-refresh');
    btn.classList.add('spin');
    try {
      state.prog = await api('slots', undefined, sync ? '&sync=1' : '');
      state.progAt = Date.now();
      renderProgram();
    } catch (e) {
      if (e.message !== 'auth') toast('Nu s-a putut încărca programul.');
    } finally {
      btn.classList.remove('spin');
    }
  }
  $('#p-refresh').addEventListener('click', () => loadProgram());

  function renderProgram() {
    const p = state.prog;
    if (!p) return;
    // de azi încolo (lista de la server începe cu o săptămână în urmă)
    const today0 = fromInput(`${toInput(Date.now()).slice(0, 10)}T00:00`);
    const open = new Set([...document.querySelectorAll('.pslot[open]')].map((d) => d.dataset.id));
    const groups = new Map();
    for (const s of p.slots.filter((x) => x.start >= today0)) {
      const k = toInput(s.start).slice(0, 10);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(s);
    }
    $('#p-days').innerHTML = groups.size
      ? [...groups.values()].map((ss) => `<div class="pday"><h3>${esc(upper(dayHead.format(ss[0].start)))}</h3>${ss.map((s) => slotCard(s, open.has(s.id))).join('')}</div>`).join('')
      : '<div class="empty">Nicio oră în program în următoarele 6 săptămâni. Adaugă o oră săptămânală sau leagă Calendarul iPhone (mai jos).</div>';
    const range = (t) => [t.from && `din ${shortDate.format(new Date(`${t.from}T12:00:00Z`))}`, t.until && `până la ${shortDate.format(new Date(`${t.until}T12:00:00Z`))}`].filter(Boolean).join(', ');
    $('#p-tpls').innerHTML = p.tpls.length
      ? `<ul class="tpls">${p.tpls.map((t) => `<li data-tpl="${esc(t.id)}">
  <span class="tpl__day">${WD[t.wd - 1]}<b>${esc(t.time)}</b></span>
  <span class="tpl__main"><b>${esc(t.title || kindOf(t))}</b><small>${esc([`${t.min} min`, t.title ? kindOf(t) : '', places(t.cap), range(t)].filter(Boolean).join(' · '))}</small></span>
  <button type="button" class="btn btn--sm" data-tpl-edit>Editează</button>
</li>`).join('')}</ul>`
      : '<p class="muted small">Încă nicio oră săptămânală.</p>';
    renderIcal();
  }

  function slotCard(s, open) {
    const people = state.prog.people || {};
    const who = (s.booked || []).map((id) => ({ id, ...(people[id] || { name: '(cerere ștearsă)' }) }));
    const past = s.end < Date.now();
    const full = s.n >= s.cap;
    const kind = [s.custom ? kindOf(s) : '', `${s.min} min`, SRC[s.src]].filter(Boolean).join(' · ');
    return `<details class="pslot${s.off ? ' is-off' : ''}${full ? ' is-full' : ''}${past ? ' is-past' : ''}" data-id="${esc(s.id)}"${open ? ' open' : ''}>
  <summary>
    <span class="pslot__time">${esc(hm.format(s.start))}<small>${esc(hm.format(s.end))}</small></span>
    <span class="pslot__main"><b>${esc(s.title)}</b><small>${esc(kind)}${s.off ? ' · <em>anulată</em>' : ''}</small>${who.length ? `<span class="pslot__who">${esc(who.map((w) => w.name).join(', '))}</span>` : ''}</span>
    <span class="pslot__n" aria-label="${s.n} din ${s.cap} locuri ocupate">${s.n}/${s.cap}</span>
  </summary>
  <div class="pslot__body">
    ${who.length ? `<ul class="people">${who.map((w) => `<li><a href="#r=${esc(w.id)}">${esc(w.name)}</a><span class="muted small">${esc(phone(w.phone))}${w.manual ? ' · adăugat de voi' : ''}</span>${past ? '' : `<button type="button" class="btn btn--sm btn--ghost" data-unbook="${esc(w.id)}">Scoate</button>`}</li>`).join('')}</ul>` : '<p class="muted small">Nimeni înscris încă.</p>'}
    ${s.note ? `<p class="small muted">Notă pe site: ${esc(s.note)}</p>` : ''}
    ${who.length && !past && !s.off ? '<label class="check"><input type="checkbox" data-notify checked><span>Dacă anulez, anunță clienții pe email</span></label>' : ''}
    <div class="row">
      ${!s.off && !past && !full ? '<button type="button" class="btn btn--sm btn--primary" data-add>+ Adaugă client</button>' : ''}
      ${s.src !== 'ical' ? `<button type="button" class="btn btn--sm" data-edit>${s.src === 'week' ? 'Editează (toate săptămânile)' : 'Editează'}</button>` : ''}
      ${s.off ? '<button type="button" class="btn btn--sm" data-on>Reactivează</button>' : past ? '' : '<button type="button" class="btn btn--sm btn--danger" data-off>Anulează ora asta</button>'}
    </div>
    ${s.src === 'ical' ? '<p class="small muted">Vine din Calendarul iPhone (LectiiApp): ora și titlul se schimbă de acolo.</p>' : ''}
  </div>
</details>`;
  }

  $('#p-days').addEventListener('click', async (e) => {
    const box = e.target.closest('.pslot');
    if (!box || e.target.closest('summary')) return;
    const s = state.prog?.slots.find((x) => x.id === box.dataset.id);
    if (!s) return;
    const notify = box.querySelector('[data-notify]')?.checked === true;
    if (e.target.closest('[data-add]')) return openBook(s);
    if (e.target.closest('[data-edit]')) {
      if (s.src === 'week') return openEditor('tpl', state.prog.tpls.find((t) => t.id === s.tplId));
      return openEditor('once', { id: s.onceId, start: s.start, format: s.format, level: s.level, min: s.min, cap: s.cap, title: s.custom ? s.title : '', note: s.note });
    }
    const un = e.target.closest('[data-unbook]');
    if (un) {
      const w = state.prog.people?.[un.dataset.unbook];
      if (!confirm(`Scoți pe ${w?.name || 'client'} de la ora ${hm.format(s.start)}? Locul se eliberează pe site${notify ? ' și primește un email de anulare' : ''}.`)) return;
      try {
        await api('unbook', { id: un.dataset.unbook, notify });
        state.loadedAt = 0;
        toast('Rezervarea a fost anulată.');
      } catch (err) {
        if (err.message !== 'auth') toast(err.status === 400 ? 'Rezervarea era deja anulată.' : 'Nu s-a putut anula.');
      }
      return loadProgram();
    }
    if (e.target.closest('[data-off]')) {
      const q = s.n
        ? `Anulezi ora de ${hm.format(s.start)} (${s.title})? ${s.n === 1 ? 'Rezervarea se anulează' : `Cele ${s.n} rezervări se anulează`}${notify ? ', iar clienții primesc email' : ''}.`
        : `Anulezi ora de ${hm.format(s.start)} (${s.title})? Dispare de pe site.`;
      if (!confirm(q)) return;
      try {
        const r = await api('slot-off', { id: s.id, off: true, notify });
        state.loadedAt = 0;
        toast(r.cancelled ? `Ora a fost anulată (${r.cancelled} ${r.cancelled === 1 ? 'rezervare anulată' : 'rezervări anulate'}).` : 'Ora a fost anulată.');
      } catch (err) {
        if (err.message !== 'auth') toast('Nu s-a putut anula.');
      }
      return loadProgram();
    }
    if (e.target.closest('[data-on]')) {
      try {
        await api('slot-off', { id: s.id, off: false });
        toast('Ora apare din nou pe site.');
      } catch (err) {
        if (err.message !== 'auth') toast('Nu s-a putut.');
      }
      return loadProgram();
    }
  });
  $('#p-tpls').addEventListener('click', (e) => {
    const li = e.target.closest('[data-tpl]');
    if (li && e.target.closest('[data-tpl-edit]')) openEditor('tpl', state.prog.tpls.find((t) => t.id === li.dataset.tpl));
  });

  // Fereastra pentru o oră: săptămânală (șablon) sau o singură dată
  const dSlot = $('#d-slot');
  const fSlot = $('#f-slot');
  const fv = (n) => fSlot.elements.namedItem(n);
  const CAP = { solo: 1, duo: 2, group: 4 };
  let editing = null;
  for (const d of document.querySelectorAll('dialog.sheet')) {
    d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-close]')) d.close(); });
  }
  function setSelect(sel, v) {
    const val = String(v);
    if (![...sel.options].some((o) => o.value === val)) sel.add(new Option(`${val} min`, val));
    sel.value = val;
  }
  function openEditor(kind, item) {
    editing = { kind, id: item?.id || '' };
    fSlot.reset();
    dSlot.dataset.kind = kind;
    dSlot.classList.toggle('is-edit', Boolean(item));
    $('#d-slot-title').textContent = item
      ? (kind === 'tpl' ? 'Editează ora săptămânală' : 'Editează ora')
      : (kind === 'tpl' ? 'Oră săptămânală nouă' : 'Oră nouă, o singură dată');
    const tomorrow = `${toInput(Date.now() + 86400000).slice(0, 10)}T18:00`;
    const v = item || { wd: 2, time: '18:00', format: 'group', level: 'any', min: 60, cap: 4, title: '', note: '', from: '', until: '' };
    fv('wd').value = String(v.wd || 2);
    fv('time').value = v.time || '18:00';
    fv('start').value = v.start ? toInput(v.start) : tomorrow;
    fv('format').value = v.format || 'group';
    fv('level').value = v.level || 'any';
    setSelect(fv('min'), v.min || 60);
    fv('cap').value = String(v.cap || CAP[v.format] || 1);
    fv('title').value = v.title || '';
    fv('note').value = v.note || '';
    fv('from').value = v.from || '';
    fv('until').value = v.until || '';
    $('#d-slot-msg').textContent = '';
    dSlot.showModal();
  }
  // formatul schimbă numărul obișnuit de locuri (individual 1, în doi 2, grup 4)
  fv('format').addEventListener('change', (e) => { fv('cap').value = String(CAP[e.target.value] || 1); });
  $('#p-add-week').addEventListener('click', () => openEditor('tpl'));
  $('#p-add-once').addEventListener('click', () => openEditor('once'));

  fSlot.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = $('#d-slot-msg');
    const data = {
      id: editing.id || undefined, format: fv('format').value, level: fv('level').value,
      min: Number(fv('min').value), cap: Number(fv('cap').value), title: fv('title').value, note: fv('note').value,
    };
    if (editing.kind === 'tpl') {
      Object.assign(data, { wd: Number(fv('wd').value), time: fv('time').value, from: fv('from').value, until: fv('until').value });
      if (!/^\d{2}:\d{2}$/.test(data.time)) return void (msg.textContent = 'Alege ora.');
    } else {
      data.start = fromInput(fv('start').value);
      if (!Number.isFinite(data.start)) return void (msg.textContent = 'Alege data și ora.');
    }
    if (!(data.cap >= 1 && data.cap <= 8)) return void (msg.textContent = 'Locuri: între 1 și 8.');
    const btn = fSlot.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      await api(editing.kind === 'tpl' ? 'tpl-save' : 'once-save', data);
      dSlot.close();
      toast('Salvat. Apare pe site imediat.');
      loadProgram();
    } catch (err) {
      if (err.message === 'auth') return;
      msg.textContent = err.status === 409
        ? `Ora are deja ${err.data?.n > 1 ? `${err.data.n} rezervări` : 'rezervări'}. Anulează-le întâi din listă sau păstrează ziua și ora (restul se poate schimba).`
        : err.status === 400 ? 'Verifică ziua, ora, durata și locurile.' : 'Nu s-a putut salva. Încearcă din nou.';
    } finally {
      btn.disabled = false;
    }
  });
  $('#d-slot-del').addEventListener('click', async () => {
    if (!editing?.id) return;
    const tpl = editing.kind === 'tpl';
    if (!confirm(tpl ? 'Ștergi ora săptămânală? Dispare din toate săptămânile viitoare.' : 'Ștergi ora asta din program?')) return;
    try {
      await api(tpl ? 'tpl-del' : 'once-del', { id: editing.id });
      dSlot.close();
      toast('Ora a fost ștearsă.');
      loadProgram();
    } catch (err) {
      if (err.message === 'auth') return;
      $('#d-slot-msg').textContent = err.status === 409
        ? 'Are rezervări în viitor. Anulează-le întâi din listă (butonul „Anulează ora asta”).'
        : 'Nu s-a putut șterge.';
    }
  });

  // Fereastra „Adaugă un client” într-o oră din program
  const dBook = $('#d-book');
  const fBook = $('#f-book');
  let bookSlot = null;
  function openBook(s) {
    bookSlot = s;
    fBook.reset();
    $('#d-book-slot').textContent = `${upper(dayHead.format(s.start))}, ${hm.format(s.start)} · ${s.title} · ${s.n}/${s.cap} ocupate`;
    $('#d-book-msg').textContent = '';
    dBook.showModal();
  }
  fBook.addEventListener('submit', async (e) => {
    e.preventDefault();
    const el = fBook.elements;
    const msg = $('#d-book-msg');
    const data = {
      slotId: bookSlot.id, name: el.namedItem('name').value, phone: el.namedItem('phone').value,
      email: el.namedItem('email').value.trim(), note: el.namedItem('note').value, confirm: el.namedItem('confirm').checked,
    };
    if (data.name.trim().length < 2) return void (msg.textContent = 'Scrie numele.');
    const btn = fBook.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      await api('book-admin', data);
      dBook.close();
      state.loadedAt = 0;
      toast(`${data.name.trim()} a fost adăugat în program.`);
      loadProgram();
    } catch (err) {
      if (err.message === 'auth') return;
      const f = err.data?.fields || [];
      msg.textContent = err.status === 409 ? (err.data?.error === 'again' ? 'Numărul ăsta e deja înscris la ora asta.' : 'Ora s-a umplut între timp.')
        : err.status === 404 ? 'Ora nu mai e în program.'
        : f.includes('phone') ? 'Telefonul nu pare bun (ex. 0733 222 111).'
        : f.includes('email') ? 'Emailul nu pare bun.'
        : 'Nu s-a putut adăuga.';
    } finally {
      btn.disabled = false;
    }
  });

  // Calendarul iPhone „LectiiApp”, legat prin linkul lui public
  function renderIcal() {
    const { url, status } = state.prog.ical || {};
    const input = $('#ical-url');
    if (document.activeElement !== input) input.value = url || '';
    $('#ical-sync').hidden = !url;
    $('#ical-off').hidden = !url;
    const n = state.prog.slots.filter((s) => s.src === 'ical' && s.start >= Date.now()).length;
    const st = $('#ical-state');
    st.className = 'ical-state';
    if (!url) {
      st.textContent = 'Neconectat. Leagă-l ca să poți pune ore în program direct din Calendarul iPhone.';
    } else if (status?.ok) {
      st.classList.add('is-ok');
      st.textContent = `✓ Conectat · ${n === 1 ? '1 oră viitoare' : `${n} ore viitoare`} din LectiiApp · verificat ${ago(status.at)}`;
    } else {
      st.classList.add('is-err');
      st.textContent = `Nu am putut citi calendarul${status?.err ? ` (${status.err})` : ''}. Verifică dacă „Calendar public” e încă pornit pe iPhone.`;
    }
  }
  $('#ical-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const url = $('#ical-url').value.trim();
    if (!url) return toast('Lipește întâi linkul.');
    const btn = e.currentTarget.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      const r = await api('ical-set', { url });
      toast(r.status?.ok ? 'Calendarul e legat.' : 'Salvat, dar calendarul nu răspunde încă.');
      loadProgram();
    } catch (err) {
      if (err.message !== 'auth') toast(err.status === 400 ? 'Linkul nu pare de la un calendar iCloud, Google sau Outlook.' : 'Nu s-a putut salva.');
    } finally {
      btn.disabled = false;
    }
  });
  $('#ical-sync').addEventListener('click', async (e) => {
    e.currentTarget.disabled = true;
    await loadProgram(true);
    e.currentTarget.disabled = false;
    toast('Sincronizat.');
  });
  $('#ical-off').addEventListener('click', async () => {
    if (!confirm('Deconectezi Calendarul iPhone? Orele din LectiiApp dispar de pe site (rezervările făcute rămân în Cereri).')) return;
    try {
      await api('ical-set', { url: '' });
      toast('Calendarul a fost deconectat.');
      loadProgram();
    } catch (err) {
      if (err.message !== 'auth') toast('Nu s-a putut.');
    }
  });

  /* ---------- Turnee (blocul „Următorul turneu” de pe site) ---------- */
  const TOUR_FIELDS = ['rptVideo', 'fipVideo', 'fipUrl', 'fipPartner'];
  const TOUR_LABEL = { rptVideo: 'linkul live Padel Tour', fipVideo: 'linkul live FIP', fipUrl: 'linkul turneului FIP' };
  const tourDayFmt = new Intl.DateTimeFormat('ro-RO', { day: 'numeric', month: 'short' });
  const tDay = (iso) => tourDayFmt.format(new Date(iso + 'T12:00:00'));
  function tourCard(title, d, empty) {
    if (d === undefined) return `<div class="card"><h2>${title}</h2><p class="muted">Sursa nu răspunde acum. Pe site rămâne ce era afișat.</p></div>`;
    if (!d) return `<div class="card"><h2>${title}</h2><p class="muted">${empty}</p></div>`;
    const tag = { live: 'Live', done: 'Încheiat', upcoming: 'Urmează' }[d.phase] || '';
    const divs = (d.divisions || [{ name: 'FIP', partner: d.partner, matches: d.matches || [] }]).map((x) => {
      const played = x.matches.filter((m) => m.res).length;
      return `<li>${esc(x.name)}${x.partner ? ` cu ${esc(x.partner)}` : ''} · ${x.matches.length ? `${played}/${x.matches.length} meciuri jucate` : 'meciurile nu sunt încă programate'}</li>`;
    }).join('');
    return `<div class="card"><h2>${title}<span class="tour-tag${d.phase === 'live' ? ' is-live' : ''}">${tag}</span></h2>
      <p><b>${esc(d.name)}</b></p>
      <p class="muted small">${esc(tDay(d.start))} – ${esc(tDay(d.end))}${d.city ? ` · ${esc(d.city)}` : ''}${d.video ? ' · cu link live' : ''}</p>
      <ul>${divs}</ul></div>`;
  }
  async function loadTour() {
    try {
      const { cfg, data } = await api('tour');
      $('#tour-now').innerHTML = tourCard('Romania Padel Tour', data.rpt, 'Niciun turneu la care e înscris acum.')
        + tourCard('FIP', data.fip, cfg.fipUrl
          ? 'Turneul pus mai jos apare pe site după următoarea verificare (se face de 3 ori pe zi).'
          : 'Niciun turneu FIP găsit în următoarele 60 de zile.');
      for (const k of TOUR_FIELDS) {
        const el = $(`#tour-${k}`);
        if (document.activeElement !== el) el.value = cfg[k] || '';
        el.removeAttribute('aria-invalid');
      }
      $('#tour-saved').textContent = cfg.at ? `Ultima salvare: ${ago(Date.parse(cfg.at))}${cfg.by ? ` (${cfg.by})` : ''}` : '';
    } catch (e) {
      if (e.message !== 'auth') toast('Nu s-au putut încărca turneele.');
    }
  }
  $('#tour-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.currentTarget.querySelector('[type=submit]');
    const data = Object.fromEntries(TOUR_FIELDS.map((k) => [k, $(`#tour-${k}`).value.trim()]));
    TOUR_FIELDS.forEach((k) => $(`#tour-${k}`).removeAttribute('aria-invalid'));
    btn.disabled = true;
    try {
      await api('tour-save', data);
      toast('Salvat. Pe site apare în câteva minute.');
      loadTour();
    } catch (err) {
      const bad = err.data?.fields || [];
      bad.forEach((k) => $(`#tour-${k}`)?.setAttribute('aria-invalid', 'true'));
      if (err.message !== 'auth') toast(bad.length ? `Nu pare bun: ${bad.map((k) => TOUR_LABEL[k] || k).join(', ')}.` : 'Nu s-a putut salva.');
    } finally {
      btn.disabled = false;
    }
  });

  /* ---------- Trafic ---------- */
  async function loadStats() {
    try {
      state.stats = await api('stats', undefined, `&days=${state.days}`);
      renderStats();
    } catch (e) {
      if (e.message !== 'auth') toast('Nu s-au putut încărca statisticile.');
    }
  }

  $('#range').addEventListener('click', (e) => {
    const b = e.target.closest('[data-days]');
    if (!b) return;
    state.days = Number(b.dataset.days);
    for (const x of $('#range').children) x.setAttribute('aria-pressed', x === b);
    loadStats();
  });

  const dayFmt = new Intl.DateTimeFormat('ro-RO', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const dayLong = new Intl.DateTimeFormat('ro-RO', { weekday: 'short', day: 'numeric', month: 'long', timeZone: 'UTC' });
  const asDate = (d) => new Date(`${d}T12:00:00Z`);
  let regionNames;
  try { regionNames = new Intl.DisplayNames(['ro'], { type: 'region' }); } catch {}
  const flag = (cc) => (/^[A-Z]{2}$/.test(cc) ? String.fromCodePoint(...[...cc].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)) : '🌐');
  const country = (cc) => (cc === '??' ? 'Necunoscut' : `${flag(cc)} ${regionNames?.of(cc) || cc}`);
  const page = (p) => ({ '/': 'Acasă (RO)', '/en': 'Home (EN)', '/antrenamente': 'Lecții (RO)', '/en/training': 'Lessons (EN)' })[p] || p;
  const lang = (l) => ({ ro: 'Română', en: 'Engleză' })[l] || l;

  function renderStats() {
    const s = state.stats;
    const t = s.totals;
    $('#kpis').innerHTML = [
      [t.uv, 'Vizitatori'],
      [t.pv, 'Pagini văzute'],
      [t.training, 'Cereri de antrenament'],
      [t.contact, 'Mesaje din formularul de contact'],
    ].map(([v, k]) => `<div class="kpi"><b>${nf.format(v)}</b><span>${k}</span></div>`).join('');

    drawChart(s.series);
    $('#chart-table').innerHTML = `<table><thead><tr><th>Zi</th><th>Vizitatori</th><th>Pagini</th><th>Cereri</th><th>Contact</th></tr></thead><tbody>${
      [...s.series].reverse().map((r) => `<tr><td>${esc(dayFmt.format(asDate(r.day)))}</td><td>${r.uv}</td><td>${r.pv}</td><td>${r.training}</td><td>${r.contact}</td></tr>`).join('')
    }</tbody></table>`;

    const block = (title, rows, fmt) => {
      const max = Math.max(1, ...rows.map((r) => r[1]));
      const body = rows.length
        ? `<ul class="toplist">${rows.map(([k, v]) => `<li><span class="lbl">${esc(fmt(k))}</span><span class="val">${nf.format(v)}</span><span class="meter"><i style="width:${Math.max(2, Math.round((v / max) * 100))}%"></i></span></li>`).join('')}</ul>`
        : '<p class="muted small">Încă nu sunt date.</p>';
      return `<div class="card"><h2>${title}</h2>${body}</div>`;
    };
    $('#tops').innerHTML = [
      block('De unde vin', s.sources, (k) => k),
      block('Țări', s.countries, country),
      block('Dispozitive', s.devices, (k) => k),
      block('Pagini', s.pages, page),
      block('Limba paginii', s.langs, lang),
    ].join('');
  }

  // Trafic: vizitatori pe zi
  function drawChart(series) {
    drawBars($('#chart'), series, {
      value: (r) => r.uv,
      label: `Vizitatori pe zi, ultimele ${series.length} zile`,
      tip: (r) => `<b>${esc(dayLong.format(asDate(r.day)))}</b><br>${nf.format(r.uv)} vizitatori · ${nf.format(r.pv)} pagini${r.training ? `<br>${r.training} ${r.training === 1 ? 'cerere' : 'cereri'} de antrenament` : ''}${r.contact ? `<br>${r.contact} ${r.contact === 1 ? 'mesaj' : 'mesaje'} contact` : ''}`,
    });
  }

  // Bare verticale, o singură serie, cu tooltip la atingere/hover
  function drawBars(el, series, o) {
    const W = el.clientWidth || 600;
    const H = el.clientHeight || 190;
    const pad = { t: 10, r: 4, b: 22, l: 30 };
    const iw = W - pad.l - pad.r;
    const ih = H - pad.t - pad.b;
    const max = Math.max(...series.map(o.value), 0);
    const step = niceStep(max);
    const top = Math.max(step * Math.ceil(max / step), step);
    const n = series.length;
    const slot = iw / n;
    const gap = 2;
    const bw = Math.max(1, slot - gap);
    const y = (v) => pad.t + ih - (v / top) * ih;
    const ticks = [];
    for (let v = 0; v <= top; v += step) ticks.push(v);
    const labelEvery = Math.ceil(n / 6);

    const bars = series.map((r, i) => {
      const x = pad.l + i * slot + gap / 2;
      const h = (o.value(r) / top) * ih;
      const rad = Math.min(4, bw / 2, h);
      // bară cu colțurile de sus rotunjite, ancorată pe axă
      const d = h <= 0 ? '' : `M${x},${pad.t + ih}V${pad.t + ih - h + rad}Q${x},${pad.t + ih - h} ${x + rad},${pad.t + ih - h}H${x + bw - rad}Q${x + bw},${pad.t + ih - h} ${x + bw},${pad.t + ih - h + rad}V${pad.t + ih}Z`;
      return `<path class="bar" data-i="${i}" d="${d}"/><rect class="hit" data-i="${i}" x="${pad.l + i * slot}" y="${pad.t}" width="${slot}" height="${ih}"/>`;
    }).join('');
    const xl = series.map((r, i) => ((n - 1 - i) % labelEvery === 0
      ? `<text x="${pad.l + i * slot + slot / 2}" y="${H - 6}" text-anchor="middle">${esc(dayFmt.format(asDate(r.day)))}</text>` : '')).join('');

    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.label)}">
  <g class="grid">${ticks.map((v) => `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}"/><text x="${pad.l - 6}" y="${y(v) + 4}" text-anchor="end">${nf.format(v)}</text>`).join('')}</g>
  <g>${bars}</g>
  <g class="axis">${xl}</g>
</svg><div class="tip" hidden></div>`;

    const tip = el.querySelector('.tip');
    const show = (i) => {
      const r = series[i];
      el.querySelectorAll('.bar').forEach((b) => b.classList.toggle('dim', Number(b.dataset.i) !== i));
      tip.hidden = false;
      tip.innerHTML = o.tip(r);
      const cx = pad.l + i * slot + slot / 2;
      const left = Math.min(Math.max(cx, tip.offsetWidth / 2), W - tip.offsetWidth / 2);
      tip.style.left = `${left}px`;
      // deasupra barei; dacă bara e aproape de margine, tooltip-ul rămâne în interiorul graficului
      tip.style.top = `${Math.max(y(o.value(r)), tip.offsetHeight + 6)}px`;
    };
    const hide = () => {
      tip.hidden = true;
      el.querySelectorAll('.bar').forEach((b) => b.classList.remove('dim'));
    };
    el.onpointermove = (e) => {
      const h = e.target.closest('.hit');
      if (h) show(Number(h.dataset.i));
    };
    el.onpointerdown = el.onpointermove;
    el.onpointerleave = hide;
  }

  function niceStep(max) {
    if (max <= 4) return 1;
    const raw = max / 4;
    const p = 10 ** Math.floor(Math.log10(raw));
    const m = raw / p;
    return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
  }

  let resizeT;
  window.addEventListener('resize', () => {
    clearTimeout(resizeT);
    resizeT = setTimeout(() => {
      if (state.stats && !$('#v-stats').hidden) drawChart(state.stats.series);
      if (state.seo?.series && !$('#v-google').hidden) drawSeoChart(state.seo.series);
    }, 150);
  });

  /* ---------- Google (Search Console) ---------- */
  async function loadSeo() {
    try {
      state.seo = await api('seo', undefined, `&days=${state.gdays}`);
      renderSeo();
    } catch (e) {
      if (e.message !== 'auth') $('#g-body').innerHTML = '<div class="card"><p class="muted">Nu s-au putut încărca datele Google. Încearcă din nou mai târziu.</p></div>';
    }
  }

  $('#g-range').addEventListener('click', (e) => {
    const b = e.target.closest('[data-days]');
    if (!b) return;
    state.gdays = Number(b.dataset.days);
    for (const x of $('#g-range').children) x.setAttribute('aria-pressed', x === b);
    loadSeo();
  });

  const pct = new Intl.NumberFormat('ro-RO', { maximumFractionDigits: 1 });
  const pos = (p) => (p == null ? '–' : pct.format(p));
  // https://horianedelcu.com/antrenamente → /antrenamente (apoi numele paginii, dacă îl știm)
  const gPage = (u) => { try { return page(new URL(u).pathname.replace(/\/$/, '') || '/'); } catch { return u; } };

  function drawSeoChart(series) {
    drawBars($('#g-chart'), series, {
      value: (r) => r.impressions,
      label: `Afișări în Google pe zi, ultimele ${series.length} zile`,
      tip: (r) => `<b>${esc(dayLong.format(asDate(r.day)))}</b><br>${nf.format(r.impressions)} afișări · ${nf.format(r.clicks)} ${r.clicks === 1 ? 'click' : 'clicuri'}${r.position != null ? `<br>poziția medie ${pos(r.position)}` : ''}`,
    });
  }

  function renderSeo() {
    const s = state.seo;
    const body = $('#g-body');
    if (!s.connected) {
      body.innerHTML = `<div class="card"><h2>Neconectat</h2><p class="muted">Search Console nu e legat încă de dashboard. După ce e conectat (pașii sunt în README, la „Google Search Console”), aici apar căutările cu care oamenii găsesc site-ul pe Google.</p></div>`;
      return;
    }
    if (s.error) {
      const why = {
        access: 'Contul de serviciu nu are acces la proprietate: trebuie adăugat ca utilizator în Search Console (Setări → Utilizatori și permisiuni).',
        site: 'Proprietatea din GSC_SITE nu există în Search Console.',
        auth: 'Cheia contului de serviciu (GSC_CREDENTIALS) nu e bună sau a fost ștearsă.',
        config: 'GSC_CREDENTIALS nu are formatul unei chei JSON de cont de serviciu.',
      }[s.error] || 'Google nu a răspuns. Mai încearcă peste câteva minute.';
      body.innerHTML = `<div class="card"><h2>Nu pot citi datele</h2><p class="muted">${esc(why)}</p></div>`;
      return;
    }
    const t = s.totals;
    const table = (rows, first, fmt) => (rows.length
      ? `<div class="scroll"><table class="gtable"><thead><tr><th>${first}</th><th>Clicuri</th><th>Afișări</th><th>Poz.</th></tr></thead><tbody>${
        rows.map((r) => `<tr><td>${esc(fmt(r.key))}</td><td>${nf.format(r.clicks)}</td><td>${nf.format(r.impressions)}</td><td>${pos(r.position)}</td></tr>`).join('')
      }</tbody></table></div>`
      : '<p class="muted small">Încă nu sunt date pentru perioada asta.</p>');
    body.innerHTML = `
      <div class="kpis">
        <div class="kpi"><b>${nf.format(t.clicks)}</b><span>Clicuri din Google</span></div>
        <div class="kpi"><b>${nf.format(t.impressions)}</b><span>Afișări în rezultate</span></div>
        <div class="kpi"><b>${pct.format(t.ctr)}%</b><span>Rata de click (CTR)</span></div>
        <div class="kpi"><b>${pos(t.position)}</b><span>Poziția medie</span></div>
      </div>
      <div class="card">
        <h2>Afișări în Google pe zi</h2>
        <div class="chart" id="g-chart"></div>
        <details class="table-view">
          <summary>Vezi ca tabel</summary>
          <div class="scroll"><table><thead><tr><th>Zi</th><th>Afișări</th><th>Clicuri</th><th>Poz.</th></tr></thead><tbody>${
            [...s.series].reverse().map((r) => `<tr><td>${esc(dayFmt.format(asDate(r.day)))}</td><td>${r.impressions}</td><td>${r.clicks}</td><td>${pos(r.position)}</td></tr>`).join('')
          }</tbody></table></div>
        </details>
      </div>
      <div class="card"><h2>Ce caută oamenii</h2>${table(s.queries, 'Căutare', (k) => k)}</div>
      <div class="card"><h2>Pagini</h2>${table(s.pages, 'Pagină', gPage)}</div>`;
    drawSeoChart(s.series);
  }

  /* ---------- Notificări push ---------- */
  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  let swReg = null;

  async function registerSW() {
    if (!('serviceWorker' in navigator) || swReg) return;
    try {
      swReg = await navigator.serviceWorker.register('/admin/sw.js', { scope: '/admin/' });
    } catch {}
  }

  navigator.serviceWorker?.addEventListener('message', (e) => {
    if (e.data?.type === 'refresh') loadRequests();
    if (e.data?.type === 'open' && e.data.hash) location.hash = e.data.hash;
  });

  const b64 = (s) => {
    const p = '='.repeat((4 - (s.length % 4)) % 4);
    const raw = atob((s + p).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(raw, (c) => c.charCodeAt(0));
  };

  async function currentSub() {
    await registerSW();
    if (!swReg?.pushManager) return null;
    return swReg.pushManager.getSubscription().catch(() => null);
  }

  async function renderSettings() {
    const me = state.me;
    $('#account').textContent = `Ești logat ca ${me.user}.`;
    $('#install-card').hidden = standalone;
    const ch = me.channels || {};
    $('#channels').innerHTML = [
      [ch.email, 'Email la contact@horianedelcu.com, cu toate detaliile (plus confirmare automată pentru cel care a trimis cererea)', 'Email: lipsește parola SMTP (Zoho) în setările Vercel'],
      [ch.push, 'Notificare pe telefon, pe dispozitivele unde ați activat notificările', 'Push: lipsesc cheile VAPID în setările Vercel'],
      [ch.whatsapp, 'Mesaj pe WhatsApp, doar cu „cerere nouă” și linkul spre această pagină', 'WhatsApp: încă neconectat (CallMeBot)'],
    ].map(([on, yes, no]) => `<li><span class="dot ${on ? 'on' : 'off'}" aria-hidden="true">${on ? '✓' : '–'}</span><span>${on ? yes : no}</span></li>`).join('');

    $('#cal-card').hidden = !me.calUrl;
    if (me.calUrl) $('#cal-sub').href = me.calUrl;

    const st = $('#push-state');
    const on = $('#push-on');
    const off = $('#push-off');
    const test = $('#push-test');
    on.hidden = off.hidden = test.hidden = true;
    if (!me.vapid) return void (st.textContent = 'Notificările nu sunt configurate încă pe server.');
    if (!('PushManager' in window) || !('serviceWorker' in navigator)) {
      st.textContent = isIOS && !standalone
        ? 'Pe iPhone, notificările merg doar din aplicația de pe ecranul principal. Urmează pașii de mai jos.'
        : 'Browserul acesta nu suportă notificări push.';
      return;
    }
    if (Notification.permission === 'denied') {
      st.textContent = 'Notificările sunt blocate pentru această aplicație. Le poți porni din Setările telefonului → Notificări → HN Admin.';
      return;
    }
    const sub = await currentSub();
    if (sub && Notification.permission === 'granted') {
      st.textContent = 'Active: primești o notificare la fiecare cerere nouă.';
      test.hidden = off.hidden = false;
    } else {
      st.textContent = 'Oprite pe acest dispozitiv.';
      on.hidden = false;
    }
  }

  // Linkul de calendar ca https:// (merge lipit și în Google Calendar sau Outlook, „Din URL”)
  $('#cal-copy').addEventListener('click', async () => {
    const url = String(state.me?.calUrl || '').replace(/^webcal:/, 'https:');
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      toast('Linkul a fost copiat.');
    } catch {
      prompt('Copiază linkul:', url);
    }
  });

  $('#push-on').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        toast('Fără permisiune nu putem trimite notificări.');
        return;
      }
      await registerSW();
      await navigator.serviceWorker.ready;
      const sub = await swReg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(state.me.vapid) });
      await api('subscribe', { sub: sub.toJSON() });
      toast('Notificările sunt active.');
    } catch (err) {
      if (err.message !== 'auth') toast('Nu s-au putut activa notificările.');
    } finally {
      btn.disabled = false;
      renderSettings();
    }
  });

  $('#push-off').addEventListener('click', async () => {
    try {
      const sub = await currentSub();
      if (sub) {
        await api('unsubscribe', { endpoint: sub.endpoint });
        await sub.unsubscribe();
      }
      toast('Notificările sunt oprite pe acest dispozitiv.');
    } catch (err) {
      if (err.message !== 'auth') toast('Nu s-a putut.');
    }
    renderSettings();
  });

  $('#push-test').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const { result } = await api('test', {});
      toast(result === 'none' ? 'Niciun dispozitiv abonat.' : 'Trimis. Ar trebui să apară în câteva secunde.');
    } catch (err) {
      if (err.message !== 'auth') toast('Testul nu a mers.');
    } finally {
      btn.disabled = false;
    }
  });

  $('#logout').addEventListener('click', async () => {
    try { await api('logout', {}); } catch {}
    state.items = [];
    showLogin();
  });

  // Când revii în aplicație, cererile se reîncarcă singure
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.me && !$('#v-requests').hidden && Date.now() - state.loadedAt > 20000) loadRequests();
    if (document.visibilityState === 'visible' && state.me && !$('#v-program').hidden && Date.now() - state.progAt > 20000) loadProgram();
  });

  /* ---------- Pornire ---------- */
  api('me').then(signedIn).catch((e) => {
    if (e.message === 'auth') return;
    $('#boot').textContent = e.status === 503 ? 'Baza de date nu e conectată încă.' : 'Nu merge acum. Verifică internetul și reîncarcă pagina.';
  });
})();
