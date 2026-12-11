const AppError = require('../../../interfaces/http/errors/AppError');
const { formatEvent } = require('../../utils/formatters');
const { formatWhen } = require('../../utils/time');

/** "Passar a bola": em vez de cancelar, quem chamou entrega o jogo para alguém do elenco. */
class TransferEventOperation {
  constructor({ eventRepository, userRepository, notificationService }) {
    this.eventRepository = eventRepository;
    this.userRepository = userRepository;
    this.notificationService = notificationService;
  }

  async execute(event_id, { userId: newOwnerId }, requesterId) {
    const event = await this.eventRepository.findById(event_id);
    if (!event) throw new AppError('EVENT_NOT_FOUND', 'Evento não encontrado', 404);
    if (event.creatorId !== requesterId) throw new AppError('NOT_CREATOR', 'Só quem chamou pode passar o jogo', 403);
    if (!['open', 'confirmed'].includes(event.status)) {
      throw new AppError('INVALID_STATUS', 'Só dá para passar jogos abertos ou confirmados', 400);
    }
    if (new Date(event.dateTime) <= new Date()) throw new AppError('EVENT_ALREADY_STARTED', 'Esse jogo já começou', 400);
    if (newOwnerId === requesterId) throw new AppError('INVALID_TARGET', 'Escolha outra pessoa do elenco', 400);
    if (!event.participants.some(p => p.userId === newOwnerId)) {
      throw new AppError('NOT_PARTICIPANT', 'Só dá para passar para alguém que está no elenco', 400);
    }

    const newOwner = await this.userRepository.findById(newOwnerId);
    if (!newOwner) throw new AppError('USER_NOT_FOUND', 'Usuário não encontrado', 404);
    if (newOwner.suspendedUntil && new Date(newOwner.suspendedUntil) > new Date()) {
      throw new AppError('TARGET_SUSPENDED', 'Essa pessoa está suspensa e não pode organizar jogos agora', 400);
    }

    const updated = await this.eventRepository.update(event_id, {
      creatorId: newOwnerId,
      creatorName: newOwner.name,
    });
    await Promise.all([
      this.userRepository.update(requesterId, { $inc: { gamesCreated: -1 } }),
      this.userRepository.update(newOwnerId, { $inc: { gamesCreated: 1 } }),
    ]);

    await this.notificationService.notifyUsers([newOwnerId], {
      subject: `Agora o jogo ${event.clubName} é seu`,
      title: `Você passou a organizar ${event.clubName}`,
      paragraphs: [
        `${event.creatorName} passou a organização do jogo de ${formatWhen(event.dateTime)} para você.`,
        'Agora é você quem confirma, edita, marca pagamentos e faltas.',
      ],
      ctaLabel: 'Ver o jogo',
      ctaPath: `/event/${event_id}`,
    });

    return formatEvent(updated, { viewerId: requesterId });
  }
}

module.exports = TransferEventOperation;
