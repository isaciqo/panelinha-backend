const { randomUUID: uuidv4 } = require('crypto');
const Participation = require('../../../database/models/participation/participationModel');

class ParticipationRepository {
  async findByUserAndEvent(userId, eventId) {
    return Participation.findOne({ userId, eventId, leftAt: null }).lean();
  }

  /**
   * Registra a entrada. Reaproveita o registro se a pessoa já saiu antes,
   * porque existe índice único em { userId, eventId }.
   */
  async upsertJoin(userId, eventId, joinedAt = new Date()) {
    return Participation.findOneAndUpdate(
      { userId, eventId },
      {
        $set: { joinedAt, leftAt: null, penalty: false, penaltyId: null, wildcard: false, kickReason: null, kickNote: null },
        $setOnInsert: { participation_id: uuidv4() },
      },
      { upsert: true, returnDocument: 'after' },
    );
  }

  /**
   * Registra a saída. `extra` guarda detalhes: penaltyId e wildcard (saída tardia),
   * kickReason e kickNote (remoção pelo organizador).
   */
  async markLeft(userId, eventId, penalty = false, extra = {}) {
    return Participation.findOneAndUpdate(
      { userId, eventId, leftAt: null },
      { leftAt: new Date(), penalty, ...extra },
      { returnDocument: 'after' },
    );
  }

  async findByPenaltyId(penaltyId) {
    return Participation.findOne({ penaltyId }).select('participation_id userId eventId penalty penaltyId').lean();
  }

  async clearPenaltyByPenaltyId(penaltyId) {
    return Participation.findOneAndUpdate({ penaltyId }, { $set: { penalty: false } }, { returnDocument: 'after' });
  }

  /** Remoções feitas nos jogos indicados desde uma data (para revisão de abuso). */
  async countKicksSince(eventIds, since) {
    if (!eventIds || eventIds.length === 0) return 0;
    return Participation.countDocuments({ eventId: { $in: eventIds }, kickReason: { $ne: null }, leftAt: { $gte: since } });
  }

  /** True se o usuário está (ainda) participando do evento. */
  async isActiveParticipant(userId, eventId) {
    const p = await Participation.exists({ userId, eventId, leftAt: null });
    return !!p;
  }
}

module.exports = ParticipationRepository;
