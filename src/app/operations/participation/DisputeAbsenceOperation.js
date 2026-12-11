const AppError = require('../../../interfaces/http/errors/AppError');
const { formatEvent } = require('../../utils/formatters');
const { formatWhen } = require('../../utils/time');
const R = require('../../utils/rules');

/** Quem foi marcado ausente diz "eu estava lá" e pede para o elenco confirmar. */
class DisputeAbsenceOperation {
  constructor({ eventRepository, notificationService }) {
    this.eventRepository = eventRepository;
    this.notificationService = notificationService;
  }

  async execute(event_id, userId) {
    const event = await this.eventRepository.findById(event_id);
    if (!event) throw new AppError('EVENT_NOT_FOUND', 'Evento não encontrado', 404);
    const me = event.participants.find(p => p.userId === userId);
    if (!me || !me.absentAt || me.absenceVoidedAt) {
      throw new AppError('NOT_ABSENT', 'Você não tem falta marcada neste jogo', 400);
    }
    if (me.absenceDisputedAt) throw new AppError('ALREADY_DISPUTED', 'Você já contestou essa falta', 400);
    if (Date.now() > new Date(me.absentAt).getTime() + R.ABSENCE_DISPUTE_WINDOW_MS) {
      throw new AppError('DISPUTE_WINDOW_CLOSED', 'O prazo para contestar (48h) acabou', 400);
    }

    const updated = await this.eventRepository.setParticipantFields(event_id, userId, { absenceDisputedAt: new Date() });

    const witnesses = event.participants
      .filter(p => p.userId !== userId && p.userId !== event.creatorId && !(p.absentAt && !p.absenceVoidedAt))
      .map(p => p.userId);
    await this.notificationService.notifyUsers(witnesses, {
      subject: `${me.userName} estava no jogo?`,
      title: `${me.userName} diz que foi em ${event.clubName}`,
      paragraphs: [
        `Quem chamou marcou falta para ${me.userName} no jogo de ${formatWhen(event.dateTime)}.`,
        `Se ${me.userName} estava lá, confirme pelo app. Com ${R.ABSENCE_VOID_CONFIRMATIONS} confirmações, a falta cai.`,
      ],
      ctaLabel: 'Confirmar presença',
      ctaPath: `/event/${event_id}`,
    });

    return {
      event: formatEvent(updated, { viewerId: userId }),
      message: `Contestação enviada. Se ${R.ABSENCE_VOID_CONFIRMATIONS} pessoas do elenco confirmarem que você estava lá, a falta cai.`,
    };
  }
}

module.exports = DisputeAbsenceOperation;
