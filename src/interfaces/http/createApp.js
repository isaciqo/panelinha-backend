const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const mongoose = require('mongoose');
const routerRegister = require('./presentation/RouterRegister');
const errorHandler = require('./middlewares/errorHandler');
const requestLogger = require('./middlewares/requestLogger');
const setupSwagger = require('./presentation/swagger');
const { generalLimiter, routeLimiters, rateLimitDisabled } = require('./middlewares/rateLimits');
const { parseTrustProxy, parseCorsOrigins, swaggerEnabled } = require('./httpConfig');

/** Checagem leve para o HEALTHCHECK do Docker / balanceador: sem login nem limite. */
const healthRoute = (req, res) => {
  const dbUp = mongoose.connection.readyState === 1;
  res.status(dbUp ? 200 : 503).json({ status: dbUp ? 'ok' : 'degraded', db: dbUp ? 'up' : 'down' });
};

/** Monta o app Express lendo a configuração do ambiente (env) na hora da chamada. */
function createApp(container, env = process.env) {
  const app = express();
  app.disable('x-powered-by');

  const trustProxy = parseTrustProxy(env.TRUST_PROXY);
  if (trustProxy !== undefined) app.set('trust proxy', trustProxy);

  app.use(helmet());
  app.use(cors({
    origin: parseCorsOrigins(env.CORS_ORIGIN, env.NODE_ENV),
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
    exposedHeaders: ['X-Request-Id'],
  }));
  app.use(compression());

  app.get('/health', healthRoute);
  // Antes do limite e do parser: 429 e JSON inválido também ganham log e id
  app.use(requestLogger);

  const limitsOff = rateLimitDisabled(env);
  if (limitsOff) console.warn('[RateLimit] Limites desligados (DISABLE_RATE_LIMIT=1, fora de produção)');
  else app.use(generalLimiter());

  app.use(express.json({ limit: '10kb' }));

  if (!limitsOff) {
    for (const [path, limiters] of routeLimiters()) app.post(path, ...limiters);
  }

  if (swaggerEnabled(env)) setupSwagger(app);
  routerRegister(app, container);
  app.use(errorHandler);

  return app;
}

module.exports = createApp;
