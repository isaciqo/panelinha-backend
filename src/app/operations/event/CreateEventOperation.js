const { randomUUID: uuidv4 } = require('crypto');
const { validarPrazoDePagamento } = require('../../utils/paymentDeadline');
const AppError = require('../../../interfaces/http/errors/AppError');
const { formatEvent } = require('../../utils/formatters');

class CreateEventOperation {
  constructor({ eventRepository, userRepository, participationRepository, rosterService }) {
    this.eventRepository = eventRepository;
    this.userRepository = userRepository;
    this.participationRepository = participationRepository;
    this.rosterService = rosterService;
  }

  async execute({ sport, customSport = '', minPlayers = null, minDeadlineHours = 3, totalPlayers, duration, clubName, location, city, dateTime, pricePerPerson, preFilledPlayers = 0, skillLevel = '', paymentDeadline = null, paymentNote = '' }, creatorId) {
    if (skillLevel !== '' && !['easy', 'medium', 'hard'].includes(skillLevel)) {
      throw new AppError('INVALID_SKILL_LEVEL', 'Escolhe um nível: fácil, médio ou difícil', 400);
    }

    const sportName = sport === 'other' ? String(customSport || '').trim() : '';
    if (sport === 'other' && sportName.length < 2) {
      throw new AppError('CUSTOM_SPORT_REQUIRED', 'Escreve qual é o esporte', 400);
    }

    const eventDate = new Date(dateTime);
    if (eventDate <= new Date()) {
      throw new AppError('PAST_DATE', 'Escolhe uma data e hora que ainda não passaram', 400);
    }

    // O criador ocupa uma vaga
    if (preFilledPlayers + 1 > totalPlayers) {
      throw new AppError('INVALID_CAPACITY', 'Jogadores já fechados + você não podem passar do total de vagas', 400);
    }

    if (minPlayers != null && (minPlayers < 2 || minPlayers > totalPlayers)) {
      throw new AppError('INVALID_MIN_PLAYERS', 'O mínimo precisa ficar entre 2 e o total de vagas', 400);
    }

    const creator = await this.userRepository.findById(creatorId);
    if (!creator) {
      throw new AppError('USER_NOT_FOUND', 'Usuário não encontrado', 404);
    }

    const deadline = validarPrazoDePagamento({ paymentDeadline, pricePerPerson });

    // quem cria também entra: valem suspensão, regras e conflito de horário
    if (this.rosterService) {
      await this.rosterService.assertEligible(
        { event_id: '__novo__', creatorId, dateTime: eventDate, duration },
        creator,
      );
    }

    const event_id = uuidv4();
    const now = new Date();

    const event = await this.eventRepository.create({
      event_id,
      sport,
      customSport: sportName,
      minPlayers: minPlayers ?? null,
      minDeadlineHours: minPlayers ? minDeadlineHours : 3,
      totalPlayers,
      duration,
      clubName,
      location,
      city,
      dateTime: eventDate,
      pricePerPerson,
      paymentDeadline: deadline,
      paymentNote: deadline ? String(paymentNote || '').trim() : '',
      preFilledPlayers,
      skillLevel,
      creatorId,
      creatorName: creator.name,
      status: 'open',
      participants: [
        {
          userId: creator.user_id,
          userName: creator.name,
          avatarUrl: creator.avatarUrl || null,
          joinedAt: now,
        },
      ],
    });

    // O criador também é participante: precisa do registro para avaliar e ser avaliado
    await this.participationRepository.upsertJoin(creatorId, event_id, now);

    await this.userRepository.update(creatorId, {
      $inc: { gamesCreated: 1, gamesParticipated: 1 },
    });

    return formatEvent(event, { viewerId: creatorId });
  }
}

module.exports = CreateEventOperation;
