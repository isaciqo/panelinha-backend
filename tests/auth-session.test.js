process.env.JWT_SECRET = 'segredo-de-teste-com-mais-de-32-caracteres!!';

jest.mock('../src/database/models/user/userModel', () => ({ findOne: jest.fn() }));

const jwt = require('jsonwebtoken');
const User = require('../src/database/models/user/userModel');
const authMiddleware = require('../src/interfaces/http/middlewares/authMiddleware');
const authCache = require('../src/app/utils/authCache');
const TokenService = require('../src/app/services/TokenService');
const LogoutOperation = require('../src/app/operations/auth/LogoutOperation');
const { mockRepo } = require('./helpers');

const SECRET = process.env.JWT_SECRET;

/** findOne(...).select(...).lean() devolvendo `doc` */
function mockUser(doc) {
  User.findOne.mockReturnValue({ select: () => ({ lean: async () => doc }) });
}

async function run(token) {
  const req = { headers: { authorization: `Bearer ${token}` } };
  const res = { status: jest.fn(function status() { return this; }), json: jest.fn() };
  const next = jest.fn();
  await authMiddleware(req, res, next);
  return { req, res, next, status: res.status.mock.calls[0]?.[0] };
}

beforeEach(() => {
  authCache.clear();
  User.findOne.mockReset();
});

describe('TokenService', () => {
  const service = new TokenService();

  it('assina com HS256, issuer e audience, e o payload leva só o id', () => {
    const token = service.generate({ user_id: 'u1', email: 'a@b.com', name: 'Ana' });
    const { header, payload } = jwt.decode(token, { complete: true });
    expect(header.alg).toBe('HS256');
    expect(payload).toMatchObject({ user_id: 'u1', iss: 'panelinha', aud: 'panelinha' });
    expect(payload).not.toHaveProperty('email');
    expect(payload).not.toHaveProperty('name');
    expect(Object.keys(payload).sort()).toEqual(['aud', 'exp', 'iat', 'iatMs', 'iss', 'user_id']);
  });

  it('mantém o token de 24h por padrão', () => {
    const { iat, exp } = jwt.decode(service.generate({ user_id: 'u1' }));
    expect(exp - iat).toBe(24 * 60 * 60);
  });
});

describe('authMiddleware', () => {
  const service = new TokenService();

  it('aceita token válido e deixa só o user_id em req.user', async () => {
    mockUser({ user_id: 'u1' });
    const { req, next } = await run(service.generate({ user_id: 'u1' }));
    expect(next).toHaveBeenCalled();
    expect(req.user).toEqual({ user_id: 'u1' });
  });

  it('recusa token sem issuer/audience (emitido no formato antigo)', async () => {
    mockUser({ user_id: 'u1' });
    const old = jwt.sign({ user_id: 'u1', email: 'a@b.com' }, SECRET, { expiresIn: '1h' });
    expect((await run(old)).status).toBe(401);
  });

  it('recusa outro algoritmo, mesmo com o mesmo segredo', async () => {
    mockUser({ user_id: 'u1' });
    const hs512 = jwt.sign({ user_id: 'u1' }, SECRET, { algorithm: 'HS512', issuer: 'panelinha', audience: 'panelinha' });
    expect((await run(hs512)).status).toBe(401);
  });

  it('logout: token emitido antes de sessionsRevokedAt é recusado; o novo passa', async () => {
    const before = service.generate({ user_id: 'u1' });
    await new Promise(r => setTimeout(r, 5));
    mockUser({ user_id: 'u1', sessionsRevokedAt: new Date() });
    await new Promise(r => setTimeout(r, 5));
    const after = service.generate({ user_id: 'u1' });

    const old = await run(before);
    expect(old.status).toBe(401);
    expect(old.res.json.mock.calls[0][0].error).toBe('UNAUTHORIZED');
    expect((await run(after)).next).toHaveBeenCalled();
  });

  it('troca de senha derruba tokens anteriores, mesmo no mesmo segundo', async () => {
    const before = service.generate({ user_id: 'u1' });
    await new Promise(r => setTimeout(r, 5));
    mockUser({ user_id: 'u1', passwordChangedAt: new Date() });
    expect((await run(before)).status).toBe(401);
  });

  it('conta excluída conta como inexistente', async () => {
    mockUser({ user_id: 'u1', deletedAt: new Date() });
    expect((await run(service.generate({ user_id: 'u1' }))).status).toBe(401);
  });

  it('usa o cache: a segunda requisição não vai ao banco, e invalidate força a releitura', async () => {
    mockUser({ user_id: 'u1' });
    const token = service.generate({ user_id: 'u1' });
    await run(token);
    await run(token);
    expect(User.findOne).toHaveBeenCalledTimes(1);

    authCache.invalidate('u1');
    await run(token);
    expect(User.findOne).toHaveBeenCalledTimes(2);
  });

  it('LogoutOperation grava sessionsRevokedAt e limpa o cache', async () => {
    mockUser({ user_id: 'u1' });
    const token = service.generate({ user_id: 'u1' });
    await run(token);
    expect(authCache.get('u1')).toBeDefined();

    const userRepository = mockRepo(['update']);
    await new LogoutOperation({ userRepository }).execute('u1');
    expect(userRepository.update).toHaveBeenCalledWith('u1', { sessionsRevokedAt: expect.any(Date) });
    expect(authCache.get('u1')).toBeUndefined();
  });
});

describe('authCache', () => {
  it('expira depois do TTL', () => {
    jest.useFakeTimers();
    authCache.set('u9', { exists: true });
    jest.advanceTimersByTime(authCache.TTL_MS + 1);
    expect(authCache.get('u9')).toBeUndefined();
    jest.useRealTimers();
  });

  it('tem tamanho limitado (descarta os mais antigos)', () => {
    for (let i = 0; i < authCache.MAX_ENTRIES + 10; i++) authCache.set(`u${i}`, { exists: true });
    expect(authCache.size()).toBe(authCache.MAX_ENTRIES);
    expect(authCache.get('u0')).toBeUndefined();
    expect(authCache.get(`u${authCache.MAX_ENTRIES + 9}`)).toBeDefined();
  });
});
