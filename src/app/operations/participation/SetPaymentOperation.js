const AppError = require('../../../interfaces/http/errors/AppError');
const { formatEvent } = require('../../utils/formatters');

/**
 * Quem chamou marca quem já pagou. O app só registra: o dinheiro é combinado fora
 * dele (sem chave Pix e sem intermediar pagamento, ver FUNCOES-EM-ESPERA.md).
 */
class SetPaymentOperation {
  constructor({ eventRepository, penaltyService }) {
    this.eventRepository = eventRepository;
    this.penaltyService = penaltyService;
  }

  async execute(event_id, { userId: targetId, paid }, requesterId) {
    const event = await this.eventRepository.findById(event_id);
    if (!event) throw new AppError('EVENT_NOT_FOUND', 'Evento não encontrado', 404);
    if (event.creatorId !== requesterId) throw new AppError('NOT_CREATOR', 'Só quem chamou marca pagamentos', 403);
    if (event.status === 'cancelled') throw new AppError('EVENT_CANCELLED', 'Jogo cancelado não tem pagamento', 400);
    if (!(event.pricePerPerson > 0)) throw new AppError('FREE_EVENT', 'Esse jogo é de graça', 400);
    if (targetId === event.creatorId) throw new AppError('INVALID_TARGET', 'Quem chamou não paga para si mesmo', 400);

    const participant = event.participants.find(p => p.userId === targetId);
    if (!participant) throw new AppError('NOT_PARTICIPANT', 'Essa pessoa não está no elenco', 400);

    if (paid && participant.unpaidPenaltyId) {
      await this.penaltyService.void(participant.unpaidPenaltyId, 'Pagamento confirmado por quem chamou');
    }
    const updated = await this.eventRepository.setParticipantFields(event_id, targetId, paid
      ? { paidAt: new Date(), unpaidPenaltyId: null }
      : { paidAt: null });
    return formatEvent(updated, { viewerId: requesterId });
  }
}

module.exports = SetPaymentOperation;
