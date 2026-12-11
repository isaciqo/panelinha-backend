const { cardFor, suspensionFor } = require('../src/app/utils/cards');
const { formatEvent, formatUser } = require('../src/app/utils/formatters');
const PenaltyService = require('../src/app/services/PenaltyService');
const RosterService = require('../src/app/services/RosterService');
const RatingService = require('../src/app/services/RatingService');
const MarkAbsenceOperation = require('../src/app/operations/participation/MarkAbsenceOperation');
const DisputeAbsenceOperation = require('../src/app/operations/participation/DisputeAbsenceOperation');
const VouchPresenceOperation = require('../src/app/operations/participation/VouchPresenceOperation');
const SetPaymentOperation = require('../src/app/operations/participation/SetPaymentOperation');
const JoinWaitlistOperation = require('../src/app/operations/participation/JoinWaitlistOperation');
const UpdateEventOperation = require('../src/app/operations/event/UpdateEventOperation');
const TransferEventOperation = require('../src/app/operations/event/TransferEventOperation');
const CreateFeedbackOperation = require('../src/app/operations/feedback/CreateFeedbackOperation');
const CreateReportOperation = require('../src/app/operations/report/CreateReportOperation');
const RunScheduledJobsOperation = require('../src/app/operations/jobs/RunScheduledJobsOperation');
const { HOUR, makeEvent, mockRepo } = require('./helpers');

const DAY = 24 * HOUR;
const roster = (...ids) => ids.map(id => ({ userId: id, userName: id.toUpperCase() }));
/** Jogo de 60 min que terminou há `agoMs` */
const ended = (agoMs, overrides = {}) => makeEvent({ dateTime: new Date(Date.now() - agoMs - HOUR), ...overrides });

// ------------------------------------------------------------------ cartões
describe('escada de cartões', () => {
  it('converte pontos em cartão', () => {
    expect([0, 2, 3, 5, 6, 8, 9, 20].map(cardFor))
      .toEqual(['none', 'none', 'yellow', 'yellow', 'second_yellow', 'second_yellow', 'red', 'red']);
  });

  it('suspende 3 dias ao entrar no segundo amarelo, 15 no vermelho e 30 se já estava no vermelho', () => {
    expect(suspensionFor(2, 1)).toBeNull();
    expect(suspensionFor(5, 1).ms).toBe(3 * DAY);
    expect(suspensionFor(7, 1)).toBeNull();
    expect(suspensionFor(8, 3)).toMatchObject({ ms: 15 * DAY, red: true, repeat: false });
    expect(suspensionFor(10, 1)).toMatchObject({ ms: 30 * DAY, repeat: true });
    expect(suspensionFor(10, -1)).toBeNull();
  });
});

describe('PenaltyService', () => {
  function setup(userAfter) {
    const penaltyRepository = mockRepo(['create', 'voidIfActive'], { create: async d => d });
    const userRepository = mockRepo(['update', 'findById'], { update: async () => userAfter });
    const notificationService = mockRepo(['notifyUsers', 'notifySupport']);
    return { svc: new PenaltyService({ penaltyRepository, userRepository, notificationService }), penaltyRepository, userRepository, notificationService };
  }

  it('soma os pontos, conta furo e suspende ao cruzar para o segundo amarelo', async () => {
    const { svc, userRepository, notificationService } = setup({ user_id: 'u1', penaltyPoints: 6 });
    await svc.apply({ userId: 'u1', type: 'no_show', points: 3, reason: 'faltou' });
    expect(userRepository.update).toHaveBeenNthCalledWith(1, 'u1', { $inc: { penaltyPoints: 3, lastMinuteCancellations: 1 } });
    expect(userRepository.update).toHaveBeenNthCalledWith(2, 'u1', { $set: { suspendedUntil: expect.any(Date) } });
    expect(notificationService.notifyUsers).toHaveBeenCalled();
  });

  it('pontos de organizador não contam como furo', async () => {
    const { svc, userRepository } = setup({ user_id: 'u1', penaltyPoints: 2 });
    await svc.apply({ userId: 'u1', type: 'org_late_cancel', points: 2, reason: 'x' });
    expect(userRepository.update).toHaveBeenCalledWith('u1', { $inc: { penaltyPoints: 2 } });
  });

  it('anular devolve os pontos e encerra a suspensão se o cartão cair', async () => {
    const { svc, penaltyRepository, userRepository } = setup({ user_id: 'u1', penaltyPoints: 3, lastMinuteCancellations: 0 });
    penaltyRepository.voidIfActive.mockResolvedValue({ userId: 'u1', type: 'no_show', points: 3 });
    await svc.void('p1', 'contestada');
    expect(userRepository.update).toHaveBeenNthCalledWith(1, 'u1', { $inc: { penaltyPoints: -3, lastMinuteCancellations: -1 } });
    expect(userRepository.update).toHaveBeenNthCalledWith(2, 'u1', { $set: { suspendedUntil: null } });
  });

  it('anular algo já anulado não faz nada', async () => {
    const { svc, userRepository } = setup(null);
    expect(await svc.void('p1', 'x')).toBeNull();
    expect(userRepository.update).not.toHaveBeenCalled();
  });
});

