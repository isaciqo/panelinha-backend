const JoinEventOperation = require('../src/app/operations/participation/JoinEventOperation');
const LeaveEventOperation = require('../src/app/operations/participation/LeaveEventOperation');
const KickParticipantOperation = require('../src/app/operations/participation/KickParticipantOperation');
const { HOUR, makeEvent, mockRepo } = require('./helpers');

const okRoster = () => mockRepo(['assertEligible', 'coverLateLeave', 'fillFromWaitlist']);

function setupJoin(event, { atomicResult, rosterService = okRoster() } = {}) {
  const eventRepository = mockRepo(['findById', 'addParticipantIfAvailable'], {
    findById: async () => event,
    addParticipantIfAvailable: async (id, p) =>
      atomicResult !== undefined ? atomicResult : { ...event, participants: [...event.participants, p] },
  });
  const participationRepository = mockRepo(['upsertJoin']);
  const userRepository = mockRepo(['findById', 'update'], {
    findById: async () => ({ user_id: 'u1', name: 'Ana', guidelinesAcceptedAt: new Date() }),
  });
  const op = new JoinEventOperation({ eventRepository, participationRepository, userRepository, rosterService });
  return { op, eventRepository, participationRepository, userRepository, rosterService };
}

describe('JoinEventOperation', () => {
  it('entra no evento, registra a participação e tenta cobrir uma saída tardia', async () => {
    const { op, participationRepository, userRepository, rosterService } = setupJoin(makeEvent());
    const result = await op.execute('evt-1', 'u1');

    expect(result.event.participants.map(p => p.userId)).toContain('u1');
    expect(participationRepository.upsertJoin).toHaveBeenCalledWith('u1', 'evt-1', expect.any(Date));
    expect(userRepository.update).toHaveBeenCalledWith('u1', { $inc: { gamesParticipated: 1 } });
    expect(rosterService.coverLateLeave).toHaveBeenCalledWith('evt-1');
  });

  it('recusa evento que já começou', async () => {
    const { op } = setupJoin(makeEvent({ dateTime: new Date(Date.now() - HOUR) }));
    await expect(op.execute('evt-1', 'u1')).rejects.toMatchObject({ code: 'EVENT_ALREADY_STARTED' });
  });

  it('recusa evento lotado contando os jogadores fechados por fora', async () => {
    const { op } = setupJoin(makeEvent({ totalPlayers: 3, preFilledPlayers: 2 }));
    await expect(op.execute('evt-1', 'u1')).rejects.toMatchObject({ code: 'EVENT_FULL' });
  });

  it('retorna EVENT_FULL quando a última vaga é pega entre a leitura e a escrita', async () => {
    const event = makeEvent({ totalPlayers: 2 });
    const { op, eventRepository, participationRepository } = setupJoin(event, { atomicResult: null });
    eventRepository.findById
      .mockResolvedValueOnce(event)
      .mockResolvedValueOnce({ ...event, participants: [...event.participants, { userId: 'other' }] });

    await expect(op.execute('evt-1', 'u1')).rejects.toMatchObject({ code: 'EVENT_FULL' });
    expect(participationRepository.upsertJoin).not.toHaveBeenCalled();
  });

  it('recusa quem foi removido pelo criador', async () => {
    const { op } = setupJoin(makeEvent({ kickedUsers: ['u1'] }));
    await expect(op.execute('evt-1', 'u1')).rejects.toMatchObject({ code: 'USER_KICKED' });
  });

  it('não entra quando a checagem de elegibilidade recusa (ex.: conflito de horário)', async () => {
    const rosterService = okRoster();
    rosterService.assertEligible.mockRejectedValue(Object.assign(new Error('conflito'), { code: 'TIME_CONFLICT' }));
    const { op, eventRepository } = setupJoin(makeEvent(), { rosterService });
    await expect(op.execute('evt-1', 'u1')).rejects.toMatchObject({ code: 'TIME_CONFLICT' });
    expect(eventRepository.addParticipantIfAvailable).not.toHaveBeenCalled();
  });
});

