const AppError = require('../../../interfaces/http/errors/AppError');
const { formatUser } = require('../../utils/formatters');

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CHAVE_ALEATORIA = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;

/** A chave Pix só pode ser email ou chave aleatória: CPF, CNPJ e telefone ficam de fora. */
function chavePixValida(chave) {
  return EMAIL.test(chave) || CHAVE_ALEATORIA.test(chave);
}

class UpdateProfileOperation {
  constructor({ userRepository, eventRepository, feedbackRepository }) {
    this.userRepository = userRepository;
    this.eventRepository = eventRepository;
    this.feedbackRepository = feedbackRepository;
  }

  async execute(user_id, data) {
    const user = await this.userRepository.findById(user_id);
    if (!user) {
      throw new AppError('USER_NOT_FOUND', 'Usuário não encontrado', 404);
    }

    const updates = { ...data };
    // Cidade vazia limpa o campo
    if (updates.city === '') updates.city = null;
    if (updates.pixKey === '') updates.pixKey = null;
    if (updates.pixKey && !chavePixValida(updates.pixKey)) {
      throw new AppError('INVALID_PIX_KEY', 'Use uma chave Pix aleatória ou um email. CPF, CNPJ e telefone não são aceitos aqui.', 400);
    }
    if (updates.whatsapp !== undefined) {
      const digits = String(updates.whatsapp).replace(/\D/g, '');
      if (digits === '') {
        updates.whatsapp = null;
      } else {
        const full = digits.length <= 11 ? '55' + digits : digits;
        if (!/^55\d{10,11}$/.test(full)) {
          throw new AppError('INVALID_WHATSAPP', 'WhatsApp inválido. Use DDD + número, ex.: (19) 99999-9999', 400);
        }
        updates.whatsapp = full;
      }
    }

    const updated = await this.userRepository.update(user_id, updates);

    // O nome é copiado em eventos e avaliações: propaga a mudança
    if (updates.name && updates.name !== user.name) {
      await Promise.all([
        this.eventRepository.renameUser(user_id, updates.name),
        this.feedbackRepository.renameUser(user_id, updates.name),
      ]);
    }

    return formatUser(updated, { includeEmail: true });
  }
}

module.exports = UpdateProfileOperation;
