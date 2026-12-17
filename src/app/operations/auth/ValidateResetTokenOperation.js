const AppError = require('../../../interfaces/http/errors/AppError');
const { hashResetToken } = require('../../utils/resetToken');

class ValidateResetTokenOperation {
  constructor({ passwordResetTokenRepository }) {
    this.passwordResetTokenRepository = passwordResetTokenRepository;
  }

  async execute({ token }) {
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

    return { valid: true };
  }
}

module.exports = ValidateResetTokenOperation;
