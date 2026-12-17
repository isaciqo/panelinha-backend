/**
 * Testes de contrato: sobem o app Express de verdade com um Mongo em memória e
 * conferem se o JSON das rotas principais tem o formato que o front espera
 * (schemas.js). Rodar com `npm run test:contract`.
 * Com TEST_MONGODB_URI usa esse Mongo (banco temporário, apagado no fim); sem ela,
 * sobe um mongodb-memory-server (baixa o binário do mongod na primeira vez).
 */
const mongoose = require('mongoose');
const request = require('supertest');
const { startTestMongo, mongoOptions } = require('../support/testMongo');
const C = require('./schemas');

jest.setTimeout(180000);

const PASSWORD = 'Quadra#Teste2026';
const DAY = 24 * 60 * 60 * 1000;
const MISSING_ID = '00000000-0000-4000-8000-000000000000';

let mongod;
let app;
let Event;
const users = {};

/** Valida `body` contra o contrato e mostra o que diverge. */
function expectContract(body, schema) {
  const { error } = schema.validate(body, { abortEarly: false, convert: false });
  if (error) {
    throw new Error(`Resposta fora do contrato:\n${error.details.map(d => `  - ${d.message}`).join('\n')}\n${JSON.stringify(body, null, 2).slice(0, 2000)}`);
  }
}

const auth = name => ({ Authorization: `Bearer ${users[name].token}` });

async function register(name) {
  const res = await request(app).post('/api/v1/auth/register').send({
    name: `Jogador ${name}`,
    email: `${name}@contrato.com.br`,
    password: PASSWORD,
    city: 'São Paulo',
    acceptGuidelines: true,
  });
  if (res.status !== 201) throw new Error(`cadastro falhou: ${res.status} ${JSON.stringify(res.body)}`);
  users[name] = { id: res.body.user.id, token: res.body.token, body: res.body };
  return res;
}

function newEvent(overrides = {}) {
  return {
    sport: 'football',
    totalPlayers: 10,
    duration: 60,
    clubName: 'Arena Contrato',
    location: 'Rua do Teste, 100',
    city: 'São Paulo',
    dateTime: new Date(Date.now() + 3 * DAY).toISOString(),
    pricePerPerson: 25,
    preFilledPlayers: 0,
    skillLevel: 'medium',
    ...overrides,
  };
}

async function createEvent(owner, overrides) {
  const res = await request(app).post('/api/v1/events').set(auth(owner)).send(newEvent(overrides));
  expect(res.status).toBe(201);
  return res.body;
}

beforeAll(async () => {
  mongod = await startTestMongo('panelinha_contract_');
  Object.assign(process.env, {
    MONGODB_URI: mongod.uri,
    JWT_SECRET: process.env.JWT_SECRET || 'segredo-de-teste-de-contrato-com-mais-de-32-caracteres',
    DISABLE_JOBS: '1',
    DISABLE_RATE_LIMIT: '1',
    NODE_ENV: 'test',
  });
  await mongoose.connect(process.env.MONGODB_URI, mongoOptions);
  // o app.js só conecta e escuta quando é o processo principal; aqui só montamos as rotas
  app = require('../../app');
  Event = require('../../src/database/models/event/eventModel');
  await Promise.all(mongoose.modelNames().map(n => mongoose.model(n).init()));

  // poucos cadastros: o limite de tentativas em /auth vale mesmo se DISABLE_RATE_LIMIT não existir
  for (const name of ['organizador', 'jogador', 'outro']) await register(name);
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

describe('auth', () => {
  it('POST /auth/register devolve { user (com email), token }', () => {
    expectContract(users.organizador.body, C.authResponse);
  });

  it('POST /auth/login devolve { user, token }', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({ email: 'jogador@contrato.com.br', password: PASSWORD });
    expect(res.status).toBe(200);
    expectContract(res.body, C.authResponse);
  });

  it('login errado: 401 no formato de erro', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({ email: 'jogador@contrato.com.br', password: 'Errada#Senha2026' });
    expect(res.status).toBe(401);
    expectContract(res.body, C.error);
  });

  it('cadastro inválido: 400 no formato de erro', async () => {
    const res = await request(app).post('/api/v1/auth/register').send({ name: 'X', email: 'nao-e-email' });
    expect(res.status).toBe(400);
    expectContract(res.body, C.error);
  });
});

