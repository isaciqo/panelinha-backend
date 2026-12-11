const AppError = require('../../../interfaces/http/errors/AppError');
const { formatUser } = require('../../utils/formatters');

class AcceptGuidelinesOperation {
  constructor({ userRepository }) {
    this.userRepository = userRepository;
  }

  async execute(userId) {
    const user = await this.userRepository.findById(userId);
    if (!user) throw new AppError('USER_NOT_FOUND', 'Usuário não encontrado', 404);
    const updated = user.guidelinesAcceptedAt
      ? user
      : await this.userRepository.update(userId, { $set: { guidelinesAcceptedAt: new Date() } });
    return formatUser(updated, { includeEmail: true });
  }
}

module.exports = AcceptGuidelinesOperation;