function setupLeave(event, { wildcardFree = false, covered = false } = {}) {
  const after = { ...event, participants: event.participants.filter(p => p.userId !== 'u1') };
  const eventRepository = mockRepo(['findById', 'update'], {
    findById: async () => event,
    update: async () => after,
  });
  const participationRepository = mockRepo(['markLeft', 'findByPenaltyId'], {
    findByPenaltyId: async () => ({ penalty: !covered }),
  });
  const userRepository = mockRepo(['update', 'useWildcard'], {
    useWildcard: async () => (wildcardFree ? { user_id: 'u1' } : null),
  });
  const penaltyService = mockRepo(['apply'], { apply: async data => ({ penalty_id: 'pen-1', ...data }) });
  const rosterService = mockRepo(['fillFromWaitlist'], { fillFromWaitlist: async () => after });
  const op = new LeaveEventOperation({ eventRepository, participationRepository, userRepository, penaltyService, rosterService });
  return { op, participationRepository, userRepository, penaltyService, rosterService };
}

const withU1 = (overrides, u1 = {}) => makeEvent({
  participants: [{ userId: 'creator', userName: 'C' }, { userId: 'u1', userName: 'Ana', ...u1 }],
  ...overrides,
});

describe('LeaveEventOperation', () => {
  it('sai sem penalidade com mais de 3h de antecedência e decrementa o contador', async () => {
    const { op, userRepository, penaltyService } = setupLeave(withU1());
    const result = await op.execute('evt-1', 'u1');
    expect(result.penalty).toBe(false);
    expect(penaltyService.apply).not.toHaveBeenCalled();
    expect(userRepository.update).toHaveBeenCalledWith('u1', { $inc: { gamesParticipated: -1 } });
  });

  it('entre 3h e 1h antes vale 1 ponto', async () => {
    const { op, penaltyService } = setupLeave(withU1({ dateTime: new Date(Date.now() + 2 * HOUR) }));
    const result = await op.execute('evt-1', 'u1');
    expect(result).toMatchObject({ penalty: true, points: 1 });
    expect(penaltyService.apply).toHaveBeenCalledWith(expect.objectContaining({ type: 'late_leave', points: 1 }));
  });

  it('com menos de 1h vale 2 pontos', async () => {
    const { op, penaltyService } = setupLeave(withU1({ dateTime: new Date(Date.now() + 30 * 60 * 1000) }));
    const result = await op.execute('evt-1', 'u1');
    expect(result.points).toBe(2);
    expect(penaltyService.apply).toHaveBeenCalledWith(expect.objectContaining({ points: 2 }));
  });

  it('a primeira saída tardia do mês usa o coringa e não pune', async () => {
    const { op, penaltyService } = setupLeave(withU1({ dateTime: new Date(Date.now() + HOUR / 2) }), { wildcardFree: true });
    const result = await op.execute('evt-1', 'u1');
    expect(result).toMatchObject({ penalty: false, wildcard: true });
    expect(penaltyService.apply).not.toHaveBeenCalled();
  });

  it('não gasta o coringa quando há fila (a vaga vai ser ocupada na hora)', async () => {
    const event = withU1({ dateTime: new Date(Date.now() + HOUR / 2), waitlist: [{ userId: 'w1', userName: 'W' }] });
    const { op, userRepository } = setupLeave(event, { covered: true });
    const result = await op.execute('evt-1', 'u1');
    expect(userRepository.useWildcard).not.toHaveBeenCalled();
    expect(result.penalty).toBe(false); // a fila cobriu a vaga
  });

  it('quem subiu da fila já dentro das 3h sai sem furo', async () => {
    const start = Date.now() + HOUR;
    const event = withU1({ dateTime: new Date(start) }, { promotedAt: new Date(start - 2 * HOUR) });
    const { op, penaltyService } = setupLeave(event);
    const result = await op.execute('evt-1', 'u1');
    expect(result.penalty).toBe(false);
    expect(penaltyService.apply).not.toHaveBeenCalled();
  });

  it('não penaliza quem sai de jogo cancelado, mesmo em cima da hora', async () => {
    const { op } = setupLeave(withU1({ status: 'cancelled', dateTime: new Date(Date.now() + HOUR) }));
    const result = await op.execute('evt-1', 'u1');
    expect(result.penalty).toBe(false);
  });

  it('não deixa sair de jogo que já começou', async () => {
    const { op } = setupLeave(withU1({ dateTime: new Date(Date.now() - HOUR) }));
    await expect(op.execute('evt-1', 'u1')).rejects.toMatchObject({ code: 'EVENT_ALREADY_STARTED' });
  });

  it('chama a lista de espera depois de sair', async () => {
    const { op, rosterService } = setupLeave(withU1());
    await op.execute('evt-1', 'u1');
    expect(rosterService.fillFromWaitlist).toHaveBeenCalledWith('evt-1');
  });
});

