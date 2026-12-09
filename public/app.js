const state = { me: null, currentWeekStart: null, weekData: null, swapContext: null, pendingComplete: null, lastActiveNav: 'dashboard', globalTasks: [], configureWeek: { assignments: [], pendingChanges: {} }, calendar: { month: null, today: null, todayMonth: null, events: [], dayViewDate: null, editingId: null, deletingId: null }, versus: { cards: [], armedDeleteId: null }, names: [] };

// Each household member owns one of the two brand colors (by member order),
// so the same person is the same color everywhere: wheel, avatars, bars.
const PERSON_COLORS = ['#2447C8', '#F26B1D', '#17774B', '#6B4FB8'];
const PERSON_SOFT = ['#DFE6FB', '#FDE7D8', '#DDF1E6', '#ECE6FA'];

function memberIndex(nameOrId) {
  const members = (state.me && state.me.members) || [];
  const i = members.findIndex(m => m.id === nameOrId || m.name === nameOrId);
  if (i >= 0) return i;
  let sum = 0;
  for (const c of String(nameOrId || '')) sum += c.charCodeAt(0);
  return sum % PERSON_COLORS.length;
}
function colorFor(nameOrId) { return PERSON_COLORS[memberIndex(nameOrId) % PERSON_COLORS.length]; }
function softFor(nameOrId) { return PERSON_SOFT[memberIndex(nameOrId) % PERSON_SOFT.length]; }
function personStyle(user) { return `--person:${colorFor(user.id || user.name)}`; }
function initials(name) {
  return name.trim().slice(0, 2).toUpperCase();
}
function formatDateTime(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('es-AR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
function avatarHtml(user, sizeClass) {
  if (user.avatar) {
    return `<span class="avatar ${sizeClass}" style="${personStyle(user)}"><img src="${user.avatar}" alt="${escapeHtml(user.name)}"></span>`;
  }
  return `<span class="avatar ${sizeClass}" style="${personStyle(user)}" aria-hidden="true">${escapeHtml(initials(user.name))}</span>`;
}
// Reemplaza un <span id="..."> existente por el avatar actualizado, conservando el id.
function setAvatarEl(id, user, sizeClass) {
  const el = document.getElementById(id);
  if (!el) return;
  el.outerHTML = avatarHtml(user, sizeClass).replace('<span', `<span id="${id}"`);
}

async function api(path, options = {}) {
  const res = await fetch('/api' + path, {
    headers: { 'Content-Type': 'application/json' },
    ...options
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Error de red');
  return data;
}

// ---------------- Login / tabs ----------------

function showAuthPanel(name) {
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
  document.querySelectorAll('.tab-panel').forEach(p => { p.classList.remove('active'); p.hidden = true; });
  const btn = document.querySelector(`.tab-btn[data-tab="${name}"]`);
  if (btn) btn.classList.add('active');
  const panel = document.querySelector(`.tab-panel[data-panel="${name}"]`);
  panel.classList.add('active');
  panel.hidden = false;
}

document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => showAuthPanel(btn.dataset.tab));
});

document.getElementById('btn-forgot').addEventListener('click', () => showAuthPanel('forgot'));
document.getElementById('btn-forgot-cancel').addEventListener('click', () => showAuthPanel('login'));

// Only one login (and one transition) at a time: a second tap, or the
// keyboard's "Go" plus a tap, must not start a second sign-in.
let loginInFlight = false;
document.getElementById('form-login').addEventListener('submit', async e => {
  e.preventDefault();
  if (loginInFlight) return;
  loginInFlight = true;
  const submitBtn = e.target.querySelector('button[type=submit]');
  // aria-busy instead of disabled: the card must keep its look, because it is
  // what turns into dust.
  if (submitBtn) submitBtn.setAttribute('aria-busy', 'true');
  const release = () => { loginInFlight = false; if (submitBtn) submitBtn.removeAttribute('aria-busy'); };
  const username = document.getElementById('login-username').value;
  const password = document.getElementById('login-password').value;
  const errEl = document.getElementById('login-error');
  errEl.textContent = '';
  // Plan the dust transition while the login request is in flight.
  const request = api('/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) });
  let planned;
  try { planned = LoginTransition.prepare(document.querySelector('.login-card')); } catch (_) { planned = Promise.resolve(null); }
  try {
    await request;
  } catch (err) {
    errEl.textContent = err.message;
    release();
    return;
  }
  const prepared = await planned;
  // Credentials are valid: play the dust-and-broom transition while the app
  // loads behind the login screen.
  LoginTransition.play(prepared, {
    card: document.querySelector('.login-card'),
    mark: document.querySelector('.login-mark'),
    brand: document.querySelector('.login-brand'),
    viewLogin: document.getElementById('view-login'),
    startApp: () => boot({ keepLogin: true }),
    onReveal: () => { if (state.me) loadDashboard({ intro: true }); },
    onDone: () => {
      document.getElementById('view-login').hidden = true;
      maybeShowIntro('dashboard', 700);
      release();
    }
  });
});

document.getElementById('form-forgot').addEventListener('submit', async e => {
  e.preventDefault();
  const errEl = document.getElementById('forgot-error');
  const okEl = document.getElementById('forgot-success');
  errEl.textContent = ''; okEl.textContent = '';
  try {
    const { hasEmail } = await api('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ username: document.getElementById('forgot-username').value })
    });
    okEl.textContent = hasEmail
      ? 'Si el usuario existe, le llegó un correo con el link para elegir una contraseña nueva.'
      : 'Ese usuario todavía no tiene un email de recuperación cargado en su perfil. Pedile que lo cargue primero.';
  } catch (err) {
    errEl.textContent = err.message;
  }
});

document.getElementById('form-register').addEventListener('submit', async e => {
  e.preventDefault();
  const errEl = document.getElementById('register-error');
  errEl.textContent = '';
  const body = {
    householdName: document.getElementById('reg-household').value,
    members: [
      { name: document.getElementById('reg-name1').value, username: document.getElementById('reg-user1').value, password: document.getElementById('reg-pass1').value },
      { name: document.getElementById('reg-name2').value, username: document.getElementById('reg-user2').value, password: document.getElementById('reg-pass2').value }
    ]
  };
  try {
    await api('/auth/register-household', { method: 'POST', body: JSON.stringify(body) });
    await boot();
  } catch (err) {
    errEl.textContent = err.message;
  }
});

document.getElementById('btn-logout').addEventListener('click', async () => {
  await api('/auth/logout', { method: 'POST' });
  location.reload();
});

document.getElementById('btn-logout-mobile').addEventListener('click', async () => {
  await api('/auth/logout', { method: 'POST' });
  location.reload();
});

// ---------------- Nav / páginas ----------------

// Pages that live inside the mobile "Más" sheet light up the "Más" tab.
const TABBAR_PAGES = ['dashboard', 'calendar', 'shopping-list', 'tasks'];

function showPage(pageId, navBtnPage) {
  if (!moduleOn(pageId)) { pageId = 'dashboard'; navBtnPage = 'dashboard'; }
  const target = document.getElementById('page-' + pageId);
  const changed = !target.classList.contains('active');
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active', 'entering'));
  target.classList.add('active');
  if (changed) {
    void target.offsetWidth;
    target.classList.add('entering');
    window.scrollTo({ top: 0 });
  }
  document.querySelectorAll('.nav-btn').forEach(b => {
    const on = !!navBtnPage && b.dataset.page === navBtnPage;
    b.classList.toggle('active', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  document.getElementById('tabbar-more').classList.toggle('active', !!navBtnPage && !TABBAR_PAGES.includes(navBtnPage));
  closeMoreSheet();
  if (navBtnPage) state.lastActiveNav = navBtnPage;
  if (pageId === 'dashboard' && changed && state.me) loadDashboard({ intro: true });
  if (pageId === 'tasks') loadTasks();
  if (pageId === 'global-tasks') { loadGlobalTasks(); loadGlobalTasksHistory(); }
  if (pageId === 'shopping-list') loadShoppingList();
  if (pageId === 'calendar') loadCalendar();
  if (pageId === 'versus') loadVersus();
  if (pageId === 'names') loadNames();
  if (pageId === 'history') loadHistoryWeeks();
  if (pageId === 'stats') loadStats();
  if (pageId === 'configure-week') loadConfigureWeek();
  if (pageId === 'settings') renderSettings();
  if (pageId === 'profile' && state.me) {
    setAvatarEl('profile-page-avatar', state.me.user, 'large');
    document.getElementById('recovery-email').value = state.me.user.recoveryEmail || '';
    document.getElementById('pwd-current').value = '';
    document.getElementById('pwd-new').value = '';
    document.getElementById('pwd-error').textContent = '';
    document.getElementById('pwd-success').textContent = '';
    document.getElementById('email-success').textContent = '';
    document.getElementById('avatar-error').textContent = '';
  }
  if (changed) maybeShowIntro(pageId);
}

document.querySelectorAll('.nav-btn').forEach(btn => {
  btn.addEventListener('click', () => showPage(btn.dataset.page, btn.dataset.page));
});

const moreSheet = document.getElementById('more-sheet');
const moreBtn = document.getElementById('tabbar-more');
function closeMoreSheet() {
  if (moreSheet.hidden) return;
  moreSheet.hidden = true;
  moreBtn.setAttribute('aria-expanded', 'false');
}
moreBtn.addEventListener('click', () => {
  moreSheet.hidden = !moreSheet.hidden;
  moreBtn.setAttribute('aria-expanded', String(!moreSheet.hidden));
  if (!moreSheet.hidden) {
    const first = moreSheet.querySelector('.nav-btn');
    if (first) first.focus();
  }
});
moreSheet.addEventListener('click', e => { if (e.target === moreSheet) closeMoreSheet(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !moreSheet.hidden) { closeMoreSheet(); moreBtn.focus(); } });

// ---------------- Household modules, settings and section intros ----------------

// Sections a household can switch on or off. "Semana en curso" is always on.
// Keep ids in sync with TOGGLEABLE_MODULES in db/modules.js.
const MODULES = [
  { id: 'configure-week', name: 'Configurar semana', icon: 'i-sliders', desc: 'Reasignar a mano las tareas de la semana.' },
  { id: 'global-tasks', name: 'Tareas globales', icon: 'i-house', desc: 'Arreglos, trámites y pendientes fuera de la rotación.' },
  { id: 'shopping-list', name: 'Lista de compra', icon: 'i-cart', desc: 'Lo que falta en casa, compartido.' },
  { id: 'calendar', name: 'Calendario', icon: 'i-cal', desc: 'Pagos, planes y salidas del hogar.' },
  { id: 'tasks', name: 'Configurar tareas', icon: 'i-list', desc: 'Las tareas que entran en la rotación semanal.' },
  { id: 'history', name: 'Histórico', icon: 'i-history', desc: 'Qué le tocó a cada uno en semanas anteriores.' },
  { id: 'stats', name: 'Estadísticas', icon: 'i-chart', desc: 'Números de las semanas ya cerradas.' },
  { id: 'versus', name: 'Versus', icon: 'i-vs', desc: 'Un tablero para picarse entre ustedes.' },
  { id: 'names', name: 'Nombres', icon: 'i-baby', desc: 'Sugerir y puntuar nombres entre todos.' }
];
const MODULE_IDS = MODULES.map(m => m.id);

function moduleOn(pageId) {
  const mods = state.me && state.me.household && state.me.household.modules;
  return !MODULE_IDS.includes(pageId) || !Array.isArray(mods) || mods.includes(pageId);
}

function isAdmin() {
  return !!(state.me && state.me.user.role === 'admin');
}

// Hides the navigation entries of switched-off sections everywhere (sidebar,
// tab bar and the "Más" sheet) and leaves a section that was just turned off.
function applyModules() {
  document.querySelectorAll('.nav-btn[data-page]').forEach(b => b.classList.toggle('is-off', !moduleOn(b.dataset.page)));
  document.querySelectorAll('.side-nav .nav-group').forEach(g => g.classList.toggle('is-off', !g.querySelector('.nav-btn:not(.is-off)')));
  const active = document.querySelector('.page.active');
  if (active && !moduleOn(active.id.replace('page-', ''))) showPage('dashboard', 'dashboard');
}

const SETTINGS_ERRORS = {
  not_admin: 'Solo un administrador puede hacer este cambio.',
  last_admin: 'El hogar necesita al menos un administrador.',
  invalid_module: 'Esa sección no existe.',
  invalid_role: 'Ese permiso no existe.',
  not_found: 'No encontramos a ese miembro.'
};
const settingsError = err => SETTINGS_ERRORS[err.message] || 'No se pudo guardar el cambio. Probá de nuevo.';

function renderSettings() {
  if (!state.me) return;
  const admin = isAdmin();
  document.getElementById('settings-modules-note').hidden = admin;
  const core = `
    <li class="module-row is-core">
      <span class="module-icon"><svg><use href="#i-week"/></svg></span>
      <span class="module-text"><strong>Semana en curso</strong><span>El reparto de la semana. Siempre activa.</span></span>
      <input type="checkbox" class="switch" checked disabled aria-label="Semana en curso, siempre activa">
    </li>`;
  document.getElementById('settings-modules').innerHTML = core + MODULES.map(m => `
    <li class="module-row">
      <span class="module-icon"><svg><use href="#${m.icon}"/></svg></span>
      <label class="module-text" for="mod-${m.id}"><strong>${m.name}</strong><span>${m.desc}</span></label>
      <input type="checkbox" class="switch" id="mod-${m.id}" data-module="${m.id}" ${moduleOn(m.id) ? 'checked' : ''} ${admin ? '' : 'disabled'}>
    </li>`).join('');

  const adminCount = state.me.members.filter(m => m.role === 'admin').length;
  document.getElementById('settings-members').innerHTML = state.me.members.map(m => {
    const isMe = m.id === state.me.user.id;
    const memberAdmin = m.role === 'admin';
    const lockedLast = memberAdmin && adminCount <= 1;
    const action = admin ? `
      <button type="button" class="btn ghost small" data-role-user="${m.id}" data-role="${memberAdmin ? 'member' : 'admin'}" ${lockedLast ? 'disabled title="El hogar necesita al menos un administrador"' : ''}>
        ${memberAdmin ? 'Quitar admin' : 'Hacer admin'}
      </button>` : '';
    return `
      <li class="member-row">
        ${avatarHtml(m, 'small')}
        <span class="member-text"><strong>${escapeHtml(m.name)}${isMe ? ' <span class="hint">(vos)</span>' : ''}</strong>
          <span class="role-badge ${memberAdmin ? 'is-admin' : ''}">${memberAdmin ? 'Administrador' : 'Miembro'}</span></span>
        ${action}
      </li>`;
  }).join('');
}

document.getElementById('settings-modules').addEventListener('change', async e => {
  const input = e.target.closest('input[data-module]');
  if (!input) return;
  const modules = [...document.querySelectorAll('#settings-modules input[data-module]:checked')].map(i => i.dataset.module);
  const name = MODULES.find(m => m.id === input.dataset.module).name;
  try {
    const { household } = await api('/household/modules', { method: 'PUT', body: JSON.stringify({ modules }) });
    state.me.household = household;
    applyModules();
    UI.toast(`${input.checked ? "Activaste" : "Desactivaste"} ${name} para todo el hogar.`);
  } catch (err) {
    input.checked = !input.checked;
    UI.toast(settingsError(err), 'error');
  }
});

document.getElementById('settings-members').addEventListener('click', async e => {
  const btn = e.target.closest('[data-role-user]');
  if (!btn) return;
  const member = state.me.members.find(m => m.id === btn.dataset.roleUser);
  const toAdmin = btn.dataset.role === 'admin';
  const isMe = member.id === state.me.user.id;
  if (!toAdmin) {
    const ok = await UI.confirm(
      isMe ? 'Vas a dejar de poder cambiar las secciones y los permisos del hogar.' : `${member.name} va a dejar de poder cambiar las secciones y los permisos del hogar.`,
      { title: isMe ? '¿Quitarte el permiso de administrador?' : `¿Quitarle el permiso a ${member.name}?`, confirmLabel: 'Quitar admin' }
    );
    if (!ok) return;
  }
  btn.disabled = true;
  try {
    const { members } = await api(`/household/members/${member.id}/role`, { method: 'PUT', body: JSON.stringify({ role: btn.dataset.role }) });
    state.me.members = members;
    const meNow = members.find(m => m.id === state.me.user.id);
    if (meNow) state.me.user.role = meNow.role;
    renderSettings();
    UI.toast(toAdmin ? `${member.name} ahora es administrador.` : `${member.name} ya no es administrador.`);
  } catch (err) {
    btn.disabled = false;
    UI.toast(settingsError(err), 'error');
  }
});

// First-visit guides: a short explanation the first time an account opens
// each section. Seen sections are stored on the account (POST /api/me/intros).
const INTROS = {
  dashboard: { icon: 'i-week', title: 'Semana en curso', text: 'Tu tablero de la semana: qué le toca a cada uno y cuánto falta para terminar.',
    points: ['Marcá tus tareas como hechas a medida que las terminás.', 'Si no podés con una, proponé un intercambio.', 'Cada domingo arranca una semana nueva y las tareas rotan.'] },
  'configure-week': { icon: 'i-sliders', title: 'Configurar semana', text: 'Reasigná a mano quién hace cada tarea pendiente de esta semana.',
    points: ['Al confirmar, le llega una propuesta a todo el hogar.', 'El cambio se aplica cuando todos la aceptan.'] },
  'global-tasks': { icon: 'i-house', title: 'Tareas globales', text: 'Lo que no entra en la rotación semanal: arreglos, trámites, compras grandes.',
    points: ['Cualquiera puede crearlas, cerrarlas o borrarlas.', 'Queda un registro de lo que se fue resolviendo.'] },
  'shopping-list': { icon: 'i-cart', title: 'Lista de compra', text: 'La lista compartida de lo que falta en casa.',
    points: ['Anotá algo apenas se termina.', 'Sacalo de la lista cuando lo compres.'] },
  calendar: { icon: 'i-cal', title: 'Calendario', text: 'Pagos, planes y salidas del hogar en un mismo lugar.',
    points: ['Tocá un día para ver lo que hay o crear un evento.'] },
  tasks: { icon: 'i-list', title: 'Configurar tareas', text: 'Las tareas que entran en la rotación semanal.',
    points: ['Desactivar una tarea conserva su historial.', 'Eliminarla la borra, pero lo ya hecho queda en el histórico.'] },
  history: { icon: 'i-history', title: 'Histórico', text: 'Qué le tocó a cada uno en las semanas anteriores.',
    points: ['Qué se hizo y cuándo.', 'Los intercambios de cada semana.'] },
  stats: { icon: 'i-chart', title: 'Estadísticas', text: 'Los números de las semanas ya cerradas.',
    points: ['Compará cuánto hizo cada uno.', 'La semana en curso no cuenta hasta que termina.'] },
  versus: { icon: 'i-vs', title: 'Versus', text: 'Un tablero para picarse entre ustedes.',
    points: ['Cada uno suma cartas sobre la otra persona.', 'Solo quien creó una carta puede borrarla.'] },
  names: { icon: 'i-baby', title: 'Nombres', text: 'Sugieran nombres y puntúenlos del 1 al 5.',
    points: ['Vetar un nombre lo manda al final, pero sigue visible.', 'Cada uno vota con su propia cuenta.'] },
  settings: { icon: 'i-gear', title: 'Configuración', text: 'Elegí qué secciones usa tu hogar.',
    points: ['Los administradores activan o desactivan secciones para todos.', 'También pueden dar o quitar el permiso de administrador.'] },
  profile: { icon: 'i-house', title: 'Mi perfil', text: 'Los datos de tu cuenta.',
    points: ['Cambiá tu foto y tu contraseña.', 'Agregá un email para recuperar la contraseña si la olvidás.'] }
};

let introOpen = false;
function maybeShowIntro(section, delay = 380) {
  setTimeout(() => {
    const me = state.me;
    const intro = INTROS[section];
    if (!me || !intro || introOpen) return;
    const seen = me.user.seenIntros;
    if (!Array.isArray(seen) || seen.includes(section)) return;
    if (!document.getElementById('view-login').hidden) return;
    if (!document.getElementById('page-' + section).classList.contains('active')) return;
    introOpen = true;
    seen.push(section);
    api('/me/intros', { method: 'POST', body: JSON.stringify({ section }) }).catch(() => {});

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay intro-overlay';
    overlay.innerHTML = `
      <div class="modal intro-modal" role="dialog" aria-modal="true" aria-labelledby="intro-title" aria-describedby="intro-text">
        <span class="intro-icon" aria-hidden="true"><svg><use href="#${intro.icon}"/></svg></span>
        <p class="page-kicker">Primera vez acá</p>
        <h3 id="intro-title">${intro.title}</h3>
        <p id="intro-text" class="intro-text">${intro.text}</p>
        <ul class="intro-points">${intro.points.map(p => `<li><svg aria-hidden="true"><use href="#i-check"/></svg><span>${p}</span></li>`).join('')}</ul>
        <div class="modal-actions"><button type="button" class="btn primary" data-intro-ok>Entendido</button></div>
      </div>`;
    const prevFocus = document.activeElement;
    const close = () => {
      overlay.remove();
      introOpen = false;
      if (prevFocus && document.contains(prevFocus)) prevFocus.focus({ preventScroll: true });
    };
    overlay.addEventListener('click', e => { if (e.target === overlay || e.target.closest('[data-intro-ok]')) close(); });
    overlay.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
    document.body.appendChild(overlay);
    overlay.querySelector('[data-intro-ok]').focus({ preventScroll: true });
  }, delay);
}

// ---------------- Version info / changelog ----------------

document.getElementById('version-info').addEventListener('click', () => {
  document.getElementById('changelog-modal').hidden = false;
});
document.getElementById('changelog-close').addEventListener('click', () => {
  document.getElementById('changelog-modal').hidden = true;
});

async function loadVersion() {
  try {
    const { current, versions } = await (await fetch('/version.json')).json();
    document.getElementById('current-version').textContent = current;
    document.getElementById('changelog-content').innerHTML = versions.map(v => `
      <div class="changelog-entry">
        <h4>${v.version} <span class="hint">${v.date}</span></h4>
        ${v.features.length ? '<p class="changelog-kind">Nuevo</p><ul>' + v.features.map(f => '<li>' + f + '</li>').join('') + '</ul>' : ''}
        ${v.fixes.length ? '<p class="changelog-kind">Correcciones</p><ul>' + v.fixes.map(f => '<li>' + f + '</li>').join('') + '</ul>' : ''}
      </div>
    `).join('');
  } catch {}
}

loadVersion();

document.getElementById('btn-clear-cache').addEventListener('click', async () => {
  const keys = await caches.keys();
  await Promise.all(keys.map(k => caches.delete(k)));
  if ('serviceWorker' in navigator) {
    const regs = await navigator.serviceWorker.getRegistrations();
    await Promise.all(regs.map(r => r.unregister()));
  }
  window.location.reload();
});

// ---------------- Boot ----------------

async function registerOneSignal(userId) {
  if (typeof window.OneSignalDeferred === 'undefined') return;
  window.OneSignalDeferred.push(async function(OneSignal) {
    try {
      OneSignal.User.setExternalId(userId);
      const subId = await OneSignal.User.PushSubscription.id;
      if (subId) {
        await api('/push/register', { method: 'POST', body: JSON.stringify({ oneSignalUserId: subId }) });
      }
    } catch {}
  });
}

async function boot(opts = {}) {
  try {
    const me = await api('/me');
    state.me = me;
    if (!opts.keepLogin) document.getElementById('view-login').hidden = true;
    document.getElementById('view-app').hidden = false;
    document.getElementById('household-name').textContent = me.household.name;
    document.getElementById('household-name-mobile').textContent = me.household.name;
    document.getElementById('current-user-name').textContent = me.user.name;
    setAvatarEl('profile-avatar', me.user, 'small');
    setAvatarEl('profile-avatar-mobile', me.user, 'small');
    applyModules();
    await loadNotifications();
    // During the login transition the dashboard intro starts when the broom
    // begins to reveal the app, not behind the curtain.
    if (!opts.keepLogin) {
      await loadDashboard({ intro: true });
      maybeShowIntro('dashboard', 900);
    }
    registerOneSignal(me.user.id);
  } catch (err) {
    document.getElementById('view-login').hidden = false;
    document.getElementById('view-app').hidden = true;
  }
}

// ---------------- Notifications ----------------

const notifBtn = document.getElementById('btn-notifications');
const notifPanel = document.getElementById('notifications-panel');
function setNotifPanel(open) {
  notifPanel.hidden = !open;
  notifBtn.setAttribute('aria-expanded', String(open));
}
notifBtn.addEventListener('click', async () => {
  setNotifPanel(notifPanel.hidden);
  if (!notifPanel.hidden) await loadNotifications();
});
document.addEventListener('pointerdown', e => {
  if (notifPanel.hidden) return;
  if (notifPanel.contains(e.target) || notifBtn.contains(e.target) || e.target.closest('.cc-popover, .modal-overlay')) return;
  setNotifPanel(false);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !notifPanel.hidden && !document.querySelector('.modal-overlay:not([hidden])')) { setNotifPanel(false); notifBtn.focus(); }
});

async function loadNotifications() {
  const { notifications } = await api('/notifications');
  const unread = notifications.filter(n => !n.read);
  document.getElementById('notif-dot').hidden = unread.length === 0;

  // Cargamos las propuestas semanas para poder mostrar el detalle de los
  // cambios en las notificaciones de tipo week_proposal.
  let proposals = {};
  try {
    const res = await api('/week-proposals');
    res.proposals.forEach(p => { proposals[p.id] = p; });
  } catch {}

  const panel = document.getElementById('notifications-panel');
  if (notifications.length === 0) {
    panel.innerHTML = '<div class="empty-state">Todavía no hay notificaciones.</div>';
    return;
  }

  panel.innerHTML = notifications.map(n => {
    const showSwapActions = n.type === 'swap_request' && !n.read;
    const isWeekProposal = n.type === 'week_proposal';
    const isWeekProposalResult = n.type === 'week_proposal_result';
    const wp = proposals[n.weekProposalId];

    // Botones aceptar/rechazar mientras la propuesta esté pendiente y el
    // usuario actual no haya votado (y no sea el proponente). NO depende de
    // si la notificación está leída: la propuesta vive en su propio estado.
    const isMyProposal = wp && wp.proposedByUserId === (state.me && state.me.user && state.me.user.id);
    const canRespond = isWeekProposal && wp && wp.status === 'pending' && !wp.myDecision && !isMyProposal;

    let detail = '';
    if (isWeekProposal && wp) {
      // Estado a mostrar: pendiente (con/sin mi voto) o cerrada.
      let stateLine = '';
      if (wp.status !== 'pending') {
        stateLine = `<div class="wp-progress ${wp.status === 'accepted' ? 'wp-ok' : 'wp-no'}">${wp.status === 'accepted' ? 'Aceptada: se aplicó la nueva configuración.' : 'Rechazada: la semana queda como estaba.'}</div>`;
      } else if (wp.myDecision) {
        stateLine = `<div class="wp-progress muted">Ya respondiste (${wp.myDecision === 'accept' ? 'aceptaste' : 'rechazaste'}). Te avisaremos cuando la propuesta se cierre.</div>`;
      }
      detail = `
        <div class="wp-detail">
          <div class="wp-meta">
            <strong>${wp.proposedByUserName}</strong> propuso reasignar ${wp.changes.length} tarea${wp.changes.length === 1 ? '' : 's'}:
          </div>
          <ul class="wp-changes">
            ${wp.changes.map(c => `<li><strong>${c.taskName}</strong> → ${c.toUserName}</li>`).join('')}
          </ul>
          ${wp.acceptedCount > 0 ? `<div class="wp-progress muted">${wp.acceptedCount} de ${wp.totalVoters} aceptaron.</div>` : ''}
          ${stateLine}
        </div>
      `;
    }

    return `
      <div class="notif-item${isWeekProposal ? ' week-proposal-notif' : ''}${n.read ? '' : ' is-unread'}">
        <div class="notif-top">
          ${n.read ? '' : '<span class="notif-unread-dot" aria-label="Sin leer"></span>'}
          <span class="notif-msg">${n.message}</span>
          ${n.read ? '' : `<button data-id="${n.id}" class="mark-read">Marcar leída</button>`}
        </div>
        ${detail}
        ${showSwapActions ? `
          <div class="notif-actions" data-swap-id="${n.swapRequestId}">
            <input type="text" class="swap-response-msg" placeholder="Mensaje de respuesta (opcional)">
            <button class="btn primary small swap-accept">Aceptar</button>
            <button class="btn ghost small swap-deny">Rechazar</button>
          </div>
        ` : ''}
        ${canRespond ? `
          <div class="notif-actions" data-proposal-id="${wp.id}">
            <button class="btn primary small wp-accept">Aceptar</button>
            <button class="btn ghost small wp-deny">Rechazar</button>
          </div>
        ` : ''}
      </div>
    `;
  }).join('');

  panel.querySelectorAll('.mark-read').forEach(b => {
    b.addEventListener('click', async () => {
      await api(`/notifications/${b.dataset.id}/read`, { method: 'POST' });
      await loadNotifications();
    });
  });

  panel.querySelectorAll('.notif-actions').forEach(box => {
    if (box.dataset.swapId) {
      const swapId = box.dataset.swapId;
      const input = box.querySelector('.swap-response-msg');
      box.querySelector('.swap-accept').addEventListener('click', () => respondSwap(swapId, 'accept', input.value));
      box.querySelector('.swap-deny').addEventListener('click', () => respondSwap(swapId, 'deny', input.value));
    } else if (box.dataset.proposalId) {
      const proposalId = box.dataset.proposalId;
      box.querySelector('.wp-accept').addEventListener('click', () => respondWeekProposal(proposalId, 'accept'));
      box.querySelector('.wp-deny').addEventListener('click', () => respondWeekProposal(proposalId, 'deny'));
    }
  });
}

async function respondSwap(swapId, decision, responseMessage) {
  try {
    await api(`/swaps/${swapId}/respond`, { method: 'POST', body: JSON.stringify({ decision, responseMessage }) });
    await loadNotifications();
    await loadDashboard();
  } catch (err) {
    UI.toast(err.message, 'error');
  }
}

// ---------------- Configurar semana ----------------

// Carga las tareas de la semana en curso con sus personas asignadas, para
// poder modificar manualmente el reparto. No aplica cambios: solo recolecta
// la configuración y la muestra.
async function loadConfigureWeek() {
  const weekStart = thisWeekStart();
  const [assignRes, proposalsRes] = await Promise.all([
    api('/assignments?weekStart=' + weekStart),
    api('/week-proposals').catch(() => ({ proposals: [] }))
  ]);
  const { all, currentUserId, byUser } = assignRes;

  const members = state.me.members;
  // Solo las tareas pendientes (una tarea ya hecha no se reasigna).
  const pending = all.filter(t => t.status === 'pending');
  state.configureWeek.assignments = pending;
  state.configureWeek.pendingChanges = {};

  const listEl = document.getElementById('configure-week-list');
  const actionsEl = document.getElementById('configure-week-actions');
  const statusEl = document.getElementById('configure-week-status');

  if (pending.length === 0) {
    listEl.innerHTML = '<div class="empty-state">No hay tareas pendientes esta semana para reasignar.</div>';
    actionsEl.hidden = true;
    statusEl.innerHTML = '';
    return;
  }

  // Solo bloqueamos la configuración cuando hay una propuesta pendiente que el
  // usuario actual todavía tiene que decidir (la creó otro integrante y no votó).
  // Si ya respondió, la propuesta es suya o está cerrada, no se muestra el
  // cartel "X propuso reasignar" y la configuración queda habilitada.
  const myId = state.me && state.me.user && state.me.user.id;
  const pendingProposal = proposalsRes.proposals.find(p =>
    p.weekStart === weekStart && p.status === 'pending' && !p.myDecision && p.proposedByUserId !== myId
  );
  const confirmBtn = document.getElementById('configure-week-confirm');
  if (pendingProposal) {
    statusEl.innerHTML = weekProposalCardHtml(pendingProposal);
    bindWeekProposalActions(statusEl);
    actionsEl.hidden = true;
  } else {
    statusEl.innerHTML = '';
    actionsEl.hidden = false;
    confirmBtn.disabled = false;
  }

  document.getElementById('configure-week-error').textContent = '';
  document.getElementById('configure-week-success').textContent = '';

  listEl.innerHTML = pending.map(a => {
    const current = a.assignedToUserId;
    const disabled = pendingProposal ? ' disabled' : '';
    return `
      <div class="configure-task-row" data-id="${a.id}">
        <div class="ctr-task">
          <span class="ctr-name">${escapeHtml(a.taskName)}</span>
          <span class="ctr-freq">${a.frequencyLabel}</span>
          ${a.carriedOver ? '<span class="carried-badge">Atrasada</span>' : ''}
        </div>
        <select class="configure-task-select" data-assignment="${a.id}" data-current="${current}"${disabled}>
          ${members.map(m => `<option value="${m.id}" ${m.id === current ? 'selected' : ''}>${m.name}</option>`).join('')}
        </select>
      </div>
    `;
  }).join('');

  UI.enhanceAll(listEl);
  listEl.querySelectorAll('.configure-task-select').forEach(sel => {
    if (sel.disabled) return;
    sel.addEventListener('change', () => {
      const assignmentId = sel.dataset.assignment;
      const target = sel.value;
      const current = sel.dataset.current;
      if (target === current) {
        delete state.configureWeek.pendingChanges[assignmentId];
      } else {
        state.configureWeek.pendingChanges[assignmentId] = target;
      }
      sel.closest('.configure-task-row').classList.toggle('is-changed', target !== current);
      updateConfigureWeekSummary();
    });
  });

  updateConfigureWeekSummary();
}

// Muestra un resumen de los cambios pendientes (cuántas tareas se van a
// reasignar y a quién), para que sea claro antes de confirmar.
function updateConfigureWeekSummary() {
  const pending = Object.entries(state.configureWeek.pendingChanges);
  const statusEl = document.getElementById('configure-week-status');
  if (pending.length === 0) {
    statusEl.innerHTML = '';
    return;
  }
  const nameOf = id => {
    const m = state.me.members.find(mm => mm.id === id);
    return m ? m.name : '?';
  };
  statusEl.innerHTML = `
    <div class="proposal-card">
      <strong>${pending.length} cambio${pending.length === 1 ? '' : 's'} pendiente${pending.length === 1 ? '' : 's'}:</strong>
      <ul>
        ${pending.map(([assignmentId, toUserId]) => {
          const a = state.configureWeek.assignments.find(x => x.id === assignmentId);
          return `<li>${a ? a.taskName : 'Tarea'} → ${nameOf(toUserId)}</li>`;
        }).join('')}
      </ul>
      <p class="hint">Al enviarla, se genera una propuesta que le llega a todos. Se aplica recién cuando todos la aceptan.</p>
    </div>
  `;
}

// Muestra el detalle de una propuesta de configuración con su estado y, si
// el usuario actual todavía puede votar, los botones Aceptar/Rechazar.
// Devuelve el HTML; los botones se vinculan con bindWeekProposalActions.
function weekProposalCardHtml(p) {
  const changesHtml = (p.changes || []).map(c => `<li><strong>${c.taskName}</strong> → ${c.toUserName}</li>`).join('');
  const votersLeft = p.totalVoters - p.respondedCount;
  const isMine = p.proposedByUserId === (state.me && state.me.user && state.me.user.id);
  let stateLine = '';
  if (p.status !== 'pending') {
    stateLine = `<div class="wp-progress ${p.status === 'accepted' ? 'wp-ok' : 'wp-no'}">${p.status === 'accepted' ? 'Aceptada: se aplicó la nueva configuración.' : 'Rechazada: la semana queda como estaba.'}</div>`;
  } else if (isMine) {
    stateLine = `<div class="wp-progress muted">Tu propuesta está esperando ${votersLeft} respuesta${votersLeft === 1 ? '' : 's'}.</div>`;
  } else if (p.myDecision) {
    stateLine = `<div class="wp-progress muted">Ya respondiste (${p.myDecision === 'accept' ? 'aceptaste' : 'rechazaste'}). Te avisaremos cuando se cierre.</div>`;
  } else {
    stateLine = `<div class="wp-progress muted">Faltan ${votersLeft} respuesta${votersLeft === 1 ? '' : 's'} para que se decida.</div>`;
  }
  const canRespond = p.status === 'pending' && !p.myDecision && !isMine;
  return `
    <div class="proposal-card week-proposal-card">
      <strong>${p.proposedByUserName} propuso reasignar ${(p.changes || []).length} tarea${(p.changes || []).length === 1 ? '' : 's'}:</strong>
      <ul class="wp-changes">${changesHtml}</ul>
      ${p.acceptedCount > 0 ? `<div class="wp-progress muted">${p.acceptedCount} de ${p.totalVoters} aceptaron.</div>` : ''}
      ${stateLine}
      ${canRespond ? `
        <div class="configure-week-actions wp-respond">
          <button class="btn primary small wp-accept" data-proposal-id="${p.id}">Aceptar</button>
          <button class="btn ghost small wp-deny" data-proposal-id="${p.id}">Rechazar</button>
        </div>
      ` : ''}
    </div>
  `;
}

// Vincula los botones Aceptar/Rechazar dentro de un contenedor renderizado.
function bindWeekProposalActions(rootEl) {
  rootEl.querySelectorAll('.wp-accept').forEach(b => {
    b.addEventListener('click', () => respondWeekProposal(b.dataset.proposalId, 'accept'));
  });
  rootEl.querySelectorAll('.wp-deny').forEach(b => {
    b.addEventListener('click', () => respondWeekProposal(b.dataset.proposalId, 'deny'));
  });
}

async function confirmConfigureWeek() {
  const errEl = document.getElementById('configure-week-error');
  const okEl = document.getElementById('configure-week-success');
  errEl.textContent = '';
  okEl.textContent = '';

  const pending = Object.entries(state.configureWeek.pendingChanges);
  if (pending.length === 0) {
    errEl.textContent = 'No hay cambios para confirmar.';
    return;
  }

  const changes = pending.map(([assignmentId, toUserId]) => ({ assignmentId, toUserId }));
  try {
    const weekStart = thisWeekStart();
    await api('/week-proposals', { method: 'POST', body: JSON.stringify({ weekStart, changes }) });
    // Limpiar la selección: la propuesta ya está en manos de los integrantes.
    state.configureWeek.pendingChanges = {};
    okEl.textContent = 'Propuesta enviada. Se aplica cuando todos los integrantes la aceptan.';
    await loadConfigureWeek();
    await loadNotifications();
  } catch (err) {
    errEl.textContent = err.message;
  }
}

// Deshace todos los cambios pendientes y vuelve a mostrar la configuración original.
function resetConfigureWeek() {
  state.configureWeek.pendingChanges = {};
  document.getElementById('configure-week-error').textContent = '';
  document.getElementById('configure-week-success').textContent = '';
  loadConfigureWeek();
}

document.getElementById('configure-week-confirm').addEventListener('click', confirmConfigureWeek);
document.getElementById('configure-week-reset').addEventListener('click', resetConfigureWeek);

// Responde una propuesta de configuración semanal (aceptar/rechazar).
// Cuando el consenso es "todos aceptan", el servidor se encarga de aplicarla
// o descartarla según las respuestas; acá solo enviamos la decisión y
// refrescamos las notificaciones y el dashboard.
async function respondWeekProposal(proposalId, decision) {
  try {
    await api(`/week-proposals/${proposalId}/respond`, { method: 'POST', body: JSON.stringify({ decision }) });
    await loadNotifications();
    await loadDashboard();
    // Si el usuario está en la página Configurar semana, refrescarla para
    // reflejar que ya respondió (o que la propuesta se cerró).
    if (state.lastActiveNav === 'configure-week') await loadConfigureWeek();
  } catch (err) {
    UI.toast(err.message, 'error');
  }
}

// ---------------- Hover tooltip helper ----------------

function attachHoverTooltip(anchorEl, containerEl, tooltipClass, buildHtml) {
  let tooltip = null;
  const show = () => {
    if (tooltip) return;
    tooltip = document.createElement('div');
    tooltip.className = tooltipClass;
    tooltip.innerHTML = buildHtml();
    containerEl.appendChild(tooltip);
  };
  const hide = () => { if (tooltip) { tooltip.remove(); tooltip = null; } };
  anchorEl.addEventListener('mouseenter', show);
  anchorEl.addEventListener('mouseleave', hide);
  anchorEl.addEventListener('click', e => { e.stopPropagation(); tooltip ? hide() : show(); });
}

// ---------------- Dashboard ----------------

function thisWeekStart() {
  // Semana comienza a las 08:00 del domingo (mismo criterio que en server.js).
  const d = new Date();
  if (d.getHours() < 8) {
    d.setDate(d.getDate() - 1);
  }
  const day = d.getDay();
  d.setDate(d.getDate() - day);
  // OJO: NO usar toISOString().slice(0,10) porque retorna UTC, no local.
  // A las 22hs ART (UTC-3), UTC ya es el día siguiente → fecha incorrecta.
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + dd;
}

async function loadDashboard(opts = {}) {
  const weekStart = thisWeekStart();
  const { byUser, weekStart: actualWeek, currentUserId } = await api('/assignments?weekStart=' + weekStart);
  state.currentWeekStart = actualWeek;
  state.weekData = { byUser, currentUserId };
  document.getElementById('week-label').textContent = new Date(actualWeek + 'T00:00:00')
    .toLocaleDateString('es-AR', { day: 'numeric', month: 'long' });
  document.getElementById('week-kicker').textContent = daysLeftLabel(actualWeek);

  await loadWeekProposalBanner(actualWeek);

  const entries = Object.values(byUser);
  const me = entries.find(e => e.user.id === currentUserId);
  const others = entries.filter(e => e.user.id !== currentUserId);
  const ordered = (me ? [me] : []).concat(others);

  renderWeekWheel(ordered, currentUserId, !!opts.intro);

  const container = document.getElementById('columns');
  container.innerHTML = '';
  if (me) container.appendChild(renderMyColumn(me));
  others.forEach(o => container.appendChild(renderPartnerColumn(o)));
}

// The week closes next Sunday at 08:00 (same rule as the server).
function daysLeftLabel(weekStart) {
  const end = new Date(weekStart + 'T08:00:00');
  end.setDate(end.getDate() + 7);
  const days = Math.ceil((end - new Date()) / 86400000);
  if (days <= 1) return 'Último día de la semana';
  return `Quedan ${days} días`;
}

// ---------------- The week wheel ----------------
//
// One ring, one segment per assignment of the week. Each member owns a
// contiguous arc in their color, so the split of the ring IS the split of
// the load. Done tasks fill their segment. Segment nodes are keyed by
// assignment id and survive re-renders: completing a task only tweens that
// segment, and a swap or reassignment glides segments to their new place.

const SVG_NS = 'http://www.w3.org/2000/svg';
const WHEEL = { cx: 160, cy: 160, r: 128, segs: new Map(), people: new Map() };
const WHEEL_GROUP_GAP = 7;   // degrees between members
const WHEEL_SEG_GAP = 1.4;   // degrees between tasks

function wheelSvg() {
  const svg = document.getElementById('week-wheel');
  if (!svg.dataset.built) {
    svg.dataset.built = '1';
    let ticks = '';
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2;
      const r1 = 152, r2 = i % 5 === 0 ? 146 : 149;
      ticks += `<line class="tick" x1="${160 + r1 * Math.cos(a)}" y1="${160 + r1 * Math.sin(a)}" x2="${160 + r2 * Math.cos(a)}" y2="${160 + r2 * Math.sin(a)}"/>`;
    }
    svg.innerHTML = `<g class="wheel-ticks">${ticks}</g><g id="wheel-spin"><g id="wheel-segs" transform="rotate(-90 160 160)"></g></g>`;
    bindWheelPointer(svg);
  }
  return svg;
}

function wheelLayout(ordered) {
  const groups = ordered.filter(e => e.tasks.length > 0);
  const total = groups.reduce((s, e) => s + e.tasks.length, 0);
  const layout = [];
  if (!total) return layout;
  const groupGaps = groups.length > 1 ? groups.length * WHEEL_GROUP_GAP : 0;
  const per = (360 - groupGaps) / total;
  let cursor = groups.length > 1 ? WHEEL_GROUP_GAP / 2 : 0;
  groups.forEach(e => {
    const sorted = [...e.tasks].sort((a, b) => (a.status === 'done') === (b.status === 'done') ? 0 : a.status === 'done' ? -1 : 1);
    sorted.forEach(t => {
      layout.push({ task: t, user: e.user, start: cursor + WHEEL_SEG_GAP / 2, len: Math.max(0.6, per - WHEEL_SEG_GAP) });
      cursor += per;
    });
    cursor += groups.length > 1 ? WHEEL_GROUP_GAP : 0;
  });
  return layout;
}

function makeArc(cls) {
  const c = document.createElementNS(SVG_NS, 'circle');
  c.setAttribute('class', cls);
  c.setAttribute('cx', WHEEL.cx);
  c.setAttribute('cy', WHEEL.cy);
  c.setAttribute('r', WHEEL.r);
  c.setAttribute('pathLength', '360');
  return c;
}

function setArc(el, start, len) {
  el.setAttribute('stroke-dasharray', `${Math.max(0, len)} ${360}`);
  el.setAttribute('stroke-dashoffset', String(-start));
}

function paintSeg(seg) {
  const start = Motion.value('wh:s:' + seg.id) || 0;
  const len = Motion.value('wh:l:' + seg.id) || 0;
  const fill = Motion.value('wh:f:' + seg.id) || 0;
  setArc(seg.track, start, len);
  setArc(seg.hit, start, len);
  setArc(seg.fill, start, len * fill);
}

function renderWeekWheel(ordered, currentUserId, intro) {
  const svg = wheelSvg();
  const segsG = svg.querySelector('#wheel-segs');
  const layout = wheelLayout(ordered);
  const seen = new Set();

  if (intro) {
    Motion.reset('wh:');
    Motion.reset('my:');
    WHEEL.segs.forEach(s => s.g.remove());
    WHEEL.segs.clear();
    Motion.to('wh:spin', 0, {
      from: -150, dur: 1400, ease: Motion.ease.expo,
      onUpdate: v => svg.querySelector('#wheel-spin').setAttribute('transform', `rotate(${v} 160 160)`)
    });
  }

  let doneIndex = 0;
  layout.forEach((item, i) => {
    const id = item.task.id;
    seen.add(id);
    let seg = WHEEL.segs.get(id);
    const color = colorFor(item.user.id);
    if (!seg) {
      const g = document.createElementNS(SVG_NS, 'g');
      g.setAttribute('class', 'seg');
      const track = makeArc('seg-track');
      const fill = makeArc('seg-fill');
      const hit = makeArc('seg-hit');
      g.append(track, fill, hit);
      segsG.appendChild(g);
      seg = { id, g, track, fill, hit };
      WHEEL.segs.set(id, seg);
    }
    seg.task = item.task;
    seg.user = item.user;
    seg.mine = item.user.id === currentUserId;
    seg.mid = item.start + item.len / 2;
    seg.track.setAttribute('stroke', softFor(item.user.id));
    seg.fill.setAttribute('stroke', color);
    const done = item.task.status === 'done' ? 1 : 0;
    const paint = () => paintSeg(seg);
    const isNew = !Motion.value('wh:l:' + id);
    // New segments grow out of their own start; existing ones glide.
    if (isNew) Motion.to('wh:s:' + id, item.start, { from: item.start, dur: 1, onUpdate: paint });
    else Motion.to('wh:s:' + id, item.start, { dur: 700, onUpdate: paint });
    Motion.to('wh:l:' + id, item.len, { dur: intro ? 900 : 600, delay: intro ? 120 + i * 22 : 0, onUpdate: paint });
    if (done) doneIndex++;
    Motion.to('wh:f:' + id, done, { dur: 650, delay: intro ? 700 + doneIndex * 55 : 0, ease: Motion.ease.out, onUpdate: paint });
  });

  WHEEL.segs.forEach((seg, id) => {
    if (seen.has(id)) return;
    WHEEL.segs.delete(id);
    Motion.to('wh:l:' + id, 0, { dur: 400, onUpdate: () => paintSeg(seg) }).then(() => seg.g.remove());
  });

  // Center counter and caption.
  const all = ordered.flatMap(e => e.tasks);
  const doneAll = all.filter(t => t.status === 'done').length;
  Motion.count(document.getElementById('wheel-done'), 'wh:count', doneAll, { dur: intro ? 1300 : 600, delay: intro ? 500 : 0 });
  document.getElementById('wheel-total').textContent = all.length;
  document.getElementById('wheel-caption').textContent = wheelCaption(ordered, currentUserId);

  renderPeopleMeters(ordered, intro);
}

function wheelCaption(ordered, currentUserId) {
  if (!ordered.some(e => e.tasks.length)) return 'Esta semana no hay tareas en la rotación.';
  const left = e => e.tasks.filter(t => t.status !== 'done').length;
  const me = ordered.find(e => e.user.id === currentUserId);
  const partner = ordered.find(e => e.user.id !== currentUserId);
  const mine = me ? left(me) : 0;
  const theirs = partner ? left(partner) : 0;
  if (mine === 0 && theirs === 0) return 'Semana cumplida por los dos.';
  if (mine === 0) return `Ya hiciste todo lo tuyo. A ${partner.user.name} ${theirs === 1 ? 'le queda 1 tarea' : `le quedan ${theirs}`}.`;
  const minePart = mine === 1 ? 'Te queda 1 tarea' : `Te quedan ${mine} tareas`;
  if (!partner) return minePart + '.';
  if (theirs === 0) return `${minePart}; ${partner.user.name} ya terminó.`;
  return `${minePart}; a ${partner.user.name}, ${theirs}.`;
}

function renderPeopleMeters(ordered, intro) {
  const box = document.getElementById('wheel-people');
  const seen = new Set();
  ordered.forEach((e, i) => {
    const id = e.user.id;
    seen.add(id);
    let row = WHEEL.people.get(id);
    if (!row || !box.contains(row.el)) {
      const el = document.createElement('div');
      el.className = 'person-meter';
      el.innerHTML = `${avatarHtml(e.user, 'small')}<span class="pm-name"></span><span class="pm-count"></span><div class="pm-bar"><div class="pm-fill"></div></div>`;
      box.appendChild(el);
      row = { el };
      WHEEL.people.set(id, row);
    }
    row.el.setAttribute('style', personStyle(e.user));
    row.el.querySelector('.pm-name').textContent = e.user.name;
    const done = e.tasks.filter(t => t.status === 'done').length;
    row.el.querySelector('.pm-count').textContent = `${done} de ${e.tasks.length}`;
    const fill = row.el.querySelector('.pm-fill');
    const pct = e.tasks.length ? done / e.tasks.length : 0;
    Motion.to('pm:' + id, pct, { from: intro ? 0 : undefined, dur: 900, delay: intro ? 600 + i * 120 : 0, onUpdate: v => { fill.style.transform = `scaleX(${v})`; } });
  });
  WHEEL.people.forEach((row, id) => { if (!seen.has(id)) { row.el.remove(); WHEEL.people.delete(id); } });

  let bal = box.querySelector('.wheel-balance');
  if (!bal) { bal = document.createElement('p'); bal.className = 'wheel-balance'; box.appendChild(bal); }
  box.appendChild(bal);
  const loads = ordered.map(e => `<strong>${e.tasks.length}</strong> para ${escapeHtml(e.user.name)}`);
  bal.innerHTML = ordered.length > 1 ? `Reparto de esta semana: ${loads.slice(0, -1).join(', ')} y ${loads[loads.length - 1]}.` : '';
}

function bindWheelPointer(svg) {
  const tip = document.getElementById('wheel-tip');
  const segFrom = target => {
    const g = target.closest && target.closest('.seg');
    if (!g) return null;
    for (const seg of WHEEL.segs.values()) if (seg.g === g) return seg;
    return null;
  };
  let hovered = null;
  svg.addEventListener('pointermove', e => {
    const seg = segFrom(e.target);
    if (hovered && hovered !== seg) hovered.g.classList.remove('is-hover');
    hovered = seg;
    if (!seg) { tip.hidden = true; return; }
    seg.g.classList.add('is-hover');
    const a = (seg.mid - 90) * Math.PI / 180;
    tip.style.left = ((160 + 128 * Math.cos(a)) / 320 * 100) + '%';
    tip.style.top = ((160 + 128 * Math.sin(a)) / 320 * 100) + '%';
    const t = seg.task;
    const status = t.status === 'done' ? `Hecha el ${formatDateTime(t.completedAt)}` : (seg.mine ? 'Pendiente: tocá para marcarla' : 'Pendiente');
    tip.innerHTML = `${escapeHtml(t.taskName)}<small>${escapeHtml(seg.user.name)}</small><small>${status}</small>`;
    tip.hidden = false;
  });
  svg.addEventListener('pointerleave', () => {
    tip.hidden = true;
    if (hovered) hovered.g.classList.remove('is-hover');
    hovered = null;
  });
  svg.addEventListener('click', e => {
    const seg = segFrom(e.target);
    if (seg && seg.mine && seg.task.status !== 'done') openConfirmModal(seg.task);
  });
}

// Banner en el dashboard para las propuestas de configuración semanal de la
// semana en curso. Se muestra solo mientras haya una propuesta pendiente que
// el usuario actual tenga que decidir (la propuso otro integrante y aún no
// votó). Si ya respondió, la propuesta es suya o está cerrada, se oculta.
async function loadWeekProposalBanner(weekStart) {
  const banner = document.getElementById('week-proposal-banner');
  let proposals = [];
  try {
    proposals = (await api('/week-proposals')).proposals || [];
  } catch {}
  const myId = state.me && state.me.user && state.me.user.id;
  const proposal = proposals.find(p =>
    p.weekStart === weekStart && p.status === 'pending' && !p.myDecision && p.proposedByUserId !== myId
  );
  if (!proposal) {
    banner.hidden = true;
    banner.innerHTML = '';
    return;
  }
  banner.innerHTML = weekProposalCardHtml(proposal);
  bindWeekProposalActions(banner);
  banner.hidden = false;
}

function taskRowHtml(t) {
  return `
    <span class="check" aria-hidden="true"><svg><use href="#i-check"/></svg></span>
    <span class="task-info">
      <span class="task-title-line">
        <span class="task-name">${escapeHtml(t.taskName)}</span>
        ${t.carriedOver ? '<span class="carried-badge" title="No se completó a tiempo la semana pasada">Atrasada</span>' : ''}
      </span>
      <span class="task-freq">${t.status === 'done' ? 'Hecha el ' + formatDateTime(t.completedAt) : escapeHtml(t.frequencyLabel || '')}</span>
      ${t.taskDescription ? `<span class="task-desc">${escapeHtml(t.taskDescription)}</span>` : ''}
    </span>`;
}

function renderMyColumn({ user, tasks }) {
  const done = tasks.filter(t => t.status === 'done').length;
  const col = document.createElement('section');
  col.className = 'person-column me';
  col.setAttribute('style', personStyle(user));
  col.setAttribute('aria-label', 'Tus tareas');
  col.innerHTML = `
    <div class="person-header">
      <h2>Tus tareas</h2>
      <span class="my-progress" title="${done} de ${tasks.length} tareas hechas"><span class="my-pct"><span class="my-pct-num">0</span>%</span><span class="my-pct-label">completado</span></span>
    </div>`;
  const list = document.createElement('div');
  list.className = 'task-list';
  if (tasks.length === 0) {
    list.innerHTML = '<div class="empty-state">No tenés tareas asignadas esta semana.</div>';
  }
  const sorted = [...tasks].sort((a, b) => (a.status === 'done') - (b.status === 'done'));
  sorted.forEach(t => {
    const row = document.createElement('div');
    const isDone = t.status === 'done';
    row.className = 'task-row' + (isDone ? ' done' : '');
    row.innerHTML = taskRowHtml(t) + (isDone ? '<span></span>' : `<button class="icon-btn swap-btn" title="Proponer intercambio" aria-label="Proponer intercambio de ${escapeHtml(t.taskName)}"><svg><use href="#i-swap"/></svg></button>`);
    if (!isDone) {
      row.tabIndex = 0;
      row.setAttribute('role', 'button');
      row.setAttribute('aria-label', `Marcar ${t.taskName} como hecha`);
      row.addEventListener('click', () => openConfirmModal(t));
      row.addEventListener('keydown', e => {
        if ((e.key === 'Enter' || e.key === ' ') && e.target === row) { e.preventDefault(); openConfirmModal(t); }
      });
    }
    const swapBtn = row.querySelector('.swap-btn');
    if (swapBtn) swapBtn.addEventListener('click', e => { e.stopPropagation(); openSwapModal(t); });
    list.appendChild(row);
  });
  col.appendChild(list);
  const pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
  const numEl = col.querySelector('.my-pct-num');
  const prev = Motion.value('my:pct');
  numEl.textContent = String(Math.round(prev || 0));
  Motion.count(numEl, 'my:pct', pct, { dur: 900, delay: typeof prev === 'number' ? 0 : 500 });
  return col;
}

function renderPartnerColumn({ user, tasks }) {
  const done = tasks.filter(t => t.status === 'done').length;
  const col = document.createElement('section');
  col.className = 'person-column partner';
  col.setAttribute('style', personStyle(user));
  col.innerHTML = `
    <button class="partner-toggle-btn" aria-expanded="false">
      <span style="display:flex;align-items:center;gap:10px">${avatarHtml(user, 'small')}Tareas de ${escapeHtml(user.name)}</span>
      <span style="display:flex;align-items:center;gap:8px"><span class="pm-count">${done} de ${tasks.length}</span><svg><use href="#i-right"/></svg></span>
    </button>
    <div class="partner-task-list" hidden></div>
  `;
  const toggleBtn = col.querySelector('.partner-toggle-btn');
  const listBox = col.querySelector('.partner-task-list');
  toggleBtn.addEventListener('click', () => {
    const expanded = toggleBtn.getAttribute('aria-expanded') !== 'true';
    toggleBtn.setAttribute('aria-expanded', String(expanded));
    listBox.hidden = !expanded;
    if (expanded && listBox.innerHTML === '') {
      listBox.innerHTML = tasks.length === 0
        ? '<div class="empty-state">No tiene tareas asignadas esta semana.</div>'
        : tasks.map(t => `
          <div class="partner-task-row ${t.status === 'done' ? 'done' : ''}">
            <span class="ptr-name">${escapeHtml(t.taskName)} ${t.carriedOver ? '<span class="carried-badge">Atrasada</span>' : ''}</span>
            <span class="ptr-status">${t.status === 'done' ? 'Hecha ' + formatDateTime(t.completedAt) : 'Pendiente'}</span>
          </div>
        `).join('');
    }
  });
  return col;
}

// ---------------- Confirmar completar tarea ----------------

const confirmModal = document.getElementById('confirm-modal');

function openConfirmModal(task) {
  state.pendingComplete = task;
  document.getElementById('confirm-modal-text').textContent = `¿Marcar "${task.taskName}" como realizada?`;
  confirmModal.hidden = false;
}
document.getElementById('confirm-no').addEventListener('click', () => { confirmModal.hidden = true; state.pendingComplete = null; });
document.getElementById('confirm-yes').addEventListener('click', async () => {
  const task = state.pendingComplete;
  confirmModal.hidden = true;
  if (!task) return;
  try {
    await api(`/assignments/${task.id}/complete`, { method: 'POST' });
    await loadDashboard();
    UI.toast(task.taskName + ': hecha.');
    await loadNotifications();
    checkCelebration();
  } catch (err) {
    UI.toast(err.message, 'error');
  }
});

function checkCelebration() {
  const { byUser, currentUserId } = state.weekData;
  const mine = byUser[currentUserId];
  if (!mine || mine.tasks.length === 0) return;
  const allDone = mine.tasks.every(t => t.status === 'done');
  if (allDone) showCelebration();
}

function showCelebration() {
  document.getElementById('celebration-modal').hidden = false;
  launchConfetti();
}
document.getElementById('celebration-close').addEventListener('click', () => {
  document.getElementById('celebration-modal').hidden = true;
});

function launchConfetti() {
  const layer = document.getElementById('confetti-layer');
  const colors = ['#2447C8', '#F26B1D', '#14204A', '#FFB27A', '#8FA6F0'];
  for (let i = 0; i < 70; i++) {
    const piece = document.createElement('div');
    piece.className = 'confetti-piece';
    const size = 6 + Math.random() * 6;
    piece.style.width = size + 'px';
    piece.style.height = (size * 0.4) + 'px';
    piece.style.left = Math.random() * 100 + 'vw';
    piece.style.background = colors[Math.floor(Math.random() * colors.length)];
    piece.style.animationDuration = (2.5 + Math.random() * 2) + 's';
    piece.style.animationDelay = (Math.random() * 0.6) + 's';
    layer.appendChild(piece);
    setTimeout(() => piece.remove(), 5500);
  }
}

// ---------------- Swap modal ----------------

const swapModal = document.getElementById('swap-modal');

function openSwapModal(myTaskPreselect) {
  const { byUser, currentUserId } = state.weekData;
  const mine = byUser[currentUserId];
  const partnerEntry = Object.values(byUser).find(e => e.user.id !== currentUserId);
  const myPending = mine ? mine.tasks.filter(t => t.status !== 'done') : [];
  const partnerPending = partnerEntry ? partnerEntry.tasks.filter(t => t.status !== 'done') : [];

  if (myPending.length === 0) {
    UI.toast('No te quedan tareas pendientes para ofrecer.', 'error');
    return;
  }
  if (!partnerEntry || partnerPending.length === 0) {
    UI.toast('Tu pareja no tiene tareas pendientes esta semana para intercambiar.', 'error');
    return;
  }

  state.swapContext = { partnerEntry };
  document.getElementById('swap-partner-name').textContent = partnerEntry.user.name;

  const fromSelect = document.getElementById('swap-from-select');
  fromSelect.innerHTML = myPending.map(t => `<option value="${t.id}">${t.taskName} (${t.frequencyLabel})</option>`).join('');
  if (myTaskPreselect) fromSelect.value = myTaskPreselect.id;

  const targetSelect = document.getElementById('swap-target-select');
  targetSelect.innerHTML = partnerPending.map(t => `<option value="${t.id}">${t.taskName} (${t.frequencyLabel})</option>`).join('');

  document.getElementById('swap-message').value = '';
  document.getElementById('swap-error').textContent = '';
  swapModal.hidden = false;
}

document.getElementById('swap-cancel').addEventListener('click', () => { swapModal.hidden = true; });

document.getElementById('swap-submit').addEventListener('click', async () => {
  const errEl = document.getElementById('swap-error');
  errEl.textContent = '';
  const fromAssignmentId = document.getElementById('swap-from-select').value;
  const toAssignmentId = document.getElementById('swap-target-select').value;
  const message = document.getElementById('swap-message').value;
  try {
    await api('/swaps', { method: 'POST', body: JSON.stringify({ fromAssignmentId, toAssignmentId, message }) });
    swapModal.hidden = true;
    await loadDashboard();
  } catch (err) {
    errEl.textContent = err.message;
  }
});

// ---------------- Tasks admin ----------------

const freqSelect = document.getElementById('new-task-freq');
const customDaysInput = document.getElementById('new-task-custom-days');

freqSelect.addEventListener('change', () => {
  customDaysInput.hidden = freqSelect.value !== 'Personalizado';
});

document.getElementById('form-new-task').addEventListener('submit', async e => {
  e.preventDefault();
  const name = document.getElementById('new-task-name').value;
  const frequencyLabel = freqSelect.value;
  const customDays = customDaysInput.value;
  const description = document.getElementById('new-task-description').value;
  await api('/tasks', { method: 'POST', body: JSON.stringify({ name, frequencyLabel, customDays, description }) });
  document.getElementById('new-task-name').value = '';
  document.getElementById('new-task-description').value = '';
  await loadTasks();
});

let tasksCache = [];

async function loadTasks() {
  const { tasks, frequencies } = await api('/tasks');
  tasksCache = tasks;

  [freqSelect, document.getElementById('edit-task-freq')].forEach(sel => {
    if (sel.children.length === 0) {
      sel.innerHTML = frequencies.map(f => `<option value="${f}">${f}</option>`).join('')
        + '<option value="Personalizado">Personalizado (elegir días)</option>';
    }
  });

  const tbody = document.getElementById('tasks-tbody');
  tbody.innerHTML = tasks.map(t => `
    <tr class="${t.active ? '' : 'is-inactive'}">
      <td>
        <span class="tt-name">${escapeHtml(t.name)}</span>${pinnedBadgeHtml(t)}
        ${t.description ? `<div class="task-desc-preview">${t.description}</div>` : ''}
      </td>
      <td>${t.frequencyLabel} <span class="muted">(${t.frequencyDays} días)</span></td>
      <td><span class="badge ${t.active ? 'is-on' : 'inactive'}">${t.active ? 'Activa' : 'Inactiva'}</span></td>
      <td>
        <div class="row-actions">
          <button class="btn ghost small edit-task" data-id="${t.id}">Editar</button>
          <button class="btn ghost small pin-task" data-id="${t.id}" data-name="${t.name}">Fijar</button>
          <button class="btn ghost small toggle-task" data-id="${t.id}">${t.active ? 'Desactivar' : 'Activar'}</button>
          <button class="btn ghost small danger-text delete-task" data-id="${t.id}" data-name="${t.name}">Eliminar</button>
        </div>
      </td>
    </tr>
  `).join('');

  tbody.querySelectorAll('.toggle-task').forEach(btn => {
    btn.addEventListener('click', async () => {
      await api(`/tasks/${btn.dataset.id}/toggle-active`, { method: 'POST' });
      await loadTasks();
    });
  });

  tbody.querySelectorAll('.edit-task').forEach(btn => {
    btn.addEventListener('click', () => openEditTaskModal(btn.dataset.id));
  });

  tbody.querySelectorAll('.pin-task').forEach(btn => {
    btn.addEventListener('click', () => openPinTaskModal(btn.dataset.id));
  });

  tbody.querySelectorAll('.delete-task').forEach(btn => {
    btn.addEventListener('click', () => openDeleteTaskModal(btn.dataset.id, btn.dataset.name));
  });
}

// -------- editar tarea --------

const editTaskModal = document.getElementById('edit-task-modal');
const editFreqSelect = document.getElementById('edit-task-freq');
const editCustomDays = document.getElementById('edit-task-custom-days');
let editingTaskId = null;

editFreqSelect.addEventListener('change', () => {
  editCustomDays.hidden = editFreqSelect.value !== 'Personalizado';
});

function openEditTaskModal(taskId) {
  const task = tasksCache.find(t => t.id === taskId);
  if (!task) return;
  editingTaskId = taskId;
  document.getElementById('edit-task-name').value = task.name;
  document.getElementById('edit-task-description').value = task.description || '';
  editFreqSelect.value = task.frequencyLabel;
  editCustomDays.hidden = task.frequencyLabel !== 'Personalizado';
  editCustomDays.value = task.frequencyLabel === 'Personalizado' ? task.frequencyDays : '';
  document.getElementById('edit-task-error').textContent = '';

  const userSelect = document.getElementById('edit-task-last-user');
  if (state.me) {
    userSelect.innerHTML = state.me.members.map(m => `<option value="${m.id}">${m.name}</option>`).join('');
  }
  document.getElementById('edit-task-last-date').value = '';
  document.getElementById('edit-task-history-error').textContent = '';
  document.getElementById('edit-task-history-success').textContent = '';

  editTaskModal.hidden = false;
}
document.getElementById('edit-task-cancel').addEventListener('click', () => { editTaskModal.hidden = true; });
document.getElementById('edit-task-save').addEventListener('click', async () => {
  const errEl = document.getElementById('edit-task-error');
  errEl.textContent = '';
  try {
    await api(`/tasks/${editingTaskId}`, {
      method: 'PUT',
      body: JSON.stringify({
        name: document.getElementById('edit-task-name').value,
        description: document.getElementById('edit-task-description').value,
        frequencyLabel: editFreqSelect.value,
        customDays: editCustomDays.value
      })
    });
    editTaskModal.hidden = true;
    await loadTasks();
  } catch (err) {
    errEl.textContent = err.message;
  }
});

document.getElementById('edit-task-save-history').addEventListener('click', async () => {
  const errEl = document.getElementById('edit-task-history-error');
  const okEl = document.getElementById('edit-task-history-success');
  errEl.textContent = ''; okEl.textContent = '';
  const date = document.getElementById('edit-task-last-date').value;
  const userId = document.getElementById('edit-task-last-user').value;
  if (!date) { errEl.textContent = 'Elegí una fecha.'; return; }
  try {
    await api(`/tasks/${editingTaskId}/set-last-completed`, { method: 'POST', body: JSON.stringify({ date, userId }) });
    okEl.textContent = 'Registrado. Va a afectar el próximo reparto y va a aparecer en el Histórico.';
  } catch (err) {
    errEl.textContent = err.message;
  }
});

// -------- eliminar tarea --------

const deleteTaskModal = document.getElementById('delete-task-modal');
let deletingTaskId = null;

function openDeleteTaskModal(taskId, name) {
  deletingTaskId = taskId;
  document.getElementById('delete-task-text').textContent = `¿Eliminar "${name}" definitivamente? Lo que ya se completó queda igual en el histórico.`;
  deleteTaskModal.hidden = false;
}
document.getElementById('delete-task-cancel').addEventListener('click', () => { deleteTaskModal.hidden = true; });
document.getElementById('delete-task-confirm').addEventListener('click', async () => {
  await api(`/tasks/${deletingTaskId}`, { method: 'DELETE' });
  deleteTaskModal.hidden = true;
  await loadTasks();
});

// -------- fijar tarea (pin) --------

const pinTaskModal = document.getElementById('pin-task-modal');
let pinningTaskId = null;

// Suma días a una fecha ISO YYYY-MM-DD con aritmética LOCAL. OJO: nunca usar
// toISOString().slice(0,10) acá — retorna UTC y puede cambiar el día según zona
// horaria (mismo trap que thisWeekStart, ver git log).
function addDaysLocal(isoDate, days) {
  const d = new Date(isoDate + 'T00:00:00');
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + dd;
}

// Badge "Fijada" en la fila de la tarea cuando está fijada (con nombre si se puede resolver).
function pinnedBadgeHtml(task) {
  if (!task.pinnedToUserId) return '';
  const member = state.me && state.me.members.find(m => m.id === task.pinnedToUserId);
  const label = member ? `Fijada a ${member.name}` : 'Fijada';
  return ` <span class="badge" title="Fijada hasta ${task.pinnedToWeek || '—'}">${label}</span>`;
}

function openPinTaskModal(taskId) {
  const task = tasksCache.find(t => t.id === taskId);
  if (!task) return;
  pinningTaskId = taskId;
  document.getElementById('pin-task-error').textContent = '';

  const userSelect = document.getElementById('pin-task-user');
  if (state.me) {
    userSelect.innerHTML = state.me.members.map(m => `<option value="${m.id}">${m.name}</option>`).join('');
  }

  const fromInput = document.getElementById('pin-task-from');
  const toInput = document.getElementById('pin-task-to');
  const removeBtn = document.getElementById('pin-task-remove');

  const pinned = task.pinnedToUserId && task.pinnedFromWeek && task.pinnedToWeek;
  if (pinned) {
    // Tarea ya fijada: preseleccionar persona/rango y ofrecer "Quitar fijación".
    if (userSelect.querySelector(`option[value="${task.pinnedToUserId}"]`)) {
      userSelect.value = task.pinnedToUserId;
    }
    fromInput.value = task.pinnedFromWeek;
    toInput.value = task.pinnedToWeek;
    removeBtn.hidden = false;
  } else {
    // Por defecto: desde la semana actual hasta 4 semanas después (matemática local).
    const from = state.currentWeekStart || thisWeekStart();
    fromInput.value = from;
    toInput.value = addDaysLocal(from, 28);
    removeBtn.hidden = true;
  }

  pinTaskModal.hidden = false;
}

document.getElementById('pin-task-cancel').addEventListener('click', () => { pinTaskModal.hidden = true; });

document.getElementById('pin-task-save').addEventListener('click', async () => {
  const errEl = document.getElementById('pin-task-error');
  errEl.textContent = '';
  try {
    await api(`/tasks/${pinningTaskId}/pin`, {
      method: 'PUT',
      body: JSON.stringify({
        pinnedToUserId: document.getElementById('pin-task-user').value,
        pinnedFromWeek: document.getElementById('pin-task-from').value,
        pinnedToWeek: document.getElementById('pin-task-to').value
      })
    });
    pinTaskModal.hidden = true;
    await loadTasks();
    await loadDashboard(); // la semana se regeneró al fijar
  } catch (err) {
    errEl.textContent = err.message;
  }
});

document.getElementById('pin-task-remove').addEventListener('click', async () => {
  const errEl = document.getElementById('pin-task-error');
  errEl.textContent = '';
  try {
    await api(`/tasks/${pinningTaskId}/pin`, {
      method: 'PUT',
      body: JSON.stringify({ pinnedToUserId: null })
    });
    pinTaskModal.hidden = true;
    await loadTasks(); // quitar pin NO regenera: no hace falta recargar el dashboard
  } catch (err) {
    errEl.textContent = err.message;
  }
});

// ---------------- Perfil (página) ----------------

document.getElementById('btn-profile').addEventListener('click', () => showPage('profile', null));
document.getElementById('btn-profile-mobile').addEventListener('click', () => showPage('profile', null));
document.getElementById('profile-back').addEventListener('click', () => showPage(state.lastActiveNav, state.lastActiveNav));

// Clic en cualquier avatar con foto abre el modal (delegación), salvo el de
// los botones de perfil: ese solo navega al perfil, y ahí la foto se agranda.
document.getElementById('view-app').addEventListener('click', e => {
  const avatar = e.target.closest('.avatar');
  if (!avatar || avatar.closest('#btn-profile, #btn-profile-mobile')) return;
  const img = avatar.querySelector('img');
  if (!img) return;
  document.getElementById('avatar-modal-img').innerHTML = avatar.innerHTML;
  document.getElementById('avatar-modal').hidden = false;
});
document.getElementById('avatar-modal').addEventListener('click', (e) => {
  if (e.target === e.currentTarget) document.getElementById('avatar-modal').hidden = true;
});
document.getElementById('avatar-modal-close').addEventListener('click', () => {
  document.getElementById('avatar-modal').hidden = true;
});

document.getElementById('avatar-file-input').addEventListener('change', async e => {
  const file = e.target.files[0];
  if (!file) return;
  const errEl = document.getElementById('avatar-error');
  errEl.textContent = '';
  const statusEl = document.getElementById('avatar-upload-status');
  statusEl.hidden = false;
  statusEl.textContent = 'Subiendo...';
  try {
    const avatarPreview = document.getElementById('profile-page-avatar');
    const reader = new FileReader();
    reader.onload = () => { avatarPreview.innerHTML = `<img src="${reader.result}" alt="preview">`; };
    reader.readAsDataURL(file);
    const dataUrl = await resizeImageToDataUrl(file, 200);
    const { user } = await api('/me/avatar', { method: 'PUT', body: JSON.stringify({ avatarDataUrl: dataUrl }) });
    state.me.user = user;
    setAvatarEl('profile-page-avatar', user, 'large');
    setAvatarEl('profile-avatar', user, 'small');
    setAvatarEl('profile-avatar-mobile', user, 'small');
    statusEl.hidden = true;
    await loadDashboard();
  } catch (err) {
    errEl.textContent = err.message;
    statusEl.hidden = true;
  }
});

function resizeImageToDataUrl(file, maxSize) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let { width, height } = img;
        if (width > height) { height = height * (maxSize / width); width = maxSize; }
        else { width = width * (maxSize / height); height = maxSize; }
        canvas.width = width; canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

document.getElementById('pwd-save').addEventListener('click', async () => {
  const errEl = document.getElementById('pwd-error');
  const okEl = document.getElementById('pwd-success');
  errEl.textContent = ''; okEl.textContent = '';
  try {
    await api('/me/password', {
      method: 'POST',
      body: JSON.stringify({
        currentPassword: document.getElementById('pwd-current').value,
        newPassword: document.getElementById('pwd-new').value
      })
    });
    okEl.textContent = 'Contraseña actualizada.';
    document.getElementById('pwd-current').value = '';
    document.getElementById('pwd-new').value = '';
  } catch (err) {
    errEl.textContent = err.message;
  }
});

document.getElementById('email-save').addEventListener('click', async () => {
  const okEl = document.getElementById('email-success');
  const { user } = await api('/me/recovery-email', { method: 'PUT', body: JSON.stringify({ email: document.getElementById('recovery-email').value }) });
  state.me.user = user;
  okEl.textContent = 'Email guardado.';
  UI.toast('Email de recuperación guardado.');
});

// ---------------- History ----------------

async function loadHistoryWeeks() {
  const { weeks } = await api('/weeks');
  const select = document.getElementById('history-week-select');
  if (weeks.length === 0) {
    select.innerHTML = '';
    document.getElementById('history-content').innerHTML = '<div class="empty-state">Todavía no hay semanas generadas.</div>';
    return;
  }
  select.innerHTML = weeks.map(w => `<option value="${w}">Semana del ${new Date(w + 'T00:00:00').toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric' })}</option>`).join('');
  select.onchange = () => loadHistoryWeek(select.value);
  await loadHistoryWeek(weeks[0], true);
}

// The per-person summary nodes persist while switching weeks, so the meters
// glide from the previous week's value to the new one.
const historyMeters = new Map();

async function loadHistoryWeek(weekStart, intro) {
  const { byUser, swaps } = await api('/history?weekStart=' + weekStart);
  const content = document.getElementById('history-content');
  let summary = document.getElementById('history-summary');
  let detail = document.getElementById('history-detail');
  if (!summary) {
    content.innerHTML = '<div id="history-summary" class="history-summary"></div><div id="history-detail"></div>';
    summary = document.getElementById('history-summary');
    detail = document.getElementById('history-detail');
    historyMeters.clear();
  }
  if (intro) Motion.reset('hist:');

  const statusLabel = t => {
    if (t.status === 'done') return t.manualEntry ? 'Hecha (registro manual)' : 'Hecha';
    if (t.status === 'carried') return 'No se hizo, pasó a la semana siguiente';
    return 'Pendiente';
  };
  const shortStatus = t => (t.status === 'done' ? 'Hecha' : t.status === 'carried' ? 'Trasladada' : 'Pendiente');

  const people = Object.values(byUser);
  people.forEach(({ user, tasks }, i) => {
    let m = historyMeters.get(user.id);
    if (!m) {
      const el = document.createElement('section');
      el.className = 'history-person-card';
      el.setAttribute('style', personStyle(user));
      el.innerHTML = `
        <div class="person-header"><h2>${avatarHtml(user, 'small')}${escapeHtml(user.name)}</h2></div>
        <div class="hp-meter">
          <span class="hp-rate"><span class="hp-num">0</span>%</span><span class="hp-rate-label"></span>
          <div class="hp-bar"><div class="bar-fill"></div></div>
        </div>`;
      summary.appendChild(el);
      m = { el, num: el.querySelector('.hp-num'), label: el.querySelector('.hp-rate-label'), fill: el.querySelector('.bar-fill') };
      historyMeters.set(user.id, m);
    }
    const real = tasks.filter(t => ['done', 'pending', 'carried'].includes(t.status));
    const done = real.filter(t => t.status === 'done').length;
    const rate = real.length ? done / real.length : 0;
    m.label.textContent = real.length ? `${done} de ${real.length} tareas` : 'sin tareas';
    Motion.count(m.num, 'hist:num:' + user.id, rate * 100, { delay: intro ? 150 + i * 120 : 0 });
    Motion.to('hist:bar:' + user.id, rate, { dur: 800, delay: intro ? 150 + i * 120 : 0, onUpdate: v => { m.fill.style.transform = `scaleX(${v})`; } });
  });

  const columnsHtml = people.map(({ user, tasks }) => `
    <section class="history-person-card" style="${personStyle(user)}">
      <div class="person-header"><h2>Tareas de ${escapeHtml(user.name)}</h2></div>
      ${tasks.length === 0 ? '<div class="empty-state">Sin tareas esa semana.</div>' : tasks.map(t => `
        <div class="history-task-row">
          <div>
            <div class="ht-name">${escapeHtml(t.taskName)}
              ${t.carriedOver ? '<span class="carried-badge">Atrasada</span>' : ''}
              ${t.manualEntry ? '<span class="manual-badge">Manual</span>' : ''}
            </div>
            <div class="ht-when">${t.status === 'done' ? 'Hecha el ' + formatDateTime(t.completedAt) : statusLabel(t)}</div>
          </div>
          <span class="badge status-${t.status}">${shortStatus(t)}</span>
        </div>
      `).join('')}
    </section>
  `).join('');

  const swapsHtml = swaps.length === 0
    ? '<p class="hint">No hubo intercambios esa semana.</p>'
    : swaps.map(s => `
      <div class="swap-history-item">
        <div class="sh-top">
          <span>${escapeHtml(s.fromTaskName)} ⇄ ${escapeHtml(s.toTaskName)}</span>
          <span class="badge status-${s.status}">${s.status === 'pending' ? 'Pendiente' : s.status === 'accepted' ? 'Aceptado' : 'Rechazado'}</span>
        </div>
        <div class="hint">${formatDateTime(s.createdAt)}</div>
        ${s.requestMessage ? `<div class="sh-msg">Pedido: “${escapeHtml(s.requestMessage)}”</div>` : ''}
        ${s.responseMessage ? `<div class="sh-msg">Respuesta: “${escapeHtml(s.responseMessage)}”</div>` : ''}
      </div>
    `).join('');

  detail.innerHTML = `
    <div class="history-columns">${columnsHtml}</div>
    <h2 class="section-title">Intercambios de la semana</h2>
    ${swapsHtml}
  `;
}

// ---------------- Estadísticas ----------------
//
// Computed in the browser from /api/weeks + /api/history so the period can be
// filtered without touching the backend. Same rules as db/stats.js: only
// closed weeks (weekStart < current week); "not completed" = pending or
// carried. Chart nodes are built once and keyed; changing the period tweens
// every value from where it is to where it should be.

const statsState = { period: '12', histories: new Map(), closedWeeks: [], built: false };

function setStatsPeriodUI() {
  document.querySelectorAll('#stats-period [data-period]').forEach(b => {
    b.setAttribute('aria-checked', String(b.dataset.period === statsState.period));
    b.tabIndex = b.dataset.period === statsState.period ? 0 : -1;
  });
}

document.getElementById('stats-period').addEventListener('click', e => {
  const b = e.target.closest('[data-period]');
  if (!b || b.dataset.period === statsState.period) return;
  statsState.period = b.dataset.period;
  setStatsPeriodUI();
  renderStats(false);
});
document.getElementById('stats-period').addEventListener('keydown', e => {
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
  const btns = [...document.querySelectorAll('#stats-period [data-period]')];
  const i = btns.findIndex(b => b.dataset.period === statsState.period);
  const next = btns[(i + (e.key === 'ArrowRight' ? 1 : -1) + btns.length) % btns.length];
  next.click();
  next.focus();
});

async function loadStats() {
  setStatsPeriodUI();
  const content = document.getElementById('stats-content');
  const current = state.currentWeekStart || thisWeekStart();
  const { weeks } = await api('/weeks');
  const closed = weeks.filter(w => w < current).sort();
  statsState.closedWeeks = closed;
  if (closed.length === 0) {
    statsState.built = false;
    content.innerHTML = '<div class="stats-empty">Todavía no hay semanas cerradas. Las estadísticas aparecen cuando termine la primera semana.</div>';
    return;
  }
  const missing = closed.filter(w => !statsState.histories.has(w));
  const results = await Promise.all(missing.map(w => api('/history?weekStart=' + w).catch(() => null)));
  missing.forEach((w, i) => { if (results[i]) statsState.histories.set(w, results[i]); });
  renderStats(true);
}

function computeClientStats(weeks) {
  const members = state.me.members;
  const perUser = new Map(members.map(m => [m.id, { user: m, perfect: 0, done: 0, total: 0 }]));
  const tasks = new Map();
  const perWeek = [];
  let completed = 0, notCompleted = 0;

  weeks.forEach(w => {
    const h = statsState.histories.get(w);
    if (!h) return;
    const week = { week: w, done: 0, total: 0, byUser: {} };
    Object.values(h.byUser).forEach(({ user, tasks: list }) => {
      const real = list.filter(t => ['done', 'pending', 'carried'].includes(t.status));
      const d = real.filter(t => t.status === 'done').length;
      week.byUser[user.id] = d;
      week.done += d;
      week.total += real.length;
      completed += d;
      notCompleted += real.length - d;
      const pu = perUser.get(user.id);
      if (pu) {
        pu.done += d;
        pu.total += real.length;
        if (real.length > 0 && d === real.length) pu.perfect += 1;
      }
      real.forEach(t => {
        const key = t.taskName || '(tarea eliminada)';
        if (!tasks.has(key)) tasks.set(key, { name: key, completed: 0, total: 0 });
        const b = tasks.get(key);
        b.total += 1;
        if (t.status === 'done') b.completed += 1;
      });
    });
    perWeek.push(week);
  });

  const taskList = [...tasks.values()].filter(t => t.total > 0).map(t => ({ ...t, rate: t.completed / t.total }));
  const best = [...taskList].sort((a, b) => b.rate - a.rate || b.total - a.total).slice(0, 5);
  const worst = [...taskList].sort((a, b) => a.rate - b.rate || b.total - a.total).slice(0, 5);
  return { completed, notCompleted, perUser: [...perUser.values()], perWeek, best, worst, weeks: perWeek.length };
}

function buildStatsSkeleton() {
  const content = document.getElementById('stats-content');
  const members = state.me.members;
  content.innerHTML = `
    <div class="stats-grid">
      <section class="stat-card">
        <h3>Cumplimiento general</h3>
        <p class="stat-subtitle" id="st-sub-overall"></p>
        <div class="donut-wrap">
          <div class="donut">
            <svg viewBox="0 0 180 180" aria-hidden="true">
              <circle cx="90" cy="90" r="74" fill="none" stroke="${PERSON_SOFT[0]}" stroke-width="18" pathLength="100"/>
              <circle id="st-donut" cx="90" cy="90" r="74" fill="none" stroke="var(--moss)" stroke-width="18" pathLength="100" stroke-linecap="round" stroke-dasharray="0 100"/>
            </svg>
            <div class="donut-center"><span class="donut-num"><span id="st-pct">0</span>%</span><span class="donut-cap">a tiempo</span></div>
          </div>
          <div class="legend">
            <div class="legend-item"><span class="legend-swatch" style="background:var(--moss)"></span>Hechas a tiempo<span class="legend-value" id="st-done">0</span></div>
            <div class="legend-item"><span class="legend-swatch" style="background:${PERSON_SOFT[0]};box-shadow:inset 0 0 0 1px var(--line-strong)"></span>Sin hacer<span class="legend-value" id="st-notdone">0</span></div>
          </div>
        </div>
      </section>
      <section class="stat-card">
        <h3>Versus</h3>
        <p class="stat-subtitle">Semanas en que cada uno hizo el 100% de lo suyo.</p>
        <div class="duel">
          ${members.map(m => `
            <div class="duel-row" style="${personStyle(m)}">
              <div class="duel-head">${avatarHtml(m, 'small')}<span class="duel-name">${escapeHtml(m.name)}</span><span class="duel-val"><span id="st-perfect-${m.id}">0</span><small id="st-perfect-of-${m.id}"></small></span></div>
              <div class="bar-track"><div class="bar-fill" id="st-perfect-bar-${m.id}"></div></div>
              <p class="hint"><span id="st-rate-${m.id}">0</span>% de sus tareas, a tiempo</p>
            </div>`).join('')}
        </div>
      </section>
      <section class="stat-card wide">
        <h3>Semana a semana</h3>
        <p class="stat-subtitle">Porcentaje de tareas hechas a tiempo, y quién las hizo.</p>
        <div class="trend" id="st-trend" role="list"></div>
        <div class="trend-legend">${members.slice(0, 2).map(m => `<span class="legend-item"><span class="legend-swatch" style="background:${colorFor(m.id)}"></span>${escapeHtml(m.name)}</span>`).join('')}</div>
      </section>
      <section class="stat-card">
        <h3>Las que siempre se hacen</h3>
        <p class="stat-subtitle">Tareas con mejor cumplimiento.</p>
        <div class="rank" id="st-best"></div>
      </section>
      <section class="stat-card">
        <h3>Las que más cuestan</h3>
        <p class="stat-subtitle">Tareas que más veces quedaron sin hacer.</p>
        <div class="rank" id="st-worst"></div>
      </section>
    </div>`;
  statsState.built = true;
  statsState.trendCols = new Map();
  statsState.rankRows = { best: new Map(), worst: new Map() };
}

function renderStats(intro) {
  if (!statsState.built || !document.getElementById('st-donut')) buildStatsSkeleton();
  if (intro) Motion.reset('st:');
  const weeks = statsState.period === 'all' ? statsState.closedWeeks : statsState.closedWeeks.slice(-Number(statsState.period));
  const s = computeClientStats(weeks);
  const total = s.completed + s.notCompleted;
  const pct = total ? (s.completed / total) * 100 : 0;
  const d0 = intro ? 200 : 0;

  document.getElementById('st-sub-overall').textContent = `${total} tareas asignadas en ${s.weeks} ${s.weeks === 1 ? 'semana cerrada' : 'semanas cerradas'}.`;
  const donut = document.getElementById('st-donut');
  Motion.to('st:donut', pct, { dur: 1100, delay: d0, ease: Motion.ease.inOut, onUpdate: v => donut.setAttribute('stroke-dasharray', `${Math.max(0, v - 0.01)} 100`) });
  Motion.count(document.getElementById('st-pct'), 'st:pct', pct, { dur: 1100, delay: d0 });
  Motion.count(document.getElementById('st-done'), 'st:done', s.completed, { delay: d0 });
  Motion.count(document.getElementById('st-notdone'), 'st:notdone', s.notCompleted, { delay: d0 });

  s.perUser.forEach((u, i) => {
    const id = u.user.id;
    const bar = document.getElementById('st-perfect-bar-' + id);
    if (!bar) return;
    document.getElementById('st-perfect-of-' + id).textContent = ` de ${s.weeks}`;
    Motion.count(document.getElementById('st-perfect-' + id), 'st:perfect:' + id, u.perfect, { delay: d0 + i * 120 });
    Motion.count(document.getElementById('st-rate-' + id), 'st:rate:' + id, u.total ? (u.done / u.total) * 100 : 0, { delay: d0 + i * 120 });
    Motion.to('st:pbar:' + id, s.weeks ? u.perfect / s.weeks : 0, { dur: 900, delay: d0 + i * 120, onUpdate: v => { bar.style.transform = `scaleX(${v})`; } });
  });

  renderTrend(s, intro);
  renderRank('best', s.best, 'is-high', intro);
  renderRank('worst', s.worst, 'is-low', intro, true);
}

function shortWeek(w) {
  const [, m, d] = w.split('-').map(Number);
  return `${d}/${m}`;
}

function renderTrend(s, intro) {
  const box = document.getElementById('st-trend');
  const cols = statsState.trendCols;
  const [a, b] = state.me.members;
  const seen = new Set();
  s.perWeek.forEach((w, i) => {
    seen.add(w.week);
    let col = cols.get(w.week);
    if (!col) {
      const el = document.createElement('div');
      el.className = 'trend-col';
      el.setAttribute('role', 'listitem');
      el.innerHTML = `<div class="trend-bar-wrap"><div class="trend-bar"></div></div><span class="trend-label">${shortWeek(w.week)}</span>`;
      col = { el, bar: el.querySelector('.trend-bar') };
      cols.set(w.week, col);
    }
    box.appendChild(col.el); // keeps chronological order
    const rate = w.total ? w.done / w.total : 0;
    const aDone = a ? (w.byUser[a.id] || 0) : 0;
    col.bar.style.setProperty('--split', (w.done ? (aDone / w.done) * 100 : 50) + '%');
    const label = `Semana del ${shortWeek(w.week)}: ${Math.round(rate * 100)}% (${w.done} de ${w.total})` + (a && b ? `. ${a.name} ${aDone}, ${b.name} ${w.byUser[b.id] || 0}` : '');
    col.el.title = label;
    col.el.setAttribute('aria-label', label);
    Motion.to('st:trend:' + w.week, rate, { from: col.isNew === false ? undefined : 0, dur: 800, delay: intro ? 300 + i * 40 : (col.isNew === false ? 0 : 120), onUpdate: v => { col.bar.style.transform = `scaleY(${v})`; } });
    col.isNew = false;
  });
  cols.forEach((col, week) => {
    if (seen.has(week)) return;
    cols.delete(week);
    Motion.to('st:trend:' + week, 0, { dur: 300, onUpdate: v => { col.bar.style.transform = `scaleY(${v})`; } }).then(() => { col.el.remove(); Motion.reset('st:trend:' + week); });
  });
  // Narrow screens: show every other label when there are many weeks.
  box.classList.toggle('dense', s.perWeek.length > 8);
}

function renderRank(kind, list, cls, intro, inverse) {
  const box = document.getElementById('st-' + kind);
  const rows = statsState.rankRows[kind];
  if (list.length === 0) {
    rows.clear();
    box.innerHTML = '<p class="hint">Sin datos en este período.</p>';
    return;
  }
  const empty = box.querySelector('.hint');
  if (empty) empty.remove();
  const seen = new Set();
  list.forEach((t, i) => {
    seen.add(t.name);
    let row = rows.get(t.name);
    if (!row) {
      const el = document.createElement('div');
      el.className = 'rank-row ' + cls;
      el.innerHTML = `<span class="rank-name"></span><span class="rank-val"></span><div class="bar-track"><div class="bar-fill"></div></div>`;
      el.querySelector('.rank-name').textContent = t.name;
      row = { el, fill: el.querySelector('.bar-fill'), val: el.querySelector('.rank-val') };
      rows.set(t.name, row);
    }
    box.appendChild(row.el);
    const value = inverse ? 1 - t.rate : t.rate;
    row.val.textContent = inverse ? `${t.total - t.completed} de ${t.total}` : `${Math.round(t.rate * 100)}%`;
    row.el.title = `${t.name}: hecha ${t.completed} de ${t.total} veces`;
    Motion.to(`st:rank:${kind}:${t.name}`, value, { dur: 800, delay: intro ? 400 + i * 70 : 0, onUpdate: v => { row.fill.style.transform = `scaleX(${v})`; } });
  });
  rows.forEach((row, name) => {
    if (seen.has(name)) return;
    rows.delete(name);
    row.el.remove();
    Motion.reset(`st:rank:${kind}:${name}`);
  });
}

// ---------------- Tareas globales ----------------

async function loadGlobalTasks() {
  const { tasks } = await api('/global-tasks');
  state.globalTasks = tasks;
  const counter = document.getElementById('global-tasks-count');
  if (counter) Motion.count(counter, 'gt:count', tasks.filter(t => t.status !== 'done').length);
  const container = document.getElementById('global-tasks-list');
  if (!container) return;
  container.innerHTML = tasks.map(t => `
    <div class="global-task-item ${t.status === 'done' ? 'done' : ''}">
      <div class="gti-body">
        <div class="gti-name">${escapeHtml(t.name)}</div>
        ${t.description ? '<div class="gti-desc">' + escapeHtml(t.description) + '</div>' : ''}
      </div>
      <div class="gti-actions">
        <button class="btn ghost small toggle-gt" data-id="${t.id}">${t.status === 'done' ? 'Reabrir' : 'Marcar hecha'}</button>
        <button class="btn ghost small edit-gt" data-id="${t.id}">Editar</button>
        <button class="btn ghost small danger-text delete-gt" data-id="${t.id}">Eliminar</button>
      </div>
    </div>
  `).join('');

  container.querySelectorAll('.toggle-gt').forEach(b => {
    b.addEventListener('click', async () => {
      await api('/global-tasks/' + b.dataset.id + '/toggle', { method: 'POST' });
      await loadGlobalTasks();
    });
  });
  container.querySelectorAll('.edit-gt').forEach(b => {
    b.addEventListener('click', () => openEditGlobalTaskModal(b.dataset.id));
  });
  container.querySelectorAll('.delete-gt').forEach(b => {
    b.addEventListener('click', async () => {
      if (!(await UI.confirm('Se borra de la lista y queda registrada en la actividad.', { title: '¿Eliminar esta tarea global?' }))) return;
      await api('/global-tasks/' + b.dataset.id, { method: 'DELETE' });
      await loadGlobalTasks();
    });
  });
}

document.getElementById('form-new-global-task').addEventListener('submit', async e => {
  e.preventDefault();
  const name = document.getElementById('new-global-task-name').value;
  const description = document.getElementById('new-global-task-desc').value;
  await api('/global-tasks', { method: 'POST', body: JSON.stringify({ name, description }) });
  document.getElementById('new-global-task-name').value = '';
  document.getElementById('new-global-task-desc').value = '';
  await loadGlobalTasks();
  await loadGlobalTasksHistory();
});

async function loadGlobalTasksHistory() {
  const container = document.getElementById('global-tasks-history-content');
  if (!container) return;
  try {
    const { history } = await api('/global-tasks/history');
    if (history.length === 0) {
      container.innerHTML = '<p class="hint">Todavía no hay actividad.</p>';
      return;
    }
    container.innerHTML = '<ul class="activity-list">' + history.map(h => {
      const label = { created: 'creó', completed: 'completó', reopened: 'reabrió', deleted: 'eliminó' }[h.action] || h.action;
      return `<li class="is-${h.action}">${escapeHtml(h.userName)} ${label} <strong>${escapeHtml(h.taskName)}</strong><br><span class="hint">${formatDateTime(h.timestamp)}</span></li>`;
    }).join('') + '</ul>';
  } catch {}
}

// ---------------- Editar tarea global (modal) ----------------

const editGlobalTaskModal = document.getElementById('edit-global-task-modal');
let editingGlobalTaskId = null;

document.getElementById('edit-global-task-cancel').addEventListener('click', () => { editGlobalTaskModal.hidden = true; });

function openEditGlobalTaskModal(taskId) {
  const task = state.globalTasks.find(t => t.id === taskId);
  if (!task) return;
  editingGlobalTaskId = taskId;
  document.getElementById('edit-global-task-name').value = task.name;
  document.getElementById('edit-global-task-desc').value = task.description || '';
  document.getElementById('edit-global-task-error').textContent = '';
  editGlobalTaskModal.hidden = false;
}

document.getElementById('edit-global-task-save').addEventListener('click', async () => {
  const errEl = document.getElementById('edit-global-task-error');
  errEl.textContent = '';
  const name = document.getElementById('edit-global-task-name').value.trim();
  if (!name) { errEl.textContent = 'El nombre no puede estar vacío.'; return; }
  try {
    await api('/global-tasks/' + editingGlobalTaskId, {
      method: 'PUT',
      body: JSON.stringify({ name, description: document.getElementById('edit-global-task-desc').value.trim() })
    });
    editGlobalTaskModal.hidden = true;
    await loadGlobalTasks();
  } catch (err) {
    errEl.textContent = err.message;
  }
});

// ---------------- Lista de compra ----------------

async function loadShoppingList() {
  const { items } = await api('/shopping-items');
  const container = document.getElementById('shopping-items-list');
  if (!container) return;
  const countEl = document.getElementById('shopping-count');
  if (countEl) Motion.count(countEl, 'shop:count', items.length);
  if (items.length === 0) {
    container.innerHTML = '';
    if (!document.getElementById('shopping-empty')) container.insertAdjacentHTML('beforebegin', '<p id="shopping-empty" class="stats-empty">No falta nada. Cuando se termine algo, sumalo acá.</p>');
    return;
  }
  const emptyEl = document.getElementById('shopping-empty');
  if (emptyEl) emptyEl.remove();
  container.innerHTML = items.map(i => `
    <div class="shop-item">
      <span class="shop-bullet" aria-hidden="true"></span>
      <span class="shop-name">${escapeHtml(i.name)}</span>
      <button class="btn ghost small delete-shopping-item" data-id="${i.id}" aria-label="Ya lo compré: ${escapeHtml(i.name)}">Comprado</button>
    </div>
  `).join('');

  container.querySelectorAll('.delete-shopping-item').forEach(b => {
    b.addEventListener('click', async () => {
      try {
        await api('/shopping-items/' + b.dataset.id, { method: 'DELETE' });
        await loadShoppingList();
      } catch (err) {
        document.getElementById('shopping-error').textContent = err.message;
      }
    });
  });
}

document.getElementById('form-new-shopping-item').addEventListener('submit', async e => {
  e.preventDefault();
  const errEl = document.getElementById('shopping-error');
  errEl.textContent = '';
  const input = document.getElementById('new-shopping-item-name');
  const name = input.value.trim();
  if (!name) { errEl.textContent = 'Escribí el artículo que falta comprar.'; return; }
  try {
    await api('/shopping-items', { method: 'POST', body: JSON.stringify({ name }) });
    input.value = '';
    await loadShoppingList();
  } catch (err) {
    errEl.textContent = err.message;
  }
});

// ---------------- Calendario ----------------
//
// Los eventos son del HOGAR, no de quien los crea (RF-14). Las fechas viajan
// como strings 'YYYY-MM-DD' / 'YYYY-MM' (comparación lexicográfica segura) y
// "hoy" lo resuelve el SERVIDOR (getDateInTimezone) — acá NUNCA se usa
// new Date().toISOString() para fechas de calendario (mismo trap que
// thisWeekStart, ver git log).

// Paleta copiada idéntica de CALENDAR_COLORS en server.js (el server es la
// fuente de verdad y valida contra este set exacto).
const CALENDAR_COLORS = [
  '#c1652f', '#7a6bb5', '#6f8f6a', '#a4512f', '#3a7d82',
  '#b5853f', '#5d7fb0', '#8a5f9e', '#c0392b', '#7f8c6a'
];
const CALENDAR_MAX_PILLS = 3;

// Fecha de HOY en el navegador como 'YYYY-MM-DD' con aritmética LOCAL (sin
// toISOString, que devuelve UTC). Solo se usa como mes inicial por defecto:
// la fuente de verdad para "hoy" es state.calendar.today (del servidor).
function localTodayStr() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + dd;
}

function calendarEventsForDate(date) {
  return state.calendar.events.filter(ev => ev.startDate <= date && ev.endDate >= date);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function formatMonthLabel(month) {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });
}

