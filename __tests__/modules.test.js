const {
  TOGGLEABLE_MODULES,
  DEFAULT_MODULES,
  INTRO_SECTIONS,
  ROLES,
  normalizeData
} = require('../db/modules');

function legacyData() {
  return {
    households: [
      { id: 'h1', name: 'Versus Home' },
      { id: 'h2', name: 'Plain Home' },
      { id: 'h3', name: 'Names Home' }
    ],
    users: [
      { id: 'u1', householdId: 'h1', name: 'Alice' },
      { id: 'u2', householdId: 'h2', name: 'Bob' }
    ],
    versusCards: [{ id: 'v1', householdId: 'h1', text: 'X' }],
    babyNames: [{ id: 'n1', householdId: 'h3', name: 'Ana' }]
  };
}

describe('modules constants', () => {
  it('DEFAULT_MODULES excludes the personal modules', () => {
    expect(DEFAULT_MODULES).not.toContain('versus');
    expect(DEFAULT_MODULES).not.toContain('names');
    expect(DEFAULT_MODULES).toHaveLength(TOGGLEABLE_MODULES.length - 2);
  });

  it('INTRO_SECTIONS wraps the toggleable modules', () => {
    expect(INTRO_SECTIONS[0]).toBe('dashboard');
    expect(INTRO_SECTIONS.slice(-2)).toEqual(['settings', 'profile']);
    expect(ROLES).toEqual(['admin', 'member']);
  });
});

describe('normalizeData', () => {
  it('returns the same (mutated) object', () => {
    const data = legacyData();
    expect(normalizeData(data)).toBe(data);
  });

  it('legacy household with versus data keeps versus', () => {
    const data = normalizeData(legacyData());
    expect(data.households[0].modules).toEqual([...DEFAULT_MODULES, 'versus']);
  });

  it('legacy household with names data keeps names', () => {
    const data = normalizeData(legacyData());
    expect(data.households[2].modules).toEqual([...DEFAULT_MODULES, 'names']);
  });

  it('legacy household without personal data gets the defaults', () => {
    const data = normalizeData(legacyData());
    expect(data.households[1].modules).toEqual(DEFAULT_MODULES);
  });

  it('works when versusCards/babyNames keys are missing', () => {
    const data = normalizeData({ households: [{ id: 'h1' }], users: [] });
    expect(data.households[0].modules).toEqual(DEFAULT_MODULES);
  });

  it('legacy user becomes admin and has seen every intro', () => {
    const data = normalizeData(legacyData());
    data.users.forEach(u => {
      expect(u.role).toBe('admin');
      expect(u.seenIntros).toEqual(INTRO_SECTIONS);
    });
  });

  it('keeps valid role and seenIntros, fixes invalid role', () => {
    const data = normalizeData({
      households: [],
      users: [
        { id: 'u1', role: 'member', seenIntros: ['dashboard'] },
        { id: 'u2', role: 'owner', seenIntros: [] }
      ]
    });
    expect(data.users[0]).toMatchObject({ role: 'member', seenIntros: ['dashboard'] });
    expect(data.users[1]).toMatchObject({ role: 'admin', seenIntros: [] });
  });

  it('sanitizes an existing modules array (unknown ids, duplicates, order)', () => {
    const data = normalizeData({
      households: [{ id: 'h1', modules: ['names', 'bogus', 'calendar', 'names', 'configure-week'] }],
      users: [],
      versusCards: [{ householdId: 'h1' }]
    });
    expect(data.households[0].modules).toEqual(['configure-week', 'calendar', 'names']);
  });

  it('keeps an empty modules array empty', () => {
    const data = normalizeData({ households: [{ id: 'h1', modules: [] }], users: [] });
    expect(data.households[0].modules).toEqual([]);
  });

  it('is idempotent', () => {
    const once = normalizeData(legacyData());
    const snapshot = JSON.parse(JSON.stringify(once));
    expect(normalizeData(once)).toEqual(snapshot);
  });
});
