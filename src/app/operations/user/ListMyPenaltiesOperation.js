const { formatPenalty } = require('../../utils/formatters');
const { cardFor } = require('../../utils/cards');
const R = require('../../utils/rules');

/** Histórico de pontos da própria pessoa: motivo, jogo, data e como contestar. */
class ListMyPenaltiesOperation {
  constructor({ penaltyRepository, eventRepository, userRepository }) {
    this.penaltyRepository = penaltyRepository;
    this.eventRepository = eventRepository;
    this.userRepository = userRepository;
  }

  async execute(userId) {
    const [rows, user] = await Promise.all([
      this.penaltyRepository.findByUser(userId),
      this.userRepository.findById(userId),
    ]);
    const eventIds = [...new Set(rows.map(r => r.eventId).filter(Boolean))];
    const events = eventIds.length ? await this.eventRepository.findMany({ event_id: { $in: eventIds } }) : [];
    const byId = new Map(events.map(e => [e.event_id, e]));
    const points = Math.max(user?.penaltyPoints || 0, 0);
    return {
      points,
      card: cardFor(points),
      suspendedUntil: user?.suspendedUntil && new Date(user.suspendedUntil) > new Date() ? user.suspendedUntil : null,
      streak: user?.attendanceStreak || 0,
      forgiveEvery: R.FORGIVE_EVERY_ATTENDED,
      thresholds: { yellow: R.YELLOW_AT, secondYellow: R.SECOND_YELLOW_AT, red: R.RED_AT },
      data: rows.map(r => formatPenalty(r, byId.get(r.eventId))),
    };
  }
}

module.exports = ListMyPenaltiesOperation;
