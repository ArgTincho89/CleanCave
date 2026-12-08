#!/usr/bin/env node
// Demo seed for local design review. Builds a realistic household (two
// members, ~10 weeks of history, swaps, calendar, shopping, versus, names)
// going ONLY through the public HTTP API, so every business rule (rotation,
// carry-over, permissions) is applied by the server itself.
//
// Usage:  node scripts/seed-demo.js [baseUrl]      (default http://localhost:3000)
// Refuses to run against anything that is not localhost.

const BASE = (process.argv[2] || process.env.SEED_URL || 'http://localhost:3000').replace(/\/$/, '');
const host = new URL(BASE).hostname;
if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(host)) {
  console.error(`Refusing to seed ${BASE}: only localhost is allowed.`);
  process.exit(1);
}

const PASSWORD = 'demo1234';
const MEMBERS = [
  { name: 'Delfina', username: 'delfina', password: PASSWORD },
  { name: 'Martín', username: 'martin', password: PASSWORD }
];
const PAST_WEEKS = 10;

const TASKS = [
  ['Baños', 'Semanal', 'Inodoro, ducha, lavatorio y espejo.'],
  ['Cocina', 'Semanal', 'Mesada, anafe y bacha.'],
  ['Mopa', 'Semanal', ''],
  ['Plumero y trapo por la casa', 'Semanal', ''],
  ['Terraza', 'Semanal', ''],
  ['Estacionamiento', 'Semanal', ''],
  ['Sótano', 'Semanal', ''],
  ['Escaleras', 'Semanal', ''],
  ['Tachos de basura', 'Semanal', 'Sacar, lavar y poner bolsa nueva.'],
  ['Plantas exterior', 'Semanal', ''],
  ['Cambiar sábanas', 'Semanal', ''],
  ['Jardín', 'Quincenal', 'Cortar el pasto y juntar hojas.'],
  ['Regar plantas interior', 'Quincenal', ''],
  ['Limpiar a Marcelo', 'Quincenal', 'Pecera: cambiar un tercio del agua.'],
  ['Cambiar toallas de baño', 'Quincenal', ''],
  ['Lavar alfombras', 'Quincenal', 'Baño y habitación.'],
  ['Cambiar trapos de cocina', 'Quincenal', ''],
  ['Cristales', 'Bimensual', ''],
  ['Lavar cojines y funda del sofá', 'Trimestral', ''],
  ['Horno', 'Semestral', ''],
  ['Heladera', 'Semestral', 'Vaciar, limpiar estantes y descongelar.'],
  ['Persianas', 'Semestral', '']
];

// Deterministic pseudo-random so the demo looks the same on every run.
let seed = 20261208;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

class Client {
  constructor(label) { this.label = label; this.cookie = ''; }
  async call(method, path, body) {
    const res = await fetch(BASE + '/api' + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(this.cookie ? { Cookie: this.cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined
    });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`${this.label} ${method} ${path} -> ${res.status} ${data.error || ''}`);
    return data;
  }
  get(p) { return this.call('GET', p); }
  post(p, b) { return this.call('POST', p, b || {}); }
  put(p, b) { return this.call('PUT', p, b || {}); }
  login(m) { return this.post('/auth/login', { username: m.username, password: m.password }); }
}

// Server clock control (see scripts/seed-clock.js). The rotation decides what
// is due from completion timestamps, so history must be written "in the past".
const CLOCK_FILE = process.env.SEED_CLOCK_FILE;
if (!CLOCK_FILE) {
  console.error('Set SEED_CLOCK_FILE and start the server with `node -r ./scripts/seed-clock.js server.js` (same SEED_CLOCK_FILE).');
  process.exit(1);
}
const TZ_OFFSET_HOURS = -3; // America/Argentina/Buenos_Aires (no DST)
function setClock(weekStart, dayOffset, hour) {
  const fs = require('fs');
  if (!weekStart) { fs.writeFileSync(CLOCK_FILE, '0'); return; }
  const [y, m, d] = addDays(weekStart, dayOffset).split('-').map(Number);
  const target = Date.UTC(y, m - 1, d, hour - TZ_OFFSET_HOURS, Math.floor(rand() * 60));
  fs.writeFileSync(CLOCK_FILE, String(target - Date.now()));
}

