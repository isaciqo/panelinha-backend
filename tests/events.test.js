const CreateEventOperation = require('../src/app/operations/event/CreateEventOperation');
const UpdateEventOperation = require('../src/app/operations/event/UpdateEventOperation');
const CancelEventOperation = require('../src/app/operations/event/CancelEventOperation');
const { HOUR, makeEvent, mockRepo } = require('./helpers');

describe('CreateEventOperation', () => {
  const input = {
    sport: 'football',
    totalPlayers: 10,
    duration: 60,
    clubName: 'Arena',
    location: 'Rua A',
    city: 'SP',
    dateTime: new Date(Date.now() + 24 * HOUR).toISOString(),
    pricePerPerson: 0,
  };

  function setup() {
    const eventRepository = mockRepo(['create'], { create: async data => ({ ...data, createdAt: new Date() }) });
    const userRepository = mockRepo(['findById', 'update'], {
      findById: async () => ({ user_id: 'creator', name: 'Criador' }),
    });
    const participationRepository = mockRepo(['upsertJoin']);
    const op = new CreateEventOperation({ eventRepository, userRepository, participationRepository });
    return { op, participationRepository };
  }

  it('cria o registro de participação do criador (para ele poder avaliar e ser avaliado)', async () => {
    const { op, participationRepository } = setup();
    const event = await op.execute(input, 'creator');
    expect(event.participants[0].userId).toBe('creator');
    expect(participationRepository.upsertJoin).toHaveBeenCalledWith('creator', event.id, expect.any(Date));
  });

  it('recusa jogadores fechados por fora que, somados ao criador, passam do total', async () => {
    const { op } = setup();
    await expect(op.execute({ ...input, totalPlayers: 5, preFilledPlayers: 5 }, 'creator'))
      .rejects.toMatchObject({ code: 'INVALID_CAPACITY' });
  });
});

describe('UpdateEventOperation', () => {
  function setup(event) {
    const eventRepository = mockRepo(['findById', 'update'], {
      findById: async () => event,
      update: async (id, data) => ({ ...event, ...data }),
    });
    return new UpdateEventOperation({ eventRepository });
  }

  const crowded = () => makeEvent({
    participants: [{ userId: 'creator' }, { userId: 'a' }, { userId: 'b' }, { userId: 'c' }],
    preFilledPlayers: 2,
  });

  it('não deixa o total ficar abaixo de inscritos + fechados por fora', async () => {
    await expect(setup(crowded()).execute('evt-1', { totalPlayers: 5 }, 'creator'))
      .rejects.toMatchObject({ code: 'INVALID_CAPACITY' });
  });

  it('aceita o total exatamente igual à ocupação', async () => {
    const updated = await setup(crowded()).execute('evt-1', { totalPlayers: 6 }, 'creator');
    expect(updated.totalPlayers).toBe(6);
  });

  it('não muta o objeto recebido', async () => {
    const data = { dateTime: new Date(Date.now() + 48 * HOUR).toISOString() };
    const copy = { ...data };
    await setup(makeEvent()).execute('evt-1', data, 'creator');
    expect(data).toEqual(copy);
  });
});

describe('CancelEventOperation', () => {
  function setupCancel(event) {
    const eventRepository = mockRepo(['findById', 'update'], {
      findById: async () => event,
      update: async (id, data) => ({ ...event, ...data }),
    });
    const penaltyService = mockRepo(['apply']);
    const notificationService = mockRepo(['notifyUsers']);
    return { op: new CancelEventOperation({ eventRepository, penaltyService, notificationService }), penaltyService, notificationService };
  }

  it('não cancela jogo que já aconteceu', async () => {
    const { op } = setupCancel(makeEvent({ dateTime: new Date(Date.now() - 3 * HOUR) }));
    await expect(op.execute('evt-1', 'creator', { reason: 'Chuva forte' })).rejects.toMatchObject({ code: 'EVENT_ALREADY_HAPPENED' });
  });

  it('exige motivo', async () => {
    const { op } = setupCancel(makeEvent());
    await expect(op.execute('evt-1', 'creator', { reason: ' ' })).rejects.toMatchObject({ code: 'CANCEL_REASON_REQUIRED' });
  });

  it('cancela jogo confirmado no futuro, guarda o motivo e avisa o elenco (sem pontos com antecedência)', async () => {
    const event = makeEvent({ status: 'confirmed', participants: [{ userId: 'creator' }, { userId: 'a' }] });
    const { op, penaltyService, notificationService } = setupCancel(event);
    const result = await op.execute('evt-1', 'creator', { reason: 'Quadra fechou' });
    expect(result.status).toBe('cancelled');
    expect(result.cancelReason).toBe('Quadra fechou');
    expect(result.organizerPoints).toBe(0);
    expect(penaltyService.apply).not.toHaveBeenCalled();
    expect(notificationService.notifyUsers).toHaveBeenCalledWith(['a'], expect.anything());
  });

  it('cancelar com menos de 3h vale 2 pontos e com menos de 1h vale 3', async () => {
    const two = setupCancel(makeEvent({ dateTime: new Date(Date.now() + 2 * HOUR) }));
    expect((await two.op.execute('evt-1', 'creator', { reason: 'Imprevisto' })).organizerPoints).toBe(2);
    const three = setupCancel(makeEvent({ dateTime: new Date(Date.now() + HOUR / 2) }));
    expect((await three.op.execute('evt-1', 'creator', { reason: 'Imprevisto' })).organizerPoints).toBe(3);
    expect(three.penaltyService.apply).toHaveBeenCalledWith(expect.objectContaining({ type: 'org_late_cancel', points: 3 }));
  });
});

