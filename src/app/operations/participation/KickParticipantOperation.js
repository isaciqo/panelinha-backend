const AppError = require('../../../interfaces/http/errors/AppError');
const { formatEvent } = require('../../utils/formatters');
const { eventStart, formatWhen } = require('../../utils/time');
const R = require('../../utils/rules');

const KICK_REASONS = {
  behavior: 'comportamento',
  unpaid: 'não pagou',
  level: 'nível diferente do jogo',
  spot_for_other: 'vaga para outra pessoa',
  other: 'outro motivo',
};

class KickParticipantOperation {
  constructor({
    eventRepository,
    participationRepository,
    userRepository,
    penaltyService,
    rosterService,
    reviewService,
    notificationService,
  }) {
    this.eventRepository = eventRepository;
    this.participationRepository = participationRepository;
    this.userRepository = userRepository;
    this.penaltyService = penaltyService;
    this.rosterService = rosterService;
    this.reviewService = reviewService;
    this.notificationService = notificationService;
  }

  async execute(event_id, { userId: targetUserId, reason, note = '' }, requesterId) {
    const event = await this.eventRepository.findById(event_id);
    if (!event) {
      throw new AppError('EVENT_NOT_FOUND', 'Evento não encontrado', 404);
    }

    if (event.creatorId !== requesterId) {
      throw new AppError('NOT_CREATOR', 'Apenas o criador pode remover participantes', 403);
    }

    if (!['open', 'confirmed'].includes(event.status)) {
      throw new AppError('EVENT_NOT_OPEN', 'Só é possível remover participantes de jogos abertos ou confirmados', 400);
    }

    const msUntilEvent = eventStart(event) - Date.now();
    if (msUntilEvent <= 0) {
      throw new AppError('EVENT_ALREADY_STARTED', 'Esse jogo já começou', 400);
    }

    if (targetUserId === event.creatorId) {
      throw new AppError('CREATOR_CANNOT_BE_KICKED', 'O criador não pode ser removido do evento', 400);
    }

    if (!KICK_REASONS[reason]) {
      throw new AppError('KICK_REASON_REQUIRED', 'Escolha o motivo da remoção', 400);
    }

    const isParticipant = event.participants.some(p => p.userId === targetUserId);
    if (!isParticipant) {
      throw new AppError('NOT_PARTICIPANT', 'Usuário não está participando deste evento', 400);
    }

    await this.eventRepository.update(event_id, {
      $pull: { participants: { userId: targetUserId } },
      $addToSet: { kickedUsers: targetUserId },
    });

    // Removido não conta como participação (nem pode avaliar) e não leva penalidade
    await this.participationRepository.markLeft(targetUserId, event_id, false, {
      kickReason: reason,
      kickNote: note ? String(note).trim().slice(0, 300) : null,
    });
    await this.userRepository.update(targetUserId, { $inc: { gamesParticipated: -1 } });

    // Remover em cima da hora (sem ser por comportamento) pesa para quem chamou
    let organizerPoints = 0;
    if (msUntilEvent < R.FREE_LEAVE_BEFORE_MS && reason !== 'behavior') {
      organizerPoints = R.ORG_LATE_KICK_POINTS;
      await this.penaltyService.apply({
        userId: requesterId,
        eventId: event_id,
        type: 'org_late_kick',
        points: organizerPoints,
        reason: `Removeu um jogador de ${event.clubName} (${formatWhen(event.dateTime)}) faltando menos de 3h (motivo: ${KICK_REASONS[reason]})`,
      });
    }

    await this.notificationService.notifyUsers([targetUserId], {
      subject: `Você foi removido de ${event.clubName}`,
      title: 'Quem chamou o jogo te removeu',
      paragraphs: [
        `Jogo: ${event.clubName}, ${formatWhen(event.dateTime)}.`,
        `Motivo: ${KICK_REASONS[reason]}${note ? ` (${String(note).trim().slice(0, 300)})` : ''}.`,
        'Isso não conta como furo para você. Se achar que foi injusto, você pode denunciar pelo app.',
      ],
    });

    const final = await this.rosterService.fillFromWaitlist(event_id);
    await this.reviewService.check(requesterId);

    return { ...formatEvent(final, { viewerId: requesterId }), organizerPoints };
  }
}

module.exports = KickParticipantOperation;
module.exports.KICK_REASONS = KICK_REASONS;