// ------------------------------------------------------------------ elenco e fila
function rosterSetup({ event, user, conflict = null, debts = [], blocked = false, lateLeaves = [] } = {}) {
  const eventRepository = mockRepo(
    ['findById', 'findTimeConflict', 'findUnpaid', 'removeFromWaitlist', 'addParticipantIfAvailable'],
    {
      findById: async () => event,
      findTimeConflict: async () => conflict,
      findUnpaid: async () => debts,
      addParticipantIfAvailable: async (id, p) => ({ ...event, participants: [...event.participants, p], waitlist: (event.waitlist || []).slice(1) }),
    },
  );
  const participationRepository = mockRepo(['upsertJoin', 'clearPenaltyByPenaltyId']);
  const userRepository = mockRepo(['findById', 'update'], { findById: async () => user });
  const userBlockRepository = mockRepo(['exists'], { exists: async () => blocked });
  const penaltyRepository = mockRepo(['findActiveLateLeaves'], { findActiveLateLeaves: async () => lateLeaves });
  const penaltyService = mockRepo(['void'], { void: async () => ({}) });
  const notificationService = mockRepo(['notifyUsers']);
  const svc = new RosterService({
    eventRepository, participationRepository, userRepository, userBlockRepository, penaltyRepository, penaltyService, notificationService,
  });
  return { svc, eventRepository, participationRepository, penaltyService, notificationService };
}

const goodUser = { user_id: 'u1', name: 'Ana', guidelinesAcceptedAt: new Date() };

describe('RosterService.assertEligible', () => {
  const event = makeEvent();
  it('recusa suspenso', async () => {
    const { svc } = rosterSetup({ event });
    await expect(svc.assertEligible(event, { ...goodUser, suspendedUntil: new Date(Date.now() + DAY) }))
      .rejects.toMatchObject({ code: 'SUSPENDED' });
  });
  it('recusa quem não aceitou as regras', async () => {
    const { svc } = rosterSetup({ event });
    await expect(svc.assertEligible(event, { ...goodUser, guidelinesAcceptedAt: null }))
      .rejects.toMatchObject({ code: 'GUIDELINES_NOT_ACCEPTED' });
  });
  it('recusa conflito de horário', async () => {
    const { svc } = rosterSetup({ event, conflict: { clubName: 'Outra quadra', dateTime: new Date() } });
    await expect(svc.assertEligible(event, goodUser)).rejects.toMatchObject({ code: 'TIME_CONFLICT' });
  });
  it('recusa quem deve para o mesmo organizador', async () => {
    const { svc } = rosterSetup({ event, debts: [{ clubName: 'Arena', dateTime: new Date() }] });
    await expect(svc.assertEligible(event, goodUser)).rejects.toMatchObject({ code: 'DEBT_PENDING' });
  });
  it('aceita quem está em dia', async () => {
    const { svc } = rosterSetup({ event });
    await expect(svc.assertEligible(event, goodUser)).resolves.toBeUndefined();
  });
});