function formatFullDate(date) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' });
}

// Carga el mes visible y lo pinta. El mes por defecto es el del navegador
// (localTodayStr) y el highlight de "hoy" usa el `today` que devuelve el
// servidor: si el navegador está en otra timezone, "Hoy" igualmente devuelve
// al mes correcto.
async function loadCalendar() {
  if (!state.calendar.month) {
    state.calendar.month = localTodayStr().slice(0, 7);
  }
  const { events, today, todayMonth } = await api('/calendar-events?month=' + state.calendar.month);
  state.calendar.events = events;
  state.calendar.today = today;
  state.calendar.todayMonth = todayMonth;
  renderCalendarGrid();
}

function renderCalendarGrid() {
  const month = state.calendar.month;
  document.getElementById('calendar-month-label').textContent = formatMonthLabel(month);
  document.getElementById('calendar-weekdays').innerHTML = WEEKDAY_LABELS_ES
    .map(d => `<div class="calendar-weekday">${d}</div>`)
    .join('');

  const today = state.calendar.today;
  const gridEl = document.getElementById('calendar-grid');
  gridEl.innerHTML = calendarMonthGrid(month).map(cell => {
    if (!cell.date) return '<div class="calendar-cell empty"></div>';
    const dayEvents = calendarEventsForDate(cell.date);
    const isToday = cell.date === today;
    return `
      <div class="calendar-cell${isToday ? ' is-today' : ''}${dayEvents.length ? ' has-events' : ''}" data-date="${cell.date}" tabindex="0" role="button" aria-label="${formatFullDate(cell.date)}${dayEvents.length ? ', ' + dayEvents.length + ' evento' + (dayEvents.length === 1 ? '' : 's') : ''}">
        <div class="cell-day">${cell.day}</div>
        ${dayEvents.slice(0, CALENDAR_MAX_PILLS).map(ev => `
          <div class="event-pill" style="background:${ev.color}" data-date="${cell.date}">
            ${ev.allDay ? '' : `<span class="event-pill-time">${ev.startTime || ''}</span>`}<span class="event-pill-title">${escapeHtml(ev.title)}</span>
          </div>
        `).join('')}
        ${dayEvents.length > CALENDAR_MAX_PILLS ? `<div class="event-pill more-pill" data-date="${cell.date}">+${dayEvents.length - CALENDAR_MAX_PILLS} más</div>` : ''}
        ${dayEvents.length ? `<div class="cell-dots" aria-label="${dayEvents.length} evento${dayEvents.length === 1 ? '' : 's'}">${dayEvents.slice(0, 4).map(ev => `<span class="cell-dot" style="background:${ev.color}"></span>`).join('')}</div>` : ''}
      </div>
    `;
  }).join('');

  // Clic en celda: con eventos → day view; vacía → crear pre-llenado (RF-04/RF-10).
  gridEl.querySelectorAll('.calendar-cell[data-date]').forEach(cell => {
    cell.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); cell.click(); } });
    cell.addEventListener('click', () => {
      const date = cell.dataset.date;
      if (calendarEventsForDate(date).length > 0) openDayView(date);
      else openEventModal(date, null);
    });
  });
  // Clic en un pill o en "+N más" → day view (RF-09).
  gridEl.querySelectorAll('.event-pill[data-date]').forEach(pill => {
    pill.addEventListener('click', e => {
      e.stopPropagation();
      openDayView(pill.dataset.date);
    });
  });
}

