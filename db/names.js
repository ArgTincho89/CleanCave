// Helpers puros de la sección Nombres: validación de puntajes, total,
// veto y orden de la lista. Sin acceso a la base ni efectos secundarios.

const VALID_SCORES = [-1, 1, 2, 3, 4, 5];

// Solo números enteros del conjunto permitido; el cero no es un puntaje.
function normalizeScore(value) {
  return typeof value === 'number' && Number.isInteger(value) && VALID_SCORES.includes(value)
    ? value
    : null;
}

// Suma exclusivamente los puntajes positivos: el veto no descuenta del total.
function scoreTotal(name) {
  return Object.values((name && name.scores) || {})
    .reduce((total, value) => total + (typeof value === 'number' && value > 0 ? value : 0), 0);
}

// Cualquier -1 de un integrante veta el nombre, sin importar los demás.
function isVetoed(name) {
  return Object.values((name && name.scores) || {}).some(value => value === -1);
}

// Devuelve un array nuevo: vetados al final; el resto por total descendente,
// luego createdAt más antiguo primero y por último id para ser determinista.
function sortNames(names) {
  return [...names].sort((a, b) => {
    const vetoDiff = Number(isVetoed(a)) - Number(isVetoed(b));
    if (vetoDiff !== 0) return vetoDiff;

    const totalDiff = scoreTotal(b) - scoreTotal(a);
    if (totalDiff !== 0) return totalDiff;

    const dateDiff = String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
    if (dateDiff !== 0) return dateDiff;

    return String(a.id || '').localeCompare(String(b.id || ''));
  });
}

module.exports = { VALID_SCORES, normalizeScore, scoreTotal, isVetoed, sortNames };
