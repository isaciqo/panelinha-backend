const AppError = require('../../interfaces/http/errors/AppError');

/**
 * Prazo de pagamento (só aviso). Devolve a data, ou null quando não há prazo.
 * - precisa ser no futuro;
 * - só faz sentido em jogo pago.
 */
function validarPrazoDePagamento({ paymentDeadline, pricePerPerson }) {
  if (paymentDeadline === null || paymentDeadline === undefined || paymentDeadline === '') return null;
  if (!(pricePerPerson > 0)) {
    throw new AppError('PAYMENT_DEADLINE_FREE_EVENT', 'Jogo de graça não tem prazo de pagamento', 400);
  }
  const prazo = new Date(paymentDeadline);
  if (Number.isNaN(prazo.getTime()) || prazo <= new Date()) {
    throw new AppError('PAYMENT_DEADLINE_PAST', 'Escolhe um prazo de pagamento que ainda não passou', 400);
  }
  return prazo;
}

module.exports = { validarPrazoDePagamento };
