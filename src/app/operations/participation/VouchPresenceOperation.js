const AppError = require('../../../interfaces/http/errors/AppError');
const { formatEvent } = require('../../utils/formatters');
const R = require('../../utils/rules');

/** Alguém do elenco confirma que a pessoa marcada como ausente estava no jogo. */
class VouchPresenceOperation {
  constructor({ eventRepository, userRepository, penaltyService, reviewService, notificationService }) {
    this.eventRepository = eventRepository;
    this.userRepository = userRepository;
    this.penaltyService = penaltyService;
    this.reviewService = reviewService;
    this.notificationService = notificationService;
  }

  async execute(event_id, targetId, voucherId) {
    const event = await this.eventRepository.findById(event_id);
    if (!event) throw new AppError('EVENT_NOT_FOUND', 'Evento não encontrado', 404);

    if (voucherId === targetId) throw new AppError('INVALID_TARGET', 'Você não pode confirmar a própria presença', 400);
    if (voucherId === event.creatorId) {
      throw new AppError('NOT_ALLOWED', 'Quem chamou pode desfazer a falta direto, sem confirmar', 400);
    }
    const voucher = event.participants.find(p => p.userId === voucherId);
    if (!voucher || (voucher.absentAt && !voucher.absenceVoidedAt)) {
      throw new AppError('NOT_PARTICIPANT', 'Só quem jogou pode confirmar presença', 403);
    }

    const target = event.participants.find(p => p.userId === targetId);
    if (!target || !target.absentAt || target.absenceVoidedAt) {
      throw new AppError('NOT_ABSENT', 'Essa pessoa não tem falta para derrubar', 400);
    }
    if (!target.absenceDisputedAt) throw new AppError('NOT_DISPUTED', 'Essa falta não foi contestada', 400);
    if (Date.now() > new Date(target.absenceDisputedAt).getTime() + R.ABSENCE_DISPUTE_WINDOW_MS) {
      throw new AppError('DISPUTE_WINDOW_CLOSED', 'O prazo para confirmar presença acabou', 400);
    }
    if ((target.absenceConfirmations || []).includes(voucherId)) {
      throw new AppError('ALREADY_VOUCHED', 'Você já confirmou a presença dessa pessoa', 400);
    }

    let updated = await this.eventRepository.setParticipantFields(
      event_id, targetId, {}, { absenceVoidedAt: null }, { push: { absenceConfirmations: voucherId } },
    );
    const after = updated?.participants.find(p => p.userId === targetId);
    let voided = false;

    if (after && (after.absenceConfirmations || []).length >= R.ABSENCE_VOID_CONFIRMATIONS && !after.absenceVoidedAt) {
      voided = true;
      if (after.absencePenaltyId) {
        await this.penaltyService.void(after.absencePenaltyId, 'Falta contestada: o elenco confirmou que estava lá');
      }
      updated = await this.eventRepository.setParticipantFields(event_id, targetId, { absenceVoidedAt: new Date() });
      // se a presença já tinha sido contabilizada como falta, corrige
      if (event.settledAt) {
        await this.userRepository.update(targetId, { $inc: { noShows: -1, gamesAttended: 1 } });
      }
      await this.notificationService.notifyUsers([targetId, event.creatorId], {
        subject: `Falta derrubada em ${event.clubName}`,
        title: `O elenco confirmou que ${target.userName} estava no jogo`,
        paragraphs: ['A falta foi anulada e os pontos saíram.'],
        ctaLabel: 'Ver o jogo',
        ctaPath: `/event/${event_id}`,
      });
      await this.reviewService.check(event.creatorId);
    }

    return {
      event: formatEvent(updated, { viewerId: voucherId }),
      voided,
      message: voided ? 'Valeu! Com sua confirmação, a falta caiu.' : 'Valeu! Sua confirmação foi registrada.',
    };
  }
}

module.exports = VouchPresenceOperation;
