const AppError = require('../../../interfaces/http/errors/AppError');
const { formatEvent } = require('../../utils/formatters');

/** Resposta ao lembrete "Ainda tá dentro?": um toque e o organizador vê que você confirmou. */
class ConfirmAttendanceOperation {
  constructor({ eventRepository }) {
    this.eventRepository = eventRepository;
  }

  async execute(event_id, userId) {
    const event = await this.eventRepository.findById(event_id);
    if (!event) throw new AppError('EVENT_NOT_FOUND', 'Evento não encontrado', 404);
    if (event.status === 'cancelled') throw new AppError('EVENT_CANCELLED', 'Esse jogo foi cancelado', 400);
    if (new Date(event.dateTime) <= new Date()) throw new AppError('EVENT_ALREADY_STARTED', 'Esse jogo já começou', 400);
    if (!event.participants.some(p => p.userId === userId)) {
      throw new AppError('NOT_PARTICIPANT', 'Você não está no elenco deste jogo', 400);
    }

    const updated = await this.eventRepository.setParticipantFields(event_id, userId, { confirmedAt: new Date() });
    return { event: formatEvent(updated, { viewerId: userId }), message: 'Fechou! Quem chamou já sabe que você vai.' };
  }
}

module.exports = ConfirmAttendanceOperation;
