const AppError = require('../../../interfaces/http/errors/AppError');
const { formatEvent } = require('../../utils/formatters');

class GetEventOperation {
  constructor({ eventRepository, userRepository }) {
    this.eventRepository = eventRepository;
    this.userRepository = userRepository;
  }

  async execute(event_id, viewerId) {
    const event = await this.eventRepository.findById(event_id);
    if (!event) {
      throw new AppError('EVENT_NOT_FOUND', 'Jogo não encontrado', 404);
    }
    const out = formatEvent(event, { viewerId });
    // Pix e WhatsApp do organizador: só para quem está no elenco (a fila ainda não paga), nunca para visitante nem para o próprio organizador
    const noJogo = !!viewerId && viewerId !== event.creatorId
      && (event.participants || []).some(p => p.userId === viewerId);
    if (noJogo && event.status !== 'cancelled') {
      const org = await this.userRepository.findById(event.creatorId);
      if (org && (org.pixKey || org.whatsapp)) {
        out.organizerContact = { name: org.name, pixKey: org.pixKey || null, whatsapp: org.whatsapp || null };
      }
    }
    // WhatsApp de quem ainda não pagou: só para o organizador, só em jogo pago e ativo (para cobrar)
    const cobrando = !!viewerId && viewerId === event.creatorId && event.pricePerPerson > 0 && event.status !== 'cancelled';
    if (cobrando) {
      const devedores = (event.participants || []).filter(p => p.userId !== viewerId && !p.paidAt);
      if (devedores.length) {
        const usuarios = await this.userRepository.findByIds(devedores.map(p => p.userId));
        const zap = new Map(usuarios.filter(u => u.whatsapp).map(u => [u.user_id, u.whatsapp]));
        out.participants = out.participants.map(p => (zap.has(p.userId) && !p.paidAt ? { ...p, whatsapp: zap.get(p.userId) } : p));
      }
    }
    return out;
  }
}

module.exports = GetEventOperation;
