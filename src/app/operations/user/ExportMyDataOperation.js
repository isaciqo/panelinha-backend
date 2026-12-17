const AppError = require('../../../interfaces/http/errors/AppError');

// Nunca saem na exportação: segredo e campos internos
const HIDDEN_FIELDS = ['_id', '__v', 'password', 'nameTokens'];

/** Exportação dos dados da própria conta (portabilidade, LGPD art. 18). */
class ExportMyDataOperation {
  constructor({ userRepository, accountRepository }) {
    this.userRepository = userRepository;
    this.accountRepository = accountRepository;
  }

  async execute(user_id) {
    const user = await this.userRepository.findById(user_id);
    if (!user || user.deletedAt) {
      throw new AppError('USER_NOT_FOUND', 'Usuário não encontrado', 404);
    }

    const profile = typeof user.toObject === 'function' ? user.toObject() : { ...user };
    for (const field of HIDDEN_FIELDS) delete profile[field];

    const data = await this.accountRepository.collectExportData(user_id);

    return {
      exportedAt: new Date().toISOString(),
      profile,
      eventsCreated: data.eventsCreated || [],
      participations: data.participations || [],
      feedbackGiven: data.feedbackGiven || [],
      feedbackReceived: data.feedbackReceived || [],
      penalties: data.penalties || [],
      reportsMade: data.reportsMade || [],
      blocks: data.blocks || [],
    };
  }
}

module.exports = ExportMyDataOperation;
