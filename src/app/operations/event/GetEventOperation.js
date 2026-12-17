const AppError = require('../../../interfaces/http/errors/AppError');
const { formatEvent } = require('../../utils/formatters');

class GetEventOperation {
  constructor({ eventRepository, userRepository }) {
    this.eventRepository = eventRepository;
    this.userRepository = userRepository;
  }

  async execute(event_id, viewerId) {
    // só leitura: objeto simples é mais leve que o documento do Mongoose
    const event = await this.eventRepository.findById(event_id, { lean: true });
    if (!event) {
      throw new AppError('EVENT_NOT_FOUND', 'Jogo não encontrado', 404);
    }
    const out = formatEvent(event, { viewerId });
    // WhatsApp do organizador: só pra quem está no elenco (a fila ainda não paga), nunca pra visitante
    // nem pro próprio organizador. O app não guarda nem mostra chave Pix (decisão de produto).
    // O WhatsApp de quem joga nunca vai pro organizador: pra cobrar ele usa o botão "Cobrar".
    const noJogo = !!viewerId && viewerId !== event.creatorId
      && (event.participants || []).some(p => p.userId === viewerId);
    if (noJogo && event.status !== 'cancelled') {
      const org = await this.userRepository.findById(event.creatorId);
      if (org && org.whatsapp && !org.deletedAt) {
        out.organizerContact = { name: org.name, whatsapp: org.whatsapp };
      }
    }
    return out;
  }
}

module.exports = GetEventOperation;
