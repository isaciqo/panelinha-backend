const { HOUR, MINUTE, formatWhen } = require('../../utils/time');
const R = require('../../utils/rules');
const { mapLimit } = require('../../utils/concurrency');

// quantas pessoas de um mesmo jogo são processadas ao mesmo tempo
const CONCURRENCY = 5;
// maior prazo do mínimo aceito pelo model (minDeadlineHours ≤ 48)
const MAX_MIN_DEADLINE_MS = 48 * HOUR;

// fim do jogo calculado no banco: dateTime + duração
const END_EXPR = { $add: ['$dateTime', { $multiply: [{ $ifNull: ['$duration', 60] }, MINUTE] }] };

/**
 * Tarefas que dependem do relógio, rodadas a cada minuto pelo agendador.
 * Cada evento é "reivindicado" com uma marca na mesma escrita, então duas
 * instâncias da API nunca fazem o mesmo trabalho duas vezes.
 */
class RunScheduledJobsOperation {
  constructor({
    eventRepository,
    userRepository,
    feedbackRepository,
    penaltyService,
    ratingService,
    notificationService,
  }) {
    this.eventRepository = eventRepository;
    this.userRepository = userRepository;
    this.feedbackRepository = feedbackRepository;
    this.penaltyService = penaltyService;
    this.ratingService = ratingService;
    this.notificationService = notificationService;
  }

  async execute(now = new Date()) {
    const report = {};
    for (const step of ['sendReminders', 'autoCancelByMinimum', 'settleAttendance', 'chargeUnpaid', 'revealFeedback']) {
      try {
        report[step] = await this[step](now);
      } catch (err) {
        console.error(`[Jobs] ${step} falhou:`, err.message);
        report[step] = 'erro';
      }
    }
    return report;
  }

  async _claimAll(query, set, handle, max = 100) {
    let done = 0;
    for (; done < max; done++) {
      const event = await this.eventRepository.claimOne(query, set);
      if (!event) break;
      await handle(event);
    }
    return done;
  }

  /** "Ainda tá dentro?" para quem está no elenco, 24h antes. */
  async sendReminders(now) {
    return this._claimAll(
      {
        status: { $in: ['open', 'confirmed'] },
        reminderSentAt: null,
        dateTime: { $gt: now, $lte: new Date(now.getTime() + R.REMINDER_BEFORE_MS) },
      },
      { reminderSentAt: now },
      async event => {
        const ids = event.participants
          .filter(p => p.userId !== event.creatorId && !p.confirmedAt)
          .map(p => p.userId);
        await this.notificationService.notifyUsers(ids, {
          subject: `Ainda tá dentro? ${event.clubName}, ${formatWhen(event.dateTime)}`,
          title: 'Ainda tá dentro do jogo?',
          paragraphs: [
            `${event.clubName}, ${formatWhen(event.dateTime)}.`,
            'Toca no botão e confirma no app. Se não der mais, sai com pelo menos 3h de antecedência para não contar furo.',
          ],
          ctaLabel: 'Confirmar presença',
          ctaPath: `/event/${event.event_id}`,
        });
      },
    );
  }

  /** Jogo que não bateu o mínimo até o prazo é cancelado sem punir ninguém. */
  async autoCancelByMinimum(now) {
    return this._claimAll(
      {
        status: 'open',
        minPlayers: { $ne: null },
        // o prazo nunca passa de 48h antes: limita a busca no índice sem mudar o resultado
        dateTime: { $gt: now, $lte: new Date(now.getTime() + MAX_MIN_DEADLINE_MS) },
        $expr: {
          $and: [
            // chegou o prazo: dateTime - minDeadlineHours <= agora
            { $lte: [{ $subtract: ['$dateTime', { $multiply: [{ $ifNull: ['$minDeadlineHours', 3] }, HOUR] }] }, now] },
            // não bateu o mínimo: inscritos + fechados por fora < mínimo
            { $lt: [{ $add: [{ $size: '$participants' }, { $ifNull: ['$preFilledPlayers', 0] }] }, '$minPlayers'] },
          ],
        },
      },
      { status: 'cancelled', autoCancelled: true, cancelledAt: now, waitlist: [] },
      async event => {
        const reason = `Não fechou o mínimo de ${event.minPlayers} jogadores até ${event.minDeadlineHours || 3}h antes`;
        await this.eventRepository.update(event.event_id, { cancelReason: reason });
        const ids = [...event.participants.map(p => p.userId), ...(event.waitlist || []).map(w => w.userId)];
        await this.notificationService.notifyUsers(ids, {
          subject: `Jogo cancelado: ${event.clubName}`,
          title: `${event.clubName}, ${formatWhen(event.dateTime)}: não fechou`,
          paragraphs: [`${reason}. O app cancelou sozinho e isso não conta nada para ninguém.`],
          ctaLabel: 'Achar outro jogo',
          ctaPath: '/',
        });
      },
    );
  }