describe('RosterService.fillFromWaitlist', () => {
  it('sobe o primeiro da fila quando abre vaga e perdoa a saída tardia mais antiga', async () => {
    const event = makeEvent({
      totalPlayers: 3,
      participants: roster('creator', 'a'),
      waitlist: [{ userId: 'u1', userName: 'Ana' }],
    });
    const { svc, eventRepository, penaltyService, participationRepository } = rosterSetup({
      event, user: goodUser, lateLeaves: [{ penalty_id: 'late-1', userId: 'b' }],
    });
    eventRepository.findById.mockResolvedValueOnce(event).mockResolvedValue({ ...event, participants: roster('creator', 'a', 'u1'), waitlist: [] });
    await svc.fillFromWaitlist('evt-1');
    expect(eventRepository.addParticipantIfAvailable).toHaveBeenCalledWith(
      'evt-1', expect.objectContaining({ userId: 'u1', promotedAt: expect.any(Date) }), { statuses: ['open', 'confirmed'] },
    );
    expect(participationRepository.upsertJoin).toHaveBeenCalledWith('u1', 'evt-1', expect.any(Date));
    expect(penaltyService.void).toHaveBeenCalledWith('late-1', expect.stringContaining('Vaga ocupada'));
  });

  it('tira da fila quem não pode entrar e avisa o motivo', async () => {
    const event = makeEvent({ totalPlayers: 3, participants: roster('creator'), waitlist: [{ userId: 'u1', userName: 'Ana' }] });
    const { svc, eventRepository, notificationService } = rosterSetup({ event, user: { ...goodUser, guidelinesAcceptedAt: null } });
    eventRepository.removeFromWaitlist.mockResolvedValue({ ...event, waitlist: [] });
    await svc.fillFromWaitlist('evt-1');
    expect(eventRepository.addParticipantIfAvailable).not.toHaveBeenCalled();
    expect(eventRepository.removeFromWaitlist).toHaveBeenCalledWith('evt-1', 'u1');
    expect(notificationService.notifyUsers).toHaveBeenCalled();
  });

  it('não mexe em jogo que já começou', async () => {
    const event = makeEvent({ dateTime: new Date(Date.now() - HOUR), waitlist: [{ userId: 'u1' }] });
    const { svc, eventRepository } = rosterSetup({ event, user: goodUser });
    await svc.fillFromWaitlist('evt-1');
    expect(eventRepository.addParticipantIfAvailable).not.toHaveBeenCalled();
  });
});

describe('JoinWaitlistOperation', () => {
  function setup(event) {
    const eventRepository = mockRepo(['findById', 'addToWaitlistIfAllowed'], {
      findById: async () => event,
      addToWaitlistIfAllowed: async (id, e) => ({ ...event, waitlist: [...(event.waitlist || []), e] }),
    });
    const userRepository = mockRepo(['findById'], { findById: async () => goodUser });
    const rosterService = mockRepo(['assertEligible', 'fillFromWaitlist'], {
      fillFromWaitlist: async () => ({ ...event, waitlist: [{ userId: 'u1', userName: 'Ana' }] }),
    });
    return new JoinWaitlistOperation({ eventRepository, userRepository, rosterService });
  }

  it('entra na fila de jogo lotado e diz a posição', async () => {
    const res = await setup(makeEvent({ totalPlayers: 2, participants: roster('creator', 'a') })).execute('evt-1', 'u1');
    expect(res.message).toMatch(/1º da fila/);
  });

  it('recusa a fila quando ainda tem vaga', async () => {
    await expect(setup(makeEvent()).execute('evt-1', 'u1')).rejects.toMatchObject({ code: 'EVENT_NOT_FULL' });
  });

  it('jogo confirmado aceita fila mesmo com vaga (inscrições fechadas)', async () => {
    const res = await setup(makeEvent({ status: 'confirmed' })).execute('evt-1', 'u1');
    expect(res.event.waitlist).toHaveLength(1);
  });
});

// ------------------------------------------------------------------ faltas
function absenceSetup(event) {
  const eventRepository = mockRepo(['findById', 'setParticipantFields'], {
    findById: async () => event,
    setParticipantFields: async (id, userId, fields, extra, ops = {}) => ({
      ...event,
      participants: event.participants.map(p => (p.userId === userId
        ? {
          ...p,
          ...fields,
          absenceConfirmations: ops.push
            ? [...(p.absenceConfirmations || []), ops.push.absenceConfirmations]
            : (fields.absenceConfirmations ?? p.absenceConfirmations),
        }
        : p)),
    }),
  });
  const penaltyService = mockRepo(['apply', 'void'], { apply: async d => ({ penalty_id: 'abs-1', ...d }) });
  const notificationService = mockRepo(['notifyUsers']);
  const userRepository = mockRepo(['update']);
  const reviewService = mockRepo(['check']);
  return { eventRepository, penaltyService, notificationService, userRepository, reviewService };
}

