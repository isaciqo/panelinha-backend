const AppError = require('../../../interfaces/http/errors/AppError');
const { formatEvent } = require('../../utils/formatters');

class GetEventOperation {
  constructor({ eventRepository }) {
    this.eventRepository = eventRepository;
  }

  async execute(event_id, viewerId) {
    // só leitura: objeto simples é mais leve que o documento do Mongoose
    const event = await this.eventRepository.findById(event_id, { lean: true });
    if (!event) {
      throw new AppError('EVENT_NOT_FOUND', 'Jogo não encontrado', 404);
    }
    return formatEvent(event, { viewerId });
  }
}

module.exports = GetEventOperation;
