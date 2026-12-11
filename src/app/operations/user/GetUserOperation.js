const AppError = require('../../../interfaces/http/errors/AppError');
const { formatUser } = require('../../utils/formatters');
const R = require('../../utils/rules');

class GetUserOperation {
  constructor({ userRepository, eventRepository, feedbackRepository }) {
    this.userRepository = userRepository;
    this.eventRepository = eventRepository;
    this.feedbackRepository = feedbackRepository;
  }

  async execute(user_id, requesterId) {
    const user = await this.userRepository.findById(user_id);
    if (!user) {
      throw new AppError('USER_NOT_FOUND', 'Usuário não encontrado', 404);
    }

    const [organizer, tags, overdue] = await Promise.all([
      this.eventRepository?.organizerStats ? this.eventRepository.organizerStats(user_id) : null,
      this.feedbackRepository?.getTagSummary ? this.feedbackRepository.getTagSummary(user_id) : null,
      this.eventRepository?.findUnpaid
        ? this.eventRepository.findUnpaid(user_id, { endedBefore: new Date(Date.now() - R.UNPAID_AFTER_MS), onlyUndisputed: true })
        : [],
    ]);

    // Email é dado pessoal: só o próprio usuário recebe
    return {
      ...formatUser(user, { includeEmail: user_id === requesterId }),
      organizer: organizer || { called: 0, happened: 0, cancelled: 0 },
      tags: tags || { positive: [], negative: [] },
      // "tem pendência": só depois de 7 dias e sem contestação; nunca mostra valor nem detalhe
      hasPendingPayment: (overdue || []).length > 0,
    };
  }
}

module.exports = GetUserOperation;