describe('MarkAbsenceOperation', () => {
  it('quem chamou marca falta depois do jogo: 3 pontos e aviso para contestar', async () => {
    const event = ended(HOUR, { participants: roster('creator', 'u1') });
    const deps = absenceSetup(event);
    const res = await new MarkAbsenceOperation(deps).execute('evt-1', { userId: 'u1', absent: true }, 'creator');
    expect(deps.penaltyService.apply).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u1', type: 'no_show', points: 3 }));
    expect(res.participants.find(p => p.userId === 'u1').absentAt).toBeTruthy();
    expect(deps.notificationService.notifyUsers).toHaveBeenCalledWith(['u1'], expect.anything());
  });

  it('não deixa marcar antes do fim nem depois de 24h', async () => {
    const before = absenceSetup(makeEvent({ participants: roster('creator', 'u1') }));
    await expect(new MarkAbsenceOperation(before).execute('evt-1', { userId: 'u1', absent: true }, 'creator'))
      .rejects.toMatchObject({ code: 'EVENT_NOT_FINISHED' });
    const late = absenceSetup(ended(25 * HOUR, { participants: roster('creator', 'u1') }));
    await expect(new MarkAbsenceOperation(late).execute('evt-1', { userId: 'u1', absent: true }, 'creator'))
      .rejects.toMatchObject({ code: 'ABSENCE_WINDOW_CLOSED' });
  });

  it('só quem chamou marca', async () => {
    const deps = absenceSetup(ended(HOUR, { participants: roster('creator', 'u1', 'a') }));
    await expect(new MarkAbsenceOperation(deps).execute('evt-1', { userId: 'u1', absent: true }, 'a'))
      .rejects.toMatchObject({ code: 'NOT_CREATOR' });
  });

  it('desfazer anula a punição', async () => {
    const event = ended(HOUR, { participants: [...roster('creator'), { userId: 'u1', userName: 'U1', absentAt: new Date(), absencePenaltyId: 'abs-1' }] });
    const deps = absenceSetup(event);
    await new MarkAbsenceOperation(deps).execute('evt-1', { userId: 'u1', absent: false }, 'creator');
    expect(deps.penaltyService.void).toHaveBeenCalledWith('abs-1', expect.any(String));
  });
});

describe('contestar e derrubar falta', () => {
  const absentU1 = extra => ({ userId: 'u1', userName: 'U1', absentAt: new Date(), absencePenaltyId: 'abs-1', ...extra });

  it('o ausente contesta e o elenco (menos quem chamou) é avisado', async () => {
    const event = ended(2 * HOUR, { participants: [...roster('creator', 'a', 'b'), absentU1()] });
    const deps = absenceSetup(event);
    await new DisputeAbsenceOperation(deps).execute('evt-1', 'u1');
    expect(deps.notificationService.notifyUsers).toHaveBeenCalledWith(['a', 'b'], expect.anything());
  });

  it('não contesta depois de 48h', async () => {
    const event = ended(3 * DAY, { participants: [...roster('creator'), absentU1({ absentAt: new Date(Date.now() - 49 * HOUR) })] });
    await expect(new DisputeAbsenceOperation(absenceSetup(event)).execute('evt-1', 'u1'))
      .rejects.toMatchObject({ code: 'DISPUTE_WINDOW_CLOSED' });
  });

  it('a segunda confirmação do elenco derruba a falta e devolve os pontos', async () => {
    const event = ended(2 * HOUR, {
      participants: [...roster('creator', 'a', 'b'), absentU1({ absenceDisputedAt: new Date(), absenceConfirmations: ['a'] })],
    });
    const deps = absenceSetup(event);
    const res = await new VouchPresenceOperation(deps).execute('evt-1', 'u1', 'b');
    expect(res.voided).toBe(true);
    expect(deps.penaltyService.void).toHaveBeenCalledWith('abs-1', expect.stringContaining('Falta contestada'));
    expect(deps.reviewService.check).toHaveBeenCalledWith('creator');
  });

  it('uma confirmação só registra', async () => {
    const event = ended(2 * HOUR, { participants: [...roster('creator', 'a'), absentU1({ absenceDisputedAt: new Date() })] });
    const deps = absenceSetup(event);
    const res = await new VouchPresenceOperation(deps).execute('evt-1', 'u1', 'a');
    expect(res.voided).toBe(false);
    expect(deps.penaltyService.void).not.toHaveBeenCalled();
  });

  it('quem chamou e o próprio ausente não podem confirmar', async () => {
    const event = ended(2 * HOUR, { participants: [...roster('creator'), absentU1({ absenceDisputedAt: new Date() })] });
    await expect(new VouchPresenceOperation(absenceSetup(event)).execute('evt-1', 'u1', 'creator')).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(new VouchPresenceOperation(absenceSetup(event)).execute('evt-1', 'u1', 'u1')).rejects.toMatchObject({ code: 'INVALID_TARGET' });
  });
});

