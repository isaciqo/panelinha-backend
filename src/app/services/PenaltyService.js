const { randomUUID: uuidv4 } = require('crypto');
const { cardFor, suspensionFor } = require('../utils/cards');
const { formatWhen } = require('../utils/time');

/** Tipos que contam como "furo" no perfil */
const FURO_TYPES = ['late_leave', 'no_show'];

const CARD_LABEL = { yellow: 'amarelo', second_yellow: 'segundo amarelo', red: 'vermelho' };

/**
 * Aplica e anula pontos da escada de cartões, mantendo o total no usuário
 * e a suspensão em dia. Toda punição vira um registro com motivo.
 */
class PenaltyService {
  constructor({ penaltyRepository, userRepository, notificationService }) {
    this.penaltyRepository = penaltyRepository;
    this.userRepository = userRepository;
    this.notificationService = notificationService;
  }

  async apply({ userId, eventId = null, type, points, reason }) {
    const penalty = await this.penaltyRepository.create({
      penalty_id: uuidv4(),
      userId,
      eventId,
      type,
      points,
      reason,
    });

    const inc = { penaltyPoints: points };
    if (FURO_TYPES.includes(type)) inc.lastMinuteCancellations = 1;
    const after = await this.userRepository.update(userId, { $inc: inc });
    if (!after) return penalty;

    const before = Math.max((after.penaltyPoints || 0) - points, 0);
    const suspension = suspensionFor(before, points);
    if (suspension) {
      const until = new Date(Date.now() + suspension.ms);
      const current = after.suspendedUntil ? new Date(after.suspendedUntil) : null;
      const update = { $set: { suspendedUntil: current && current > until ? current : until } };
      if (suspension.red) update.$inc = { redCards: 1 };
      await this.userRepository.update(userId, update);

      const card = cardFor(after.penaltyPoints);
      await this.notificationService.notifyUsers([userId], {
        subject: `Você levou ${CARD_LABEL[card] || 'cartão'} no Panelinha`,
        title: `Cartão ${CARD_LABEL[card] || ''}: suspensão até ${formatWhen(until)}`,
        paragraphs: [
          `Motivo do último ponto: ${reason}.`,
          `Você está com ${after.penaltyPoints} pontos. Até ${formatWhen(until)} não dá para entrar nem criar jogos.`,
          'Cada 5 jogos seguidos em que você aparece apagam 1 ponto. Se achar que algo está errado, fala com o suporte pelo app.',
        ],
        ctaLabel: 'Ver meus pontos',
        ctaPath: `/profile/${userId}`,
      });
      if (suspension.repeat) {
        await this.notificationService.notifySupport(`Revisão de banimento: usuário ${userId}`, [
          `O usuário ${after.name} (${userId}) ganhou pontos já estando no cartão vermelho.`,
          `Pontos: ${after.penaltyPoints}. Vermelhos: ${(after.redCards || 0) + 1}. Suspenso por 30 dias.`,
          `Último motivo: ${reason}.`,
        ]);
      }
    }
    return penalty;
  }

  /** Anula uma punição ainda valendo. Se o cartão cair abaixo do segundo amarelo, encerra a suspensão. */
  async void(penaltyId, voidReason) {
    const penalty = await this.penaltyRepository.voidIfActive(penaltyId, voidReason);
    if (!penalty) return null;

    const inc = { penaltyPoints: -penalty.points };
    if (FURO_TYPES.includes(penalty.type)) inc.lastMinuteCancellations = -1;
    const after = await this.userRepository.update(penalty.userId, { $inc: inc });
    if (after) {
      const fix = {};
      if ((after.penaltyPoints || 0) < 0) fix.penaltyPoints = 0;
      if ((after.lastMinuteCancellations || 0) < 0) fix.lastMinuteCancellations = 0;
      if (['none', 'yellow'].includes(cardFor(Math.max(after.penaltyPoints || 0, 0)))) fix.suspendedUntil = null;
      if (Object.keys(fix).length) await this.userRepository.update(penalty.userId, { $set: fix });
    }
    return penalty;
  }

  /** Perdão pela sequência de presença: tira 1 ponto, se houver. */
  async forgive(userId, reason) {
    const user = await this.userRepository.findById(userId);
    if (!user || (user.penaltyPoints || 0) <= 0) return null;
    const penalty = await this.penaltyRepository.create({
      penalty_id: uuidv4(),
      userId,
      eventId: null,
      type: 'forgiveness',
      points: -1,
      reason,
    });
    await this.userRepository.update(userId, { $inc: { penaltyPoints: -1 } });
    return penalty;
  }
}

module.exports = PenaltyService;
module.exports.FURO_TYPES = FURO_TYPES;
