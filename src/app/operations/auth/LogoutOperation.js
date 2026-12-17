const authCache = require('../../utils/authCache');

class LogoutOperation {
  constructor({ userRepository }) {
    this.userRepository = userRepository;
  }

  /** Encerra todas as sessões da conta: tokens emitidos antes de agora deixam de valer. */
  async execute(user_id) {
    await this.userRepository.update(user_id, { sessionsRevokedAt: new Date() });
    authCache.invalidate(user_id);
  }
}

module.exports = LogoutOperation;
