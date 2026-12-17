const Event = require('../../../database/models/event/eventModel');
const Participation = require('../../../database/models/participation/participationModel');
const Feedback = require('../../../database/models/feedback/feedbackModel');
const Penalty = require('../../../database/models/penalty/penaltyModel');
const Report = require('../../../database/models/report/reportModel');
const UserBlock = require('../../../database/models/userBlock/userBlockModel');
const { DEFAULT_DURATION_MIN } = require('../../../app/utils/time');

const ACTIVE = ['open', 'confirmed'];
// Duração máxima de um jogo (eventModel): qualquer jogo que começou antes disso já acabou
const MAX_DURATION_MS = 480 * 60 * 1000;
const NO_ID = { _id: 0, __v: 0 };

const notEndedFilter = (now) => ({
  status: { $in: ACTIVE },
  dateTime: { $gt: new Date(now.getTime() - MAX_DURATION_MS) },
  $expr: {
    $gt: [{ $add: ['$dateTime', { $multiply: [{ $ifNull: ['$duration', DEFAULT_DURATION_MIN] }, 60 * 1000] }] }, now],
  },
});

/**
 * Dados da conta espalhados pelas coleções: exportação (LGPD) e saída dos jogos
 * futuros na exclusão da conta. Só leitura, fora a saída dos jogos e dos bloqueios.
 */
class AccountRepository {
  /** Jogos que a pessoa organiza e que ainda não acabaram (abertos ou confirmados). */
  async countOrganizedUpcoming(userId, now = new Date()) {
    return Event.countDocuments({ creatorId: userId, ...notEndedFilter(now) });
  }

  /**
   * Tira a pessoa do elenco e da lista de espera dos jogos que ainda não acabaram,
   * sem punição. Devolve os ids dos jogos em que ela estava no elenco (vaga aberta).
   */
  async leaveUpcomingGames(userId, now = new Date()) {
    const filter = notEndedFilter(now);
    const rosterEvents = await Event.find({ ...filter, 'participants.userId': userId })
      .select('event_id')
      .lean();
    const rosterIds = rosterEvents.map(e => e.event_id);

    await Promise.all([
      rosterIds.length
        ? Event.updateMany({ event_id: { $in: rosterIds } }, { $pull: { participants: { userId } } })
        : null,
      Event.updateMany({ ...filter, 'waitlist.userId': userId }, { $pull: { waitlist: { userId } } }),
      rosterIds.length
        ? Participation.updateMany(
          { userId, eventId: { $in: rosterIds }, leftAt: null },
          { $set: { leftAt: now, penalty: false } },
        )
        : null,
    ]);

    return rosterIds;
  }

  /** Bloqueios feitos pela pessoa ou contra ela não fazem mais sentido. */
  async deleteBlocks(userId) {
    await UserBlock.deleteMany({ $or: [{ blockerId: userId }, { blockedId: userId }] });
  }

  /** Tudo que é da pessoa, para a exportação de dados. */
  async collectExportData(userId) {
    const [eventsCreated, participations, feedbackGiven, feedbackReceived, penalties, reportsMade, blocks] = await Promise.all([
      Event.find({ creatorId: userId })
        .select('event_id sport customSport clubName location city dateTime duration totalPlayers minPlayers pricePerPerson skillLevel status cancelReason cancelledAt createdAt -_id')
        .sort({ dateTime: -1 })
        .lean(),
      Participation.find({ userId }, NO_ID).sort({ joinedAt: -1 }).lean(),
      Feedback.find({ fromUserId: userId }, NO_ID).sort({ createdAt: -1 }).lean(),
      // Avaliação cega: só as já reveladas
      Feedback.find({ toUserId: userId, revealedAt: { $ne: null } }, NO_ID).sort({ createdAt: -1 }).lean(),
      Penalty.find({ userId }, NO_ID).sort({ createdAt: -1 }).lean(),
      Report.find({ reporterId: userId }, NO_ID).sort({ createdAt: -1 }).lean(),
      UserBlock.find({ blockerId: userId }, NO_ID).sort({ createdAt: -1 }).lean(),
    ]);

    return { eventsCreated, participations, feedbackGiven, feedbackReceived, penalties, reportsMade, blocks };
  }
}

module.exports = AccountRepository;
