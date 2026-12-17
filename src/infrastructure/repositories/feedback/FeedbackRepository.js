const Feedback = require('../../../database/models/feedback/feedbackModel');
const { POSITIVE_TAGS, NEGATIVE_TAGS } = require('../../../database/models/feedback/feedbackModel');
const R = require('../../../app/utils/rules');

// substituído por { toUserId, revealedAt, createdAt }, que também serve à ordenação da lista
const UNUSED_INDEXES = ['toUserId_1_revealedAt_-1'];

class FeedbackRepository {
  /** Só diz se existe: quem chama usa como verdadeiro/falso. */
  async findDuplicate(fromUserId, toUserId, eventId) {
    return Feedback.findOne({ fromUserId, toUserId, eventId }).select('feedback_id').lean();
  }

  async create(data) {
    const feedback = new Feedback(data);
    return feedback.save();
  }

  /** Só avaliações já reveladas (avaliação cega). */
  async findByToUser(toUserId, { page = 1, limit = 20 } = {}) {
    const skip = (page - 1) * limit;
    const query = { toUserId, revealedAt: { $ne: null } };
    const [data, total] = await Promise.all([
      Feedback.find(query).sort({ revealedAt: -1, createdAt: -1 }).skip(skip).limit(limit).lean(),
      Feedback.countDocuments(query),
    ]);
    return { data, total };
  }

  /** IDs de quem `fromUserId` já avaliou no evento. */
  async findRatedUserIds(fromUserId, eventId) {
    const rows = await Feedback.find({ fromUserId, eventId }).select('toUserId').lean();
    return rows.map(r => r.toUserId);
  }

  /** Revela as duas avaliações de um par (quando os dois já se avaliaram). */
  async revealPair(eventId, a, b, at = new Date()) {
    const res = await Feedback.updateMany(
      { eventId, revealedAt: null, $or: [{ fromUserId: a, toUserId: b }, { fromUserId: b, toUserId: a }] },
      { $set: { revealedAt: at } },
    );
    return res.modifiedCount || 0;
  }

  /** Revela o que passou do prazo; devolve os ids de quem recebeu (para recalcular a média). */
  async revealDue(now = new Date()) {
    const due = await Feedback.find({ revealedAt: null, revealAt: { $ne: null, $lte: now } }).select('feedback_id toUserId').limit(500).lean();
    if (due.length === 0) return [];
    await Feedback.updateMany({ feedback_id: { $in: due.map(d => d.feedback_id) } }, { $set: { revealedAt: now } });
    return [...new Set(due.map(d => d.toUserId))];
  }

  /** Média das avaliações reveladas mais recentes (as antigas deixam de pesar) e o total revelado. */
  async getRatingSummary(toUserId) {
    const [recent, count] = await Promise.all([
      Feedback.find({ toUserId, revealedAt: { $ne: null } })
        .sort({ revealedAt: -1 })
        .limit(R.RECENT_RATINGS_FOR_AVERAGE)
        .select('rating')
        .lean(),
      Feedback.countDocuments({ toUserId, revealedAt: { $ne: null } }),
    ]);
    if (recent.length === 0) return { average: 0, count: 0 };
    const avg = recent.reduce((s, r) => s + r.rating, 0) / recent.length;
    return { average: Math.round(avg * 10) / 10, count };
  }

  /** Mantido para compatibilidade */
  async getAverageRating(toUserId) {
    return (await this.getRatingSummary(toUserId)).average;
  }

  /**
   * Etiquetas recebidas (só reveladas), contando pessoas diferentes.
   * Negativas só aparecem quando vieram de pelo menos 2 pessoas: uma só pode ser briga pessoal.
   */
  async getTagSummary(toUserId) {
    const rows = await Feedback.aggregate([
      { $match: { toUserId, revealedAt: { $ne: null }, 'tags.0': { $exists: true } } },
      { $unwind: '$tags' },
      { $group: { _id: '$tags', people: { $addToSet: '$fromUserId' } } },
      { $project: { _id: 0, tag: '$_id', count: { $size: '$people' } } },
    ]);
    const positive = rows.filter(r => POSITIVE_TAGS.includes(r.tag)).sort((a, b) => b.count - a.count);
    const negative = rows.filter(r => NEGATIVE_TAGS.includes(r.tag) && r.count >= 2).sort((a, b) => b.count - a.count);
    return { positive, negative };
  }

  /** Dados antigos (antes da avaliação cega) contam como já revelados. */
  async revealLegacy() {
    const res = await Feedback.updateMany(
      { revealedAt: null, revealAt: null },
      [{ $set: { revealedAt: '$createdAt' } }],
      // pipeline de update: o Mongoose 9 exige liberar explicitamente
      { updatePipeline: true },
    );
    return res.modifiedCount || 0;
  }

  /** Remove índices que nenhuma consulta usa. Devolve os nomes removidos. */
  async dropUnusedIndexes() {
    let existing;
    try {
      existing = (await Feedback.collection.indexes()).map(i => i.name);
    } catch (err) {
      if (err.code === 26) return []; // coleção ainda não existe
      throw err;
    }
    const dropped = UNUSED_INDEXES.filter(name => existing.includes(name));
    for (const name of dropped) await Feedback.collection.dropIndex(name);
    return dropped;
  }

  async renameUser(userId, name) {
    await Feedback.updateMany({ fromUserId: userId }, { $set: { fromUserName: name } });
  }
}

module.exports = FeedbackRepository;
