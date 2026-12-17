/**
 * Mede o plano das consultas principais com explain("executionStats") num Mongo em memória.
 *
 *   node scripts/explain-queries.js            (20k jogos, 5k usuários)
 *   EVENTS=50000 USERS=10000 node scripts/explain-queries.js
 *   JSON=1 node scripts/explain-queries.js     (saída em JSON, para comparar antes/depois)
 *
 * Usa os models de verdade (com os índices declarados neles).
 * Com TEST_MONGODB_URI (ex.: Docker) usa esse Mongo num banco temporário, apagado no fim;
 * sem ela, sobe um mongodb-memory-server (baixa o mongod na primeira vez).
 */
const { randomUUID } = require('crypto');
const mongoose = require('mongoose');
const { startTestMongo } = require('../tests/support/testMongo');

const Event = require('../src/database/models/event/eventModel');
const Participation = require('../src/database/models/participation/participationModel');
const Feedback = require('../src/database/models/feedback/feedbackModel');
const Penalty = require('../src/database/models/penalty/penaltyModel');
const { normalizeSearch, accentInsensitiveRegex, escapeRegex } = require('../src/app/utils/escape');
const R = require('../src/app/utils/rules');

const N_EVENTS = Number(process.env.EVENTS) || 20000;
const N_USERS = Number(process.env.USERS) || 5000;
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const MINUTE = 60 * 1000;

const CITIES = [
  'São Paulo', 'Rio de Janeiro', 'Belo Horizonte', 'Curitiba', 'Porto Alegre', 'Salvador', 'Recife',
  'Fortaleza', 'Brasília', 'Goiânia', 'Florianópolis', 'Vitória', 'Natal', 'João Pessoa', 'Maceió',
  'Aracaju', 'Teresina', 'São Luís', 'Belém', 'Manaus', 'Campinas', 'Santos', 'São José dos Campos',
  'Ribeirão Preto', 'Uberlândia', 'Londrina', 'Joinville', 'Niterói', 'Sorocaba', 'Cuiabá',
];
const SPORTS = ['volleyball', 'football', 'basketball', 'tennis', 'other'];

// gerador simples e determinístico: rodadas diferentes medem os mesmos dados
let seed = 42;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = arr => arr[Math.floor(rand() * arr.length)];
// cidades com peso: as grandes concentram mais jogos (como na vida real)
const pickCity = () => CITIES[Math.min(Math.floor(Math.pow(rand(), 2) * CITIES.length), CITIES.length - 1)];