// -------- modal crear/editar evento --------

function buildColorSwatches(selectedColor) {
  const wrap = document.getElementById('event-swatches');
  wrap.innerHTML = CALENDAR_COLORS.map(color => `
    <button type="button" role="radio" aria-checked="${color === selectedColor}" class="color-swatch${color === selectedColor ? ' selected' : ''}" data-color="${color}" style="background:${color}" aria-label="Color ${color}"></button>
  `).join('');
  wrap.querySelectorAll('.color-swatch').forEach(sw => {
    sw.addEventListener('click', () => {
      document.getElementById('event-color').value = sw.dataset.color;
      wrap.querySelectorAll('.color-swatch').forEach(s => { s.classList.toggle('selected', s === sw); s.setAttribute('aria-checked', String(s === sw)); });
    });
  });
}

function updateEventAllDayUI() {
  const allDay = document.getElementById('event-all-day').checked;
  const startTime = document.getElementById('event-start-time');
  const endTime = document.getElementById('event-end-time');
  startTime.disabled = allDay;
  endTime.disabled = allDay;
  if (allDay) { startTime.value = ''; endTime.value = ''; }
}

// Abre el modal de evento. Con event != null edita (RF-11); con date != null
// pre-llena la fecha inicial con ese día (RF-04); sin nada, usa el "hoy" del
// servidor (RF-04 general).
function openEventModal(date, event) {
  const editing = !!event;
  state.calendar.editingId = editing ? event.id : null;
  document.getElementById('event-modal-title').textContent = editing ? 'Editar evento' : 'Nuevo evento';
  document.getElementById('event-title').value = editing ? event.title : '';
  document.getElementById('event-description').value = editing ? (event.description || '') : '';
  const color = editing ? event.color : CALENDAR_COLORS[0];
  document.getElementById('event-color').value = color;
  buildColorSwatches(color);
  const startDate = editing ? event.startDate : (date || state.calendar.today);
  document.getElementById('event-start-date').value = startDate;
  document.getElementById('event-end-date').value = editing ? event.endDate : startDate;
  document.getElementById('event-start-time').value = editing && event.startTime ? event.startTime : '';
  document.getElementById('event-end-time').value = editing && event.endTime ? event.endTime : '';
  document.getElementById('event-all-day').checked = editing ? !!event.allDay : false;
  updateEventAllDayUI();
  document.getElementById('event-error').textContent = '';
  document.getElementById('event-modal').hidden = false;
}

