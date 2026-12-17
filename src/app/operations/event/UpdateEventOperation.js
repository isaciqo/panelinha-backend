const AppError = require('../../../interfaces/http/errors/AppError');
const { formatEvent, isEventPast } = require('../../utils/formatters');
const { validarPrazoDePagamento } = require('../../utils/paymentDeadline');

class UpdateEventOperation {
  constructor({ eventRepository, rosterService }) {
    this.eventRepository = eventRepository;
    this.rosterService = rosterService;
  }

  async execute(event_id, data, requesterId) {
    const event = await this.eventRepository.findById(event_id);
    if (!event) {
      throw new AppError('EVENT_NOT_FOUND', 'Jogo não encontrado', 404);
    }

    if (event.creatorId !== requesterId) {
      throw new AppError('NOT_CREATOR', 'Só quem chamou pode editar o jogo', 403);
    }

    if (event.status !== 'open') {
      throw new AppError('INVALID_STATUS', 'Só dá pra editar jogo que ainda está aberto', 400);
    }

    if (isEventPast(event)) {
      throw new AppError('EVENT_ALREADY_HAPPENED', 'Esse jogo já aconteceu', 400);
    }

    if (data.skillLevel !== undefined && data.skillLevel !== '' && !['easy', 'medium', 'hard'].includes(data.skillLevel)) {
      throw new AppError('INVALID_SKILL_LEVEL', 'Escolhe um nível: fácil, médio ou difícil', 400);
    }

    const updates = { ...data };

    // "Outro" precisa de nome; trocar para um esporte da lista apaga o nome
    if (updates.sport !== undefined || updates.customSport !== undefined) {
      const finalSport = updates.sport ?? event.sport;
      if (finalSport === 'other') {
        const name = String(updates.customSport ?? event.customSport ?? '').trim();
        if (name.length < 2) {
          throw new AppError('CUSTOM_SPORT_REQUIRED', 'Escreve qual é o esporte', 400);
        }
        updates.customSport = name;
      } else {
        updates.customSport = '';
      }
    }

    if (updates.dateTime) {
      const eventDate = new Date(updates.dateTime);
      if (eventDate <= new Date()) {
        throw new AppError('PAST_DATE', 'Escolhe uma data e hora que ainda não passaram', 400);
      }
      updates.dateTime = eventDate;
    }

    // Prazo de pagamento: só aviso. Só valida quando o organizador mexe nele (ou no preço).
    if (updates.paymentDeadline !== undefined || updates.pricePerPerson !== undefined) {
      const preco = updates.pricePerPerson ?? event.pricePerPerson;
      const prazoAtual = updates.paymentDeadline !== undefined ? updates.paymentDeadline : null;
      updates.paymentDeadline = updates.paymentDeadline !== undefined
        ? validarPrazoDePagamento({ paymentDeadline: prazoAtual, pricePerPerson: preco })
        : (preco > 0 ? event.paymentDeadline : null);
      if (!updates.paymentDeadline) updates.paymentNote = '';
    }

    const totalPlayers = updates.totalPlayers ?? event.totalPlayers;
    const preFilled = updates.preFilledPlayers ?? event.preFilledPlayers ?? 0;
    const joined = event.participants.length;
    if (joined + preFilled > totalPlayers) {
      throw new AppError(
        'INVALID_CAPACITY',
        `Já tem ${joined} inscrito(s) + ${preFilled} fechado(s) por fora: o total não pode ser menor que ${joined + preFilled}`,
        400,
      );
    }

    // Preço travado: depois que alguém entrou, só pode baixar
    const othersJoined = event.participants.some(p => p.userId !== event.creatorId);
    if (updates.pricePerPerson !== undefined && othersJoined && updates.pricePerPerson > event.pricePerPerson) {
      throw new AppError('PRICE_LOCKED', 'Já tem gente inscrita: o valor por pessoa só pode baixar', 400);
    }

    const minPlayers = updates.minPlayers !== undefined ? updates.minPlayers : event.minPlayers;
    if (minPlayers != null && (minPlayers < 2 || minPlayers > totalPlayers)) {
      throw new AppError('INVALID_MIN_PLAYERS', 'O mínimo precisa ficar entre 2 e o total de vagas', 400);
    }

    let updated = await this.eventRepository.update(event_id, updates);

    // Abriu vaga (mais vagas ou menos fechados por fora): a fila sobe
    if (this.rosterService && (updated.waitlist || []).length > 0) {
      updated = await this.rosterService.fillFromWaitlist(event_id);
    }
    return formatEvent(updated, { viewerId: requesterId });
  }
}

module.exports = UpdateEventOperation;
