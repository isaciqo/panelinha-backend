/**
 * Regras de reputação do Panelinha num só lugar, para calibrar sem caçar números
 * pelo código. Ver PROBLEMAS-COM-PESSOAS.html e FUNCOES-EM-ESPERA.md.
 */
const { HOUR, DAY } = require('./time');

module.exports = {
  // saída tardia
  FREE_LEAVE_BEFORE_MS: 3 * HOUR, // sair antes disso não pesa
  LATE_LEAVE_POINTS: 1, // entre 3h e 1h antes
  VERY_LATE_LEAVE_BEFORE_MS: 1 * HOUR,
  VERY_LATE_LEAVE_POINTS: 2, // menos de 1h antes
  NO_SHOW_POINTS: 3,

  // faltas marcadas pelo organizador
  ABSENCE_MARK_WINDOW_MS: 24 * HOUR, // depois do fim do jogo
  ABSENCE_DISPUTE_WINDOW_MS: 48 * HOUR, // depois de marcada
  ABSENCE_VOID_CONFIRMATIONS: 2, // pessoas do elenco que dizem "estava lá"

  // organizador
  ORG_LATE_CANCEL_POINTS: 2, // cancelar com menos de 3h
  ORG_VERY_LATE_CANCEL_POINTS: 3, // cancelar com menos de 1h
  ORG_LATE_KICK_POINTS: 2, // remover com menos de 3h sem ser por comportamento

  // pagamento (só registro; o app não mexe com dinheiro)
  UNPAID_AFTER_MS: 7 * DAY,
  UNPAID_POINTS: 3,

  // perdão
  FORGIVE_EVERY_ATTENDED: 5, // jogos seguidos com presença apagam 1 ponto

  // cartões
  YELLOW_AT: 3,
  SECOND_YELLOW_AT: 6,
  RED_AT: 9,
  SECOND_YELLOW_SUSPENSION_MS: 3 * DAY,
  RED_SUSPENSION_MS: 15 * DAY,
  REPEAT_RED_SUSPENSION_MS: 30 * DAY,

  // avaliações
  REVEAL_AFTER_MS: 7 * DAY, // depois do fim do jogo
  MIN_RATINGS_TO_SHOW: 3,
  RECENT_RATINGS_FOR_AVERAGE: 50,
  LOW_RATING_THRESHOLD: 2.5,
  LOW_RATING_MIN_COUNT: 10,
  LOW_RATING_GRACE_RATINGS: 5, // novas avaliações depois do aviso antes de virar ponto
  LOW_RATING_POINTS: 3,

  // presença em % só aparece a partir de
  MIN_GAMES_FOR_ATTENDANCE: 5,

  // revisão de abuso (últimos 30 dias)
  REVIEW_WINDOW_MS: 30 * DAY,
  REVIEW_KICKS: 5,
  REVIEW_VOIDED_ABSENCES: 2,
  REVIEW_REPORTS: 3,

  REMINDER_BEFORE_MS: 24 * HOUR,

  // quem chamou confirma o jogo até esse tempo antes
  CONFIRM_BEFORE_MS: 2 * HOUR,
};
