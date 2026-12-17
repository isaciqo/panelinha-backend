process.env.JWT_SECRET = process.env.JWT_SECRET || 'segredo-de-teste-com-mais-de-32-caracteres!!';

const crypto = require('crypto');
const express = require('express');
const { ipAndEmailKey, rateLimitDisabled } = require('../src/interfaces/http/middlewares/rateLimits');
const { parseTrustProxy, parseCorsOrigins, swaggerEnabled } = require('../src/interfaces/http/httpConfig');
const { checkPassword, isCommonPassword } = require('../src/app/utils/passwordPolicy');
const authSchemas = require('../src/interfaces/http/presentation/auth/authSchemas')();
const userSchemas = require('../src/interfaces/http/presentation/user/userSchemas')();
const errorHandler = require('../src/interfaces/http/middlewares/errorHandler');
const requestLogger = require('../src/interfaces/http/middlewares/requestLogger');
const ForgotPasswordOperation = require('../src/app/operations/auth/ForgotPasswordOperation');
const ResetPasswordOperation = require('../src/app/operations/auth/ResetPasswordOperation');
const ValidateLoginService = require('../src/app/services/ValidateLoginService');
const ChangePasswordOperation = require('../src/app/operations/user/ChangePasswordOperation');
const DeleteAccountOperation = require('../src/app/operations/user/DeleteAccountOperation');
const ExportMyDataOperation = require('../src/app/operations/user/ExportMyDataOperation');
const ListUsersOperation = require('../src/app/operations/user/ListUsersOperation');
const authCache = require('../src/app/utils/authCache');
const { nameTokensOf } = require('../src/infrastructure/repositories/user/UserRepository');
const { HOUR, mockRepo } = require('./helpers');

const sha256 = v => crypto.createHash('sha256').update(v).digest('hex');
const silent = () => jest.spyOn(console, 'warn').mockImplementation(() => {});

describe('rate limit', () => {
  it('chave do login junta IP e email normalizado', () => {
    const a = ipAndEmailKey({ ip: '1.2.3.4', body: { email: '  Ana@Email.COM ' } });
    const b = ipAndEmailKey({ ip: '1.2.3.4', body: { email: 'ana@email.com' } });
    const c = ipAndEmailKey({ ip: '1.2.3.4', body: { email: 'bia@email.com' } });
    const d = ipAndEmailKey({ ip: '5.6.7.8', body: { email: 'ana@email.com' } });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).not.toBe(d);
  });

  it('IPv6 é agrupado pela sub-rede (trocar de endereço não dribla)', () => {
    const a = ipAndEmailKey({ ip: '2001:db8:0:1::1', body: { email: 'a@b.com' } });
    const b = ipAndEmailKey({ ip: '2001:db8:0:1::ffff', body: { email: 'a@b.com' } });
    expect(a).toBe(b);
  });

  it('DISABLE_RATE_LIMIT só vale fora de produção', () => {
    const warn = silent();
    expect(rateLimitDisabled({ DISABLE_RATE_LIMIT: '1', NODE_ENV: 'test' })).toBe(true);
    expect(rateLimitDisabled({ DISABLE_RATE_LIMIT: '1', NODE_ENV: 'production' })).toBe(false);
    expect(rateLimitDisabled({ NODE_ENV: 'development' })).toBe(false);
    warn.mockRestore();
  });
});

describe('TRUST_PROXY', () => {
  const log = { warn: jest.fn() };

  it('aceita número de proxies e IP/sub-rede', () => {
    expect(parseTrustProxy('1', log)).toBe(1);
    expect(parseTrustProxy('10.0.0.0/8, 127.0.0.1', log)).toEqual(['10.0.0.0/8', '127.0.0.1']);
    expect(parseTrustProxy('loopback', log)).toEqual(['loopback']);
    expect(parseTrustProxy('', log)).toBeUndefined();
  });

  it('"true" vira 1 com aviso; lixo é ignorado com aviso', () => {
    log.warn.mockClear();
    expect(parseTrustProxy('true', log)).toBe(1);
    expect(parseTrustProxy('qualquer coisa', log)).toBeUndefined();
    expect(parseTrustProxy('10.0.0.0/99', log)).toBeUndefined();
    expect(log.warn).toHaveBeenCalledTimes(3);
  });
});

