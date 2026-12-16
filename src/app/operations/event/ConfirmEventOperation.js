const AppError = require('../../../interfaces/http/errors/AppError');
const { formatEvent } = require('../../utils/formatters');

const RULES = require('../../utils/rules');
const { HOUR } = require('../../utils/time');

class ConfirmEventOperation {
  constructor({ eventRepository }) {
    this.eventRepository = eventRepository;
  }

  async execute(event_id, requesterId) {
    const event = await this.eventRepository.findById(event_id);
    if (!event) {
      throw new AppError('EVENT_NOT_FOUND', 'Jogo não encontrado', 404);
    }

    if (event.creatorId !== requesterId) {
      throw new AppError('NOT_CREATOR', 'Só quem chamou pode confirmar o jogo', 403);
    }

    if (event.status !== 'open') {
      throw new AppError('INVALID_STATUS', 'Esse jogo não está mais aberto', 400);
    }

    const msUntilEvent = new Date(event.dateTime) - new Date();
    if (msUntilEvent < RULES.CONFIRM_BEFORE_MS) {
      throw new AppError('TOO_LATE_TO_CONFIRM', `Faltam menos de ${RULES.CONFIRM_BEFORE_MS / HOUR}h pro jogo: já não dá pra confirmar`, 400);
    }

    const updated = await this.eventRepository.update(event_id, { status: 'confirmed' });
    return formatEvent(updated, { viewerId: requesterId });
  }
}

module.exports = ConfirmEventOperation;
