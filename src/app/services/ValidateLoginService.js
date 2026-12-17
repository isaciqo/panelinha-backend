const AppError = require('../../interfaces/http/errors/AppError');

// Hash bcrypt (custo 12) de uma senha aleatória descartada. Quando o email não existe,
// comparamos com ele mesmo assim: a resposta leva o mesmo tempo e não revela quem tem conta.
const DUMMY_HASH = '$2b$12$DEGcxfRixpbxJAq2OFAf7OF0hJaZ..RzU6r71c1vmxD5PszwwsuBC';

const invalidCredentials = () => new AppError('INVALID_CREDENTIALS', 'Email ou senha errados', 401);

class ValidateLoginService {
  constructor({ userRepository, hashPasswordService }) {
    this.userRepository = userRepository;
    this.hashPasswordService = hashPasswordService;
  }

  async validate(email, password) {
    const user = await this.userRepository.findByEmail(email);

    // Conta excluída conta como inexistente
    if (!user || user.deletedAt) {
      await this.hashPasswordService.compare(password, DUMMY_HASH);
      throw invalidCredentials();
    }

    const isValid = await this.hashPasswordService.compare(password, user.password);
    if (!isValid) {
      throw invalidCredentials();
    }

    return user;
  }
}

module.exports = ValidateLoginService;
module.exports.DUMMY_HASH = DUMMY_HASH;
