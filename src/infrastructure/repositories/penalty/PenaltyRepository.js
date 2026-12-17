const Penalty = require('../../../database/models/penalty/penaltyModel');

class PenaltyRepository {
  async create(data) {
    return new Penalty(data).save();
  }

  async findById(penalty_id) {
    return Penalty.findOne({ penalty_id }).lean();
  }

  /** Anula só se ainda estiver valendo; devolve o registro anulado ou null. */
  async voidIfActive(penalty_id, voidReason) {
    return Penalty.findOneAndUpdate(
      { penalty_id, voidedAt: null },
      { $set: { voidedAt: new Date(), voidReason } },
      { returnDocument: 'after' },
    );
  }

  async findByUser(userId, { limit = 100 } = {}) {
    return Penalty.find({ userId }).sort({ createdAt: -1 }).limit(limit).lean();
  }

  /** Punições de saída tardia ainda valendo neste jogo, da mais antiga para a mais nova. */
  async findActiveLateLeaves(eventId) {
    return Penalty.find({ eventId, type: 'late_leave', voidedAt: null }).sort({ createdAt: 1 }).lean();
  }

  async countByUserSince(userId, types, since) {
    return Penalty.countDocuments({ userId, type: { $in: types }, createdAt: { $gte: since } });
  }

}

module.exports = PenaltyRepository;