describe('eventos', () => {
  let created;

  beforeAll(async () => {
    created = await createEvent('organizador');
  });

  it('POST /events devolve o PanelinhaEvent criado', () => {
    expectContract(created, C.event);
    expect(created.participants).toHaveLength(1);
  });

  it('GET /events devolve lista paginada', async () => {
    await createEvent('organizador', { city: 'Rio de Janeiro', dateTime: new Date(Date.now() + 4 * DAY).toISOString() });
    const res = await request(app).get('/api/v1/events?limit=1&page=1').set(auth('jogador'));
    expect(res.status).toBe(200);
    expectContract(res.body, C.paginated(C.event));
    expect(res.body.meta).toMatchObject({ page: 1, limit: 1 });
    expect(res.body.meta.total).toBeGreaterThanOrEqual(2);
    expect(res.body.meta.totalPages).toBe(res.body.meta.total);
  });

  it('GET /events?city= ignora acento e caixa', async () => {
    for (const city of ['sao paulo', '  SAO   PAULO ', 'são pa']) {
      const res = await request(app).get('/api/v1/events').query({ city }).set(auth('jogador'));
      expect(res.status).toBe(200);
      expectContract(res.body, C.paginated(C.event));
      expect(res.body.data.map(e => e.city)).toContain('São Paulo');
      expect(res.body.data.map(e => e.city)).not.toContain('Rio de Janeiro');
    }
  });

  it('GET /events/:id devolve o PanelinhaEvent', async () => {
    const res = await request(app).get(`/api/v1/events/${created.id}`).set(auth('jogador'));
    expect(res.status).toBe(200);
    expectContract(res.body, C.event);
  });

  it('GET /events/:id inexistente: 404', async () => {
    const res = await request(app).get(`/api/v1/events/${MISSING_ID}`).set(auth('jogador'));
    expect(res.status).toBe(404);
    expectContract(res.body, C.error);
    expect(res.body.error).toBe('EVENT_NOT_FOUND');
  });

  it('GET /events/:id com id inválido: 400', async () => {
    const res = await request(app).get('/api/v1/events/nao-e-uuid').set(auth('jogador'));
    expect(res.status).toBe(400);
    expectContract(res.body, C.error);
  });

  it('POST /events inválido: 400', async () => {
    const res = await request(app).post('/api/v1/events').set(auth('organizador')).send({ sport: 'xadrez' });
    expect(res.status).toBe(400);
    expectContract(res.body, C.error);
  });

  it('sem token: 401', async () => {
    const res = await request(app).get('/api/v1/events');
    expect(res.status).toBe(401);
    expectContract(res.body, C.error);
  });

  it('token inválido: 401', async () => {
    const res = await request(app).get('/api/v1/events').set({ Authorization: 'Bearer abc.def.ghi' });
    expect(res.status).toBe(401);
    expectContract(res.body, C.error);
  });
});

describe('entrar, sair e lista de espera', () => {
  it('POST /events/:id/join e /leave', async () => {
    const ev = await createEvent('organizador', { dateTime: new Date(Date.now() + 5 * DAY).toISOString() });
    const join = await request(app).post(`/api/v1/events/${ev.id}/join`).set(auth('jogador'));
    expect(join.status).toBe(200);
    expectContract(join.body, C.eventAction);
    expect(join.body.event.participants.map(p => p.userId)).toContain(users.jogador.id);

    const again = await request(app).post(`/api/v1/events/${ev.id}/join`).set(auth('jogador'));
    expect(again.status).toBe(400);
    expectContract(again.body, C.error);

    const leave = await request(app).post(`/api/v1/events/${ev.id}/leave`).set(auth('jogador'));
    expect(leave.status).toBe(200);
    expectContract(leave.body, C.leaveResult);
    expect(leave.body.penalty).toBe(false);
  });

  it('POST e DELETE /events/:id/waitlist (jogo lotado)', async () => {
    const ev = await createEvent('organizador', { totalPlayers: 2, dateTime: new Date(Date.now() + 6 * DAY).toISOString() });
    expect((await request(app).post(`/api/v1/events/${ev.id}/join`).set(auth('jogador'))).status).toBe(200);

    const full = await request(app).post(`/api/v1/events/${ev.id}/join`).set(auth('outro'));
    expect(full.status).toBe(400);
    expectContract(full.body, C.error);
    expect(full.body.error).toBe('EVENT_FULL');

    const wait = await request(app).post(`/api/v1/events/${ev.id}/waitlist`).set(auth('outro'));
    expect(wait.status).toBe(200);
    expectContract(wait.body, C.eventAction);
    expect(wait.body.event.waitlist.map(w => w.userId)).toEqual([users.outro.id]);

    const out = await request(app).delete(`/api/v1/events/${ev.id}/waitlist`).set(auth('outro'));
    expect(out.status).toBe(200);
    expectContract(out.body, C.eventAction);
    expect(out.body.event.waitlist).toEqual([]);
  });
});

