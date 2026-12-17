const crypto = require('crypto');
const AppError = require('../../../interfaces/http/errors/AppError');
const authCache = require('../../utils/authCache');

const DELETED_NAME = 'Conta excluída';

/**
 * Exclusão da conta pela própria pessoa (LGPD). O registro fica, anonimizado, porque
 * jogos, avaliações e pontos de outras pessoas apontam para ele.
 */
class DeleteAccountOperation {
  constructor({
    userRepository,
    hashPasswordService,
    accountRepository,
    eventRepository,
    feedbackRepository,
    passwordResetTokenRepository,
    rosterService,
  }) {
    this.userRepository = userRepository;
    this.hashPasswordService = hashPasswordService;
    this.accountRepository = accountRepository;
    this.eventRepository = eventRepository;
    this.feedbackRepository = feedbackRepository;
    this.passwordResetTokenRepository = passwordResetTokenRepository;
    this.rosterService = rosterService;
  }

  async execute(user_id, { password }) {
    const user = await this.userRepository.findById(user_id);
    if (!user || user.deletedAt) {
      throw new AppError('USER_NOT_FOUND', 'Usuário não encontrado', 404);
    }

    const isValid = await this.hashPasswordService.compare(password, user.password);
    if (!isValid) {
      throw new AppError('INVALID_PASSWORD', 'Senha errada. Confere e tenta de novo.', 400);
    }

    const now = new Date();
    if (await this.accountRepository.countOrganizedUpcoming(user_id, now) > 0) {
      throw new AppError(
        'ORGANIZING_FUTURE_GAMES',
        'Você organiza jogos que ainda vão rolar. Passa a organização pra alguém ou cancela esses jogos antes de excluir a conta.',
        409,
      );
    }

    // Sai dos jogos que ainda não acabaram sem punição; a vaga vai para a fila
    const freedEventIds = await this.accountRepository.leaveUpcomingGames(user_id, now);

    const randomPassword = await this.hashPasswordService.hash(crypto.randomBytes(32).toString('hex'));
    await this.userRepository.update(user_id, {
      name: DELETED_NAME,
      email: `excluida-${user_id}@panelinha.invalid`,
      password: randomPassword,
      city: null,
      avatarUrl: null,
      whatsapp: null,
      deletedAt: now,
      sessionsRevokedAt: now,
    });
    authCache.invalidate(user_id);

    // O nome é copiado em jogos e avaliações
    await Promise.all([
      this.eventRepository.renameUser(user_id, DELETED_NAME),
      this.feedbackRepository.renameUser(user_id, DELETED_NAME),
      this.accountRepository.deleteBlocks(user_id),
      this.passwordResetTokenRepository.invalidateByUserId(user_id),
    ]);

    for (const eventId of freedEventIds) {
      try {
        await this.rosterService.fillFromWaitlist(eventId);
      } catch (err) {
        console.error('[DeleteAccount] Falha ao preencher vaga pela fila:', err.message);
      }
    }
  }
}

module.exports = DeleteAccountOperation;
module.exports.DELETED_NAME = DELETED_NAME;
