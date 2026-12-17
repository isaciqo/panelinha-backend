const { randomUUID } = require('crypto');

// Id de requisição vindo de fora (proxy, front): só aceito se for curto e simples
const SAFE_REQUEST_ID = /^[A-Za-z0-9._:-]{8,64}$/;

/** Rota sem valores: o padrão (/events/:id) quando casou, senão só o caminho, sem query. */
function routeOf(req) {
  if (req.route && req.route.path) return `${req.baseUrl || ''}${req.route.path}`;
  return String(req.path || '').slice(0, 120);
}

/**
 * Loga só método, rota, status, tempo e id da requisição. Nada de corpo, query
 * ou cabeçalhos: são dados pessoais (LGPD) e às vezes segredos.
 */
const requestLogger = (req, res, next) => {
  const start = process.hrtime.bigint();
  const incoming = req.get('X-Request-Id');
  req.id = incoming && SAFE_REQUEST_ID.test(incoming) ? incoming : randomUUID();
  res.setHeader('X-Request-Id', req.id);

  res.on('finish', () => {
    const ms = Math.round(Number(process.hrtime.bigint() - start) / 1e6);
    console.log(`[${req.method}] ${routeOf(req)} → ${res.statusCode} (${ms}ms) req=${req.id}`);
  });

  next();
};

module.exports = requestLogger;
module.exports.routeOf = routeOf;
