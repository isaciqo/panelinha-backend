const AppError = require('../../../interfaces/http/errors/AppError');
const { formatEvent } = require('../../utils/formatters');
const { eventEnd, formatWhen } = require('../../utils/time');
const R = require('../../utils/rules');

/**
 * Depois do jogo, quem chamou aponta quem não apareceu (todo mundo começa presente).
 * Pode desfazer enquanto a janela de 24h estiver aberta.
 */
class MarkAbsenceOperation {
  constructor({ eventRepository, penaltyService, notificationService }) {
    this.eventRepository = eventRepository;
    this.penaltyService = penaltyService;
    this.notificationService = notificationService;
  }

  async execute(event_id, { userId: targetId, absent }, requesterId) {
    const event = await this.eventRepository.findById(event_id);
    if (!event) throw new AppError('EVENT_NOT_FOUND', 'Evento não encontrado', 404);
    if (event.creatorId !== requesterId) {
      throw new AppError('NOT_CREATOR', 'Só quem chamou o jogo marca faltas', 403);
    }
    if (event.status === 'cancelled') throw new AppError('EVENT_CANCELLED', 'Jogo cancelado não tem falta', 400);

    const end = eventEnd(event);
    const now = Date.now();
    if (now < end) throw new AppError('EVENT_NOT_FINISHED', 'Dá para marcar faltas quando o jogo terminar', 400);
    if (now > end + R.ABSENCE_MARK_WINDOW_MS) {
      throw new AppError('ABSENCE_WINDOW_CLOSED', 'O prazo para marcar faltas (24h depois do jogo) acabou', 400);
    }
    if (targetId === event.creatorId) throw new AppError('INVALID_TARGET', 'Você não pode marcar falta em si mesmo', 400);

    const participant = event.participants.find(p => p.userId === targetId);
    if (!participant) throw new AppError('NOT_PARTICIPANT', 'Essa pessoa não está no elenco', 400);

    if (absent) {
      if (participant.absentAt && !participant.absenceVoidedAt) {
        throw new AppError('ALREADY_ABSENT', 'Essa falta já está marcada', 400);
      }
      if (participant.absenceVoidedAt) {
        throw new AppError('ABSENCE_VOIDED', 'Essa falta já foi derrubada pelo elenco e não pode ser marcada de novo', 400);
      }
      const penalty = await this.penaltyService.apply({
        userId: targetId,
        eventId: event_id,
        type: 'no_show',
        points: R.NO_SHOW_POINTS,
        reason: `Não apareceu em ${event.clubName} (${formatWhen(event.dateTime)}), segundo quem chamou`,
      });
      const updated = await this.eventRepository.setParticipantFields(event_id, targetId, {
        absentAt: new Date(),
        absencePenaltyId: penalty.penalty_id,
        absenceDisputedAt: null,
        absenceConfirmations: [],
      });
      await this.notificationService.notifyUsers([targetId], {
        subject: `Falta marcada em ${event.clubName}`,
        title: 'Quem chamou disse que você não apareceu',
        paragraphs: [
          `Jogo: ${event.clubName}, ${formatWhen(event.dateTime)}. Isso vale ${R.NO_SHOW_POINTS} pontos.`,
          'Se você foi, conteste em até 48h pelo app. Se 2 pessoas do elenco confirmarem que você estava lá, a falta cai.',
        ],
        ctaLabel: 'Contestar',
        ctaPath: `/event/${event_id}`,
      });
      return formatEvent(updated, { viewerId: requesterId });
    }

    // desfazer: só falta marcada e ainda valendo
    if (!participant.absentAt || participant.absenceVoidedAt) {
      throw new AppError('NOT_ABSENT', 'Essa pessoa não está marcada como ausente', 400);
    }
    if (participant.absencePenaltyId) {
      await this.penaltyService.void(participant.absencePenaltyId, 'Quem chamou desfez a falta');
    }
    const updated = await this.eventRepository.setParticipantFields(event_id, targetId, {
      absentAt: null,
      absencePenaltyId: null,
      absenceDisputedAt: null,
      absenceConfirmations: [],
    });
    return formatEvent(updated, { viewerId: requesterId });
  }
}

module.exports = MarkAbsenceOperation;