describe('CORS e Swagger por ambiente', () => {
  const log = { warn: jest.fn() };

  it('ignora "*" em produção', () => {
    expect(parseCorsOrigins('*', 'production', log)).toEqual([]);
    expect(parseCorsOrigins('https://panelinha.app,*', 'production', log)).toEqual(['https://panelinha.app']);
    expect(log.warn).toHaveBeenCalled();
  });

  it('fora de produção "*" continua liberando tudo', () => {
    expect(parseCorsOrigins('*', 'development', log)).toBe('*');
  });

  it('Swagger desligado em produção, a não ser com SWAGGER_ENABLED=1', () => {
    expect(swaggerEnabled({ NODE_ENV: 'production' })).toBe(false);
    expect(swaggerEnabled({ NODE_ENV: 'production', SWAGGER_ENABLED: '1' })).toBe(true);
    expect(swaggerEnabled({ NODE_ENV: 'development' })).toBe(true);
  });
});

describe('política de senha', () => {
  it('exige 8+ caracteres e recusa senhas comuns sem diferenciar maiúsculas', () => {
    expect(checkPassword('abc123')).toBe('short');
    expect(checkPassword('12345678')).toBe('common');
    expect(checkPassword('Senha123')).toBe('common');
    expect(checkPassword('FLAMENGO')).toBe('common');
    expect(isCommonPassword('password')).toBe(true);
    expect(checkPassword('quadra-de-areia-7')).toBeNull();
  });

  const base = { name: 'Ana', email: 'ana@x.com', acceptGuidelines: true };

  it('cadastro, reset e troca usam a regra nova', () => {
    expect(authSchemas.register.validate({ ...base, password: 'senha123' }).error.details[0].type).toBe('password.common');
    expect(authSchemas.register.validate({ ...base, password: 'curta1' }).error.details[0].type).toBe('password.short');
    expect(authSchemas.register.validate({ ...base, password: 'quadra-de-areia-7' }).error).toBeUndefined();
    expect(authSchemas.resetPassword.validate({ token: 't', password: '12345678' }).error.details[0].type).toBe('password.common');
    expect(userSchemas.changePassword.validate({ currentPassword: 'x', newPassword: 'abc' }).error.details[0].type).toBe('password.short');
  });

  it('login continua aceitando senha antiga curta', () => {
    expect(authSchemas.login.validate({ email: 'ana@x.com', password: 'abc123' }).error).toBeUndefined();
  });

  it('errorHandler responde WEAK_PASSWORD com mensagem informal', () => {
    const warn = silent();
    const { error } = authSchemas.register.validate({ ...base, password: 'flamengo' }, { abortEarly: false });
    const res = { status: jest.fn(function status() { return this; }), json: jest.fn() };
    errorHandler(error, { method: 'POST', path: '/x' }, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json.mock.calls[0][0]).toEqual({ error: 'WEAK_PASSWORD', message: 'Essa senha é muito fácil de adivinhar. Escolhe outra.' });
    warn.mockRestore();
  });
});

describe('login sem revelar quem tem conta', () => {
  it('email inexistente ainda roda o bcrypt (com hash falso)', async () => {
    const hashPasswordService = mockRepo(['compare'], { compare: async () => false });
    const service = new ValidateLoginService({ userRepository: mockRepo(['findByEmail']), hashPasswordService });
    await expect(service.validate('nao@existe.com', 'x')).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(hashPasswordService.compare).toHaveBeenCalledWith('x', ValidateLoginService.DUMMY_HASH);
  });

  it('conta excluída não entra', async () => {
    const hashPasswordService = mockRepo(['compare'], { compare: async () => true });
    const service = new ValidateLoginService({
      userRepository: mockRepo(['findByEmail'], { findByEmail: async () => ({ user_id: 'u1', password: 'h', deletedAt: new Date() }) }),
      hashPasswordService,
    });
    await expect(service.validate('a@b.com', 'x')).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
  });

  it('o hash falso tem custo 12, igual ao das senhas', () => {
    expect(ValidateLoginService.DUMMY_HASH.startsWith('$2b$12$')).toBe(true);
  });
});

