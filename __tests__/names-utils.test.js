// Tests unitarios de los helpers puros de la sección Nombres (db/names.js).
// Cubren la validación estricta del puntaje, el total, el veto y el orden:
// vetados al final, el resto por total descendente y desempates deterministas.

const { VALID_SCORES, normalizeScore, scoreTotal, isVetoed, sortNames } = require('../db/names');

describe('names-utils', () => {
  describe('VALID_SCORES', () => {
    it('should expose exactly the six accepted scores', () => {
      expect(VALID_SCORES).toEqual([-1, 1, 2, 3, 4, 5]);
    });
  });

  describe('normalizeScore', () => {
    it.each(VALID_SCORES)('should accept %p', (score) => {
      expect(normalizeScore(score)).toBe(score);
    });

    it.each([
      0,
      '1',
      1.5,
      null,
      undefined,
      true,
      false,
      6,
      -2,
      NaN
    ])('should reject %p', (value) => {
      expect(normalizeScore(value)).toBeNull();
    });
  });

  describe('scoreTotal', () => {
    it('should sum only positive scores', () => {
      expect(scoreTotal({ scores: { a: 5, b: 3, c: -1 } })).toBe(8);
    });

    it('should return 0 for missing or empty scores', () => {
      expect(scoreTotal({})).toBe(0);
      expect(scoreTotal({ scores: null })).toBe(0);
      expect(scoreTotal({ scores: {} })).toBe(0);
    });

    it('should ignore non-numeric values', () => {
      expect(scoreTotal({ scores: { a: 4, b: '5', c: null } })).toBe(4);
    });
  });

  describe('isVetoed', () => {
    it('should be true when any member scored -1', () => {
      expect(isVetoed({ scores: { a: 5, b: -1 } })).toBe(true);
    });

    it('should be false without vetoes, including missing scores', () => {
      expect(isVetoed({ scores: { a: 5, b: 1 } })).toBe(false);
      expect(isVetoed({})).toBe(false);
      expect(isVetoed({ scores: null })).toBe(false);
    });
  });

  describe('sortNames', () => {
    it('should put vetoed names at the bottom even with a high total', () => {
      const names = [
        { id: 'veto', createdAt: '2026-01-01T00:00:00.000Z', scores: { a: -1, b: 5 } },
        { id: 'low', createdAt: '2026-01-02T00:00:00.000Z', scores: { a: 1, b: 1 } },
        { id: 'high', createdAt: '2026-01-03T00:00:00.000Z', scores: { a: 5, b: 5 } }
      ];
      expect(sortNames(names).map(n => n.id)).toEqual(['high', 'low', 'veto']);
    });

    it('should sort non-vetoed names by descending total', () => {
      const names = [
        { id: 'six', createdAt: '2026-01-01T00:00:00.000Z', scores: { a: 3, b: 3 } },
        { id: 'ten', createdAt: '2026-01-02T00:00:00.000Z', scores: { a: 5, b: 5 } },
        { id: 'eight', createdAt: '2026-01-03T00:00:00.000Z', scores: { a: 4, b: 4 } }
      ];
      expect(sortNames(names).map(n => n.id)).toEqual(['ten', 'eight', 'six']);
    });

    it('should break total ties by older createdAt first', () => {
      const names = [
        { id: 'new', createdAt: '2026-02-01T00:00:00.000Z', scores: { a: 5 } },
        { id: 'old', createdAt: '2026-01-01T00:00:00.000Z', scores: { a: 5 } }
      ];
      expect(sortNames(names).map(n => n.id)).toEqual(['old', 'new']);
    });

    it('should break full ties by id for determinism', () => {
      const names = [
        { id: 'b', createdAt: '2026-01-01T00:00:00.000Z', scores: { a: 5 } },
        { id: 'a', createdAt: '2026-01-01T00:00:00.000Z', scores: { a: 5 } }
      ];
      expect(sortNames(names).map(n => n.id)).toEqual(['a', 'b']);
    });

    it('should return a new array and never mutate the input', () => {
      const names = [
        { id: 'z', createdAt: '2026-01-01T00:00:00.000Z', scores: { a: 1 } },
        { id: 'a', createdAt: '2026-01-02T00:00:00.000Z', scores: { a: 5 } }
      ];
      const snapshot = JSON.parse(JSON.stringify(names));
      const sorted = sortNames(names);
      expect(sorted).not.toBe(names);
      expect(sorted.map(n => n.id)).toEqual(['a', 'z']);
      expect(names).toEqual(snapshot);
    });
  });
});
