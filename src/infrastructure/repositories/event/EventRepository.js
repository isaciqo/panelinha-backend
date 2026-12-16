const Event = require('../../../database/models/event/eventModel');
const { formatEvent } = require('../../../app/utils/formatters');
const { accentInsensitiveRegex } = require('../../../app/utils/escape');

// Brasil não tem horário de verão desde 2019: UTC-3 (180 min) é o padrão sensato.
const DEFAULT_TZ_OFFSET_MIN = 180;

class EventRepository {
  async findById(event_id) {
    return Event.findOne({ event_id });
  }

  async create(data) {
    const event = new Event(data);
    return event.save();
  }

  async update(event_id, data) {
    return Event.findOneAndUpdate({ event_id }, data, { new: true, runValidators: true });
  }

  /**
   * Adiciona o participante apenas se, no momento da escrita, o evento ainda estiver
   * aberto, no futuro, com vaga, e o usuário não estiver nem dentro nem removido.
   * Evita overbooking quando duas pessoas entram ao mesmo tempo na última vaga.
   * Retorna null se alguma condição falhar.
   */
  async addParticipantIfAvailable(event_id, participant, { statuses = ['open'] } = {}) {
    return Event.findOneAndUpdate(
      {
        event_id,
        status: { $in: statuses },
        dateTime: { $gt: new Date() },
        'participants.userId': { $ne: participant.userId },
        kickedUsers: { $ne: participant.userId },
        $expr: {
          $lt: [
            { $add: [{ $size: '$participants' }, { $ifNull: ['$preFilledPlayers', 0] }] },
            '$totalPlayers',
          ],
        },
      },
      // quem entra sai da lista de espera, se estava nela
      { $push: { participants: participant }, $pull: { waitlist: { userId: participant.userId } } },
      { new: true },
    );
  }

  /**
   * Põe na fila só se, na hora da escrita, o jogo ainda aceita fila (aberto ou confirmado,
   * no futuro) e a pessoa não está no elenco, na fila nem removida.
   */
  async addToWaitlistIfAllowed(event_id, entry) {
    return Event.findOneAndUpdate(
      {
        event_id,
        status: { $in: ['open', 'confirmed'] },
        dateTime: { $gt: new Date() },
        'participants.userId': { $ne: entry.userId },
        'waitlist.userId': { $ne: entry.userId },
        kickedUsers: { $ne: entry.userId },
      },
      { $push: { waitlist: entry } },
      { new: true },
    );
  }

  async removeFromWaitlist(event_id, userId) {
    return Event.findOneAndUpdate({ event_id }, { $pull: { waitlist: { userId } } }, { new: true });
  }

  /**
   * Jogo aberto ou confirmado em que a pessoa está no elenco e cujo horário se sobrepõe
   * a [start, end). Usado para impedir pegar duas vagas no mesmo horário.
   */
  async findTimeConflict(userId, start, end, excludeEventId) {
    return Event.findOne({
      event_id: { $ne: excludeEventId },
      'participants.userId': userId,
      status: { $in: ['open', 'confirmed'] },
      dateTime: { $lt: end },
      $expr: {
        $gt: [
          { $add: ['$dateTime', { $multiply: [{ $ifNull: ['$duration', 60] }, 60 * 1000] }] },
          start,
        ],
      },
    }).lean();
  }

  /**
   * Atualiza campos de um participante do elenco (pelo operador posicional).
   * `extra` restringe o participante (ex.: { absentAt: null }). Devolve o evento ou null.
   */
  async setParticipantFields(event_id, userId, fields, extra = {}, { push, pull } = {}) {
    const update = { $set: {} };
    for (const [k, v] of Object.entries(fields)) update.$set[`participants.$.${k}`] = v;
    if (push) update.$addToSet = Object.fromEntries(Object.entries(push).map(([k, v]) => [`participants.$.${k}`, v]));
    if (pull) update.$pull = Object.fromEntries(Object.entries(pull).map(([k, v]) => [`participants.$.${k}`, v]));
    if (Object.keys(update.$set).length === 0) delete update.$set;
    return Event.findOneAndUpdate(
      { event_id, participants: { $elemMatch: { userId, ...extra } } },
      update,
      { new: true },
    );
  }

  /**
   * Para os jobs: marca um evento que bate com `query` e devolve como estava antes.
   * Como a marca entra na mesma escrita, duas instâncias nunca pegam o mesmo evento.
   */
  async claimOne(query, set) {
    return Event.findOneAndUpdate(query, { $set: set }, { new: false });
  }

  async findMany(query, { limit = 200 } = {}) {
    return Event.find(query).limit(limit).lean();
  }

