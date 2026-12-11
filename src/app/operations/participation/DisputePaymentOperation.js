const AppError = require('../../../interfaces/http/errors/AppError');
const { formatEvent } = require('../../utils/formatters');
const { eventEnd, formatWhen } = require('../../utils/time');

/** O jogador diz que já pagou: tira a pendência do ar e avisa a equipe para olhar. */
class DisputePaymentOperation {
  constructor({ eventRepository, userRepository, notificationService }) {
    this.eventRepository = eventRepository;
    this.userRepository = userRepository;
    this.notificationService = notificationService;
  }

  async execute(event_id, { note = '' }, userId) {
    const event = await this.eventRepository.findById(event_id);
    if (!event) throw new AppError('EVENT_NOT_FOUND', 'Evento não encontrado', 404);
    const me = event.participants.find(p => p.userId === userId);
    if (!me || !(event.pricePerPerson > 0) || me.paidAt) {
      throw new AppError('NOTHING_TO_DISPUTE', 'Não há pagamento pendente seu neste jogo', 400);
    }
    if (Date.now() < eventEnd(event)) {
      throw new AppError('EVENT_NOT_FINISHED', 'Dá para contestar depois do jogo', 400);
    }
    if (me.paymentDisputedAt) throw new AppError('ALREADY_DISPUTED', 'Você já contestou esse pagamento', 400);

    const updated = await this.eventRepository.setParticipantFields(event_id, userId, { paymentDisputedAt: new Date() });
    const user = await this.userRepository.findById(userId);
    const cleanNote = String(note || '').trim().slice(0, 500);
    await this.notificationService.notifySupport(`Pagamento contestado: ${event.clubName}`, [
      `${user?.name || userId} diz que já pagou o jogo ${event.clubName} (${formatWhen(event.dateTime)}), chamado por ${event.creatorName}.`,
      `Valor: R$ ${Number(event.pricePerPerson).toFixed(2).replace('.', ',')}.`,
      cleanNote ? `Observação: ${cleanNote}` : 'Sem observação.',
    ]);
    await this.notificationService.notifyUsers([event.creatorId], {
      subject: `${me.userName} diz que já pagou`,
      title: `Pagamento contestado em ${event.clubName}`,
      paragraphs: [`${me.userName} diz que já pagou. Se for verdade, marque como pago no app.`],
      ctaLabel: 'Ver o jogo',
      ctaPath: `/event/${event_id}`,
    });

    return {
      event: formatEvent(updated, { viewerId: userId }),
      message: 'Contestação enviada. Quem chamou e a equipe do Panelinha foram avisados.',
    };
  }
}

module.exports = DisputePaymentOperation;
