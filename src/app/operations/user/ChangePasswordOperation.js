const AppError = require('../../../interfaces/http/errors/AppError');
const authCache = require('../../utils/authCache');

class ChangePasswordOperation {
  constructor({ userRepository, hashPasswordService, tokenService }) {
    this.userRepository = userRepository;
    this.hashPasswordService = hashPasswordService;
    this.tokenService = tokenService;
  }

  /**
   * Troca a senha e invalida as outras sessões (via passwordChangedAt).
   * Retorna um token novo para a sessão atual continuar logada.
   */
  async execute(user_id, { currentPassword, newPassword }) {
    const user = await this.userRepository.findById(user_id);
    if (!user || user.deletedAt) {
      throw new AppError('USER_NOT_FOUND', 'Usuário não encontrado', 404);
    }

    const isValid = await this.hashPasswordService.compare(currentPassword, user.password);
    if (!isValid) {
      throw new AppError('INVALID_PASSWORD', 'Senha atual incorreta', 400);
    }

    const hashed = await this.hashPasswordService.hash(newPassword);
    const now = new Date();
    await this.userRepository.update(user_id, {
      password: hashed,
      passwordChangedAt: now,
      $push: { passwordChangeLogs: { changedAt: now, method: 'change' } },
    });

    authCache.invalidate(user_id);
    // Emitido depois do passwordChangedAt: esta sessão continua valendo
    const token = this.tokenService.generate({ user_id: user.user_id });

    return { token };
  }
}

module.exports = ChangePasswordOperation;