// Si la fecha inicial queda después de la final, la final se auto-extiende a
// la inicial (el server SIGUE devolviendo 400 si llega end < start — RF-15 S2).
document.getElementById('event-start-date').addEventListener('change', () => {
  const start = document.getElementById('event-start-date').value;
  const end = document.getElementById('event-end-date').value;
  if (start && end && start > end) document.getElementById('event-end-date').value = start;
});

document.getElementById('event-all-day').addEventListener('change', updateEventAllDayUI);
document.getElementById('event-cancel').addEventListener('click', () => {
  document.getElementById('event-modal').hidden = true;
});
document.getElementById('event-save').addEventListener('click', async () => {
  const errEl = document.getElementById('event-error');
  errEl.textContent = '';
  const payload = {
    title: document.getElementById('event-title').value.trim(),
    description: document.getElementById('event-description').value.trim(),
    color: document.getElementById('event-color').value,
    startDate: document.getElementById('event-start-date').value,
    endDate: document.getElementById('event-end-date').value,
    startTime: document.getElementById('event-start-time').value || null,
    endTime: document.getElementById('event-end-time').value || null,
    allDay: document.getElementById('event-all-day').checked
  };
  try {
    const id = state.calendar.editingId;
    if (id) {
      await api('/calendar-events/' + id, { method: 'PUT', body: JSON.stringify(payload) });
    } else {
      await api('/calendar-events', { method: 'POST', body: JSON.stringify(payload) });
    }
    document.getElementById('event-modal').hidden = true;
    await loadCalendar();
  } catch (err) {
    // Los mensajes de validación del server son los pinned (RF-15): se
    // muestran tal cual vienen.
    errEl.textContent = err.message;
  }
});