describe('token de redefinição guardado só como hash', () => {
  it('ForgotPassword grava o SHA-256 do token enviado no link, nunca o token', async () => {
    const passwordResetTokenRepository = mockRepo(['invalidateByUserId', 'create']);
    const emailService = mockRepo(['sendPasswordReset']);
    await new ForgotPasswordOperation({
      userRepository: mockRepo(['findByEmail'], { findByEmail: async () => ({ user_id: 'u1', email: 'a@b.com' }) }),
      passwordResetTokenRepository,
      emailService,
    }).execute({ email: 'a@b.com' });

    const saved = passwordResetTokenRepository.create.mock.calls[0][0];
    const link = emailService.sendPasswordReset.mock.calls[0][1];
    const token = new URL(link).searchParams.get('token');
    expect(saved).not.toHaveProperty('token');
    expect(saved.tokenHash).toBe(sha256(token));
    expect(saved.tokenHash).not.toBe(token);
  });

  it('ResetPassword busca pelo hash do token recebido e limpa o cache de sessão', async () => {
    const repo = mockRepo(['findByTokenHash', 'markUsedIfUnused'], {
      findByTokenHash: async () => ({ token_id: 't1', userId: 'u1', usedAt: null, expiresAt: new Date(Date.now() + HOUR) }),
      markUsedIfUnused: async () => ({}),
    });
    authCache.set('u1', { exists: true });
    await new ResetPasswordOperation({
      userRepository: mockRepo(['update']),
      passwordResetTokenRepository: repo,
      hashPasswordService: mockRepo(['hash'], { hash: async () => 'h' }),
    }).execute({ token: 'abc', password: 'quadra-de-areia-7' });
    expect(repo.findByTokenHash).toHaveBeenCalledWith(sha256('abc'));
    expect(authCache.get('u1')).toBeUndefined();
  });
});

describe('ChangePasswordOperation', () => {
  it('gera o token novo só com o user_id', async () => {
    const tokenService = { generate: jest.fn(() => 't') };
    await new ChangePasswordOperation({
      userRepository: mockRepo(['findById', 'update'], { findById: async () => ({ user_id: 'u1', email: 'a@b.com', name: 'Ana', password: 'h' }) }),
      hashPasswordService: mockRepo(['compare', 'hash'], { compare: async () => true, hash: async () => 'h2' }),
      tokenService,
    }).execute('u1', { currentPassword: 'a', newPassword: 'quadra-de-areia-7' });
    expect(tokenService.generate).toHaveBeenCalledWith({ user_id: 'u1' });
  });
});

describe('DeleteAccountOperation', () => {
  function setup({ compare = true, organizing = 0, freed = [] } = {}) {
    const deps = {
      userRepository: mockRepo(['findById', 'update'], {
        findById: async () => ({ user_id: 'u1', name: 'Ana', email: 'ana@x.com', password: 'h' }),
      }),
      hashPasswordService: mockRepo(['compare', 'hash'], { compare: async () => compare, hash: async () => 'aleatorio' }),
      accountRepository: mockRepo(['countOrganizedUpcoming', 'leaveUpcomingGames', 'deleteBlocks'], {
        countOrganizedUpcoming: async () => organizing,
        leaveUpcomingGames: async () => freed,
      }),
      eventRepository: mockRepo(['renameUser']),
      feedbackRepository: mockRepo(['renameUser']),
      passwordResetTokenRepository: mockRepo(['invalidateByUserId']),
      rosterService: mockRepo(['fillFromWaitlist']),
    };
    return { op: new DeleteAccountOperation(deps), ...deps };
  }

  it('senha errada: INVALID_PASSWORD e nada muda', async () => {
    const { op, userRepository } = setup({ compare: false });
    await expect(op.execute('u1', { password: 'x' })).rejects.toMatchObject({ code: 'INVALID_PASSWORD', statusCode: 400 });
    expect(userRepository.update).not.toHaveBeenCalled();
  });

  it('quem organiza jogo futuro recebe 409 ORGANIZING_FUTURE_GAMES', async () => {
    const { op, userRepository, accountRepository } = setup({ organizing: 2 });
    await expect(op.execute('u1', { password: 'x' })).rejects.toMatchObject({ code: 'ORGANIZING_FUTURE_GAMES', statusCode: 409 });
    expect(userRepository.update).not.toHaveBeenCalled();
    expect(accountRepository.leaveUpcomingGames).not.toHaveBeenCalled();
  });

  it('anonimiza, encerra sessões, sai dos jogos futuros e propaga o nome', async () => {
    const { op, userRepository, accountRepository, feedbackRepository, eventRepository, rosterService, passwordResetTokenRepository } = setup({ freed: ['e1', 'e2'] });
    authCache.set('u1', { exists: true });
    await op.execute('u1', { password: 'certa' });

    expect(accountRepository.leaveUpcomingGames).toHaveBeenCalledWith('u1', expect.any(Date));
    const update = userRepository.update.mock.calls[0][1];
    expect(update).toMatchObject({
      name: 'Conta excluída',
      email: 'excluida-u1@panelinha.invalid',
      password: 'aleatorio',
      city: null,
      deletedAt: expect.any(Date),
      sessionsRevokedAt: expect.any(Date),
    });
    expect(feedbackRepository.renameUser).toHaveBeenCalledWith('u1', 'Conta excluída');
    expect(eventRepository.renameUser).toHaveBeenCalledWith('u1', 'Conta excluída');
    expect(accountRepository.deleteBlocks).toHaveBeenCalledWith('u1');
    expect(passwordResetTokenRepository.invalidateByUserId).toHaveBeenCalledWith('u1');
    expect(rosterService.fillFromWaitlist.mock.calls.map(c => c[0])).toEqual(['e1', 'e2']);
    expect(authCache.get('u1')).toBeUndefined();
  });
});

