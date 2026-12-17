/**
 * Teste de carga: sobe a API de verdade (node app.js) com um Mongo de teste, cria dados,
 * faz login e mede as rotas principais com o autocannon.
 *
 *   npm run perf
 *   TEST_MONGODB_URI=mongodb://127.0.0.1:27018 npm run perf   (Mongo do Docker; banco temporário)
 *
 * Variáveis: PERF_P99_MS (limite do p99, padrão 300), PERF_DURATION (s, padrão 10),
 * PERF_CONNECTIONS (padrão 10), PERF_EVENTS (jogos criados, padrão 5000),
 * PERF_WARMUP (s de aquecimento por rota, fora da medição; padrão 2).
 * Sai com código 1 se houver erro, resposta não-2xx ou p99 acima do limite.
 */
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');
const { randomUUID } = require('crypto');
const mongoose = require('mongoose');
const autocannon = require('autocannon');
const { startTestMongo } = require('../tests/support/testMongo');
const { normalizeSearch } = require('../src/app/utils/escape');

const ROOT = path.resolve(__dirname, '..');
const P99_LIMIT = Number(process.env.PERF_P99_MS) || 300;
const DURATION = Number(process.env.PERF_DURATION) || 10;
const CONNECTIONS = Number(process.env.PERF_CONNECTIONS) || 10;
const N_EVENTS = Number(process.env.PERF_EVENTS) || 5000;
const WARMUP = process.env.PERF_WARMUP !== undefined ? Number(process.env.PERF_WARMUP) : 2;
const PASSWORD = 'Quadra#Teste2026';
const DAY = 24 * 60 * 60 * 1000;
const CITIES = ['São Paulo', 'Rio de Janeiro', 'Belo Horizonte', 'Curitiba', 'Porto Alegre', 'Salvador', 'Recife', 'Goiânia', 'Florianópolis', 'Cuiabá'];
const SPORTS = ['volleyball', 'football', 'basketball', 'tennis'];

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

async function waitReady(base, child, timeoutMs = 60000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (child.exitCode !== null) throw new Error(`a API saiu com código ${child.exitCode}`);
    try {
      const res = await fetch(`${base}/api/v1/events`);
      if (res.status === 401) return;
    } catch {
      // ainda subindo
    }
    await new Promise(r => setTimeout(r, 300));
  }
  throw new Error('a API não respondeu a tempo');
}

async function api(base, method, route, body, token) {
  const res = await fetch(`${base}/api/v1${route}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${route}: ${res.status} ${JSON.stringify(json)}`);
  return json;
}

/** Jogos futuros espalhados por cidades e esportes; o usuário do teste está em alguns. */
async function seedEvents(Event, me) {
  const now = Date.now();
  const docs = [];
  for (let i = 0; i < N_EVENTS; i++) {
    const city = CITIES[i % CITIES.length];
    const creatorId = randomUUID();
    const participants = [{ userId: creatorId, userName: 'Organizador', joinedAt: new Date(now) }];
    for (let k = 0; k < (i % 9); k++) participants.push({ userId: randomUUID(), userName: `Jogador ${k}`, joinedAt: new Date(now) });
    if (i % 50 === 0) participants.push({ userId: me.id, userName: me.name, joinedAt: new Date(now) });
    docs.push({
      event_id: randomUUID(),
      sport: SPORTS[i % SPORTS.length],
      customSport: '',
      totalPlayers: 12,
      minPlayers: null,
      minDeadlineHours: 3,
      duration: 90,
      clubName: `Quadra ${i}`,
      location: 'Rua do Teste, 1',
      city,
      cityNormalized: normalizeSearch(city),
      // passados (30%) e futuros (até 60 dias)
      dateTime: new Date(now + ((i * 7919) % (90 * 24)) * 60 * 60 * 1000 - 30 * DAY),
      pricePerPerson: 20,
      preFilledPlayers: 0,
      skillLevel: '',
      creatorId,
      creatorName: 'Organizador',
      status: i % 10 === 0 ? 'confirmed' : 'open',
      participants,
      waitlist: [],
      kickedUsers: [],
      createdAt: new Date(now),
      updatedAt: new Date(now),
    });
  }
  for (let i = 0; i < docs.length; i += 2000) await Event.collection.insertMany(docs.slice(i, i + 2000));
  return docs.find(d => d.dateTime.getTime() > now).event_id;
}