// -------- day view --------

// Etiqueta de tiempo de un evento para el day view: "Todo el día" para
// all-day, "17:00 → 18:00" para un día con horario, y el rango completo de
// fechas para eventos multi-día (RF-10).
function dayEventRangeLabel(ev) {
  if (ev.allDay) return 'Todo el día';
  if (ev.startDate === ev.endDate) {
    return ev.startTime && ev.endTime ? `${ev.startTime} → ${ev.endTime}` : (ev.startTime || '');
  }
  return `${ev.startDate}${ev.startTime ? ' ' + ev.startTime : ''} → ${ev.endDate}${ev.endTime ? ' ' + ev.endTime : ''}`;
}

function openDayView(date) {
  state.calendar.dayViewDate = date;
  document.getElementById('day-view-title').textContent = formatFullDate(date);
  const dayEvents = calendarEventsForDate(date);
  const listEl = document.getElementById('day-view-list');
  if (dayEvents.length === 0) {
    listEl.innerHTML = '<div class="empty-state">No hay eventos este día.</div>';
  } else {
    listEl.innerHTML = dayEvents.map(ev => `
      <div class="day-event-row">
        <span class="day-event-swatch" style="background:${ev.color}"></span>
        <div class="day-event-body">
          <div class="day-event-title">${escapeHtml(ev.title)}</div>
          ${ev.description ? `<div class="day-event-desc">${escapeHtml(ev.description)}</div>` : ''}
          <div class="day-event-meta">${dayEventRangeLabel(ev)}</div>
        </div>
        <div class="day-event-actions">
          <button class="btn ghost small edit-day-event" data-id="${ev.id}">Editar</button>
          <button class="btn ghost small danger-text delete-day-event" data-id="${ev.id}">Eliminar</button>
        </div>
      </div>
    `).join('');
    listEl.querySelectorAll('.edit-day-event').forEach(btn => {
      btn.addEventListener('click', () => {
        const ev = state.calendar.events.find(e => e.id === btn.dataset.id);
        if (!ev) return;
        document.getElementById('day-view-modal').hidden = true;
        openEventModal(ev.startDate, ev);
      });
    });
    listEl.querySelectorAll('.delete-day-event').forEach(btn => {
      btn.addEventListener('click', () => {
        const ev = state.calendar.events.find(e => e.id === btn.dataset.id);
        if (!ev) return;
        openDeleteEventModal(ev);
      });
    });
  }
  document.getElementById('day-view-modal').hidden = false;
}

