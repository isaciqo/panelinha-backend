/**
 * Agendador simples: roda os jobs a cada minuto dentro da própria API.
 * Os jobs reivindicam cada evento com uma marca atômica, então rodar em mais
 * de uma instância não duplica avisos nem punições.
 */
const INTERVAL_MS = 60 * 1000;

function startScheduler(container, { intervalMs = INTERVAL_MS } = {}) {
  if (process.env.DISABLE_JOBS === '1') {
    console.log('[Jobs] Desligados (DISABLE_JOBS=1)');
    return () => {};
  }
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await container.resolve('runScheduledJobsOperation').execute(new Date());
    } catch (err) {
      console.error('[Jobs] Falha no ciclo:', err.message);
    } finally {
      running = false;
    }
  };

  container.resolve('migrateLegacyDataOperation').execute()
    .catch(err => console.error('[Migração] Falhou:', err.message))
    .finally(tick);
  const timer = setInterval(tick, intervalMs);
  timer.unref?.();
  return () => clearInterval(timer);
}

module.exports = { startScheduler };
