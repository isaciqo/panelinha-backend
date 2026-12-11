const AppError = require('../../../interfaces/http/errors/AppError');
const { formatEvent, isEventPast } = require('../../utils/formatters');
const { eventStart, formatWhen } = require('../../utils/time');
const R = require('../../utils/rules');

class CancelEventOperation {
  constructor({ eventRepository, penaltyService, notificationService }) {
    this.eventRepository = eventRepository;
    this.penaltyService = penaltyService;
    this.notificationService = notificationService;
  }

  async execute(event_id, requesterId, { reason } = {}) {
    const event = await this.eventRepository.findById(event_id);
    if (!event) {
      throw new AppError('EVENT_NOT_FOUND', 'Evento não encontrado', 404);
    }

    if (event.creatorId !== requesterId) {
      throw new AppError('NOT_CREATOR', 'Apenas o criador pode cancelar o evento', 403);
    }

    if (event.status === 'cancelled') {
      throw new AppError('INVALID_STATUS', 'O evento já está cancelado', 400);
    }

    if (isEventPast(event)) {
      throw new AppError('EVENT_ALREADY_HAPPENED', 'Esse jogo já aconteceu e não pode ser cancelado', 400);
    }

    const cancelReason = String(reason || '').trim();
    if (cancelReason.length < 3) {
      throw new AppError('CANCEL_REASON_REQUIRED', 'Conta para a galera por que o jogo foi cancelado', 400);
    }

    const updated = await this.eventRepository.update(event_id, {
      status: 'cancelled',
      cancelReason: cancelReason.slice(0, 300),
      cancelledAt: new Date(),
      waitlist: [],
    });

    // Cancelar em cima da hora pesa para quem chamou; os jogadores nunca levam nada
    const msUntilEvent = eventStart(event) - Date.now();
    let organizerPoints = 0;
    if (msUntilEvent < R.FREE_LEAVE_BEFORE_MS) {
      organizerPoints = msUntilEvent < R.VERY_LATE_LEAVE_BEFORE_MS ? R.ORG_VERY_LATE_CANCEL_POINTS : R.ORG_LATE_CANCEL_POINTS;
      await this.penaltyService.apply({
        userId: requesterId,
        eventId: event_id,
        type: 'org_late_cancel',
        points: organizerPoints,
        reason: `Cancelou ${event.clubName} (${formatWhen(event.dateTime)}) faltando ${msUntilEvent < R.VERY_LATE_LEAVE_BEFORE_MS ? 'menos de 1h' : 'menos de 3h'}`,
      });
    }

    const toWarn = [
      ...event.participants.map(p => p.userId),
      ...(event.waitlist || []).map(w => w.userId),
    ].filter(id => id !== requesterId);
    await this.notificationService.notifyUsers(toWarn, {
      subject: `Jogo cancelado: ${event.clubName}`,
      title: `${event.clubName}, ${formatWhen(event.dateTime)}: cancelado`,
      paragraphs: [`Motivo: ${cancelReason}`, 'Isso não conta nada para você. Bora achar outro jogo?'],
      ctaLabel: 'Ver jogos',
      ctaPath: '/',
    });

    return { ...formatEvent(updated, { viewerId: requesterId }), organizerPoints };
  }
}

module.exports = CancelEventOperation;