document.getElementById('day-view-close').addEventListener('click', () => {
  document.getElementById('day-view-modal').hidden = true;
});

// "Nuevo evento" desde el day view: cierra el detalle del día y abre el
// formulario pre-llenado con ESE día (RF-04, path "desde el detalle del día").
// Guard contra null a propósito: si el service worker sirve un index.html viejo
// sin este botón, el listener no se registra y el resto del módulo de
// calendario sigue funcionando (mismo criterio que el módulo Versus).
const dayViewNewEventBtn = document.getElementById('day-view-new-event');
if (dayViewNewEventBtn) {
  dayViewNewEventBtn.addEventListener('click', () => {
    const date = state.calendar.dayViewDate || state.calendar.today;
    document.getElementById('day-view-modal').hidden = true;
    openEventModal(date, null);
  });
}

// -------- eliminar evento (con confirmación, RF-12) --------

function openDeleteEventModal(event) {
  state.calendar.deletingId = event.id;
  document.getElementById('delete-event-text').textContent = event.title;
  document.getElementById('delete-event-modal').hidden = false;
}

document.getElementById('delete-event-cancel').addEventListener('click', () => {
  document.getElementById('delete-event-modal').hidden = true;
  state.calendar.deletingId = null;
});
document.getElementById('delete-event-confirm').addEventListener('click', async () => {
  const id = state.calendar.deletingId;
  if (!id) return;
  try {
    await api('/calendar-events/' + id, { method: 'DELETE' });
    document.getElementById('delete-event-modal').hidden = true;
    document.getElementById('day-view-modal').hidden = true;
    state.calendar.deletingId = null;
    await loadCalendar();
  } catch (err) {
    UI.toast(err.message, 'error');
  }
});

