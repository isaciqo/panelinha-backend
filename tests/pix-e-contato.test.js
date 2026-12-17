const GetEventOperation = require('../src/app/operations/event/GetEventOperation');
const UpdateProfileOperation = require('../src/app/operations/user/UpdateProfileOperation');
const { formatUser } = require('../src/app/utils/formatters');
const { makeEvent, mockRepo } = require('./helpers');

const organizador = { user_id: 'creator', name: 'Criador', pixKey: 'chave-aleatoria-123', whatsapp: '5519999998888' };

function montarGet(evento, org = organizador, jogadores = []) {
  const eventRepository = mockRepo(['findById'], { findById: async () => evento });
  const userRepository = mockRepo(['findById', 'findByIds'], { findById: async () => org, findByIds: async () => jogadores });
  return new GetEventOperation({ eventRepository, userRepository });
}

describe('Pix e WhatsApp do organizador na leitura do jogo', () => {
  const evento = makeEvent({
    participants: [
      { userId: 'creator', userName: 'Criador', joinedAt: new Date() },
      { userId: 'jogador', userName: 'Jogador', joinedAt: new Date() },
    ],
    waitlist: [{ userId: 'fila', userName: 'Na fila', joinedAt: new Date() }],
  });

  test('jogador do elenco recebe os dados de contato', async () => {
    const r = await montarGet(evento).execute('evt-1', 'jogador');
    expect(r.organizerContact).toEqual({ name: 'Criador', pixKey: 'chave-aleatoria-123', whatsapp: '5519999998888' });
  });

  test('quem está só na lista de espera ainda não recebe', async () => {
    const r = await montarGet(evento).execute('evt-1', 'fila');
    expect(r.organizerContact).toBeUndefined();
  });

  test('visitante não recebe', async () => {
    const r = await montarGet(evento).execute('evt-1', 'visitante');
    expect(r.organizerContact).toBeUndefined();
    expect(JSON.stringify(r)).not.toContain('chave-aleatoria-123');
  });

  test('o próprio organizador não precisa receber de volta no jogo', async () => {
    const r = await montarGet(evento).execute('evt-1', 'creator');
    expect(r.organizerContact).toBeUndefined();
  });

  test('jogo cancelado não expõe os dados', async () => {
    const r = await montarGet({ ...evento, status: 'cancelled' }).execute('evt-1', 'jogador');
    expect(r.organizerContact).toBeUndefined();
  });

  test('organizador sem Pix nem WhatsApp não gera o bloco', async () => {
    const r = await montarGet(evento, { ...organizador, pixKey: null, whatsapp: null }).execute('evt-1', 'jogador');
    expect(r.organizerContact).toBeUndefined();
  });

  test('o perfil público de outra pessoa não mostra Pix nem WhatsApp', () => {
    const publico = formatUser({ ...organizador, ratingCount: 0 });
    expect(publico.pixKey).toBeUndefined();
    expect(publico.whatsapp).toBeUndefined();
    const meu = formatUser({ ...organizador, ratingCount: 0 }, { includeEmail: true });
    expect(meu.pixKey).toBe('chave-aleatoria-123');
  });
});

describe('Atualizar Pix e WhatsApp no perfil', () => {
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
    expect(userRepository.update).toHaveBeenCalledWith('u', { whatsapp: '5519999998888' });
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

  test.each([
    ['CPF só com números', '12345678909'],
    ['CPF com máscara', '123.456.789-09'],
    ['CNPJ', '12.345.678/0001-95'],
    ['telefone', '+5519999998888'],
    ['texto solto', 'minha chave'],
  ])('rejeita %s como chave Pix', async (_nome, chave) => {
    const { op, userRepository } = montarUpdate();
    await expect(op.execute('u', { pixKey: chave })).rejects.toMatchObject({ code: 'INVALID_PIX_KEY' });
    expect(userRepository.update).not.toHaveBeenCalled();
  });

  test.each([
    ['chave aleatória', '123e4567-e89b-12d3-a456-426614174000'],
    ['chave aleatória sem traços', '123e4567e89b12d3a456426614174000'],
    ['email', 'ana@exemplo.com'],
  ])('aceita %s como chave Pix', async (_nome, chave) => {
    const { op, userRepository } = montarUpdate();
    await op.execute('u', { pixKey: chave });
    expect(userRepository.update).toHaveBeenCalledWith('u', { pixKey: chave });
  });

  test('vazio remove o WhatsApp e o Pix', async () => {
    const { op, userRepository } = montarUpdate();
    await op.execute('u', { whatsapp: '', pixKey: '' });
    expect(userRepository.update).toHaveBeenCalledWith('u', { whatsapp: null, pixKey: null });
  });
});

describe('WhatsApp de quem ainda não pagou, só para o organizador', () => {
  const evento = makeEvent({
    participants: [
      { userId: 'creator', userName: 'Criador', joinedAt: new Date() },
      { userId: 'deve', userName: 'Deve', joinedAt: new Date() },
      { userId: 'pagou', userName: 'Pagou', joinedAt: new Date(), paidAt: new Date() },
      { userId: 'semzap', userName: 'Sem zap', joinedAt: new Date() },
    ],
  });
  const jogadores = [
    { user_id: 'deve', whatsapp: '5511988887777' },
    { user_id: 'pagou', whatsapp: '5511977776666' },
  ];
  const zapDe = (r, id) => r.participants.find(p => p.userId === id).whatsapp;

  test('organizador recebe o WhatsApp de quem deve', async () => {
    const r = await montarGet(evento, organizador, jogadores).execute('evt-1', 'creator');
    expect(zapDe(r, 'deve')).toBe('5511988887777');
  });

  test('quem já pagou ou não cadastrou número não vem com WhatsApp', async () => {
    const r = await montarGet(evento, organizador, jogadores).execute('evt-1', 'creator');
    expect(zapDe(r, 'pagou')).toBeUndefined();
    expect(zapDe(r, 'semzap')).toBeUndefined();
  });

  test('outro jogador do elenco não vê o WhatsApp dos colegas', async () => {
    const r = await montarGet(evento, organizador, jogadores).execute('evt-1', 'semzap');
    expect(JSON.stringify(r.participants)).not.toContain('5511988887777');
  });

  test('visitante não vê', async () => {
    const r = await montarGet(evento, organizador, jogadores).execute('evt-1', 'visitante');
    expect(JSON.stringify(r)).not.toContain('5511988887777');
  });

  test('jogo gratuito ou cancelado não expõe o número', async () => {
    const gratis = await montarGet({ ...evento, pricePerPerson: 0 }, organizador, jogadores).execute('evt-1', 'creator');
    expect(JSON.stringify(gratis.participants)).not.toContain('5511988887777');
    const cancelado = await montarGet({ ...evento, status: 'cancelled' }, organizador, jogadores).execute('evt-1', 'creator');
    expect(JSON.stringify(cancelado.participants)).not.toContain('5511988887777');
  });
});