// ------------------------------------------------------------------ pagamento, preço e organização
describe('SetPaymentOperation', () => {
  it('marcar como pago anula a punição de pagamento pendente', async () => {
    const event = ended(8 * DAY, { participants: [...roster('creator'), { userId: 'u1', userName: 'U1', unpaidPenaltyId: 'unp-1' }] });
    const deps = absenceSetup(event);
    await new SetPaymentOperation(deps).execute('evt-1', { userId: 'u1', paid: true }, 'creator');
    expect(deps.penaltyService.void).toHaveBeenCalledWith('unp-1', expect.any(String));
  });

  it('jogo de graça não tem pagamento', async () => {
    const deps = absenceSetup(makeEvent({ pricePerPerson: 0, participants: roster('creator', 'u1') }));
    await expect(new SetPaymentOperation(deps).execute('evt-1', { userId: 'u1', paid: true }, 'creator'))
      .rejects.toMatchObject({ code: 'FREE_EVENT' });
  });
});

describe('UpdateEventOperation: preço travado', () => {
  const op = event => new UpdateEventOperation({
    eventRepository: mockRepo(['findById', 'update'], { findById: async () => event, update: async (id, d) => ({ ...event, ...d }) }),
  });

  it('com gente inscrita o preço não sobe', async () => {
    await expect(op(makeEvent({ participants: roster('creator', 'a') })).execute('evt-1', { pricePerPerson: 30 }, 'creator'))
      .rejects.toMatchObject({ code: 'PRICE_LOCKED' });
  });

  it('com gente inscrita o preço pode baixar', async () => {
    const res = await op(makeEvent({ participants: roster('creator', 'a') })).execute('evt-1', { pricePerPerson: 10 }, 'creator');
    expect(res.pricePerPerson).toBe(10);
  });

  it('só com quem chamou, o preço pode subir', async () => {
    const res = await op(makeEvent()).execute('evt-1', { pricePerPerson: 30 }, 'creator');
    expect(res.pricePerPerson).toBe(30);
  });
});

describe('TransferEventOperation', () => {
  it('passa o jogo para alguém do elenco e ajusta os contadores', async () => {
    const event = makeEvent({ participants: roster('creator', 'a') });
    const eventRepository = mockRepo(['findById', 'update'], { findById: async () => event, update: async (id, d) => ({ ...event, ...d }) });
    const userRepository = mockRepo(['findById', 'update'], { findById: async () => ({ user_id: 'a', name: 'A' }) });
    const notificationService = mockRepo(['notifyUsers']);
    const res = await new TransferEventOperation({ eventRepository, userRepository, notificationService }).execute('evt-1', { userId: 'a' }, 'creator');
    expect(res.creatorId).toBe('a');
    expect(userRepository.update).toHaveBeenCalledWith('creator', { $inc: { gamesCreated: -1 } });
    expect(userRepository.update).toHaveBeenCalledWith('a', { $inc: { gamesCreated: 1 } });
  });

  it('não passa para quem não está no elenco', async () => {
    const event = makeEvent();
    const op = new TransferEventOperation({
      eventRepository: mockRepo(['findById'], { findById: async () => event }),
      userRepository: mockRepo(['findById']),
      notificationService: mockRepo(['notifyUsers']),
    });
    await expect(op.execute('evt-1', { userId: 'x' }, 'creator')).rejects.toMatchObject({ code: 'NOT_PARTICIPANT' });
  });
});