// -------- navegación de mes (RF-01) --------

document.getElementById('calendar-prev').addEventListener('click', () => {
  state.calendar.month = shiftMonth(state.calendar.month, -1);
  loadCalendar();
});
document.getElementById('calendar-next').addEventListener('click', () => {
  state.calendar.month = shiftMonth(state.calendar.month, 1);
  loadCalendar();
});
// "Hoy" vuelve al mes del servidor (todayMonth) — no al del navegador.
document.getElementById('calendar-today').addEventListener('click', () => {
  state.calendar.month = state.calendar.todayMonth;
  loadCalendar();
});
// "Nuevo evento" abre el modal sobre el día actual (RF-04).
document.getElementById('calendar-new-event').addEventListener('click', () => {
  openEventModal(state.calendar.today, null);
});

// Clic en el fondo de los modales de calendario los cierra (patrón avatar-modal).
['event-modal', 'day-view-modal', 'delete-event-modal'].forEach(id => {
  document.getElementById(id).addEventListener('click', (e) => {
    if (e.target === e.currentTarget) document.getElementById(id).hidden = true;
  });
});

// ---------------- Versus ----------------
//
// Tablero lúdico del hogar: cada integrante deja pruebas textuales sobre el
// otro y cada prueba aparece en la columna de QUIEN LA RECIBE (RF-06). El
// target lo decide SIEMPRE el server (RF-02/D1); acá solo se reparte por
// targetUserId: la columna de la izquierda ("me") muestra las pruebas que le
// hicieron al usuario actual y la derecha ("other") las de su pareja (D6).
// Borrado de dos pasos inline (D9): primer toque arma "¿Seguro?" y el segundo
// confirma; cualquier otra interacción o un timeout de ~3 s lo desarma
// (RF-08). El texto de las cards se escapa ANTES de insertarse (RF-07) usando
// escapeHtml de versus-utils.js (misma implementación que app.js:1576).
// TODOS los accesos DOM del módulo tienen guard contra null: un HTML viejo
// cacheado por el service worker no debe romper el boot ni el publish.