async function run(name, url, headers) {
  // aquecimento (JIT, pool de conexões, cache do Mongo) não entra no resultado
  if (WARMUP > 0) await autocannon({ url, headers, connections: CONNECTIONS, duration: WARMUP });
  return new Promise((resolve, reject) => {
    autocannon({ url, headers, connections: CONNECTIONS, duration: DURATION }, (err, r) => {
      if (err) return reject(err);
      resolve({
        rota: name,
        'req/s': Math.round(r.requests.average),
        'p50 ms': r.latency.p50,
        'p97.5 ms': r.latency.p97_5,
        'p99 ms': r.latency.p99,
        total: r.requests.total,
        erros: r.errors + r.timeouts,
        'não-2xx': r.non2xx,
      });
    });
  });
}

async function main() {
  const mongo = await startTestMongo('panelinha_perf_');
  let child;
  let ok = false;
  try {
    // índices antes de subir a API (o autoIndex do app criaria em segundo plano)
    await mongoose.connect(mongo.uri);
    const Event = require('../src/database/models/event/eventModel');
    await Promise.all(mongoose.modelNames().map(n => mongoose.model(n).init()));

    const port = await freePort();
    const base = `http://127.0.0.1:${port}`;
    child = spawn(process.execPath, ['app.js'], {
      cwd: ROOT,
      env: {
        ...process.env,
        PORT: String(port),
        MONGODB_URI: mongo.uri,
        DISABLE_JOBS: '1',
        DISABLE_RATE_LIMIT: '1',
        NODE_ENV: 'test',
        JWT_SECRET: process.env.JWT_SECRET || 'segredo-do-teste-de-carga-com-mais-de-32-caracteres',
      },
      // o log de cada requisição iria para cá; só o stderr interessa se a API cair
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let stderr = '';
    child.stderr.on('data', d => { stderr = (stderr + d).slice(-4000); });
    child.on('exit', code => {
      if (!ok && code) console.error(`[perf] API saiu com código ${code}\n${stderr}`);
    });
    await waitReady(base, child);

    const reg = await api(base, 'POST', '/auth/register', {
      name: 'Carga Teste', email: `carga-${Date.now()}@exemplo.com.br`, password: PASSWORD, city: 'São Paulo', acceptGuidelines: true,
    });
    const { token, user } = await api(base, 'POST', '/auth/login', { email: reg.user.email, password: PASSWORD });
    const t0 = Date.now();
    const eventId = await seedEvents(Event, user);
    console.log(`[perf] ${N_EVENTS} jogos criados em ${Date.now() - t0} ms; ${CONNECTIONS} conexões, ${DURATION}s por rota, limite p99 ${P99_LIMIT} ms\n`);

    const headers = { Authorization: `Bearer ${token}` };
    const routes = [
      ['GET /events', `${base}/api/v1/events`],
      ['GET /events?city=sao paulo', `${base}/api/v1/events?city=sao%20paulo`],
      ['GET /events?city=cuiaba&sport=tennis', `${base}/api/v1/events?city=cuiaba&sport=tennis`],
      ['GET /events/:id', `${base}/api/v1/events/${eventId}`],
      ['GET /users/:id/events (meus jogos)', `${base}/api/v1/users/${user.id}/events`],
      ['GET /users/me/penalties', `${base}/api/v1/users/me/penalties`],
    ];
    const results = [];
    for (const [name, url] of routes) results.push(await run(name, url, headers));
    console.table(results);

    const failures = results.filter(r => r.erros > 0 || r['não-2xx'] > 0 || r['p99 ms'] > P99_LIMIT);
    for (const f of failures) {
      console.error(`[perf] FALHOU ${f.rota}: erros=${f.erros} não-2xx=${f['não-2xx']} p99=${f['p99 ms']}ms (limite ${P99_LIMIT}ms)`);
    }
    if (failures.length === 0) console.log('[perf] OK: sem erros e p99 dentro do limite');
    ok = true;
    process.exitCode = failures.length ? 1 : 0;
  } finally {
    ok = true;
    if (child && child.exitCode === null) child.kill();
    await mongoose.disconnect().catch(() => {});
    await mongo.stop();
  }
}

main().catch(err => {
  console.error('[perf]', err);
  process.exit(1);
});