  /** Reputação de organizador: jogos que já deveriam ter acontecido x os que aconteceram. */
  async organizerStats(creatorId, now = new Date()) {
    const [row] = await Event.aggregate([
      { $match: { creatorId } },
      {
        $project: {
          status: 1,
          ended: {
            $lt: [{ $add: ['$dateTime', { $multiply: [{ $ifNull: ['$duration', 60] }, 60 * 1000] }] }, now],
          },
        },
      },
      {
        $group: {
          _id: null,
          happened: { $sum: { $cond: [{ $and: ['$ended', { $ne: ['$status', 'cancelled'] }] }, 1, 0] } },
          cancelled: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] } },
          autoCancelled: { $sum: { $cond: [{ $eq: ['$autoCancelled', true] }, 1, 0] } },
        },
      },
    ]);
    const happened = row?.happened || 0;
    // cancelamento automático por mínimo não é culpa de quem chamou
    const cancelled = (row?.cancelled || 0) - (row?.autoCancelled || 0);
    return { called: happened + cancelled, happened, cancelled };
  }

  /**
   * Pagamentos pendentes de `userId`: jogos pagos já encerrados, em que estava no elenco,
   * não faltou e ainda não foi marcado como pago. Com `creatorId`, só desse organizador.
   */
  async findUnpaid(userId, { creatorId, endedBefore = new Date(), onlyUndisputed = false } = {}) {
    const elem = { userId, paidAt: null, absentAt: null };
    if (onlyUndisputed) elem.paymentDisputedAt = null;
    const query = {
      status: { $ne: 'cancelled' },
      pricePerPerson: { $gt: 0 },
      creatorId: creatorId ? creatorId : { $ne: userId },
      participants: { $elemMatch: elem },
      $expr: {
        $lt: [{ $add: ['$dateTime', { $multiply: [{ $ifNull: ['$duration', 60] }, 60 * 1000] }] }, endedBefore],
      },
    };
    if (creatorId === userId) return [];
    return Event.find(query).limit(20).lean();
  }

  async findIdsByCreatorSince(creatorId, since) {
    const rows = await Event.find({ creatorId, dateTime: { $gte: since } }).select('event_id').lean();
    return rows.map(r => r.event_id);
  }

  async countVoidedAbsencesSince(creatorId, since) {
    const [row] = await Event.aggregate([
      { $match: { creatorId, 'participants.absenceVoidedAt': { $gte: since } } },
      { $unwind: '$participants' },
      { $match: { 'participants.absenceVoidedAt': { $gte: since } } },
      { $count: 'n' },
    ]);
    return row?.n || 0;
  }

  async findAll({
    page = 1,
    limit = 20,
    sport,
    city,
    date,
    status,
    tzOffset = DEFAULT_TZ_OFFSET_MIN,
    includePast = false,
    excludeCreatorIds = [],
  } = {}) {
    const skip = (page - 1) * limit;
    const query = {};

    if (sport) query.sport = sport;
    if (status) {
      const statuses = status.split(',').map(s => s.trim()).filter(Boolean);
      query.status = statuses.length === 1 ? statuses[0] : { $in: statuses };
    } else {
      query.status = { $in: ['open', 'confirmed'] };
    }
    if (city) query.city = { $regex: accentInsensitiveRegex(city), $options: 'i' };
    if (excludeCreatorIds.length > 0) query.creatorId = { $nin: excludeCreatorIds };

    let rangeStart;
    let rangeEnd;
    if (date) {
      // `date` é o dia no fuso do usuário; tzOffset segue Date#getTimezoneOffset (UTC-3 → 180)
      const [y, m, d] = date.split('-').map(Number);
      rangeStart = new Date(Date.UTC(y, m - 1, d) + tzOffset * 60 * 1000);
      rangeEnd = new Date(rangeStart.getTime() + 24 * 60 * 60 * 1000 - 1);
    }
    if (!includePast) {
      const now = new Date();
      if (!rangeStart || rangeStart < now) rangeStart = now;
    }
    if (rangeStart || rangeEnd) {
      query.dateTime = {};
      if (rangeStart) query.dateTime.$gte = rangeStart;
      if (rangeEnd) query.dateTime.$lte = rangeEnd;
    }

    const [data, total] = await Promise.all([
      Event.find(query).sort({ dateTime: 1 }).skip(skip).limit(limit).lean(),
      Event.countDocuments(query),
    ]);

    return { data: data.map(formatEvent), total };
  }

  /** Eventos que o usuário criou ou dos quais participa (todos os status, inclusive passados). */
  async findByUser(userId, { limit = 100 } = {}) {
    const data = await Event.find({
      $or: [{ creatorId: userId }, { 'participants.userId': userId }],
    })
      .sort({ dateTime: -1 })
      .limit(limit)
      .lean();
    return data.map(formatEvent);
  }

  /** Atualiza o nome copiado (desnormalizado) do usuário nos eventos. */
  async renameUser(userId, name) {
    await Promise.all([
      Event.updateMany({ creatorId: userId }, { $set: { creatorName: name } }),
      Event.updateMany(
        { 'participants.userId': userId },
        { $set: { 'participants.$[p].userName': name } },
        { arrayFilters: [{ 'p.userId': userId }] },
      ),
    ]);
  }
}

module.exports = EventRepository;
