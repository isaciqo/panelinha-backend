require('dotenv').config();
const connectDatabase = require('./src/database/connection');
const container = require('./src/interfaces/http/container');
const createApp = require('./src/interfaces/http/createApp');
const EmailService = require('./src/app/services/EmailService');
const { swaggerEnabled } = require('./src/interfaces/http/httpConfig');
const { startScheduler } = require('./src/app/jobs/scheduler');

const PORT = process.env.PORT || 3000;

// Configuração (TRUST_PROXY, CORS_ORIGIN, limites, Swagger): ver createApp e .env.example
const app = createApp(container);

if (require.main === module) {
  EmailService.checkConfig();
  connectDatabase().then(async () => {
    // Migração única: palavras do nome para a busca de pessoas
    try {
      const filled = await container.resolve('userRepository').backfillNameTokens();
      if (filled) console.log(`[Migração] nameTokens preenchido para ${filled} usuário(s)`);
    } catch (err) {
      console.error('[Migração] nameTokens falhou:', err.message);
    }
    // Migração única: cidade normalizada dos jogos antigos (a busca por cidade depende dela).
    // Roda aqui também, e não só no agendador, pra valer mesmo com DISABLE_JOBS=1.
    try {
      const cities = await container.resolve('eventRepository').backfillCityNormalized();
      if (cities) console.log(`[Migração] cityNormalized preenchido em ${cities} jogo(s)`);
    } catch (err) {
      console.error('[Migração] cityNormalized falhou:', err.message);
    }
    // lembretes, cancelamento por mínimo, presença, pagamentos e avaliações cegas
    startScheduler(container);
    app.listen(PORT, () => {
      console.log(`Panelinha API running on port ${PORT}`);
      if (swaggerEnabled()) console.log(`Swagger docs: http://localhost:${PORT}/api-docs`);
    });
  });
}

module.exports = app;
