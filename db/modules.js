// Household modules, member roles and first-visit intros.
// Pure helpers (no I/O): the DB layer calls normalizeData() on every load so
// legacy data.json files get sensible values lazily, without a migration step.

const TOGGLEABLE_MODULES = [
  'configure-week',
  'global-tasks',
  'shopping-list',
  'calendar',
  'tasks',
  'history',
  'stats',
  'versus',
  'names'
];

// Personal modules (versus, names) are opt-in for new households.
const DEFAULT_MODULES = TOGGLEABLE_MODULES.filter(m => m !== 'versus' && m !== 'names');

const INTRO_SECTIONS = ['dashboard', ...TOGGLEABLE_MODULES, 'settings', 'profile'];

const ROLES = ['admin', 'member'];

// Keeps only known module ids, deduped, in TOGGLEABLE_MODULES order.
function sanitizeModules(modules) {
  const wanted = new Set(modules);
  return TOGGLEABLE_MODULES.filter(m => wanted.has(m));
}

function legacyModules(data, householdId) {
  const modules = [...DEFAULT_MODULES];
  if ((data.versusCards || []).some(c => c.householdId === householdId)) modules.push('versus');
  if ((data.babyNames || []).some(n => n.householdId === householdId)) modules.push('names');
  return sanitizeModules(modules);
}

// Mutates and returns data. Idempotent.
function normalizeData(data) {
  (data.households || []).forEach(h => {
    h.modules = Array.isArray(h.modules) ? sanitizeModules(h.modules) : legacyModules(data, h.id);
  });
  (data.users || []).forEach(u => {
    // Every legacy account was a founder of its household.
    if (!ROLES.includes(u.role)) u.role = 'admin';
    // Legacy accounts already know the app: don't show first-visit intros.
    if (!Array.isArray(u.seenIntros)) u.seenIntros = [...INTRO_SECTIONS];
  });
  return data;
}

module.exports = {
  TOGGLEABLE_MODULES,
  DEFAULT_MODULES,
  INTRO_SECTIONS,
  ROLES,
  sanitizeModules,
  normalizeData
};
