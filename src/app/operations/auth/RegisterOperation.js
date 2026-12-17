const { randomUUID: uuidv4 } = require('crypto');
const AppError = require('../../../interfaces/http/errors/AppError');
const { formatUser } = require('../../utils/formatters');

class RegisterOperation {
  constructor({ userRepository, hashPasswordService, tokenService }) {
    this.userRepository = userRepository;
    this.hashPasswordService = hashPasswordService;
    this.tokenService = tokenService;
  }

  async execute({ name, email, password, city, acceptGuidelines }) {
    if (acceptGuidelines !== true) {
      throw new AppError('GUIDELINES_NOT_ACCEPTED', 'Aceita as regras de convivência pra criar a conta', 400);
    }

    // Revela que o email já tem conta: esconder isso exige verificação de email no cadastro,
    // que não fazemos (decisão de produto: não barrar quem quer entrar).
    const existing = await this.userRepository.findByEmail(email);
    if (existing) {
      throw new AppError('EMAIL_ALREADY_EXISTS', 'Esse email já tem conta', 409);
    }

    const hashedPassword = await this.hashPasswordService.hash(password);
    const user_id = uuidv4();

    const user = await this.userRepository.create({
      user_id,
      name,
      email,
      password: hashedPassword,
      ...(city ? { city } : {}),
      guidelinesAcceptedAt: new Date(),
    });

    const token = this.tokenService.generate({ user_id });

    return {
      user: formatUser(user, { includeEmail: true }),
      token,
    };
  }
}

module.exports = RegisterOperation;
