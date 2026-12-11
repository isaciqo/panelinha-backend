const R = require('../utils/rules');

/**
 * Recalcula a nota de alguém a partir das avaliações já reveladas e aplica o
 * piso de nota: primeiro um aviso, e só depois de mais avaliações ruins, pontos.
 */
class RatingService {
  constructor({ feedbackRepository, userRepository, penaltyService, notificationService }) {
    this.feedbackRepository = feedbackRepository;
    this.userRepository = userRepository;
    this.penaltyService = penaltyService;
    this.notificationService = notificationService;
  }

  async refresh(userId) {
    const { average, count } = await this.feedbackRepository.getRatingSummary(userId);
    const user = await this.userRepository.update(userId, { $set: { averageRating: average, ratingCount: count } });
    if (!user) return;

    const low = count >= R.LOW_RATING_MIN_COUNT && average < R.LOW_RATING_THRESHOLD;
    if (!low) {
      if (user.lowRatingWarnedAt) {
        await this.userRepository.update(userId, { $set: { lowRatingWarnedAt: null, lowRatingWarnedCount: 0 } });
      }
      return;
    }

    if (!user.lowRatingWarnedAt) {
      await this.userRepository.update(userId, { $set: { lowRatingWarnedAt: new Date(), lowRatingWarnedCount: count } });
      await this.notificationService.notifyUsers([userId], {
        subject: 'Sua nota no Panelinha está baixa',
        title: `Sua média está em ${average.toFixed(1)}`,
        paragraphs: [
          'Isso é um aviso, não uma punição. Dá uma olhada nos comentários e nas etiquetas do seu perfil para entender o que a galera está sentindo.',
          `Se a média continuar abaixo de ${R.LOW_RATING_THRESHOLD} nas próximas ${R.LOW_RATING_GRACE_RATINGS} avaliações, você leva ${R.LOW_RATING_POINTS} pontos.`,
        ],
        ctaLabel: 'Ver meu perfil',
        ctaPath: `/profile/${userId}`,
      });
      return;
    }

    if (count - (user.lowRatingWarnedCount || 0) >= R.LOW_RATING_GRACE_RATINGS) {
      await this.penaltyService.apply({
        userId,
        type: 'low_rating',
        points: R.LOW_RATING_POINTS,
        reason: `Média de avaliações abaixo de ${R.LOW_RATING_THRESHOLD} mesmo depois do aviso (${average.toFixed(1)} em ${count} avaliações)`,
      });
      // novo ciclo: mais um aviso conta a partir daqui
      await this.userRepository.update(userId, { $set: { lowRatingWarnedAt: new Date(), lowRatingWarnedCount: count } });
    }
  }
}

module.exports = RatingService;
