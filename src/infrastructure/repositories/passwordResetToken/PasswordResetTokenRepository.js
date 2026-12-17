const PasswordResetToken = require('../../../database/models/passwordResetToken/passwordResetTokenModel');

class PasswordResetTokenRepository {
  async create(data) {
    const token = new PasswordResetToken(data);
    return token.save();
  }

  /** Busca pelo hash SHA-256 do token (o token em si nunca é guardado). */
  async findByTokenHash(tokenHash) {
    return PasswordResetToken.findOne({ tokenHash });
  }

  async invalidateByUserId(userId) {
    return PasswordResetToken.deleteMany({ userId });
  }

  /** Marca como usado só se ainda não foi usado. Retorna null se outro pedido usou antes. */
  async markUsedIfUnused(token_id) {
    return PasswordResetToken.findOneAndUpdate(
      { token_id, usedAt: null },
      { usedAt: new Date() },
      { returnDocument: 'after' },
    );
  }
}

module.exports = PasswordResetTokenRepository;