async function loadVersus() {
  const errEl = document.getElementById('versus-error');
  try {
    const { cards } = await api('/versus');
    state.versus.cards = cards;
    if (errEl) errEl.textContent = '';
    renderVersusBoard();
  } catch (err) {
    if (errEl) errEl.textContent = err.message;
  }
}

// Pareja derivada en cada render desde state.me.members vivo (D6: nunca
// cachear — los members solo cambian al bootear, pero el perfil puede editarse).
function versusOtherMember() {
  if (!state.me) return null;
  return state.me.members.find(m => m.id !== state.me.user.id) || null;
}

function renderVersusBoard() {
  const me = state.me.user;
  const other = versusOtherMember();
  const cardsFor = targetId => state.versus.cards
    .filter(c => c.targetUserId === targetId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  // Headers de la tabla (yugo de la T). Sin pareja → nombre '—'.
  renderVersusHead('versus-head-me', me, cardsFor(me.id).length);
  renderVersusHead('versus-head-other', other, other ? cardsFor(other.id).length : 0);
  // Cuerpo de la T: dos columnas de tarjetas.
  renderVersusSide('versus-side-me', cardsFor(me.id));
  renderVersusSide('versus-side-other', other ? cardsFor(other.id) : []);
}

// Pinta una celda del header de la tabla: avatar + nombre.
function renderVersusHead(headId, member, count) {
  const head = document.getElementById(headId);
  if (!head) return;
  const name = member && member.name ? member.name : '—';
  if (!head.querySelector('.versus-tally')) {
    head.innerHTML = `<span class="avatar-slot"></span><h3></h3><span class="versus-tally">0</span><span class="versus-tally-label"></span>`;
  }
  head.querySelector('.avatar-slot').innerHTML = member ? avatarHtml(member, '') : '';
  head.querySelector('h3').textContent = name;
  head.querySelector('.versus-tally-label').textContent = count === 1 ? 'prueba en contra' : 'pruebas en contra';
  head.style.color = member ? colorFor(member.id) : '';
  Motion.count(head.querySelector('.versus-tally'), 'vs:' + headId, count || 0);
}

// Pinta las tarjetas de un lado. Sin tarjetas → queda vacío (sin copy de
// estado vacío: lo pidió el usuario).
function renderVersusSide(sideId, cards) {
  const side = document.getElementById(sideId);
  if (!side) return;
  if (cards.length === 0) {
    side.innerHTML = '';
    return;
  }
  side.innerHTML = cards.map(card => {
    const isMine = card.creatorUserId === state.me.user.id;
    const isArmed = state.versus.armedDeleteId === card.id;
    return `
      <article class="versus-card${isArmed ? ' armed' : ''}" style="--person:${colorFor(card.creatorUserId)}">
        <div class="versus-card-text">${escapeHtml(card.text)}</div>
        <div class="versus-card-meta">
          ${vsIsNewCard(card, Date.now()) ? '<span class="versus-new-pill">Nueva</span>' : ''}
          <span class="versus-card-author">por ${escapeHtml(card.creatorUserName)}</span>
          ${isMine ? `<button class="btn ghost small versus-delete${isArmed ? ' armed' : ''}" data-id="${card.id}">${isArmed ? '¿Seguro?' : 'Eliminar'}</button>` : ''}
        </div>
      </article>`;
  }).join('');
}

// Desarma el borrado pendiente: limpia estado, timeout y el botón pintado.
function disarmVersusDelete() {
  const btn = document.querySelector('.versus-delete.armed');
  if (btn) { btn.classList.remove('armed'); btn.textContent = 'Eliminar'; }
  if (state.versus.armedTimeout) clearTimeout(state.versus.armedTimeout);
  state.versus.armedTimeout = null;
  state.versus.armedDeleteId = null;
}

const versusBoardEl = document.getElementById('versus-board');
if (versusBoardEl) versusBoardEl.addEventListener('click', async e => {
  const btn = e.target.closest('.versus-delete');
  if (!btn) {
    disarmVersusDelete();
    return;
  }
  const id = btn.dataset.id;
  if (state.versus.armedDeleteId === id) {
    disarmVersusDelete();
    try {
      await api('/versus/' + id, { method: 'DELETE' });
      await loadVersus();
    } catch (err) {
      const errEl = document.getElementById('versus-error');
      if (errEl) errEl.textContent = err.message;
    }
    return;
  }
  disarmVersusDelete();
  state.versus.armedDeleteId = id;
  btn.classList.add('armed');
  btn.textContent = '¿Seguro?';
  state.versus.armedTimeout = setTimeout(disarmVersusDelete, 3000);
});

// Cualquier otro clic de la app desarma el borrado pendiente (RF-08).
document.addEventListener('click', e => {
  const insideBoard = e.target && e.target.closest && e.target.closest('#versus-board');
  if (state.versus.armedDeleteId && !insideBoard) disarmVersusDelete();
});

const versusAddBtn = document.getElementById('btn-versus-add');
if (versusAddBtn) versusAddBtn.addEventListener('click', () => {
  const form = document.getElementById('form-new-versus-card');
  if (!form) return;
  form.hidden = !form.hidden;
  if (!form.hidden) {
    const textarea = document.getElementById('new-versus-card-text');
    if (textarea) textarea.focus();
  }
});

const versusForm = document.getElementById('form-new-versus-card');
if (versusForm) versusForm.addEventListener('submit', async e => {
  e.preventDefault();
  const form = e.currentTarget;
  const errEl = document.getElementById('versus-error');
  if (errEl) errEl.textContent = '';
  const textarea = document.getElementById('new-versus-card-text');
  const submitBtn = form ? form.querySelector('button[type="submit"]') : null;
  const text = textarea ? textarea.value.trim() : '';
  if (!text) {
    if (errEl) errEl.textContent = 'Escribí una prueba.';
    return;
  }
  if (submitBtn) submitBtn.disabled = true; // patrón de carga: deshabilitar mientras vuela el POST
  try {
    await api('/versus', { method: 'POST', body: JSON.stringify({ text }) });
    if (textarea) textarea.value = '';
    if (form) form.hidden = true;
    await loadVersus();
  } catch (err) {
    // Los mensajes del server son los pinned de la spec (RF-10): tal cual.
    if (errEl) errEl.textContent = err.message;
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
});

// ---------------- Nombres ----------------
//
// Lista compartida de sugerencias: el servidor ya devuelve los nombres en
// orden (vetados al final, después por total descendente). Cada integrante
// puede puntear cualquier nombre, incluso el propio, y borrar cualquiera.
// El color de la barra izquierda de cada tarjeta sale de colorFor(autor),
// igual que los avatares. Borrado de dos pasos con el mismo patrón de Versus:
// "Eliminar" arma "¿Seguro?" y se desarma con timeout o clic afuera.

let namesArmedDeleteId = null;
let namesArmedTimeout = null;

async function loadNames() {
  const errEl = document.getElementById('names-error');
  try {
    const { names } = await api('/baby-names');
    if (!state.names.length || document.getElementById('page-names').classList.contains('entering')) Motion.reset('nm:');
    state.names = names;
    if (errEl) errEl.textContent = '';
    renderNames();
  } catch (err) {
    if (errEl) errEl.textContent = err.message;
  }
}

function renderNames() {
  const listEl = document.getElementById('names-list');
  if (!listEl) return;
  if (state.names.length === 0) {
    listEl.innerHTML = '<p class="stats-empty">Todavía no hay nombres. Sumá el primero.</p>';
    return;
  }
  const members = state.me ? state.me.members : [];
  const myId = state.me && state.me.user && state.me.user.id;
  listEl.innerHTML = state.names.map((item, index) => {
    const author = item.createdByUserName || '';
    const scores = item.scores || {};
    const vetoed = Object.values(scores).includes(-1);
    const total = Object.values(scores)
      .reduce((sum, value) => sum + (typeof value === 'number' && value > 0 ? value : 0), 0);
    const isArmed = namesArmedDeleteId === item.id;
    const scoreRows = members.map(member => {
      const current = scores[member.id];
      if (member.id !== myId) {
        let value = '<span class="names-score-empty">Sin puntaje</span>';
        if (current === -1) value = '<span class="names-score-value veto">Vetado</span>';
        else if ([1, 2, 3, 4, 5].includes(current)) value = `<span class="names-score-value">${current}</span>`;
        return `
        <div class="names-score-row">
          <span class="names-score-label">${avatarHtml(member, 'small')}${escapeHtml(member.name)}</span>
          <span class="names-score-readonly">${value}</span>
        </div>`;
      }
      const buttons = [-1, 1, 2, 3, 4, 5].map(score => {
        const label = score === -1 ? 'Vetar' : String(score);
        const active = current === score ? ' active' : '';
        const vetoClass = score === -1 ? ' veto' : '';
        return `<button type="button" class="names-score-btn${vetoClass}${active}" data-id="${item.id}" data-score="${score}" aria-label="${escapeHtml(member.name)}: ${label}">${label}</button>`;
      }).join('');
      return `
        <div class="names-score-row">
          <span class="names-score-label">${avatarHtml(member, 'small')}Tu puntaje</span>
          <div class="names-score-buttons">${buttons}</div>
        </div>`;
    }).join('');
    return `
      <article class="names-card${vetoed ? ' vetoed' : ''}${isArmed ? ' armed' : ''}" data-name-id="${item.id}" style="--person:${colorFor(myId)}">
        <div class="names-card-header">
          <span class="names-rank">#${index + 1}</span>
          <h3 class="names-card-title">${escapeHtml(item.name)}</h3>
          ${vetoed ? '<span class="names-veto-pill">Vetado</span>' : ''}
        </div>
        <div class="names-card-meta">
          <span>Sugerido por ${escapeHtml(author || '—')}</span>
          <span class="names-total">${total} puntos</span>
        </div>
        <div class="names-total-bar"><div class="bar-fill" data-total="${vetoed ? 0 : total / (5 * Math.max(1, members.length))}"></div></div>
        <div class="names-scores">${scoreRows}</div>
        <button type="button" class="btn ghost small names-delete${isArmed ? ' armed' : ''}" data-id="${item.id}">${isArmed ? '¿Seguro?' : 'Eliminar'}</button>
      </article>`;
  }).join('');
  listEl.querySelectorAll('.names-card').forEach((card, i) => {
    const fill = card.querySelector('.names-total-bar .bar-fill');
    const key = 'nm:' + card.dataset.nameId;
    const start = Motion.value(key);
    if (typeof start === 'number') fill.style.transform = `scaleX(${start})`;
    Motion.to(key, Number(fill.dataset.total), { dur: 700, delay: typeof start === 'number' ? 0 : 150 + i * 60, onUpdate: v => { fill.style.transform = `scaleX(${v})`; } });
  });
}

function disarmNamesDelete() {
  const btn = document.querySelector('.names-delete.armed');
  if (btn) { btn.classList.remove('armed'); btn.textContent = 'Eliminar'; }
  if (namesArmedTimeout) clearTimeout(namesArmedTimeout);
  namesArmedTimeout = null;
  namesArmedDeleteId = null;
}

const namesListEl = document.getElementById('names-list');
if (namesListEl) namesListEl.addEventListener('click', async e => {
  if (!namesListEl.contains(e.target)) return;
  const scoreBtn = e.target.closest('.names-score-btn');
  if (scoreBtn) {
    const errEl = document.getElementById('names-error');
    if (errEl) errEl.textContent = '';
    scoreBtn.disabled = true;
    try {
      await api('/baby-names/' + scoreBtn.dataset.id + '/score', {
        method: 'PUT',
        body: JSON.stringify({ score: Number(scoreBtn.dataset.score) })
      });
      await loadNames();
    } catch (err) {
      if (errEl) errEl.textContent = err.message;
    } finally {
      scoreBtn.disabled = false;
    }
    return;
  }
  const deleteBtn = e.target.closest('.names-delete');
  if (!deleteBtn) {
    disarmNamesDelete();
    return;
  }
  const id = deleteBtn.dataset.id;
  if (namesArmedDeleteId === id) {
    disarmNamesDelete();
    try {
      await api('/baby-names/' + id, { method: 'DELETE' });
      await loadNames();
    } catch (err) {
      const errEl = document.getElementById('names-error');
      if (errEl) errEl.textContent = err.message;
    }
    return;
  }
  disarmNamesDelete();
  namesArmedDeleteId = id;
  deleteBtn.classList.add('armed');
  deleteBtn.textContent = '¿Seguro?';
  namesArmedTimeout = setTimeout(disarmNamesDelete, 3000);
});

document.addEventListener('click', e => {
  const insideNames = e.target && e.target.closest && e.target.closest('#names-list');
  if (namesArmedDeleteId && !insideNames) disarmNamesDelete();
});

const namesAddBtn = document.getElementById('btn-names-add');
if (namesAddBtn) namesAddBtn.addEventListener('click', () => {
  const form = document.getElementById('form-new-name');
  if (!form) return;
  form.hidden = !form.hidden;
  if (!form.hidden) {
    const input = document.getElementById('new-name-text');
    if (input) input.focus();
  }
});

const namesForm = document.getElementById('form-new-name');
if (namesForm) namesForm.addEventListener('submit', async e => {
  e.preventDefault();
  const form = e.currentTarget;
  const errEl = document.getElementById('names-error');
  if (errEl) errEl.textContent = '';
  const input = document.getElementById('new-name-text');
  const submitBtn = form.querySelector('button[type="submit"]');
  const name = input ? input.value.trim() : '';
  if (!name) {
    if (errEl) errEl.textContent = 'Escribí un nombre.';
    return;
  }
  if (submitBtn) submitBtn.disabled = true;
  try {
    await api('/baby-names', { method: 'POST', body: JSON.stringify({ name }) });
    if (input) input.value = '';
    form.hidden = true;
    await loadNames();
  } catch (err) {
    if (errEl) errEl.textContent = err.message;
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
});

UI.enhanceAll();
LoginTransition.warm(document.querySelector('.login-card'));
boot();