describe('ExportMyDataOperation', () => {
  it('devolve todas as seções e nunca o hash da senha', async () => {
    const op = new ExportMyDataOperation({
      userRepository: mockRepo(['findById'], {
        findById: async () => ({ toObject: () => ({ _id: 'x', __v: 0, user_id: 'u1', name: 'Ana', email: 'ana@x.com', password: 'hash', nameTokens: ['ana'] }) }),
      }),
      accountRepository: mockRepo(['collectExportData'], {
        collectExportData: async () => ({ eventsCreated: [{ event_id: 'e1' }], participations: [], feedbackGiven: [], feedbackReceived: [], penalties: [], reportsMade: [], blocks: [] }),
      }),
    });
    const out = await op.execute('u1');
    expect(Object.keys(out).sort()).toEqual([
      'blocks', 'eventsCreated', 'exportedAt', 'feedbackGiven', 'feedbackReceived', 'participations', 'penalties', 'profile', 'reportsMade',
    ]);
    expect(out.profile).toEqual({ user_id: 'u1', name: 'Ana', email: 'ana@x.com' });
    expect(JSON.stringify(out)).not.toContain('hash');
    expect(out.eventsCreated).toHaveLength(1);
  });
});

describe('busca de pessoas', () => {
  it('nameTokens: sem acento, minúsculo e sem repetição', () => {
    expect(nameTokensOf('  José  da Silva da ')).toEqual(['jose', 'da', 'silva']);
  });

  it('exige termo de 2+ letras e devolve só campos públicos', async () => {
    const userRepository = mockRepo(['searchByName'], {
      searchByName: async () => [{ user_id: 'u1', name: 'Ana', email: 'ana@x.com', city: 'Recife', penaltyPoints: 3 }],
    });
    const op = new ListUsersOperation({ userRepository });
    await expect(op.execute({ search: 'a' })).rejects.toMatchObject({ code: 'SEARCH_TOO_SHORT' });
    const out = await op.execute({ search: 'an', limit: 50 });
    expect(out.data).toEqual([{ id: 'u1', name: 'Ana', city: 'Recife', avatarUrl: null }]);
    expect(userRepository.searchByName).toHaveBeenCalledWith('an', { limit: 20 });
  });

  it('schema recusa busca sem termo', () => {
    expect(userSchemas.list.validate({}).error).toBeDefined();
    expect(userSchemas.list.validate({ search: 'an', limit: 21 }).error).toBeDefined();
  });
});

