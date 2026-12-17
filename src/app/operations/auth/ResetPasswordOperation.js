const AppError = require('../../../interfaces/http/errors/AppError');
const { hashResetToken } = require('../../utils/resetToken');
const authCache = require('../../utils/authCache');

class ResetPasswordOperation {
  constructor({ userRepository, passwordResetTokenRepository, hashPasswordService }) {
    this.userRepository = userRepository;
    this.passwordResetTokenRepository = passwordResetTokenRepository;
    this.hashPasswordService = hashPasswordService;
  }

  async execute({ token, password }) {
    const entry = await this.passwordResetTokenRepository.findByTokenHash(hashResetToken(token));

    if (!entry) {
      throw new AppError('INVALID_TOKEN', 'Esse link não vale mais. Pede um novo.', 404);
    }

    if (entry.usedAt) {
      throw new AppError('TOKEN_ALREADY_USED', 'Esse link já foi usado. Pede um novo.', 400);
    }

    if (new Date() > entry.expiresAt) {
      throw new AppError('TOKEN_EXPIRED', 'Esse link venceu. Pede um novo.', 400);
    }

    // Marca como usado antes de trocar a senha: dois pedidos simultâneos com o mesmo token
    // não conseguem ambos passar.
    const claimed = await this.passwordResetTokenRepository.markUsedIfUnused(entry.token_id);
    if (!claimed) {
      throw new AppError('TOKEN_ALREADY_USED', 'Esse link já foi usado. Pede um novo.', 400);
    }

    const hashedPassword = await this.hashPasswordService.hash(password);
    const now = new Date();
    await this.userRepository.update(entry.userId, {
      password: hashedPassword,
      passwordChangedAt: now,
      $push: { passwordChangeLogs: { changedAt: now, method: 'reset' } },
    });
    authCache.invalidate(entry.userId);
  }
}

module.exports = ResetPasswordOperation;
