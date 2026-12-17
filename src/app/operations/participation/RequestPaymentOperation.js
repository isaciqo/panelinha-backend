const AppError = require('../../../interfaces/http/errors/AppError');
const { formatEvent } = require('../../utils/formatters');

const TZ = 'America/Sao_Paulo';
const weekday = d => new Intl.DateTimeFormat('pt-BR', { weekday: 'long', timeZone: TZ }).format(d);
const dayMonth = d => new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', timeZone: TZ }).format(d);

/**
 * "Cobrar": quem chamou avisa um jogador que o pagamento está pendente.
 * O jogador recebe email e vê o aviso na página do jogo. Se quem chamou cadastrou
 * WhatsApp, o aviso leva "Chamar no WhatsApp" com o número de quem chamou: quem deve
 * é quem decide chamar, e o número do jogador nunca vai pro organizador.
 * O app só registra pagamento; não cobra nem guarda chave Pix.
 */
class RequestPaymentOperation {
  constructor({ eventRepository, userRepository, notificationService }) {
    this.eventRepository = eventRepository;
    this.userRepository = userRepository;
    this.notificationService = notificationService;
  }

  async execute(event_id, targetId, requesterId) {
    const event = await this.eventRepository.findById(event_id);
    if (!event) throw new AppError('EVENT_NOT_FOUND', 'Jogo não encontrado', 404);
    if (event.creatorId !== requesterId) throw new AppError('NOT_CREATOR', 'Só quem chamou pode cobrar', 403);
    if (event.status === 'cancelled') throw new AppError('EVENT_CANCELLED', 'Jogo cancelado não tem pagamento', 400);
    if (!(event.pricePerPerson > 0)) throw new AppError('FREE_EVENT', 'Esse jogo é de graça', 400);
    if (targetId === event.creatorId) throw new AppError('INVALID_TARGET', 'Quem chamou não paga pra si mesmo', 400);

    const participant = event.participants.find(p => p.userId === targetId);
    if (!participant) throw new AppError('NOT_PARTICIPANT', 'Essa pessoa não está no elenco', 400);
    if (participant.paidAt) throw new AppError('ALREADY_PAID', 'Essa pessoa já está marcada como paga', 400);

    const updated = await this.eventRepository.setParticipantFields(event_id, targetId, { paymentRequestedAt: new Date() });

    const organizer = await this.userRepository.findById(requesterId);
    const orgName = (organizer?.name || event.creatorName || 'Quem chamou').split(' ')[0];
    const date = new Date(event.dateTime);
    const when = `${weekday(date)} (${dayMonth(date)})`;
    const price = `R$ ${Number(event.pricePerPerson).toFixed(2).replace('.', ',')}`;

    const paragraphs = [
      `${orgName} está esperando o pagamento do jogo de ${when}, em ${event.clubName}: ${price}.`,
      'O Panelinha não mexe com dinheiro: combina direto com quem chamou. Se você já pagou, avisa na página do jogo.',
    ];
    if (event.paymentNote) paragraphs.splice(1, 0, `Recado de ${orgName}: ${event.paymentNote}`);

    const whatsappUrl = organizer?.whatsapp
      ? `https://wa.me/${organizer.whatsapp}?text=${encodeURIComponent(`Oi, ${orgName}! Sobre o pagamento do jogo de ${when} em ${event.clubName}.`)}`
      : null;

    // email não derruba a cobrança (NotificationService só registra falha no log)
    await this.notificationService.notifyUsers([targetId], {
      subject: `${orgName} está esperando o pagamento do jogo de ${weekday(date)}`,
      title: 'Pagamento pendente',
      paragraphs,
      ctaLabel: 'Ver o jogo',
      ctaPath: `/event/${event.event_id}`,
      secondaryCtaLabel: whatsappUrl ? 'Chamar no WhatsApp' : undefined,
      secondaryCtaUrl: whatsappUrl || undefined,
    });

    return formatEvent(updated, { viewerId: requesterId });
  }
}

module.exports = RequestPaymentOperation;
