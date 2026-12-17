/**
 * Agendador simples: roda os jobs a cada minuto dentro da própria API.
 * Com mais de uma instância, uma trava no Mongo (coleção jobLocks) garante que
 * só uma roda cada ciclo. Os jobs ainda reivindicam cada evento com uma marca
 * atômica, então mesmo sem a trava ninguém repetiria avisos nem punições.
 */
const os = require('os');
const { randomUUID } = require('crypto');

const INTERVAL_MS = 60 * 1000;
// se a instância morrer no meio do ciclo, outra assume depois disso
const LOCK_TTL_MS = 5 * 60 * 1000;
const OWNER = `${os.hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`;

/** Roda `fn` só se conseguir a trava `name`; devolve false se outra instância está com ela. */
async function runLocked(locks, name, fn, { owner = OWNER, ttlMs = LOCK_TTL_MS } = {}) {
  if (!(await locks.acquire(name, owner, ttlMs))) return false;
  try {
    await fn();
  } finally {
    await locks.release(name, owner).catch(err => console.error(`[Jobs] Falha ao soltar a trava ${name}:`, err.message));
  }
  return true;
}

function startScheduler(container, { intervalMs = INTERVAL_MS } = {}) {
  if (process.env.DISABLE_JOBS === '1') {
    console.log('[Jobs] Desligados (DISABLE_JOBS=1)');
    return () => {};
  }
  const locks = container.resolve('jobLockRepository');
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runLocked(locks, 'scheduled-jobs', () => container.resolve('runScheduledJobsOperation').execute(new Date()));
    } catch (err) {
      console.error('[Jobs] Falha no ciclo:', err.message);
    } finally {
      running = false;
    }
  };

  runLocked(locks, 'legacy-migration', () => container.resolve('migrateLegacyDataOperation').execute())
    .catch(err => console.error('[Migração] Falhou:', err.message))
    .finally(tick);
  const timer = setInterval(tick, intervalMs);
  timer.unref?.();
  return () => clearInterval(timer);
}

module.exports = { startScheduler, runLocked };