function addDays(iso, n) {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

async function main() {
  console.log(`Seeding ${BASE}`);
  const del = new Client('delfina');
  const mar = new Client('martin');

  try {
    await del.post('/auth/register-household', { householdName: 'La Cueva', members: MEMBERS });
    console.log('Household "La Cueva" created.');
  } catch (err) {
    if (!/en uso/.test(err.message)) throw err;
    console.log('Household already exists: nothing to do. Use a fresh DATA_DIR to reseed.');
    return;
  }
  await del.login(MEMBERS[0]);
  await mar.login(MEMBERS[1]);
  const me = await del.get('/me');
  const ids = { [me.members.find(m => m.name === 'Delfina').id]: del, [me.members.find(m => m.name === 'Martín').id]: mar };
  const delId = me.members.find(m => m.name === 'Delfina').id;
  const marId = me.members.find(m => m.name === 'Martín').id;

  for (const [name, frequencyLabel, description] of TASKS) {
    await del.post('/tasks', { name, frequencyLabel, description });
  }
  console.log(`${TASKS.length} tasks created.`);

  // Current week start (Sunday) from the server's "today", WITHOUT generating
  // it yet: past weeks are created first, in order, so carry-over into the
  // current week behaves as in real life. Sunday before 08:00 belongs to the
  // previous week (same rule as the server).
  const { today: serverToday } = await del.get('/calendar-events?month=2000-01');
  const dow = new Date(serverToday + 'T12:00:00Z').getUTCDay();
  let current = addDays(serverToday, -dow);
  if (dow === 0 && new Date().getHours() < 8) current = addDays(current, -7);
  const completionRate = { [delId]: 0.9, [marId]: 0.78 };

  // Replay each past week "live": move the server clock into that week, let
  // the app generate it on first visit (rotation + carry-over), then complete
  // tasks on different days of that week.
  for (let i = PAST_WEEKS; i >= 1; i--) {
    const weekStart = addDays(current, -7 * i);
    setClock(weekStart, 0, 10);
    const { byUser } = await del.get('/assignments?weekStart=' + weekStart);
    const entries = Object.values(byUser);

    if (i % 3 === 0) {
      const d = byUser[delId].tasks.filter(t => t.status === 'pending');
      const m = byUser[marId].tasks.filter(t => t.status === 'pending');
      if (d.length && m.length) {
        setClock(weekStart, 1, 19);
        const { swap } = await mar.post('/swaps', { fromAssignmentId: m[0].id, toAssignmentId: d[0].id, message: 'Tengo guardia, ¿me la cambiás?' });
        await del.post(`/swaps/${swap.id}/respond`, { decision: i === 6 ? 'deny' : 'accept', responseMessage: i === 6 ? 'Esta semana no puedo.' : 'Hecho.' });
      }
    }

    const fresh = (await del.get('/history?weekStart=' + weekStart)).byUser;
    for (const { user } of entries) {
      const client = ids[user.id];
      // A few perfect weeks for each, and some sloppy ones.
      const perfect = rand() < (user.id === delId ? 0.45 : 0.3);
      for (const t of fresh[user.id].tasks) {
        if (t.status !== 'pending') continue;
        if (perfect || rand() < completionRate[user.id]) {
          setClock(weekStart, 1 + Math.floor(rand() * 6), 9 + Math.floor(rand() * 12));
          await client.post(`/assignments/${t.id}/complete`);
        }
      }
    }
  }
  setClock(null);
  console.log(`${PAST_WEEKS} past weeks replayed.`);

  // Current week: some progress on both sides, one swap pending, one answered.
  const week = await del.get('/assignments?weekStart=' + current);
  const pendingOf = uid => week.byUser[uid].tasks.filter(t => t.status === 'pending');
  const dPending = pendingOf(delId);
  const mPending = pendingOf(marId);
  for (const t of dPending.slice(0, Math.ceil(dPending.length * 0.55))) await del.post(`/assignments/${t.id}/complete`);
  for (const t of mPending.slice(0, Math.ceil(mPending.length * 0.3))) await mar.post(`/assignments/${t.id}/complete`);

  const dLeft = pendingOf(delId).slice(Math.ceil(dPending.length * 0.55));
  const mLeft = pendingOf(marId).slice(Math.ceil(mPending.length * 0.3));
  if (dLeft.length > 1 && mLeft.length > 1) {
    const { swap } = await mar.post('/swaps', { fromAssignmentId: mLeft[0].id, toAssignmentId: dLeft[0].id, message: 'El jueves no llego, ¿me cambiás?' });
    await del.post(`/swaps/${swap.id}/respond`, { decision: 'accept', responseMessage: 'Dale, pero el sábado me cubrís.' });
    await del.post('/swaps', { fromAssignmentId: dLeft[1].id, toAssignmentId: mLeft[1].id, message: 'Esta te sale mejor a vos.' });
  }
  console.log('Current week in progress, swaps created.');

  // Household extras.
  for (const [name, description] of [
    ['Cambiar la cerradura del portón', 'Pedir presupuesto a dos cerrajeros.'],
    ['Renovar el seguro del auto', 'Vence a fin de mes.'],
    ['Arreglar la canilla del lavadero', ''],
    ['Llevar ropa a la tintorería', '']
  ]) await del.post('/global-tasks', { name, description });
  const { tasks: globals } = await mar.get('/global-tasks');
  await mar.post(`/global-tasks/${globals[globals.length - 1].id}/toggle`);

  for (const item of ['Detergente', 'Bolsas de residuos', 'Yerba', 'Papel higiénico', 'Tomates', 'Pilas AA', 'Café en grano']) {
    await (rand() < 0.5 ? del : mar).post('/shopping-items', { name: item });
  }

  const today = (await del.get('/calendar-events?month=' + current.slice(0, 7))).today;
  const month = today.slice(0, 7);
  const day = n => `${month}-${String(n).padStart(2, '0')}`;
  const events = [
    { title: 'Pago alquiler', color: '#c1652f', startDate: day(1), endDate: day(1), allDay: true },
    { title: 'Cumple de Juli', color: '#7a6bb5', startDate: day(6), endDate: day(6), startTime: '20:30', endTime: '23:30' },
    { title: 'Viene el plomero', color: '#3a7d82', startDate: today, endDate: today, startTime: '10:00', endTime: '11:00' },
    { title: 'Cena con amigos', color: '#c1652f', startDate: addDays(today, 2), endDate: addDays(today, 2), startTime: '21:00', endTime: '23:59' },
    { title: 'Escapada a la costa', color: '#5d7fb0', startDate: day(19), endDate: day(21), allDay: true },
    { title: 'Vencimiento expensas', color: '#c0392b', startDate: day(10), endDate: day(10), allDay: true },
    { title: 'Turno veterinaria', color: '#6f8f6a', startDate: day(15), endDate: day(15), startTime: '17:00', endTime: '17:30' }
  ];
  for (const ev of events) {
    await del.post('/calendar-events', { description: '', startTime: null, endTime: null, allDay: false, ...ev });
  }

  for (const text of ['Ordenó las especias por orden alfabético.', 'Dobla las toallas en tres, nunca en dos.', 'Tiene una planilla para el lavarropas.']) {
    await del.post('/versus', { text });
  }
  for (const text of ['Limpió el control remoto con alcohol isopropílico.', 'Plancha las bolsas de tela.']) {
    await mar.post('/versus', { text });
  }

  const names = ['Olivia', 'Bruno', 'Emma', 'Lorenzo', 'Alma', 'Gaspar'];
  const scores = { Olivia: [5, 4], Bruno: [3, 5], Emma: [4, 4], Lorenzo: [2, 3], Alma: [5, -1], Gaspar: [1, 2] };
  for (const [i, name] of names.entries()) {
    const { item: created } = await (i % 2 ? mar : del).post('/baby-names', { name });
    const id = created ? created.id : (await del.get('/baby-names')).names.find(n => n.name === name).id;
    await del.put(`/baby-names/${id}/score`, { score: scores[name][0] });
    await mar.put(`/baby-names/${id}/score`, { score: scores[name][1] });
  }

  console.log('Done. Log in with delfina / ' + PASSWORD + ' or martin / ' + PASSWORD);
}

main().catch(err => { console.error(err.message); process.exit(1); });
