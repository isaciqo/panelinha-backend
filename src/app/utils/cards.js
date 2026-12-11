const R = require('./rules');

/** Cartão a partir dos pontos ativos: none, yellow, second_yellow ou red. */
function cardFor(points) {
  if (points >= R.RED_AT) return 'red';
  if (points >= R.SECOND_YELLOW_AT) return 'second_yellow';
  if (points >= R.YELLOW_AT) return 'yellow';
  return 'none';
}

const BAND = { none: 0, yellow: 1, second_yellow: 2, red: 3 };

/**
 * Suspensão causada por ganhar `added` pontos saindo de `before`.
 * Entrar no segundo amarelo: 3 dias. Entrar no vermelho: 15 dias.
 * Ganhar pontos já estando no vermelho: 30 dias (e revisão da equipe).
 */
function suspensionFor(before, added) {
  if (added <= 0) return null;
  const from = BAND[cardFor(before)];
  const to = BAND[cardFor(before + added)];
  if (from === BAND.red) return { ms: R.REPEAT_RED_SUSPENSION_MS, red: true, repeat: true };
  if (to === BAND.red) return { ms: R.RED_SUSPENSION_MS, red: true, repeat: false };
  if (to === BAND.second_yellow && from < BAND.second_yellow) return { ms: R.SECOND_YELLOW_SUSPENSION_MS, red: false, repeat: false };
  return null;
}

module.exports = { cardFor, suspensionFor };