describe('usuários', () => {
  it('GET /users/:id do próprio perfil traz os campos privados', async () => {
    const res = await request(app).get(`/api/v1/users/${users.organizador.id}`).set(auth('organizador'));
    expect(res.status).toBe(200);
    expectContract(res.body, C.selfUser);
    expectContract(res.body, C.user.keys({ organizer: C.user.extract('organizer').required() }));
  });

  it('GET /users/:id de outra pessoa não traz nada privado', async () => {
    const res = await request(app).get(`/api/v1/users/${users.organizador.id}`).set(auth('jogador'));
    expect(res.status).toBe(200);
    expectContract(res.body, C.publicUser);
  });

  it('GET /users/:id inexistente: 404', async () => {
    const res = await request(app).get(`/api/v1/users/${MISSING_ID}`).set(auth('jogador'));
    expect(res.status).toBe(404);
    expectContract(res.body, C.error);
  });

  it('GET /users/me/penalties devolve o PenaltySummary', async () => {
    const res = await request(app).get('/api/v1/users/me/penalties').set(auth('jogador'));
    expect(res.status).toBe(200);
    expectContract(res.body, C.penaltySummary);
  });

  it('GET /users/:id/events devolve { data: PanelinhaEvent[] }', async () => {
    const res = await request(app).get(`/api/v1/users/${users.organizador.id}/events`).set(auth('organizador'));
    expect(res.status).toBe(200);
    expectContract(res.body, C.userEvents);
    expect(res.body.data.length).toBeGreaterThan(0);
  });
});

describe('avaliações', () => {
  let ev;

  beforeAll(async () => {
    ev = await createEvent('organizador', { dateTime: new Date(Date.now() + 7 * DAY).toISOString() });
    expect((await request(app).post(`/api/v1/events/${ev.id}/join`).set(auth('jogador'))).status).toBe(200);
    // o jogo "já aconteceu": só dá pra avaliar depois do fim
    await Event.updateOne({ event_id: ev.id }, { $set: { dateTime: new Date(Date.now() - 2 * DAY) } });
  });

  it('POST /feedback devolve Feedback + revealed; o par revela as duas', async () => {
    const first = await request(app).post('/api/v1/feedback').set(auth('jogador')).send({
      toUserId: users.organizador.id, eventId: ev.id, rating: 5, tags: ['punctual'], comment: 'Jogo bom',
    });
    expect(first.status).toBe(201);
    expectContract(first.body, C.createdFeedback);
    expect(first.body.revealed).toBe(false);

    const second = await request(app).post('/api/v1/feedback').set(auth('organizador')).send({
      toUserId: users.jogador.id, eventId: ev.id, rating: 4, tags: [], comment: '',
    });
    expect(second.status).toBe(201);
    expectContract(second.body, C.createdFeedback);
    expect(second.body.revealed).toBe(true);
  });

  it('POST /feedback repetido: 400', async () => {
    const res = await request(app).post('/api/v1/feedback').set(auth('jogador')).send({
      toUserId: users.organizador.id, eventId: ev.id, rating: 3,
    });
    expect(res.status).toBe(400);
    expectContract(res.body, C.error);
  });

  it('POST /feedback inválido: 400', async () => {
    const res = await request(app).post('/api/v1/feedback').set(auth('jogador')).send({ rating: 9 });
    expect(res.status).toBe(400);
    expectContract(res.body, C.error);
  });

  it('GET /feedback/:userId devolve lista paginada de Feedback', async () => {
    const res = await request(app).get(`/api/v1/feedback/${users.organizador.id}?limit=100`).set(auth('outro'));
    expect(res.status).toBe(200);
    expectContract(res.body, C.paginated(C.feedback));
    expect(res.body.data).toHaveLength(1);
  });

  it('GET /feedback/given/:eventId devolve { ratedUserIds }', async () => {
    const res = await request(app).get(`/api/v1/feedback/given/${ev.id}`).set(auth('jogador'));
    expect(res.status).toBe(200);
    expectContract(res.body, C.ratedUserIds);
    expect(res.body.ratedUserIds).toEqual([users.organizador.id]);
  });

  it('GET /users/:id depois das avaliações: etiquetas no formato certo', async () => {
    const res = await request(app).get(`/api/v1/users/${users.organizador.id}`).set(auth('jogador'));
    expect(res.status).toBe(200);
    expectContract(res.body, C.publicUser);
    expect(res.body.ratingCount).toBe(1);
  });
});
