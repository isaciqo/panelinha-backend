const AppError = require('../../../interfaces/http/errors/AppError');
const { formatEvent } = require('../../utils/formatters');

class LeaveWaitlistOperation {
  constructor({ eventRepository }) {
    this.eventRepository = eventRepository;
  }

  async execute(event_id, userId) {
    const event = await this.eventRepository.findById(event_id);
    if (!event) throw new AppError('EVENT_NOT_FOUND', 'Evento não encontrado', 404);
    if (!(event.waitlist || []).some(w => w.userId === userId)) {
      throw new AppError('NOT_WAITLISTED', 'Você não está na lista de espera', 400);
    }
    // sair da fila nunca é furo
    const updated = await this.eventRepository.removeFromWaitlist(event_id, userId);
    return { event: formatEvent(updated, { viewerId: userId }), message: 'Você saiu da lista de espera.' };
  }
}

module.exports = LeaveWaitlistOperation;
