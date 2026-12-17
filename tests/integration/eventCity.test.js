/**
 * Busca por cidade com o campo normalizado (P6), contra um Mongo de verdade
 * (TEST_MONGODB_URI ou mongodb-memory-server).
 */
const { randomUUID } = require('crypto');
const mongoose = require('mongoose');
const { startTestMongo, mongoOptions } = require('../support/testMongo');
const Event = require('../../src/database/models/event/eventModel');
const EventRepository = require('../../src/infrastructure/repositories/event/EventRepository');
const MigrateLegacyDataOperation = require('../../src/app/operations/jobs/MigrateLegacyDataOperation');
const { normalizeSearch } = require('../../src/app/utils/escape');

jest.setTimeout(120000);

const DAY = 24 * 60 * 60 * 1000;
let mongod;
const repo = new EventRepository();

function eventData(overrides = {}) {
  return {
    event_id: randomUUID(),
    sport: 'football',
    totalPlayers: 10,
    duration: 60,
    clubName: 'Arena',
    location: 'Rua A, 1',
    city: 'São Paulo',
    dateTime: new Date(Date.now() + DAY),
    pricePerPerson: 0,
    creatorId: 'c',
    creatorName: 'C',
    participants: [{ userId: 'c', userName: 'C' }],
    ...overrides,
  };
}

const cities = async filter => (await repo.findAll({ city: filter })).data.map(e => e.city).sort();

beforeAll(async () => {
  mongod = await startTestMongo('panelinha_contract_unit_');
  await mongoose.connect(mongod.uri, mongoOptions);
  await Event.init();
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

beforeEach(() => Event.deleteMany({}));

describe('normalizeSearch', () => {
  it('tira acento, põe em minúscula e junta espaços', () => {
    expect(normalizeSearch('  SÃO   Paulo ')).toBe('sao paulo');
    expect(normalizeSearch('Goiânia')).toBe('goiania');
    expect(normalizeSearch('Florianópolis')).toBe('florianopolis');
    expect(normalizeSearch(undefined)).toBe('');
  });
});

describe('cityNormalized', () => {
  it('é gravado ao criar e ao editar a cidade', async () => {
    const created = await repo.create(eventData({ city: '  São   Paulo ' }));
    expect(created.cityNormalized).toBe('sao paulo');
    const updated = await repo.update(created.event_id, { city: 'Goiânia' });
    expect(updated.cityNormalized).toBe('goiania');
    await Event.updateOne({ event_id: created.event_id }, { $set: { city: 'Niterói' } });
    expect((await Event.findOne({ event_id: created.event_id }).lean()).cityNormalized).toBe('niteroi');
    // edição sem cidade não mexe no campo
    await repo.update(created.event_id, { clubName: 'Outra' });
    expect((await Event.findOne({ event_id: created.event_id }).lean()).cityNormalized).toBe('niteroi');
  });

  it('busca ignora acento, caixa e espaços, e aceita prefixo', async () => {
    await repo.create(eventData({ city: 'São Paulo' }));
    await repo.create(eventData({ city: 'São José dos Campos' }));
    await repo.create(eventData({ city: 'Rio de Janeiro' }));
    expect(await cities('sao paulo')).toEqual(['São Paulo']);
    expect(await cities('São Paulo')).toEqual(['São Paulo']);
    expect(await cities('  SAO   PAULO ')).toEqual(['São Paulo']);
    expect(await cities('sao pa')).toEqual(['São Paulo']);
    expect(await cities('são')).toEqual(['São José dos Campos', 'São Paulo']);
    expect(await cities('rio')).toEqual(['Rio de Janeiro']);
    expect(await cities('paulo')).toEqual([]);
    // caracteres de regex são tratados como texto
    expect(await cities('sao (paulo')).toEqual([]);
  });

  it('a listagem não devolve o campo interno', async () => {
    await repo.create(eventData());
    const { data } = await repo.findAll({ city: 'sao' });
    expect(data[0]).not.toHaveProperty('cityNormalized');
  });

  it('migração preenche jogos antigos uma vez só e remove o índice de texto', async () => {
    await Event.collection.createIndex({ city: 'text' }, { name: 'city_text' });
    await Event.collection.insertMany([
      { ...eventData({ city: 'Belém' }), status: 'open' },
      { ...eventData({ city: 'Maceió' }), status: 'open' },
    ]);
    const op = new MigrateLegacyDataOperation({
      feedbackRepository: { revealLegacy: async () => 0 },
      userRepository: { findLegacyRated: async () => [] },
      ratingService: { refresh: async () => {} },
      eventRepository: repo,
    });
    const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    const first = await op.execute();
    const second = await op.execute();
    logSpy.mockRestore();
    expect(first.cities).toBe(2);
    expect(first.droppedIndexes).toEqual(['city_text']);
    expect(second).toMatchObject({ cities: 0, droppedIndexes: [] });
    expect(await cities('belem')).toEqual(['Belém']);
    expect(await cities('maceio')).toEqual(['Maceió']);
  });
});