async function seedData(now) {
  const userIds = Array.from({ length: N_USERS }, () => randomUUID());
  await mongoose.connection.collection('users').insertMany(userIds.map((user_id, i) => ({
    user_id, name: `Jogador ${i}`, email: `j${i}@exemplo.com`, password: 'x', createdAt: now, updatedAt: now,
  })));

  const events = [];
  const participations = [];
  const feedbacks = [];
  const penalties = [];
  for (let i = 0; i < N_EVENTS; i++) {
    // de 180 dias atrás até 60 dias à frente
    const dateTime = new Date(now.getTime() + Math.floor((rand() * 240 - 180) * DAY));
    const past = dateTime < now;
    const totalPlayers = 4 + Math.floor(rand() * 18);
    const creatorId = pick(userIds);
    const n = Math.min(totalPlayers, 1 + Math.floor(rand() * totalPlayers));
    const roster = new Set([creatorId]);
    while (roster.size < n) roster.add(pick(userIds));
    const city = pickCity();
    const r = rand();
    const status = r < 0.08 ? 'cancelled' : (past || r < 0.3 ? 'confirmed' : 'open');
    const event_id = randomUUID();
    const duration = pick([60, 90, 120]);
    const ended = dateTime.getTime() + duration * MINUTE < now.getTime();
    const participants = [...roster].map(userId => ({
      userId, userName: 'x', joinedAt: dateTime, paidAt: past && rand() < 0.9 ? dateTime : null, absentAt: null,
      absenceConfirmations: [],
    }));
    events.push({
      event_id, sport: pick(SPORTS), customSport: '', totalPlayers, minPlayers: rand() < 0.2 ? 4 : null,
      minDeadlineHours: 3, duration, clubName: `Quadra ${i % 500}`, location: 'Rua A, 1', city,
      cityNormalized: normalizeSearch(city), dateTime, pricePerPerson: rand() < 0.6 ? 20 : 0, preFilledPlayers: 0,
      skillLevel: '', creatorId, creatorName: 'x', status, participants, waitlist: [], kickedUsers: [],
      // os jobs já passaram pelos jogos antigos
      reminderSentAt: dateTime.getTime() - now.getTime() < DAY ? new Date(dateTime.getTime() - DAY) : null,
      settledAt: ended && dateTime.getTime() + DAY < now.getTime() ? new Date(dateTime.getTime() + DAY) : null,
      unpaidCheckedAt: ended && dateTime.getTime() + 8 * DAY < now.getTime() ? new Date(dateTime.getTime() + 8 * DAY) : null,
      createdAt: new Date(dateTime.getTime() - 7 * DAY), updatedAt: now,
    });
    for (const p of participants) {
      participations.push({
        participation_id: randomUUID(), userId: p.userId, eventId: event_id, joinedAt: dateTime,
        leftAt: null, penalty: false, penaltyId: null, wildcard: false, kickReason: null,
      });
    }
    if (ended && status !== 'cancelled' && participants.length > 1 && rand() < 0.5) {
      const [a, b] = participants;
      const revealedAt = rand() < 0.9 ? new Date(dateTime.getTime() + 2 * DAY) : null;
      for (const [from, to] of [[a, b], [b, a]]) {
        feedbacks.push({
          feedback_id: randomUUID(), fromUserId: from.userId, fromUserName: 'x', toUserId: to.userId,
          eventId: event_id, rating: 1 + Math.floor(rand() * 5), tags: rand() < 0.5 ? ['punctual'] : [],
          comment: '', revealAt: new Date(dateTime.getTime() + 7 * DAY), revealedAt,
          createdAt: new Date(dateTime.getTime() + DAY), updatedAt: now,
        });
      }
    }
    if (rand() < 0.15) {
      penalties.push({
        penalty_id: randomUUID(), userId: pick(participants).userId, eventId: event_id,
        type: pick(['late_leave', 'no_show', 'unpaid']), points: 2, reason: 'seed',
        voidedAt: rand() < 0.3 ? now : null, createdAt: dateTime, updatedAt: now,
      });
    }
  }
  // penalidade/kick ligadas à participação (para as consultas por penaltyId e por jogo)
  for (let i = 0; i < participations.length; i += 50) {
    participations[i].penaltyId = penalties[i % penalties.length]?.penalty_id || null;
    if (i % 100 === 0) {
      participations[i].kickReason = 'other';
      participations[i].leftAt = now;
    }
  }

  const insert = async (Model, docs) => {
    for (let i = 0; i < docs.length; i += 5000) {
      await Model.collection.insertMany(docs.slice(i, i + 5000), { ordered: false });
    }
  };
  await insert(Event, events);
  await insert(Participation, participations);
  await insert(Feedback, feedbacks);
  await insert(Penalty, penalties);
  return {
    userIds, events, counts: {
      events: events.length, participations: participations.length, feedbacks: feedbacks.length, penalties: penalties.length,
    },
  };
}

/** Filtro de cidade igual ao do EventRepository (campo normalizado quando o model tem). */
function cityFilter(city) {
  if (Event.schema.path('cityNormalized')) {
    return { cityNormalized: { $regex: `^${escapeRegex(normalizeSearch(city))}` } };
  }
  return { city: { $regex: accentInsensitiveRegex(city), $options: 'i' } };
}

function listQuery(now, { city, sport, day } = {}) {
  const q = { status: { $in: ['open', 'confirmed'] } };
  if (sport) q.sport = sport;
  if (city) Object.assign(q, cityFilter(city));
  q.dateTime = { $gte: now };
  if (day) {
    q.dateTime = { $gte: day, $lte: new Date(day.getTime() + DAY - 1) };
  }
  return q;
}

const END_EXPR = { $add: ['$dateTime', { $multiply: [{ $ifNull: ['$duration', 60] }, MINUTE] }] };

/** Resumo do plano: estágios, índice, chaves/documentos examinados x devolvidos, tempo. */
function summarize(explain) {
  const stats = explain.executionStats;
  const stages = [];
  const indexes = new Set();
  const walk = node => {
    if (!node) return;
    stages.push(node.stage);
    if (node.indexName) indexes.add(node.indexName);
    if (node.inputStage) walk(node.inputStage);
    (node.inputStages || []).forEach(walk);
  };
  walk(explain.queryPlanner.winningPlan.queryPlan || explain.queryPlanner.winningPlan);
  return {
    plan: [...new Set(stages)].join('>'),
    index: [...indexes].join(',') || '-',
    keys: stats.totalKeysExamined,
    docs: stats.totalDocsExamined,
    n: stats.nReturned,
    ms: stats.executionTimeMillis,
  };
}

