// CleanCave UI kit: a single requestAnimationFrame motion engine plus the
// custom controls (select, date, time, toast, confirm) that replace the
// browser-native widgets. Native <select>/<input> elements stay in the DOM as
// the source of truth so the app logic keeps reading and writing `.value`.
(function () {
  const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const prefersReduced = () => reducedQuery.matches;

  // ---------------------------------------------------------------- Motion
  // Every animated value lives under a key. Starting a new tween on a key
  // continues from wherever the previous one was, so charts glide from the
  // old value to the new one instead of redrawing.
  const tweens = new Map();
  const values = new Map();
  let frame = 0;

  const ease = {
    out: t => 1 - Math.pow(1 - t, 3),
    outBack: t => { const c = 1.4; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); },
    inOut: t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
    expo: t => (t === 1 ? 1 : 1 - Math.pow(2, -10 * t))
  };

  function tick(now) {
    tweens.forEach((tw, key) => {
      if (now < tw.start) return;
      const p = Math.min(1, (now - tw.start) / tw.dur);
      const v = tw.from + (tw.to - tw.from) * tw.ease(p);
      values.set(key, v);
      tw.onUpdate(v);
      if (p >= 1) { tweens.delete(key); tw.resolve(); }
    });
    // Per-frame simulations (e.g. the login dust) share this same loop.
    const dt = Math.min(0.05, (now - (lastNow || now)) / 1000);
    lastNow = now;
    frameCallbacks.forEach(cb => { if (cb(now, dt) === false) frameCallbacks.delete(cb); });
    frame = (tweens.size || frameCallbacks.size) ? requestAnimationFrame(tick) : 0;
    if (!frame) lastNow = 0;
  }

  const frameCallbacks = new Set();
  let lastNow = 0;
  // Registers a callback run on every frame of the shared loop until it
  // returns false.
  function onFrame(cb) {
    frameCallbacks.add(cb);
    if (!frame) frame = requestAnimationFrame(tick);
    return () => frameCallbacks.delete(cb);
  }

  function to(key, target, opts = {}) {
    const running = tweens.get(key);
    if (running) running.resolve();
    const hasFrom = typeof opts.from === 'number';
    const from = hasFrom ? opts.from : (values.has(key) ? values.get(key) : 0);
    const onUpdate = opts.onUpdate || (() => {});
    if (prefersReduced() || (from === target && !hasFrom)) {
      tweens.delete(key);
      values.set(key, target);
      onUpdate(target);
      return Promise.resolve();
    }
    return new Promise(resolve => {
      onUpdate(from);
      values.set(key, from);
      tweens.set(key, {
        from, to: target, onUpdate, resolve,
        start: performance.now() + (opts.delay || 0),
        dur: opts.dur || 700,
        ease: opts.ease || ease.out
      });
      if (!frame) frame = requestAnimationFrame(tick);
    });
  }

  function reset(prefix) {
    [...values.keys()].forEach(k => { if (k.startsWith(prefix)) values.delete(k); });
    [...tweens.keys()].forEach(k => { if (k.startsWith(prefix)) { tweens.get(k).resolve(); tweens.delete(k); } });
  }

  // Number counter bound to an element's text.
  function count(el, key, target, opts = {}) {
    if (!el) return Promise.resolve();
    const fmt = opts.format || (v => String(Math.round(v)));
    return to(key, target, { dur: 900, ...opts, onUpdate: v => { el.textContent = fmt(v); } });
  }

  const Motion = { to, count, reset, ease, onFrame, value: k => values.get(k), reduced: prefersReduced };

  // ---------------------------------------------------------------- Popover
  let openPopover = null;

  function closePopover(restoreFocus) {
    if (!openPopover) return;
    const p = openPopover;
    openPopover = null;
    p.el.remove();
    p.trigger.setAttribute('aria-expanded', 'false');
    if (p.onClose) p.onClose();
    if (restoreFocus) p.trigger.focus();
  }

  function placePopover(el, trigger) {
    const r = trigger.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const width = Math.max(r.width, el.offsetWidth);
    let left = Math.min(r.left, vw - width - 12);
    left = Math.max(12, left);
    const below = vh - r.bottom;
    el.style.minWidth = r.width + 'px';
    el.style.left = left + 'px';
    if (below < el.offsetHeight + 12 && r.top > below) {
      el.style.top = Math.max(12, r.top - el.offsetHeight - 6) + 'px';
      el.dataset.side = 'top';
    } else {
      el.style.top = (r.bottom + 6) + 'px';
      el.dataset.side = 'bottom';
    }
  }

  function showPopover(trigger, el, onClose) {
    closePopover(false);
    document.body.appendChild(el);
    placePopover(el, trigger);
    trigger.setAttribute('aria-expanded', 'true');
    openPopover = { el, trigger, onClose, at: performance.now() };
  }

  document.addEventListener('pointerdown', e => {
    if (!openPopover) return;
    if (openPopover.el.contains(e.target) || openPopover.trigger.contains(e.target)) return;
    closePopover(false);
  }, true);
  window.addEventListener('resize', () => closePopover(false));
  document.addEventListener('scroll', e => {
    if (openPopover && !openPopover.el.contains(e.target) && performance.now() - openPopover.at > 250) closePopover(false);
  }, true);

  // ---------------------------------------------------------------- Listbox
  // Shared by the select and the time picker. `source` provides options and
  // reads/writes the value of the hidden native element.
  let uid = 0;
  const chevron = '<svg class="cc-chevron" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function buildListbox(native, source) {
    const id = 'cc-lb-' + (++uid);
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'cc-field cc-select-trigger';
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    const labelEl = native.closest('label');
    if (labelEl) {
      const labelText = [...labelEl.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent.trim()).join(' ').trim();
      if (labelText) trigger.setAttribute('aria-label', labelText);
    } else if (native.getAttribute('aria-label')) {
      trigger.setAttribute('aria-label', native.getAttribute('aria-label'));
    }
    trigger.innerHTML = '<span class="cc-select-value"></span>' + chevron;
    native.insertAdjacentElement('afterend', trigger);
    native.classList.add('cc-native');
    native.tabIndex = -1;
    native.setAttribute('aria-hidden', 'true');

    const valueEl = trigger.querySelector('.cc-select-value');
    function refresh() {
      const opts = source.options();
      const current = opts.find(o => o.value === source.get());
      valueEl.textContent = current ? current.label : (source.placeholder || 'Elegir');
      valueEl.classList.toggle('is-placeholder', !current);
      trigger.disabled = !!source.disabled();
    }

    function open() {
      if (trigger.disabled) return;
      const opts = source.options();
      const list = document.createElement('ul');
      list.className = 'cc-popover cc-listbox';
      list.id = id;
      list.setAttribute('role', 'listbox');
      list.tabIndex = -1;
      const value = source.get();
      let active = Math.max(0, opts.findIndex(o => o.value === value));
      list.innerHTML = opts.map((o, i) => `
        <li role="option" id="${id}-${i}" data-index="${i}" class="cc-option${o.value === value ? ' is-selected' : ''}" aria-selected="${o.value === value}">
          <span>${escape(o.label)}</span>
          <svg class="cc-tick" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </li>`).join('');
      const items = [...list.children];
      const setActive = i => {
        active = (i + items.length) % items.length;
        items.forEach((li, j) => li.classList.toggle('is-active', j === active));
        list.setAttribute('aria-activedescendant', items[active].id);
        items[active].scrollIntoView({ block: 'nearest' });
      };
      const choose = i => {
        source.set(opts[i].value);
        refresh();
        closePopover(true);
      };
      list.addEventListener('click', e => {
        const li = e.target.closest('.cc-option');
        if (li) choose(Number(li.dataset.index));
      });
      list.addEventListener('pointermove', e => {
        const li = e.target.closest('.cc-option');
        if (li) setActive(Number(li.dataset.index));
      });
      list.addEventListener('keydown', e => {
        if (e.key === 'ArrowDown') { e.preventDefault(); setActive(active + 1); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(active - 1); }
        else if (e.key === 'Home') { e.preventDefault(); setActive(0); }
        else if (e.key === 'End') { e.preventDefault(); setActive(items.length - 1); }
        else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(active); }
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePopover(true); }
        else if (e.key === 'Tab') { closePopover(false); }
      });
      showPopover(trigger, list);
      if (items.length) setActive(active);
      list.focus({ preventScroll: true });
    }

    trigger.addEventListener('click', () => (openPopover && openPopover.trigger === trigger ? closePopover(true) : open()));
    trigger.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); open(); }
    });

    // Programmatic writes (`select.value = x`, `select.disabled = true`,
    // `select.innerHTML = ...`) must keep the custom trigger in sync.
    patchProperty(native, 'value', refresh);
    patchProperty(native, 'disabled', refresh);
    new MutationObserver(refresh).observe(native, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
    native.addEventListener('change', refresh);
    refresh();
    return { trigger, refresh };
  }

  function patchProperty(el, prop, after) {
    const proto = Object.getPrototypeOf(el);
    const desc = Object.getOwnPropertyDescriptor(proto, prop);
    if (!desc || !desc.set) return;
    Object.defineProperty(el, prop, {
      configurable: true,
      get() { return desc.get.call(this); },
      set(v) { desc.set.call(this, v); after(); }
    });
  }

  function fire(el) { el.dispatchEvent(new Event('change', { bubbles: true })); }

  function enhanceSelect(select) {
    if (select.dataset.ccEnhanced) return;
    select.dataset.ccEnhanced = '1';
    buildListbox(select, {
      options: () => [...select.options].map(o => ({ value: o.value, label: o.textContent })),
      get: () => select.value,
      set: v => { select.value = v; fire(select); },
      disabled: () => select.disabled,
      placeholder: select.dataset.placeholder
    });
  }

  // Time: 15-minute slots; a stored value outside the grid is kept as an option.
  function enhanceTime(input) {
    if (input.dataset.ccEnhanced) return;
    input.dataset.ccEnhanced = '1';
    const slots = [];
    for (let h = 0; h < 24; h++) for (let m = 0; m < 60; m += 15) slots.push(String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0'));
    buildListbox(input, {
      options: () => {
        const list = [{ value: '', label: 'Sin hora' }].concat(slots.map(s => ({ value: s, label: s })));
        if (input.value && !slots.includes(input.value)) list.push({ value: input.value, label: input.value });
        return list;
      },
      get: () => input.value,
      set: v => { input.value = v; fire(input); },
      disabled: () => input.disabled,
      placeholder: 'Sin hora'
    });
  }

  // ---------------------------------------------------------------- Date
  const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

  function formatDate(iso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return '';
    const [y, m, d] = iso.split('-').map(Number);
    return d + ' de ' + MONTHS[m - 1] + ' de ' + y;
  }

  function todayIso() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function addDays(iso, n) {
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(y, m - 1, d + n);
    return dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0');
  }

  function enhanceDate(input) {
    if (input.dataset.ccEnhanced) return;
    input.dataset.ccEnhanced = '1';
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'cc-field cc-select-trigger cc-date-trigger';
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.setAttribute('aria-expanded', 'false');
    const labelEl = input.closest('label');
    const labelText = labelEl ? [...labelEl.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent.trim()).join(' ').trim() : '';
    trigger.innerHTML = '<svg class="cc-cal-icon" viewBox="0 0 16 16" aria-hidden="true"><rect x="2.5" y="3.5" width="11" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M2.5 6.5h11M5.5 2v3M10.5 2v3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg><span class="cc-select-value"></span>';
    input.insertAdjacentElement('afterend', trigger);
    input.classList.add('cc-native');
    input.tabIndex = -1;
    const valueEl = trigger.querySelector('.cc-select-value');

    function refresh() {
      const text = formatDate(input.value);
      valueEl.textContent = text || 'Elegir fecha';
      valueEl.classList.toggle('is-placeholder', !text);
      trigger.setAttribute('aria-label', (labelText ? labelText + ': ' : '') + (text || 'sin fecha'));
      trigger.disabled = input.disabled;
    }

    function open() {
      let focus = input.value || todayIso();
      let month = focus.slice(0, 7);
      const pop = document.createElement('div');
      pop.className = 'cc-popover cc-datepicker';
      pop.setAttribute('role', 'dialog');
      pop.setAttribute('aria-label', 'Elegir fecha');

      function render() {
        const [y, m] = month.split('-').map(Number);
        const cells = calendarMonthGrid(month);
        const selected = input.value;
        const today = todayIso();
        pop.innerHTML = `
          <div class="cc-dp-head">
            <button type="button" class="cc-icon-btn" data-nav="-1" aria-label="Mes anterior"><svg viewBox="0 0 16 16"><path d="M10 3.5 5.5 8 10 12.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
            <span class="cc-dp-title" aria-live="polite">${MONTHS[m - 1]} ${y}</span>
            <button type="button" class="cc-icon-btn" data-nav="1" aria-label="Mes siguiente"><svg viewBox="0 0 16 16"><path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
          </div>
          <div class="cc-dp-grid" role="grid">
            ${WEEKDAY_LABELS_ES.map(d => `<span class="cc-dp-wd" aria-hidden="true">${d.slice(0, 2)}</span>`).join('')}
            ${cells.map(c => c.date ? `<button type="button" role="gridcell" tabindex="${c.date === focus ? 0 : -1}" data-date="${c.date}" class="cc-dp-day${c.date === selected ? ' is-selected' : ''}${c.date === today ? ' is-today' : ''}" aria-label="${formatDate(c.date)}" aria-selected="${c.date === selected}">${c.day}</button>` : '<span></span>').join('')}
          </div>`;
      }

      function moveFocus(iso) {
        focus = iso;
        if (iso.slice(0, 7) !== month) { month = iso.slice(0, 7); render(); }
        else pop.querySelectorAll('.cc-dp-day').forEach(b => { b.tabIndex = b.dataset.date === iso ? 0 : -1; });
        const btn = pop.querySelector(`[data-date="${iso}"]`);
        if (btn) btn.focus({ preventScroll: true });
      }

      pop.addEventListener('click', e => {
        const nav = e.target.closest('[data-nav]');
        if (nav) { month = shiftMonth(month, Number(nav.dataset.nav)); focus = month + '-01'; render(); return; }
        const day = e.target.closest('[data-date]');
        if (day) { input.value = day.dataset.date; fire(input); refresh(); closePopover(true); }
      });
      pop.addEventListener('keydown', e => {
        const k = e.key;
        if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); closePopover(true); return; }
        if (!e.target.dataset.date) return;
        const map = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
        if (map[k]) { e.preventDefault(); moveFocus(addDays(focus, map[k])); }
        else if (k === 'PageUp' || k === 'PageDown') {
          e.preventDefault();
          const nm = shiftMonth(month, k === 'PageUp' ? -1 : 1);
          moveFocus(nm + '-' + focus.slice(8, 10).replace(/^(3[01]|29)$/, '28'));
        }
      });
      render();
      showPopover(trigger, pop);
      const target = pop.querySelector('[tabindex="0"]') || pop.querySelector('.cc-dp-day');
      if (target) target.focus({ preventScroll: true });
    }

    trigger.addEventListener('click', () => (openPopover && openPopover.trigger === trigger ? closePopover(true) : open()));
    patchProperty(input, 'value', refresh);
    patchProperty(input, 'disabled', refresh);
    input.addEventListener('change', refresh);
    refresh();
  }

  // ---------------------------------------------------------------- Toast / confirm
  function toast(message, tone) {
    let host = document.getElementById('cc-toasts');
    if (!host) {
      host = document.createElement('div');
      host.id = 'cc-toasts';
      host.setAttribute('role', 'status');
      host.setAttribute('aria-live', 'polite');
      document.body.appendChild(host);
    }
    const t = document.createElement('div');
    t.className = 'cc-toast' + (tone ? ' is-' + tone : '');
    t.textContent = message;
    host.appendChild(t);
    setTimeout(() => { t.classList.add('is-leaving'); setTimeout(() => t.remove(), 260); }, 3800);
  }

  function confirmDialog(text, { confirmLabel = 'Eliminar', danger = true, title = '¿Seguro?' } = {}) {
    return new Promise(resolve => {
      const overlay = document.createElement('div');
      overlay.className = 'modal-overlay';
      overlay.innerHTML = `
        <div class="modal small-modal" role="alertdialog" aria-modal="true" aria-labelledby="cc-confirm-title">
          <h3 id="cc-confirm-title">${escape(title)}</h3>
          <p class="muted">${escape(text)}</p>
          <div class="modal-actions">
            <button type="button" class="btn ghost" data-r="0">Cancelar</button>
            <button type="button" class="btn ${danger ? 'danger' : 'primary'}" data-r="1">${escape(confirmLabel)}</button>
          </div>
        </div>`;
      const done = r => { overlay.remove(); resolve(r); };
      overlay.addEventListener('click', e => {
        if (e.target === overlay) return done(false);
        const b = e.target.closest('[data-r]');
        if (b) done(b.dataset.r === '1');
      });
      overlay.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); done(false); } });
      document.body.appendChild(overlay);
      overlay.querySelector('[data-r="1"]').focus();
    });
  }

  // ---------------------------------------------------------------- Modals
  // Modals are toggled through the `hidden` attribute by the app. Here we add
  // focus management, Escape to close and backdrop click to dismiss.
  const modalReturnFocus = new WeakMap();
  function watchModal(overlay) {
    const dialog = overlay.querySelector('.modal');
    if (dialog) {
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');
      const h = dialog.querySelector('h2, h3');
      if (h) { if (!h.id) h.id = overlay.id + '-title'; dialog.setAttribute('aria-labelledby', h.id); }
    }
    new MutationObserver(() => {
      if (!overlay.hidden) {
        modalReturnFocus.set(overlay, document.activeElement);
        closePopover(false);
        requestAnimationFrame(() => {
          const f = overlay.querySelector('input:not([type=hidden]):not(.cc-native):not([disabled]), textarea, .cc-select-trigger, button.btn.primary, button');
          if (f) f.focus({ preventScroll: true });
        });
      } else {
        const prev = modalReturnFocus.get(overlay);
        if (prev && document.contains(prev)) prev.focus({ preventScroll: true });
      }
    }).observe(overlay, { attributes: true, attributeFilter: ['hidden'] });
    overlay.addEventListener('mousedown', e => {
      if (e.target === overlay) dismissModal(overlay);
    });
  }

  function dismissModal(overlay) {
    const cancel = overlay.querySelector('[data-dismiss]');
    if (cancel) cancel.click(); else overlay.hidden = true;
  }

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      if (openPopover) { closePopover(true); return; }
      const open = [...document.querySelectorAll('.modal-overlay')].filter(m => !m.hidden && m.id);
      if (open.length) dismissModal(open[open.length - 1]);
      return;
    }
    if (e.key === 'Tab') {
      const open = [...document.querySelectorAll('.modal-overlay')].filter(m => !m.hidden);
      const top = open[open.length - 1];
      if (!top) return;
      const focusables = [...top.querySelectorAll('button:not([disabled]), input:not([disabled]):not(.cc-native):not([type=hidden]), textarea:not([disabled]), [tabindex="0"]')].filter(el => el.offsetParent !== null);
      if (!focusables.length) return;
      const first = focusables[0], last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      else if (!top.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    }
  });

  function escape(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function enhanceAll(root) {
    (root || document).querySelectorAll('select').forEach(enhanceSelect);
    (root || document).querySelectorAll('input[data-cc="date"]').forEach(enhanceDate);
    (root || document).querySelectorAll('input[data-cc="time"]').forEach(enhanceTime);
    (root || document).querySelectorAll('.modal-overlay[id]').forEach(m => { if (!m.dataset.ccWatched) { m.dataset.ccWatched = '1'; watchModal(m); } });
  }

  window.Motion = Motion;
  window.UI = { enhanceAll, enhanceSelect, toast, confirm: confirmDialog, closePopover, formatDate };
})();