describe('requestLogger', () => {
  let server;
  let base;
  const lines = [];

  beforeAll(done => {
    jest.spyOn(console, 'log').mockImplementation((...args) => lines.push(args.join(' ')));
    const app = express();
    app.use(express.json());
    app.use(requestLogger);
    app.post('/api/v1/auth/login', (req, res) => res.status(401).json({}));
    server = app.listen(0, () => {
      base = `http://127.0.0.1:${server.address().port}`;
      done();
    });
  });

  afterAll(done => {
    console.log.mockRestore();
    server.closeAllConnections();
    server.close(done);
  });

  it('loga método, rota, status, tempo e id — sem corpo nem query', async () => {
    const res = await fetch(`${base}/api/v1/auth/login?email=segredo@x.com`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'ana@x.com', password: 'minha-senha', name: 'Ana Maria' }),
    });
    await new Promise(r => setTimeout(r, 20));
    const id = res.headers.get('x-request-id');
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    const line = lines.find(l => l.includes(id));
    expect(line).toMatch(/^\[POST\] \/api\/v1\/auth\/login → 401 \(\d+ms\) req=/);
    const all = lines.join('\n');
    expect(all).not.toContain('ana@x.com');
    expect(all).not.toContain('segredo@x.com');
    expect(all).not.toContain('minha-senha');
    expect(all).not.toContain('Ana Maria');
    expect(all).not.toContain('\x1b[');
  });

  it('reaproveita um X-Request-Id válido e troca um inválido', async () => {
    const ok = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'X-Request-Id': 'abc-12345678' } });
    expect(ok.headers.get('x-request-id')).toBe('abc-12345678');
    const bad = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'X-Request-Id': 'x y <script>' } });
    expect(bad.headers.get('x-request-id')).not.toContain('script');
  });
});

describe('app por ambiente (sem banco)', () => {
  const createApp = require('../src/interfaces/http/createApp');
  const container = require('../src/interfaces/http/container');
  const servers = [];

  async function start(env) {
    const app = createApp(container, { JWT_SECRET: process.env.JWT_SECRET, ...env });
    const server = await new Promise(resolve => { const s = app.listen(0, () => resolve(s)); });
    servers.push(server);
    return `http://127.0.0.1:${server.address().port}`;
  }

  beforeAll(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterAll(async () => {
    console.log.mockRestore();
    console.warn.mockRestore();
    await Promise.all(servers.map(s => new Promise(r => { s.closeAllConnections(); s.close(r); })));
  });

  it('em produção não expõe o Swagger', async () => {
    const base = await start({ NODE_ENV: 'production', CORS_ORIGIN: 'https://panelinha.app' });
    expect((await fetch(`${base}/api-docs.json`)).status).toBe(404);
    expect((await fetch(`${base}/api-docs/`)).status).toBe(404);
  });

  it('em produção com SWAGGER_ENABLED=1, e em dev, o Swagger aparece com as rotas novas', async () => {
    const prod = await start({ NODE_ENV: 'production', SWAGGER_ENABLED: '1' });
    expect((await fetch(`${prod}/api-docs.json`)).status).toBe(200);
    const dev = await start({ NODE_ENV: 'development' });
    const spec = await (await fetch(`${dev}/api-docs.json`)).json();
    expect(spec.paths).toHaveProperty('/api/v1/auth/logout');
    expect(spec.paths['/api/v1/users/me']).toHaveProperty('delete');
    expect(spec.paths).toHaveProperty('/api/v1/users/me/export');
  });

  it('em produção, CORS_ORIGIN="*" não libera origem estranha', async () => {
    const base = await start({ NODE_ENV: 'production', CORS_ORIGIN: '*' });
    const res = await fetch(`${base}/health`, { headers: { Origin: 'https://malicioso.example' } });
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('/health responde sem login e acusa banco fora do ar', async () => {
    const base = await start({ NODE_ENV: 'development' });
    const res = await fetch(`${base}/health`);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ status: 'degraded', db: 'down' });
  });

  it('login tem limite próprio por IP + email', async () => {
    const base = await start({ NODE_ENV: 'development' });
    const attempt = email => fetch(`${base}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    // corpo inválido (sem senha) dá 400: conta como erro para o limite
    for (let i = 0; i < 10; i++) expect((await attempt('alvo@x.com')).status).toBe(400);
    const blocked = await attempt('alvo@x.com');
    expect(blocked.status).toBe(429);
    expect((await blocked.json()).message).toBe('Muitas tentativas seguidas. Espera uns minutos e tenta de novo.');
    // outra conta do mesmo IP continua podendo tentar
    expect((await attempt('outra@x.com')).status).toBe(400);
  });

  it('DISABLE_RATE_LIMIT=1 fora de produção desliga os limites', async () => {
    const base = await start({ NODE_ENV: 'test', DISABLE_RATE_LIMIT: '1' });
    for (let i = 0; i < 12; i++) {
      const res = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      expect(res.status).toBe(400);
    }
  });
});