  /**
   * 24h depois do fim (prazo para marcar faltas), fecha a presença do jogo:
   * conta quem foi e quem faltou, e a sequência de presença perdoa pontos.
   */
  async settleAttendance(now) {
    return this._claimAll(
      {
        status: { $ne: 'cancelled' },
        settledAt: null,
        // limite redundante (o fim é depois do início) só para o índice ajudar
        dateTime: { $lte: new Date(now.getTime() - R.ABSENCE_MARK_WINDOW_MS) },
        $expr: { $lte: [{ $add: [END_EXPR, R.ABSENCE_MARK_WINDOW_MS] }, now] },
      },
      { settledAt: now },
      async event => {
        // cada pessoa é independente: processa em lotes pequenos
        await mapLimit(event.participants, CONCURRENCY, async p => {
          const absent = p.absentAt && !p.absenceVoidedAt;
          if (absent) {
            await this.userRepository.update(p.userId, { $inc: { noShows: 1 }, $set: { attendanceStreak: 0 } });
            return;
          }
          const user = await this.userRepository.update(p.userId, { $inc: { gamesAttended: 1, attendanceStreak: 1 } });
          if (user && user.attendanceStreak >= R.FORGIVE_EVERY_ATTENDED) {
            await this.userRepository.update(p.userId, { $set: { attendanceStreak: 0 } });
            await this.penaltyService.forgive(
              p.userId,
              `${R.FORGIVE_EVERY_ATTENDED} jogos seguidos com presença (o último foi ${event.clubName}, ${formatWhen(event.dateTime)})`,
            );
          }
        });
      },
    );
  }

  /** 7 dias depois do jogo, pagamento não marcado e não contestado vira pendência e pontos. */
  async chargeUnpaid(now) {
    return this._claimAll(
      {
        status: { $ne: 'cancelled' },
        pricePerPerson: { $gt: 0 },
        unpaidCheckedAt: null,
        dateTime: { $lte: new Date(now.getTime() - R.UNPAID_AFTER_MS) },
        $expr: { $lte: [{ $add: [END_EXPR, R.UNPAID_AFTER_MS] }, now] },
      },
      { unpaidCheckedAt: now },
      async event => {
        const debtors = event.participants.filter(p =>
          p.userId !== event.creatorId
          && !p.paidAt
          && !p.paymentDisputedAt
          && !(p.absentAt && !p.absenceVoidedAt));
        await mapLimit(debtors, CONCURRENCY, async p => {
          const penalty = await this.penaltyService.apply({
            userId: p.userId,
            eventId: event.event_id,
            type: 'unpaid',
            points: R.UNPAID_POINTS,
            reason: `Pagamento de ${event.clubName} (${formatWhen(event.dateTime)}) não confirmado em 7 dias`,
          });
          await this.eventRepository.setParticipantFields(event.event_id, p.userId, { unpaidPenaltyId: penalty.penalty_id });
          await this.notificationService.notifyUsers([p.userId], {
            subject: `Pagamento pendente: ${event.clubName}`,
            title: 'Seu pagamento ainda não foi confirmado',
            paragraphs: [
              `Já faz 7 dias do jogo ${event.clubName} (${formatWhen(event.dateTime)}) e quem chamou não marcou seu pagamento.`,
              `Isso vale ${R.UNPAID_POINTS} pontos e aparece como pendência para outros organizadores. Quando ele marcar como pago, os pontos saem.`,
              'Se você já pagou, conteste pelo app.',
            ],
            ctaLabel: 'Ver o jogo',
            ctaPath: `/event/${event.event_id}`,
          });
        });
      },
    );
  }

  /** Avaliações cegas que passaram do prazo de 7 dias aparecem, e as notas são recalculadas. */
  async revealFeedback(now) {
    const userIds = await this.feedbackRepository.revealDue(now);
    await mapLimit(userIds, CONCURRENCY, id => this.ratingService.refresh(id));
    return userIds.length;
  }
}

module.exports = RunScheduledJobsOperation;