describe('Esporte "Outro" com nome (customSport)', () => {
  const base = {
    totalPlayers: 10,
    duration: 60,
    clubName: 'Arena',
    location: 'Rua A',
    city: 'SP',
    dateTime: new Date(Date.now() + 24 * HOUR).toISOString(),
    pricePerPerson: 0,
  };

  function createOp() {
    const eventRepository = mockRepo(['create'], { create: async data => ({ ...data, createdAt: new Date() }) });
    const userRepository = mockRepo(['findById', 'update'], {
      findById: async () => ({ user_id: 'creator', name: 'Criador' }),
    });
    return new CreateEventOperation({ eventRepository, userRepository, participationRepository: mockRepo(['upsertJoin']) });
  }

  function updateOp(event) {
    const eventRepository = mockRepo(['findById', 'update'], {
      findById: async () => event,
      update: async (id, data) => ({ ...event, ...data }),
    });
    return new UpdateEventOperation({ eventRepository });
  }

  it('cria com o nome digitado quando o esporte é "Outro"', async () => {
    const event = await createOp().execute({ ...base, sport: 'other', customSport: '  Futevôlei ' }, 'creator');
    expect(event.customSport).toBe('Futevôlei');
  });

  it('recusa "Outro" sem nome', async () => {
    await expect(createOp().execute({ ...base, sport: 'other', customSport: ' ' }, 'creator'))
      .rejects.toMatchObject({ code: 'CUSTOM_SPORT_REQUIRED' });
  });

  it('ignora o nome quando o esporte é da lista', async () => {
    const event = await createOp().execute({ ...base, sport: 'football', customSport: 'Qualquer' }, 'creator');
    expect(event.customSport).toBe('');
  });

  it('ao trocar de "Outro" para um esporte da lista, apaga o nome', async () => {
    const event = await updateOp(makeEvent({ sport: 'other', customSport: 'Futevôlei' })).execute('evt-1', { sport: 'tennis' }, 'creator');
    expect(event.sport).toBe('tennis');
    expect(event.customSport).toBe('');
  });

  it('ao trocar para "Outro" sem nome, recusa', async () => {
    await expect(updateOp(makeEvent({ sport: 'football' })).execute('evt-1', { sport: 'other' }, 'creator'))
      .rejects.toMatchObject({ code: 'CUSTOM_SPORT_REQUIRED' });
  });

  it('editar outro campo de um jogo antigo sem nome continua funcionando', async () => {
    const event = await updateOp(makeEvent({ sport: 'other' })).execute('evt-1', { pricePerPerson: 10 }, 'creator');
    expect(event.pricePerPerson).toBe(10);
  });
});

describe('eventSchemas: customSport', () => {
  const schemas = require('../src/interfaces/http/presentation/event/eventSchemas')();
  const body = {
    totalPlayers: 10, duration: 60, clubName: 'Arena', location: 'Rua A', city: 'SP',
    dateTime: new Date(Date.now() + 24 * HOUR).toISOString(), pricePerPerson: 0,
  };

  it('exige o nome quando sport = other', () => {
    expect(schemas.create.validate({ ...body, sport: 'other' }).error).toBeDefined();
    expect(schemas.create.validate({ ...body, sport: 'other', customSport: 'Futevôlei' }).error).toBeUndefined();
  });

  it('descarta o nome nos outros esportes', () => {
    const { value, error } = schemas.create.validate({ ...body, sport: 'football', customSport: 'x' });
    expect(error).toBeUndefined();
    expect(value.customSport).toBeUndefined();
  });
});