function setupKick(event) {
  const after = { ...event, participants: [event.participants[0]], kickedUsers: ['u1'] };
  const eventRepository = mockRepo(['findById', 'update'], { findById: async () => event, update: async () => after });
  const participationRepository = mockRepo(['markLeft']);
  const userRepository = mockRepo(['update']);
  const penaltyService = mockRepo(['apply']);
  const rosterService = mockRepo(['fillFromWaitlist'], { fillFromWaitlist: async () => after });
  const reviewService = mockRepo(['check']);
  const notificationService = mockRepo(['notifyUsers']);
  const op = new KickParticipantOperation({
    eventRepository, participationRepository, userRepository, penaltyService, rosterService, reviewService, notificationService,
  });
  return { op, participationRepository, userRepository, penaltyService, notificationService, reviewService };
}

describe('KickParticipantOperation', () => {
  it('remove com motivo, encerra a participação e decrementa o contador do removido', async () => {
    const { op, participationRepository, userRepository, notificationService } = setupKick(withU1());
    const result = await op.execute('evt-1', { userId: 'u1', reason: 'level' }, 'creator');

    expect(result.kickedUsers).toEqual(['u1']);
    expect(participationRepository.markLeft).toHaveBeenCalledWith('u1', 'evt-1', false, { kickReason: 'level', kickNote: null });
    expect(userRepository.update).toHaveBeenCalledWith('u1', { $inc: { gamesParticipated: -1 } });
    expect(notificationService.notifyUsers).toHaveBeenCalledWith(['u1'], expect.anything());
  });

  it('exige motivo', async () => {
    const { op } = setupKick(withU1());
    await expect(op.execute('evt-1', { userId: 'u1' }, 'creator')).rejects.toMatchObject({ code: 'KICK_REASON_REQUIRED' });
  });

  it('remover com menos de 3h, sem ser por comportamento, pesa para quem chamou', async () => {
    const { op, penaltyService } = setupKick(withU1({ dateTime: new Date(Date.now() + HOUR) }));
    const result = await op.execute('evt-1', { userId: 'u1', reason: 'spot_for_other' }, 'creator');
    expect(result.organizerPoints).toBe(2);
    expect(penaltyService.apply).toHaveBeenCalledWith(expect.objectContaining({ userId: 'creator', type: 'org_late_kick', points: 2 }));
  });

  it('remover por comportamento em cima da hora não pune quem chamou', async () => {
    const { op, penaltyService } = setupKick(withU1({ dateTime: new Date(Date.now() + HOUR) }));
    await op.execute('evt-1', { userId: 'u1', reason: 'behavior' }, 'creator');
    expect(penaltyService.apply).not.toHaveBeenCalled();
  });

  it('checa padrão de abuso de quem removeu', async () => {
    const { op, reviewService } = setupKick(withU1());
    await op.execute('evt-1', { userId: 'u1', reason: 'other' }, 'creator');
    expect(reviewService.check).toHaveBeenCalledWith('creator');
  });
});