// ------------------------------------------------------------------ avaliações
describe('CreateFeedbackOperation: avaliação cega e etiquetas', () => {
  function setup(event, { reciprocal = null } = {}) {
    const feedbackRepository = mockRepo(['findDuplicate', 'create', 'revealPair'], {
      findDuplicate: async (from, to) => (from === 'b' && to === 'a' ? reciprocal : null),
      create: async d => d,
    });
    const eventRepository = mockRepo(['findById'], { findById: async () => event });
    const userRepository = mockRepo(['findById', 'update'], { findById: async () => ({ user_id: 'a', name: 'A' }) });
    const ratingService = mockRepo(['refresh']);
    return { op: new CreateFeedbackOperation({ feedbackRepository, eventRepository, userRepository, ratingService }), feedbackRepository, ratingService };
  }
  const input = { toUserId: 'b', eventId: 'evt-1', rating: 5, tags: ['punctual', 'fair_play'] };

  it('fica escondida até o outro avaliar (revela em 7 dias)', async () => {
    const { op, ratingService } = setup(ended(HOUR, { participants: roster('a', 'b') }));
    const res = await op.execute(input, 'a');
    expect(res.revealed).toBe(false);
    expect(res.tags).toEqual(['punctual', 'fair_play']);
    expect(ratingService.refresh).not.toHaveBeenCalled();
  });

  it('quando os dois se avaliaram, revela as duas e recalcula as notas', async () => {
    const { op, feedbackRepository, ratingService } = setup(ended(HOUR, { participants: roster('a', 'b') }), { reciprocal: { feedback_id: 'x' } });
    const res = await op.execute(input, 'a');
    expect(res.revealed).toBe(true);
    expect(feedbackRepository.revealPair).toHaveBeenCalledWith('evt-1', 'a', 'b');
    expect(ratingService.refresh).toHaveBeenCalledWith('b');
  });

  it('comentário é opcional e etiqueta inválida é recusada', async () => {
    const { op } = setup(ended(HOUR, { participants: roster('a', 'b') }));
    await expect(op.execute({ ...input, tags: ['xingou'] }, 'a')).rejects.toMatchObject({ code: 'INVALID_TAG' });
    const res = await op.execute({ ...input, comment: undefined }, 'a');
    expect(res.comment).toBe('');
  });

  it('quem tem falta valendo não avalia nem é avaliado', async () => {
    const event = ended(HOUR, { participants: [{ userId: 'a', userName: 'A' }, { userId: 'b', userName: 'B', absentAt: new Date() }] });
    const { op } = setup(event);
    await expect(op.execute(input, 'a')).rejects.toMatchObject({ code: 'NOT_PARTICIPANT' });
  });
});

describe('RatingService: piso de nota com chances', () => {
  function setup(summary, user) {
    const feedbackRepository = mockRepo(['getRatingSummary'], { getRatingSummary: async () => summary });
    const userRepository = mockRepo(['update'], { update: async () => user });
    const penaltyService = mockRepo(['apply']);
    const notificationService = mockRepo(['notifyUsers']);
    return { svc: new RatingService({ feedbackRepository, userRepository, penaltyService, notificationService }), userRepository, penaltyService, notificationService };
  }

  it('primeira vez abaixo do piso: só aviso', async () => {
    const { svc, penaltyService, notificationService } = setup({ average: 2.1, count: 12 }, { user_id: 'u1' });
    await svc.refresh('u1');
    expect(penaltyService.apply).not.toHaveBeenCalled();
    expect(notificationService.notifyUsers).toHaveBeenCalled();
  });

  it('continua abaixo depois de mais 5 avaliações: 3 pontos', async () => {
    const { svc, penaltyService } = setup({ average: 2.0, count: 17 }, { user_id: 'u1', lowRatingWarnedAt: new Date(), lowRatingWarnedCount: 12 });
    await svc.refresh('u1');
    expect(penaltyService.apply).toHaveBeenCalledWith(expect.objectContaining({ type: 'low_rating', points: 3 }));
  });

  it('com poucas avaliações não julga', async () => {
    const { svc, penaltyService, notificationService } = setup({ average: 1, count: 4 }, { user_id: 'u1' });
    await svc.refresh('u1');
    expect(penaltyService.apply).not.toHaveBeenCalled();
    expect(notificationService.notifyUsers).not.toHaveBeenCalled();
  });
});

