const { v4: uuidv4 } = require('uuid');
const AppError = require('../../../interfaces/http/errors/AppError');
const { formatFeedback, isEventPast } = require('../../utils/formatters');
const { eventEnd } = require('../../utils/time');
const R = require('../../utils/rules');
const { POSITIVE_TAGS, NEGATIVE_TAGS } = require('../../../database/models/feedback/feedbackModel');

const ALL_TAGS = [...POSITIVE_TAGS, ...NEGATIVE_TAGS];

class CreateFeedbackOperation {
  constructor({ feedbackRepository, eventRepository, userRepository, ratingService }) {
    this.feedbackRepository = feedbackRepository;
    this.eventRepository = eventRepository;
    this.userRepository = userRepository;
    this.ratingService = ratingService;
  }

  async execute({ toUserId, eventId, rating, comment = '', tags = [] }, fromUserId) {
    if (fromUserId === toUserId) {
      throw new AppError('SELF_FEEDBACK', 'Você não pode avaliar a si mesmo', 400);
    }

    const cleanTags = [...new Set(tags || [])];
    if (cleanTags.some(t => !ALL_TAGS.includes(t))) {
      throw new AppError('INVALID_TAG', 'Etiqueta inválida', 400);
    }

    const event = await this.eventRepository.findById(eventId);
    if (!event) {
      throw new AppError('EVENT_NOT_FOUND', 'Evento não encontrado', 404);
    }

    if (event.status === 'cancelled') {
      throw new AppError('EVENT_CANCELLED', 'Não dá pra avaliar um jogo cancelado', 400);
    }

    if (!isEventPast(event)) {
      throw new AppError('EVENT_NOT_FINISHED', 'Só dá pra avaliar depois que o jogo terminar', 400);
    }

    // O elenco final do evento é a fonte da verdade: quem saiu ou foi removido não está nele.
    // Quem tem falta valendo também não avalia nem é avaliado: não jogou.
    const played = id => event.participants.some(p => p.userId === id && !(p.absentAt && !p.absenceVoidedAt));
    if (!played(fromUserId) || !played(toUserId)) {
      throw new AppError('NOT_PARTICIPANT', 'Ambos os usuários devem ter participado do evento', 400);
    }

    const duplicate = await this.feedbackRepository.findDuplicate(fromUserId, toUserId, eventId);
    if (duplicate) {
      throw new AppError('DUPLICATE_FEEDBACK', 'Você já avaliou este usuário neste evento', 400);
    }

    const fromUser = await this.userRepository.findById(fromUserId);
    if (!fromUser) {
      throw new AppError('USER_NOT_FOUND', 'Usuário não encontrado', 404);
    }

    // Avaliação cega: fica guardada até o outro avaliar de volta ou até 7 dias depois do jogo
    const feedback = await this.feedbackRepository.create({
      feedback_id: uuidv4(),
      fromUserId,
      fromUserName: fromUser.name,
      toUserId,
      eventId,
      rating,
      tags: cleanTags,
      comment: String(comment || '').trim(),
      revealAt: new Date(eventEnd(event) + R.REVEAL_AFTER_MS),
      revealedAt: null,
    });

    const reciprocal = await this.feedbackRepository.findDuplicate(toUserId, fromUserId, eventId);
    let revealed = false;
    if (reciprocal) {
      await this.feedbackRepository.revealPair(eventId, fromUserId, toUserId);
      revealed = true;
      if (this.ratingService) {
        await Promise.all([this.ratingService.refresh(toUserId), this.ratingService.refresh(fromUserId)]);
      } else {
        const newAvg = await this.feedbackRepository.getAverageRating(toUserId);
        await this.userRepository.update(toUserId, { averageRating: newAvg });
      }
    }

    return { ...formatFeedback(feedback), revealed };
  }
}

module.exports = CreateFeedbackOperation;
