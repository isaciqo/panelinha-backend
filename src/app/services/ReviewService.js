const R = require('../utils/rules');

/**
 * Detecta padrões que pedem um olhar humano (muitas remoções, faltas marcadas
 * que foram derrubadas, várias denúncias) e avisa a equipe, no máximo uma vez a cada 30 dias.
 */
class ReviewService {
  constructor({ eventRepository, participationRepository, reportRepository, userRepository, notificationService }) {
    this.eventRepository = eventRepository;
    this.participationRepository = participationRepository;
    this.reportRepository = reportRepository;
    this.userRepository = userRepository;
    this.notificationService = notificationService;
  }

  async check(userId) {
    try {
      const user = await this.userRepository.findById(userId);
      if (!user) return false;
      const since = new Date(Date.now() - R.REVIEW_WINDOW_MS);
      if (user.reviewFlaggedAt && new Date(user.reviewFlaggedAt) > since) return false;

      const eventIds = await this.eventRepository.findIdsByCreatorSince(userId, since);
      const [kicks, voided, reports] = await Promise.all([
        this.participationRepository.countKicksSince(eventIds, since),
        this.eventRepository.countVoidedAbsencesSince(userId, since),
        this.reportRepository.countAgainstSince(userId, since),
      ]);

      const reasons = [];
      if (kicks >= R.REVIEW_KICKS) reasons.push(`${kicks} remoções de jogadores`);
      if (voided >= R.REVIEW_VOIDED_ABSENCES) reasons.push(`${voided} faltas marcadas que o elenco derrubou`);
      if (reports >= R.REVIEW_REPORTS) reasons.push(`${reports} denúncias recebidas`);
      if (reasons.length === 0) return false;

      await this.userRepository.update(userId, { $set: { reviewFlaggedAt: new Date() } });
      await this.notificationService.notifySupport(`Revisar usuário: ${user.name}`, [
        `Usuário ${user.name} (${userId}) nos últimos 30 dias: ${reasons.join(', ')}.`,
        'Vale olhar o histórico antes que vire um problema para a comunidade.',
      ]);
      return true;
    } catch (err) {
      console.error('[Review] Falha ao checar padrão:', err.message);
      return false;
    }
  }
}

module.exports = ReviewService;
