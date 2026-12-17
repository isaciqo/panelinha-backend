/**
 * Trava distribuída dos jobs, contra um Mongo de verdade.
 * Com TEST_MONGODB_URI usa esse servidor (banco temporário); sem ela, o mongodb-memory-server.
 */
const mongoose = require('mongoose');
const { startTestMongo, mongoOptions } = require('../support/testMongo');
const JobLockRepository = require('../../src/infrastructure/repositories/jobLock/JobLockRepository');
const JobLock = require('../../src/database/models/jobLock/jobLockModel');
const { runLocked } = require('../../src/app/jobs/scheduler');

jest.setTimeout(120000);

let mongod;
const locks = new JobLockRepository();

beforeAll(async () => {
  mongod = await startTestMongo('panelinha_contract_unit_');
  await mongoose.connect(mongod.uri, mongoOptions);
  await JobLock.init();
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

beforeEach(() => JobLock.deleteMany({}));

describe('JobLockRepository', () => {
  it('duas instâncias tentando ao mesmo tempo: só uma pega (trava ainda não existe)', async () => {
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) => locks.acquire('jobs', `inst-${i}`, 60000)),
    );
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await JobLock.countDocuments({ name: 'jobs' })).toBe(1);
  });

  it('duas instâncias tentando ao mesmo tempo: só uma pega (trava expirada)', async () => {
    await JobLock.create({ name: 'jobs', owner: 'morta', lockedUntil: new Date(Date.now() - 1000) });
    const [a, b] = await Promise.all([locks.acquire('jobs', 'a', 60000), locks.acquire('jobs', 'b', 60000)]);
    expect([a, b].filter(Boolean)).toHaveLength(1);
    const doc = await JobLock.findOne({ name: 'jobs' }).lean();
    expect(['a', 'b']).toContain(doc.owner);
  });

  it('trava valendo não pode ser pega por outra instância', async () => {
    expect(await locks.acquire('jobs', 'a', 60000)).toBe(true);
    expect(await locks.acquire('jobs', 'b', 60000)).toBe(false);
  });

  it('trava expirada (instância morreu) pode ser pega', async () => {
    const t0 = new Date();
    expect(await locks.acquire('jobs', 'a', 1000, t0)).toBe(true);
    expect(await locks.acquire('jobs', 'b', 1000, new Date(t0.getTime() + 500))).toBe(false);
    expect(await locks.acquire('jobs', 'b', 1000, new Date(t0.getTime() + 1500))).toBe(true);
    expect((await JobLock.findOne({ name: 'jobs' }).lean()).owner).toBe('b');
  });

  it('soltar libera para a próxima; só o dono solta', async () => {
    await locks.acquire('jobs', 'a', 60000);
    expect(await locks.release('jobs', 'b')).toBe(false);
    expect(await locks.acquire('jobs', 'b', 60000)).toBe(false);
    expect(await locks.release('jobs', 'a')).toBe(true);
    expect(await locks.acquire('jobs', 'b', 60000)).toBe(true);
  });

  it('travas com nomes diferentes não se atrapalham', async () => {
    expect(await locks.acquire('jobs', 'a', 60000)).toBe(true);
    expect(await locks.acquire('migracao', 'b', 60000)).toBe(true);
  });
});

describe('runLocked (ciclo do agendador)', () => {
  it('com duas instâncias no mesmo instante, o ciclo roda uma vez só', async () => {
    let runs = 0;
    const work = async () => {
      runs++;
      await new Promise(r => setTimeout(r, 50));
    };
    const ran = await Promise.all([
      runLocked(locks, 'scheduled-jobs', work, { owner: 'a' }),
      runLocked(locks, 'scheduled-jobs', work, { owner: 'b' }),
    ]);
    expect(runs).toBe(1);
    expect(ran.filter(Boolean)).toHaveLength(1);
    // soltou no fim: o próximo ciclo pode rodar
    expect(await runLocked(locks, 'scheduled-jobs', work, { owner: 'b' })).toBe(true);
    expect(runs).toBe(2);
  });

  it('solta a trava mesmo se o ciclo falhar', async () => {
    await expect(runLocked(locks, 'scheduled-jobs', async () => { throw new Error('falhou'); }, { owner: 'a' }))
      .rejects.toThrow('falhou');
    expect(await locks.acquire('scheduled-jobs', 'b', 60000)).toBe(true);
  });
});
