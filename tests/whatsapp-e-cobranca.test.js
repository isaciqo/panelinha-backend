const GetEventOperation = require('../src/app/operations/event/GetEventOperation');
const UpdateProfileOperation = require('../src/app/operations/user/UpdateProfileOperation');
const RequestPaymentOperation = require('../src/app/operations/participation/RequestPaymentOperation');
const { formatUser } = require('../src/app/utils/formatters');
const userSchemas = require('../src/interfaces/http/presentation/user/userSchemas')();
const { makeEvent, mockRepo } = require('./helpers');

const organizador = { user_id: 'creator', name: 'Criador Silva', whatsapp: '5519999998888' };

function montarGet(evento, org = organizador) {
  const eventRepository = mockRepo(['findById'], { findById: async () => evento });
  const userRepository = mockRepo(['findById', 'findByIds'], { findById: async () => org, findByIds: async () => [] });
  return new GetEventOperation({ eventRepository, userRepository });
}

describe('WhatsApp do organizador na leitura do jogo', () => {
  const evento = makeEvent({
    participants: [
      { userId: 'creator', userName: 'Criador', joinedAt: new Date() },
      { userId: 'jogador', userName: 'Jogador', joinedAt: new Date() },
    ],
    waitlist: [{ userId: 'fila', userName: 'Na fila', joinedAt: new Date() }],
  });

  test('jogador do elenco recebe nome e WhatsApp de quem chamou (sem chave Pix)', async () => {
    const r = await montarGet(evento).execute('evt-1', 'jogador');
    expect(r.organizerContact).toEqual({ name: 'Criador Silva', whatsapp: '5519999998888' });
  });

  test('quem está só na lista de espera ainda não recebe', async () => {
    const r = await montarGet(evento).execute('evt-1', 'fila');
    expect(r.organizerContact).toBeUndefined();
  });

  test('visitante não recebe', async () => {
    const r = await montarGet(evento).execute('evt-1', 'visitante');
    expect(r.organizerContact).toBeUndefined();
    expect(JSON.stringify(r)).not.toContain('5519999998888');
  });

  test('o próprio organizador não recebe de volta', async () => {
    const r = await montarGet(evento).execute('evt-1', 'creator');
    expect(r.organizerContact).toBeUndefined();
  });

  test('jogo cancelado não expõe o número', async () => {
    const r = await montarGet({ ...evento, status: 'cancelled' }).execute('evt-1', 'jogador');
    expect(r.organizerContact).toBeUndefined();
  });

  test('organizador sem WhatsApp não gera o bloco', async () => {
    const r = await montarGet(evento, { ...organizador, whatsapp: null }).execute('evt-1', 'jogador');
    expect(r.organizerContact).toBeUndefined();
  });

  test('o WhatsApp dos jogadores nunca vai pro organizador', async () => {
    const comZap = makeEvent({
      participants: [
        { userId: 'creator', userName: 'Criador', joinedAt: new Date() },
        { userId: 'deve', userName: 'Deve', joinedAt: new Date() },
      ],
    });
    const r = await montarGet(comZap).execute('evt-1', 'creator');
    expect(r.participants.every(p => p.whatsapp === undefined)).toBe(true);
  });

  test('perfil público não mostra WhatsApp; o próprio perfil mostra; ninguém tem chave Pix', () => {
    const publico = formatUser({ ...organizador, ratingCount: 0 });
    expect(publico.whatsapp).toBeUndefined();
    const meu = formatUser({ ...organizador, ratingCount: 0, pixKey: 'antiga' }, { includeEmail: true });
    expect(meu.whatsapp).toBe('5519999998888');
    expect(meu.pixKey).toBeUndefined();
  });
});

