const AppError = require('../../interfaces/http/errors/AppError');
const { MINUTE, eventStart, eventEnd, formatWhen } = require('../utils/time');

/**
 * Regras do elenco que valem tanto para quem entra direto quanto para quem
 * sobe da lista de espera: quem pode entrar, quem sobe da fila e quando uma
 * saída tardia deixa de contar porque a vaga foi ocupada.
 */
class RosterService {
  constructor({
    eventRepository,
    participationRepository,
    userRepository,
    userBlockRepository,
    penaltyRepository,
    penaltyService,
    notificationService,
  }) {
    this.eventRepository = eventRepository;
    this.participationRepository = participationRepository;
    this.userRepository = userRepository;
    this.userBlockRepository = userBlockRepository;
    this.penaltyRepository = penaltyRepository;
    this.penaltyService = penaltyService;
    this.notificationService = notificationService;
  }

  /** Lança o erro certo se `user` não puder entrar (ou entrar na fila) de `event`. */
  async assertEligible(event, user) {
    const userId = user.user_id;

    if (user.suspendedUntil && new Date(user.suspendedUntil) > new Date()) {
      throw new AppError(
        'SUSPENDED',
        `Você está suspenso até ${formatWhen(user.suspendedUntil)} por acumular pontos. Veja os motivos no seu perfil.`,
        403,
      );
    }

    if (!user.guidelinesAcceptedAt) {
      throw new AppError('GUIDELINES_NOT_ACCEPTED', 'Aceite as regras de convivência antes de entrar no primeiro jogo', 403);
    }

    const [blockedByMe, blockedByCreator] = await Promise.all([
      this.userBlockRepository.exists(userId, event.creatorId),
      this.userBlockRepository.exists(event.creatorId, userId),
    ]);
    if (blockedByMe || blockedByCreator) {
      throw new AppError('USER_BLOCKED', 'Não é possível entrar neste evento devido a um bloqueio', 400);
    }

    const conflict = await this.eventRepository.findTimeConflict(
      userId,
      new Date(eventStart(event)),
      new Date(eventEnd(event)),
      event.event_id,
    );
    if (conflict) {
      throw new AppError(
        'TIME_CONFLICT',
        `Você já está em outro jogo nesse horário (${conflict.clubName}, ${formatWhen(conflict.dateTime)}). Saia dele antes.`,
        409,
      );
    }

    const debts = await this.eventRepository.findUnpaid(userId, { creatorId: event.creatorId });
    if (debts.length > 0) {
      throw new AppError(
        'DEBT_PENDING',
        `Você tem pagamento pendente com quem chamou este jogo (${debts[0].clubName}, ${formatWhen(debts[0].dateTime)}). Acerta com ele antes de entrar de novo.`,
        403,
      );
    }
  }

  /**
   * Uma vaga foi ocupada antes do jogo: a saída tardia mais antiga deste jogo deixa de contar.
   * Incentiva quem vai sair a achar alguém para o lugar.
   */
  async coverLateLeave(eventId) {
    const [oldest] = await this.penaltyRepository.findActiveLateLeaves(eventId);
    if (!oldest) return null;
    const voided = await this.penaltyService.void(oldest.penalty_id, 'Vaga ocupada por outra pessoa antes do jogo');
    if (voided) {
      await this.participationRepository.clearPenaltyByPenaltyId(oldest.penalty_id);
      await this.notificationService.notifyUsers([oldest.userId], {
        subject: 'Seu furo foi perdoado',
        title: 'A vaga que você deixou foi ocupada',
        paragraphs: ['Alguém entrou no seu lugar antes do jogo, então a sua saída em cima da hora não conta mais.'],
        ctaLabel: 'Ver o jogo',
        ctaPath: `/event/${eventId}`,
      });
    }
    return voided;
  }

  /** Coloca no elenco os primeiros da fila enquanto houver vaga. Devolve o evento atualizado. */
  async fillFromWaitlist(eventId) {
    let event = await this.eventRepository.findById(eventId);
    for (let guard = 0; event && guard < 60; guard++) {
      const started = eventStart(event) <= Date.now();
      if (!['open', 'confirmed'].includes(event.status) || started) return event;
      const occupied = event.participants.length + (event.preFilledPlayers || 0);
      if (occupied >= event.totalPlayers || event.waitlist.length === 0) return event;

      const next = event.waitlist[0];
      const user = await this.userRepository.findById(next.userId);
      let reason = null;
      if (!user) reason = 'conta não encontrada';
      else {
        try {
          await this.assertEligible(event, user);
        } catch (err) {
          reason = err.message;
        }
      }

      if (reason) {
        event = await this.eventRepository.removeFromWaitlist(eventId, next.userId);
        if (user) {
          await this.notificationService.notifyUsers([next.userId], {
            subject: 'Abriu vaga, mas não deu para te colocar',
            title: `Você saiu da fila de ${event.clubName}`,
            paragraphs: [`Motivo: ${reason}`],
            ctaLabel: 'Ver o jogo',
            ctaPath: `/event/${eventId}`,
          });
        }
        continue;
      }

      const now = new Date();
      const updated = await this.eventRepository.addParticipantIfAvailable(
        eventId,
        { userId: user.user_id, userName: user.name, avatarUrl: user.avatarUrl || null, joinedAt: now, promotedAt: now },
        { statuses: ['open', 'confirmed'] },
      );
      if (!updated) return this.eventRepository.findById(eventId);

      await this.participationRepository.upsertJoin(user.user_id, eventId, now);
      await this.userRepository.update(user.user_id, { $inc: { gamesParticipated: 1 } });
      await this.coverLateLeave(eventId);

      const minutesLeft = Math.round((eventStart(updated) - now.getTime()) / MINUTE);
      await this.notificationService.notifyUsers([user.user_id], {
        subject: 'Abriu vaga: você está dentro!',
        title: `Você subiu da fila: ${updated.clubName}`,
        paragraphs: [
          `O jogo é ${formatWhen(updated.dateTime)}. Você já está no elenco.`,
          minutesLeft < 180
            ? 'Como a vaga abriu em cima da hora, se não der para ir, sair não conta como furo.'
            : 'Se não der mais para ir, sai pelo app com pelo menos 3h de antecedência.',
        ],
        ctaLabel: 'Ver o jogo',
        ctaPath: `/event/${eventId}`,
      });
      event = updated;
    }
    return event;
  }
}

module.exports = RosterService;
