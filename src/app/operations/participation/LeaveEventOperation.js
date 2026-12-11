const AppError = require('../../../interfaces/http/errors/AppError');
const { formatEvent } = require('../../utils/formatters');
const { HOUR, MINUTE, eventStart, monthKey, formatWhen } = require('../../utils/time');
const R = require('../../utils/rules');

function describeNotice(ms) {
  if (ms < HOUR) return `${Math.max(Math.round(ms / MINUTE), 0)} min antes`;
  const h = Math.floor(ms / HOUR);
  const m = Math.round((ms % HOUR) / MINUTE);
  return m ? `${h}h${String(m).padStart(2, '0')} antes` : `${h}h antes`;
}

class LeaveEventOperation {
  constructor({ eventRepository, participationRepository, userRepository, penaltyService, rosterService }) {
    this.eventRepository = eventRepository;
    this.participationRepository = participationRepository;
    this.userRepository = userRepository;
    this.penaltyService = penaltyService;
    this.rosterService = rosterService;
  }

  async execute(event_id, userId) {
    const event = await this.eventRepository.findById(event_id);
    if (!event) {
      throw new AppError('EVENT_NOT_FOUND', 'Evento não encontrado', 404);
    }

    if (event.creatorId === userId) {
      throw new AppError('CREATOR_CANNOT_LEAVE', 'O criador não pode sair do evento. Passe a organização para alguém ou cancele o jogo.', 400);
    }

    const participant = event.participants.find(p => p.userId === userId);
    if (!participant) {
      throw new AppError('NOT_PARTICIPANT', 'Você não está participando deste evento', 400);
    }

    const msUntilEvent = eventStart(event) - Date.now();
    if (msUntilEvent <= 0 && event.status !== 'cancelled') {
      throw new AppError('EVENT_ALREADY_STARTED', 'Esse jogo já começou — não dá mais pra sair', 400);
    }

    // Quem subiu da fila já dentro das 3h nunca se comprometeu com a regra: sai sem furo
    const promotedLate = participant.promotedAt
      && eventStart(event) - new Date(participant.promotedAt).getTime() < R.FREE_LEAVE_BEFORE_MS;

    let points = 0;
    if (event.status !== 'cancelled' && !promotedLate && msUntilEvent < R.FREE_LEAVE_BEFORE_MS) {
      points = msUntilEvent < R.VERY_LATE_LEAVE_BEFORE_MS ? R.VERY_LATE_LEAVE_POINTS : R.LATE_LEAVE_POINTS;
    }

    // Coringa: a primeira saída tardia de cada mês não conta. Não é gasto quando há
    // fila, porque aí a vaga é ocupada na hora e a saída já deixa de contar.
    let wildcard = false;
    if (points > 0 && (event.waitlist || []).length === 0) {
      wildcard = await this._useWildcard(userId);
      if (wildcard) points = 0;
    }

    let penalty = null;
    if (points > 0) {
      penalty = await this.penaltyService.apply({
        userId,
        eventId: event_id,
        type: 'late_leave',
        points,
        reason: `Saiu de ${event.clubName} (${formatWhen(event.dateTime)}) ${describeNotice(msUntilEvent)}`,
      });
    }

    await this.participationRepository.markLeft(userId, event_id, points > 0, {
      penaltyId: penalty ? penalty.penalty_id : null,
      wildcard,
    });

    await this.eventRepository.update(event_id, { $pull: { participants: { userId } } });
    await this.userRepository.update(userId, { $inc: { gamesParticipated: -1 } });

    // a vaga vai para o primeiro da fila; se alguém entrar, a saída tardia deixa de contar
    const final = await this.rosterService.fillFromWaitlist(event_id);
    const covered = penalty ? !(await this.participationRepository.findByPenaltyId(penalty.penalty_id))?.penalty : false;

    let message = 'Você saiu da panelinha.';
    if (wildcard) message = 'Você saiu em cima da hora, mas usou o coringa do mês: dessa vez não conta.';
    else if (penalty && covered) message = 'Você saiu em cima da hora, mas sua vaga já foi ocupada: não conta como furo.';
    else if (penalty) message = `Você saiu em cima da hora e levou ${points} ${points === 1 ? 'ponto' : 'pontos'}. Se alguém pegar sua vaga antes do jogo, não conta mais.`;

    return {
      event: formatEvent(final, { viewerId: userId }),
      penalty: !!penalty && !covered,
      points: penalty && !covered ? points : 0,
      wildcard,
      message,
    };
  }

  /** Marca o coringa do mês só se ainda não foi usado neste mês (troca atômica). */
  async _useWildcard(userId) {
    const key = monthKey();
    const updated = await this.userRepository.useWildcard(userId, key);
    return !!updated;
  }
}

module.exports = LeaveEventOperation;
