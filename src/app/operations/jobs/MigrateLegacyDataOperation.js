/**
 * Ajustes únicos para dados anteriores às regras de reputação. Roda na subida da API
 * e é idempotente: na segunda vez não encontra nada para mudar.
 */
class MigrateLegacyDataOperation {
  constructor({ feedbackRepository, userRepository, ratingService }) {
    this.feedbackRepository = feedbackRepository;
    this.userRepository = userRepository;
    this.ratingService = ratingService;
  }

  async execute() {
    // avaliações antigas não eram cegas: contam como já reveladas
    const revealed = await this.feedbackRepository.revealLegacy();
    // quem já tinha nota ganha o contador novo (a média aparece a partir de 3)
    const users = await this.userRepository.findLegacyRated();
    for (const u of users) await this.ratingService.refresh(u.user_id);
    if (revealed || users.length) {
      console.log(`[Migração] ${revealed} avaliações reveladas, ${users.length} notas recalculadas`);
    }
    return { revealed, users: users.length };
  }
}

module.exports = MigrateLegacyDataOperation;
