const AppError = require('../../../interfaces/http/errors/AppError');
const { formatEvent } = require('../../utils/formatters');

class JoinWaitlistOperation {
  constructor({ eventRepository, userRepository, rosterService }) {
    this.eventRepository = eventRepository;
    this.userRepository = userRepository;
    this.rosterService = rosterService;
  }

  async execute(event_id, userId) {
    const event = await this.eventRepository.findById(event_id);
    if (!event) throw new AppError('EVENT_NOT_FOUND', 'Evento não encontrado', 404);

    if (!['open', 'confirmed'].includes(event.status)) {
      throw new AppError('EVENT_NOT_OPEN', 'Esse jogo não aceita lista de espera', 400);
    }
    if (new Date(event.dateTime) <= new Date()) {
      throw new AppError('EVENT_ALREADY_STARTED', 'Esse jogo já começou', 400);
    }
    if (event.participants.some(p => p.userId === userId)) {
      throw new AppError('ALREADY_PARTICIPANT', 'Você já está no elenco', 400);
    }
    if ((event.waitlist || []).some(w => w.userId === userId)) {
      throw new AppError('ALREADY_WAITLISTED', 'Você já está na lista de espera', 400);
    }
    if ((event.kickedUsers || []).includes(userId)) {
      throw new AppError('USER_KICKED', 'Você foi removido deste evento pelo criador', 403);
    }
    const occupied = event.participants.length + (event.preFilledPlayers || 0);
    if (event.status === 'open' && occupied < event.totalPlayers) {
      throw new AppError('EVENT_NOT_FULL', 'Ainda tem vaga: entra direto no jogo', 400);
    }

    const user = await this.userRepository.findById(userId);
    if (!user) throw new AppError('USER_NOT_FOUND', 'Usuário não encontrado', 404);
    await this.rosterService.assertEligible(event, user);

    const updated = await this.eventRepository.addToWaitlistIfAllowed(event_id, {
      userId,
      userName: user.name,
      avatarUrl: user.avatarUrl || null,
      joinedAt: new Date(),
    });
    if (!updated) throw new AppError('WAITLIST_UNAVAILABLE', 'Não deu para entrar na fila agora. Atualiza a página.', 409);

    // Pode ter aberto vaga entre a leitura e a escrita: tenta subir na hora
    const final = await this.rosterService.fillFromWaitlist(event_id);
    const position = (final.waitlist || []).findIndex(w => w.userId === userId) + 1;
    return {
      event: formatEvent(final, { viewerId: userId }),
      message: position > 0
        ? `Você é o ${position}º da fila. Se abrir vaga, você entra sozinho e recebe um email.`
        : 'Abriu vaga e você já entrou no jogo!',
    };
  }
}

module.exports = JoinWaitlistOperation;