async function explainFind(Model, filter, { sort, skip, limit, select } = {}) {
  let cursor = Model.collection.find(filter);
  if (select) cursor = cursor.project(select);
  if (sort) cursor = cursor.sort(sort);
  if (skip) cursor = cursor.skip(skip);
  if (limit) cursor = cursor.limit(limit);
  return summarize(await cursor.explain('executionStats'));
}

async function main() {
  const mongod = await startTestMongo('panelinha_perf_explain_');
  try {
    await mongoose.connect(mongod.uri, { autoIndex: false });
    const now = new Date();
    const t0 = Date.now();
    const { userIds, events, counts } = await seedData(now);
    for (const M of [Event, Participation, Feedback, Penalty]) await M.syncIndexes();
    const seedMs = Date.now() - t0;

    // personagens: alguém muito ativo, um jogo futuro aberto e um jogo antigo
    const activity = new Map();
    for (const e of events) for (const p of e.participants) activity.set(p.userId, (activity.get(p.userId) || 0) + 1);
    const busyUser = [...activity.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const top = list => [...list.reduce((m, k) => m.set(k, (m.get(k) || 0) + 1), new Map()).entries()].sort((a, b) => b[1] - a[1])[0][0];
    // quem mais organiza e quem mais tem pontos
    const organizer = top(events.map(e => e.creatorId));
    const penalized = top((await Penalty.collection.find({}, { projection: { userId: 1 } }).toArray()).map(p => p.userId));
    const future = events.find(e => e.status === 'open' && e.dateTime > now);
    const someone = userIds.find(u => !future.participants.some(p => p.userId === u));
    const somePenalty = await Penalty.collection.findOne({ type: 'late_leave' });
    const anyFeedback = await Feedback.collection.findOne({ revealedAt: { $ne: null } });
    const tomorrow = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 3));

    const queries = [
      ['lista padrão (open,confirmed, futuros, pág. 1)', () => explainFind(Event, listQuery(now), { sort: { dateTime: 1 }, limit: 20 })],
      ['lista padrão: count', () => explainFind(Event, listQuery(now), { select: { _id: 1 } })],
      ['lista pág. 10', () => explainFind(Event, listQuery(now), { sort: { dateTime: 1 }, skip: 180, limit: 20 })],
      ['lista cidade "sao paulo"', () => explainFind(Event, listQuery(now, { city: 'sao paulo' }), { sort: { dateTime: 1 }, limit: 20 })],
      ['lista cidade "sao paulo": count', () => explainFind(Event, listQuery(now, { city: 'sao paulo' }), { select: { _id: 1 } })],
      ['lista cidade pequena "cuiaba"', () => explainFind(Event, listQuery(now, { city: 'cuiaba' }), { sort: { dateTime: 1 }, limit: 20 })],
      ['lista esporte', () => explainFind(Event, listQuery(now, { sport: 'tennis' }), { sort: { dateTime: 1 }, limit: 20 })],
      ['lista dia', () => explainFind(Event, listQuery(now, { day: tomorrow }), { sort: { dateTime: 1 }, limit: 20 })],
      ['lista cidade+esporte+dia', () => explainFind(Event, listQuery(now, { city: 'São Paulo', sport: 'football', day: tomorrow }), { sort: { dateTime: 1 }, limit: 20 })],
      ['meus jogos ($or criador/participante)', () => explainFind(Event, { $or: [{ creatorId: organizer }, { 'participants.userId': organizer }] }, { sort: { dateTime: -1 }, limit: 100 })],
      ['conflito de horário', () => explainFind(Event, {
        event_id: { $ne: future.event_id }, 'participants.userId': busyUser, status: { $in: ['open', 'confirmed'] },
        dateTime: { $lt: new Date(future.dateTime.getTime() + 2 * HOUR) },
        $expr: { $gt: [END_EXPR, future.dateTime] },
      }, { limit: 1 })],
      ['entrar no jogo (filtro do findOneAndUpdate)', () => explainFind(Event, {
        event_id: future.event_id, status: { $in: ['open'] }, dateTime: { $gt: now },
        'participants.userId': { $ne: someone }, kickedUsers: { $ne: someone },
        $expr: { $lt: [{ $add: [{ $size: '$participants' }, { $ifNull: ['$preFilledPlayers', 0] }] }, '$totalPlayers'] },
      }, { limit: 1 })],
      ['pendência de pagamento (findUnpaid)', () => explainFind(Event, {
        status: { $ne: 'cancelled' }, pricePerPerson: { $gt: 0 }, creatorId: { $ne: busyUser },
        participants: { $elemMatch: { userId: busyUser, paidAt: null, absentAt: null } },
        $expr: { $lt: [END_EXPR, now] },
      }, { limit: 20 })],
      ['organizador: jogos desde (findIdsByCreatorSince)', () => explainFind(Event, { creatorId: organizer, dateTime: { $gte: new Date(now.getTime() - 30 * DAY) } }, { select: { event_id: 1 } })],
      ['job: lembretes 24h', () => explainFind(Event, {
        status: { $in: ['open', 'confirmed'] }, reminderSentAt: null, dateTime: { $gt: now, $lte: new Date(now.getTime() + R.REMINDER_BEFORE_MS) },
      }, { limit: 1 })],
      ['job: cancelamento por mínimo', () => explainFind(Event, {
        status: 'open', minPlayers: { $ne: null },
        dateTime: process.env.NO_DATE_BOUND ? { $gt: now } : { $gt: now, $lte: new Date(now.getTime() + 48 * HOUR) },
        $expr: { $and: [
          { $lte: [{ $subtract: ['$dateTime', { $multiply: [{ $ifNull: ['$minDeadlineHours', 3] }, HOUR] }] }, now] },
          { $lt: [{ $add: [{ $size: '$participants' }, { $ifNull: ['$preFilledPlayers', 0] }] }, '$minPlayers'] },
        ] },
      }, { limit: 1 })],
      ['job: fechar presença', () => explainFind(Event, {
        status: { $ne: 'cancelled' }, settledAt: null,
        ...(process.env.NO_DATE_BOUND ? {} : { dateTime: { $lte: new Date(now.getTime() - R.ABSENCE_MARK_WINDOW_MS) } }),
        $expr: { $lte: [{ $add: [END_EXPR, R.ABSENCE_MARK_WINDOW_MS] }, now] },
      }, { limit: 1 })],
      ['job: cobrar pagamento', () => explainFind(Event, {
        status: { $ne: 'cancelled' }, pricePerPerson: { $gt: 0 }, unpaidCheckedAt: null,
        ...(process.env.NO_DATE_BOUND ? {} : { dateTime: { $lte: new Date(now.getTime() - R.UNPAID_AFTER_MS) } }),
        $expr: { $lte: [{ $add: [END_EXPR, R.UNPAID_AFTER_MS] }, now] },
      }, { limit: 1 })],
      ['job: revelar avaliações', () => explainFind(Feedback, { revealedAt: null, revealAt: { $ne: null, $lte: now } }, { limit: 500 })],
      ['avaliações recebidas (lista)', () => explainFind(Feedback, { toUserId: anyFeedback.toUserId, revealedAt: { $ne: null } }, { sort: { revealedAt: -1, createdAt: -1 }, limit: 20 })],
      ['avaliações: média recente', () => explainFind(Feedback, { toUserId: anyFeedback.toUserId, revealedAt: { $ne: null } }, { sort: { revealedAt: -1 }, limit: R.RECENT_RATINGS_FOR_AVERAGE })],
      ['avaliações dadas no jogo', () => explainFind(Feedback, { fromUserId: anyFeedback.fromUserId, eventId: anyFeedback.eventId })],
      ['pontos do usuário', () => explainFind(Penalty, { userId: penalized }, { sort: { createdAt: -1 }, limit: 100 })],
      ['saídas tardias ativas do jogo', () => explainFind(Penalty, { eventId: somePenalty.eventId, type: 'late_leave', voidedAt: null }, { sort: { createdAt: 1 } })],
      ['participação por penaltyId', () => explainFind(Participation, { penaltyId: somePenalty.penalty_id }, { limit: 1 })],
      ['remoções nos jogos do organizador', () => explainFind(Participation, {
        eventId: { $in: events.filter(e => e.creatorId === organizer).map(e => e.event_id) }, kickReason: { $ne: null }, leftAt: { $gte: new Date(now.getTime() - 30 * DAY) },
      })],
    ];

    const results = [];
    for (const [name, run] of queries) {
      await run(); // aquece o cache de planos
      results.push({ name, ...(await run()) });
    }

    const indexes = {};
    for (const M of [Event, Participation, Feedback, Penalty]) {
      indexes[M.modelName] = (await M.collection.indexes()).map(i => i.name);
    }

    if (process.env.JSON) {
      console.log(JSON.stringify({ counts, indexes, results }, null, 2));
      return;
    }
    console.log(`\nDados: ${Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(', ')} (seed + índices em ${seedMs} ms)`);
    for (const [model, names] of Object.entries(indexes)) console.log(`Índices ${model}: ${names.join(', ')}`);
    console.log('');
    console.table(results.map(r => ({
      consulta: r.name, plano: r.plan, indice: r.index, chaves: r.keys, docs: r.docs, devolvidos: r.n, ms: r.ms,
    })));
  } finally {
    await mongoose.disconnect();
    await mongod.stop();
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
