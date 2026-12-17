const { mapLimit } = require('../../utils/concurrency');

/**
 * Ajustes únicos para dados anteriores às regras de reputação. Roda na subida da API
 * e é idempotente: na segunda vez não encontra nada para mudar.
 */
class MigrateLegacyDataOperation {
  constructor({ feedbackRepository, userRepository, ratingService, eventRepository }) {
    this.feedbackRepository = feedbackRepository;
    this.userRepository = userRepository;
    this.ratingService = ratingService;
    this.eventRepository = eventRepository;
  }

  async execute() {
    // avaliações antigas não eram cegas: contam como já reveladas
    const revealed = await this.feedbackRepository.revealLegacy();
    // quem já tinha nota ganha o contador novo (a média aparece a partir de 3)
    const users = await this.userRepository.findLegacyRated();
    await mapLimit(users, 5, u => this.ratingService.refresh(u.user_id));
    // busca por cidade usa o campo normalizado (sem acento, minúsculo)
    const cities = this.eventRepository ? await this.eventRepository.backfillCityNormalized() : 0;
    const droppedIndexes = [
      ...(this.eventRepository ? await this.eventRepository.dropUnusedIndexes() : []),
      ...(this.feedbackRepository.dropUnusedIndexes ? await this.feedbackRepository.dropUnusedIndexes() : []),
    ];
    if (revealed || users.length || cities || droppedIndexes.length) {
      console.log(
        `[Migração] ${revealed} avaliações reveladas, ${users.length} notas recalculadas, `
        + `${cities} jogos com cidade normalizada${droppedIndexes.length ? `, índices removidos: ${droppedIndexes.join(', ')}` : ''}`,
      );
    }
    return { revealed, users: users.length, cities, droppedIndexes };
  }
}

module.exports = MigrateLegacyDataOperation;