describe('WhatsApp no perfil (e nada de chave Pix)', () => {
  function montarUpdate() {
    const userRepository = mockRepo(['findById', 'update'], {
      findById: async () => ({ user_id: 'u', name: 'Ana' }),
      update: async (_id, data) => ({ user_id: 'u', name: 'Ana', ...data }),
    });
    const op = new UpdateProfileOperation({ userRepository, eventRepository: mockRepo(['renameUser']), feedbackRepository: mockRepo(['renameUser']) });
    return { op, userRepository };
  }

  test('normaliza o WhatsApp com máscara para dígitos com DDI 55', async () => {
    const { op, userRepository } = montarUpdate();
    await op.execute('u', { whatsapp: '(19) 99999-8888' });
    expect(userRepository.update.mock.calls[0][1].whatsapp).toBe('5519999998888');
  });

  test('mantém o DDI quando já vem completo', async () => {
    const { op, userRepository } = montarUpdate();
    await op.execute('u', { whatsapp: '+55 19 99999-8888' });
    expect(userRepository.update.mock.calls[0][1].whatsapp).toBe('5519999998888');
  });

  test('rejeita número curto demais', async () => {
    const { op } = montarUpdate();
    await expect(op.execute('u', { whatsapp: '12345' })).rejects.toMatchObject({ code: 'INVALID_WHATSAPP' });
  });

  test('vazio remove o WhatsApp', async () => {
    const { op, userRepository } = montarUpdate();
    await op.execute('u', { whatsapp: '' });
    expect(userRepository.update.mock.calls[0][1].whatsapp).toBeNull();
  });

  test('a rota recusa chave Pix (o app não guarda Pix)', () => {
    const { error } = userSchemas.updateProfile.validate({ pixKey: 'ana@exemplo.com' });
    expect(error).toBeTruthy();
  });
});

describe('Cobrar (organizador avisa quem ainda não pagou)', () => {
  const evento = makeEvent({
    dateTime: new Date('2027-01-16T13:00:00Z'), // sábado, 10h em Brasília
    participants: [
      { userId: 'creator', userName: 'Criador', joinedAt: new Date() },
      { userId: 'deve', userName: 'Deve', joinedAt: new Date() },
      { userId: 'pagou', userName: 'Pagou', joinedAt: new Date(), paidAt: new Date() },
    ],
  });

  function montar(ev = evento, org = organizador) {
    const eventRepository = mockRepo(['findById', 'setParticipantFields'], {
      findById: async () => ev,
      setParticipantFields: async () => ev,
    });
    const userRepository = mockRepo(['findById'], { findById: async () => org });
    const notificationService = mockRepo(['notifyUsers']);
    return { op: new RequestPaymentOperation({ eventRepository, userRepository, notificationService }), eventRepository, notificationService };
  }

  test('marca a cobrança e manda o aviso com "Chamar no WhatsApp" de quem chamou', async () => {
    const { op, eventRepository, notificationService } = montar();
    await op.execute('evt-1', 'deve', 'creator');

    const [, alvo, campos] = eventRepository.setParticipantFields.mock.calls[0];
    expect(alvo).toBe('deve');
    expect(campos.paymentRequestedAt).toBeInstanceOf(Date);

    const [ids, aviso] = notificationService.notifyUsers.mock.calls[0];
    expect(ids).toEqual(['deve']);
    expect(aviso.subject).toBe('Criador está esperando o pagamento do jogo de sábado');
    expect(aviso.paragraphs[0]).toContain('Criador está esperando o pagamento do jogo de sábado (16/01)');
    expect(aviso.ctaPath).toBe('/event/evt-1');
    expect(aviso.secondaryCtaLabel).toBe('Chamar no WhatsApp');
    expect(aviso.secondaryCtaUrl).toMatch(/^https:\/\/wa\.me\/5519999998888\?text=/);
  });

  test('sem WhatsApp de quem chamou, o aviso vai sem o botão', async () => {
    const { op, notificationService } = montar(evento, { ...organizador, whatsapp: null });
    await op.execute('evt-1', 'deve', 'creator');
    const aviso = notificationService.notifyUsers.mock.calls[0][1];
    expect(aviso.secondaryCtaUrl).toBeUndefined();
    expect(aviso.secondaryCtaLabel).toBeUndefined();
  });

  test.each([
    ['não é quem chamou', evento, 'deve', 'outro', 'NOT_CREATOR'],
    ['jogo de graça', { ...evento, pricePerPerson: 0 }, 'deve', 'creator', 'FREE_EVENT'],
    ['jogo cancelado', { ...evento, status: 'cancelled' }, 'deve', 'creator', 'EVENT_CANCELLED'],
    ['quem já pagou', evento, 'pagou', 'creator', 'ALREADY_PAID'],
    ['quem não está no elenco', evento, 'fora', 'creator', 'NOT_PARTICIPANT'],
    ['o próprio organizador', evento, 'creator', 'creator', 'INVALID_TARGET'],
  ])('recusa cobrar %s', async (_nome, ev, alvo, quem, codigo) => {
    const { op, notificationService } = montar(ev);
    await expect(op.execute('evt-1', alvo, quem)).rejects.toMatchObject({ code: codigo });
    expect(notificationService.notifyUsers).not.toHaveBeenCalled();
  });
});
