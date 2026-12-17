const crypto = require('crypto');
const { randomUUID: uuidv4 } = require('crypto');
const AppError = require('../../../interfaces/http/errors/AppError');
const { SEVERE_CATEGORIES } = require('../../../database/models/report/reportModel');
const { formatWhen } = require('../../utils/time');

const CATEGORY_LABELS = {
  violence: 'Violência ou ameaça',
  offense_discrimination: 'Ofensa ou discriminação',
  harassment: 'Assédio',
  unfair_play: 'Jogo desleal ou violento',
  unpaid: 'Não pagou',
  other: 'Outro',
};

function generateProtocol() {
  const date = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  return `DEN-${date}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

class CreateReportOperation {
  constructor({ reportRepository, userRepository, eventRepository, reviewService, notificationService }) {
    this.reportRepository = reportRepository;
    this.userRepository = userRepository;
    this.eventRepository = eventRepository;
    this.reviewService = reviewService;
    this.notificationService = notificationService;
  }

  async execute({ reportedUserId, eventId = null, category, description }, reporterId) {
    if (reportedUserId === reporterId) throw new AppError('SELF_REPORT', 'Você não pode denunciar a si mesmo', 400);

    const [reporter, reported] = await Promise.all([
      this.userRepository.findById(reporterId),
      this.userRepository.findById(reportedUserId),
    ]);
    if (!reported) throw new AppError('USER_NOT_FOUND', 'Usuário não encontrado', 404);

    let event = null;
    if (eventId) {
      event = await this.eventRepository.findById(eventId);
      if (!event) throw new AppError('EVENT_NOT_FOUND', 'Jogo não encontrado', 404);
    }

    if (await this.reportRepository.findDuplicate(reporterId, reportedUserId, eventId)) {
      throw new AppError('DUPLICATE_REPORT', 'Você já denunciou essa pessoa por este jogo. A equipe já está olhando.', 400);
    }

    const severe = SEVERE_CATEGORIES.includes(category);
    const protocol = generateProtocol();
    await this.reportRepository.create({
      report_id: uuidv4(),
      reporterId,
      reportedUserId,
      eventId,
      category,
      description,
      severe,
    });

    await this.notificationService.notifySupport(
      `${severe ? 'URGENTE: ' : ''}Denúncia ${protocol}: ${CATEGORY_LABELS[category]}`,
      [
        `Denunciado: ${reported.name} (${reportedUserId}).`,
        `Quem denunciou: ${reporter?.name || reporterId} (${reporterId}).`,
        event ? `Jogo: ${event.clubName}, ${formatWhen(event.dateTime)} (${eventId}).` : 'Sem jogo associado.',
        `Relato: ${description}`,
        severe ? 'Categoria grave: avalie suspender a conta enquanto analisa.' : 'Categoria comum.',
      ],
    );
    await this.reviewService.check(reportedUserId);

    return {
      protocol,
      message: severe
        ? 'Denúncia enviada com prioridade. Se alguém corre perigo agora, ligue 190.'
        : 'Denúncia enviada. A equipe vai analisar.',
    };
  }
}

module.exports = CreateReportOperation;
module.exports.CATEGORY_LABELS = CATEGORY_LABELS;