// ------------------------------------------------------------------ denúncia
describe('CreateReportOperation', () => {
  function setup({ duplicate = null } = {}) {
    const reportRepository = mockRepo(['findDuplicate', 'create'], { findDuplicate: async () => duplicate, create: async d => d });
    const userRepository = mockRepo(['findById'], { findById: async id => ({ user_id: id, name: id }) });
    const eventRepository = mockRepo(['findById'], { findById: async () => makeEvent() });
    const reviewService = mockRepo(['check']);
    const notificationService = mockRepo(['notifySupport']);
    return { op: new CreateReportOperation({ reportRepository, userRepository, eventRepository, reviewService, notificationService }), notificationService, reviewService };
  }

  it('denúncia grave chega como urgente e checa padrão do denunciado', async () => {
    const { op, notificationService, reviewService } = setup();
    const res = await op.execute({ reportedUserId: 'b', eventId: 'evt-1', category: 'harassment', description: 'Mensagens insistentes' }, 'a');
    expect(res.protocol).toMatch(/^DEN-/);
    expect(notificationService.notifySupport).toHaveBeenCalledWith(expect.stringMatching(/^URGENTE/), expect.any(Array));
    expect(reviewService.check).toHaveBeenCalledWith('b');
  });

  it('não denuncia a si mesmo nem repete a mesma denúncia', async () => {
    await expect(setup().op.execute({ reportedUserId: 'a', category: 'other', description: 'xxxxxxxxxx' }, 'a'))
      .rejects.toMatchObject({ code: 'SELF_REPORT' });
    await expect(setup({ duplicate: {} }).op.execute({ reportedUserId: 'b', category: 'other', description: 'xxxxxxxxxx' }, 'a'))
      .rejects.toMatchObject({ code: 'DUPLICATE_REPORT' });
  });
});

// ------------------------------------------------------------------ jobs
describe('RunScheduledJobsOperation', () => {
  function setup(eventsToClaim, userAfter = { attendanceStreak: 1 }) {
    const queue = [...eventsToClaim];
    const eventRepository = mockRepo(['claimOne', 'update', 'setParticipantFields'], { claimOne: async () => queue.shift() || null });
    const userRepository = mockRepo(['update'], { update: async () => userAfter });
    const feedbackRepository = mockRepo(['revealDue'], { revealDue: async () => [] });
    const penaltyService = mockRepo(['apply', 'forgive'], { apply: async d => ({ penalty_id: 'p', ...d }) });
    const ratingService = mockRepo(['refresh']);
    const notificationService = mockRepo(['notifyUsers']);
    const op = new RunScheduledJobsOperation({ eventRepository, userRepository, feedbackRepository, penaltyService, ratingService, notificationService });
    return { op, eventRepository, userRepository, penaltyService, notificationService };
  }

  it('fechar presença: conta quem foi, zera a sequência de quem faltou e perdoa a cada 5', async () => {
    const event = ended(DAY + HOUR, {
      participants: [{ userId: 'a', userName: 'A' }, { userId: 'b', userName: 'B', absentAt: new Date() }],
    });
    const { op, userRepository, penaltyService } = setup([event], { attendanceStreak: 5 });
    await op.settleAttendance(new Date());
    expect(userRepository.update).toHaveBeenCalledWith('a', { $inc: { gamesAttended: 1, attendanceStreak: 1 } });
    expect(userRepository.update).toHaveBeenCalledWith('b', { $inc: { noShows: 1 }, $set: { attendanceStreak: 0 } });
    expect(penaltyService.forgive).toHaveBeenCalledWith('a', expect.stringContaining('5 jogos seguidos'));
  });

  it('pagamento: só cobra quem não pagou, não contestou, não faltou e não é quem chamou', async () => {
    const event = ended(8 * DAY, {
      pricePerPerson: 20,
      participants: [
        { userId: 'creator', userName: 'C' },
        { userId: 'pagou', userName: 'P', paidAt: new Date() },
        { userId: 'contestou', userName: 'X', paymentDisputedAt: new Date() },
        { userId: 'faltou', userName: 'F', absentAt: new Date() },
        { userId: 'devendo', userName: 'D' },
      ],
    });
    const { op, penaltyService, eventRepository } = setup([event]);
    await op.chargeUnpaid(new Date());
    expect(penaltyService.apply).toHaveBeenCalledTimes(1);
    expect(penaltyService.apply).toHaveBeenCalledWith(expect.objectContaining({ userId: 'devendo', type: 'unpaid', points: 3 }));
    expect(eventRepository.setParticipantFields).toHaveBeenCalledWith('evt-1', 'devendo', { unpaidPenaltyId: 'p' });
  });

  it('lembrete de 24h vai só para quem ainda não confirmou (e não para quem chamou)', async () => {
    const event = makeEvent({ participants: [{ userId: 'creator' }, { userId: 'a' }, { userId: 'b', confirmedAt: new Date() }] });
    const { op, notificationService } = setup([event]);
    await op.sendReminders(new Date());
    expect(notificationService.notifyUsers).toHaveBeenCalledWith(['a'], expect.objectContaining({ title: 'Ainda tá dentro do jogo?' }));
  });

  it('cancelamento por mínimo avisa elenco e fila e não pune ninguém', async () => {
    const event = makeEvent({ minPlayers: 8, participants: roster('creator', 'a'), waitlist: [] });
    const { op, penaltyService, notificationService, eventRepository } = setup([event]);
    await op.autoCancelByMinimum(new Date());
    expect(eventRepository.update).toHaveBeenCalledWith('evt-1', expect.objectContaining({ cancelReason: expect.stringContaining('mínimo de 8') }));
    expect(notificationService.notifyUsers).toHaveBeenCalledWith(['creator', 'a'], expect.anything());
    expect(penaltyService.apply).not.toHaveBeenCalled();
  });

  it('um passo com erro não derruba os outros', async () => {
    const { op, eventRepository } = setup([]);
    eventRepository.claimOne.mockRejectedValueOnce(new Error('banco fora'));
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const report = await op.execute(new Date());
    expect(report.sendReminders).toBe('erro');
    expect(report.revealFeedback).toBe(0);
    errSpy.mockRestore();
  });
});

// ------------------------------------------------------------------ privacidade
describe('formatEvent: o que cada pessoa vê', () => {
  const event = makeEvent({
    participants: [
      { userId: 'creator', userName: 'C' },
      { userId: 'a', userName: 'A', paidAt: new Date(), confirmedAt: new Date(), absentAt: null },
      { userId: 'b', userName: 'B' },
    ],
  });

  it('pagamento e confirmação: só quem chamou e a própria pessoa', () => {
    const byCreator = formatEvent(event, { viewerId: 'creator' }).participants.find(p => p.userId === 'a');
    const bySelf = formatEvent(event, { viewerId: 'a' }).participants.find(p => p.userId === 'a');
    const byOther = formatEvent(event, { viewerId: 'b' }).participants.find(p => p.userId === 'a');
    const byStranger = formatEvent(event, { viewerId: 'z' }).participants.find(p => p.userId === 'a');
    expect(byCreator.paidAt).toBeTruthy();
    expect(bySelf.paidAt).toBeTruthy();
    expect(byOther.paidAt).toBeUndefined();
    expect(byStranger.confirmedAt).toBeUndefined();
    expect(byStranger.absentAt).toBeUndefined();
    expect(byOther).toHaveProperty('absentAt');
  });

  it('formatUser: média só com 3 avaliações e presença só com 5 jogos', () => {
    const base = { user_id: 'u', name: 'U', averageRating: 4.5, createdAt: new Date() };
    expect(formatUser({ ...base, ratingCount: 2 }).averageRating).toBeNull();
    expect(formatUser({ ...base, ratingCount: 3 }).averageRating).toBe(4.5);
    expect(formatUser({ ...base, gamesAttended: 3, noShows: 1 }).attendance.rate).toBeNull();
    expect(formatUser({ ...base, gamesAttended: 9, noShows: 1 }).attendance.rate).toBe(90);
    expect(formatUser({ ...base, penaltyPoints: 4 }).card).toBe('yellow');
    expect(formatUser({ ...base, penaltyPoints: 4 })).not.toHaveProperty('penaltyPoints');
    expect(formatUser({ ...base, penaltyPoints: 4 }, { isSelf: true }).penaltyPoints).toBe(4);
  });
});
