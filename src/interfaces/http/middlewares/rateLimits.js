const { rateLimit, ipKeyGenerator } = require('express-rate-limit');

/**
 * Limites de tentativas por rota.
 * O contador fica em memória (uma instância hoje). Com mais de uma instância,
 * trocar por um store compartilhado (Redis ou Mongo), senão cada uma conta sozinha.
 */
const MINUTE = 60 * 1000;
const MESSAGE = 'Muitas tentativas seguidas. Espera uns minutos e tenta de novo.';

const handler = (req, res) => res.status(429).json({ error: 'TOO_MANY_REQUESTS', message: MESSAGE });

// IPv6: agrupa pela sub-rede (/56), senão trocar de endereço dentro dela driblaria o limite
const ipKey = req => ipKeyGenerator(req.ip || '');

const normalizedEmail = req => String((req.body && req.body.email) || '').trim().toLowerCase().slice(0, 254);

/** Chave do login: IP + email. Um ataque a uma conta não bloqueia as outras pessoas do mesmo IP. */
const ipAndEmailKey = req => `${ipKey(req)}|${normalizedEmail(req)}`;

/** Limites desligados só fora de produção, com DISABLE_RATE_LIMIT=1 (testes de contrato e carga). */
function rateLimitDisabled(env = process.env) {
  if (env.DISABLE_RATE_LIMIT !== '1') return false;
  if (env.NODE_ENV === 'production') {
    console.warn('[RateLimit] DISABLE_RATE_LIMIT ignorado em produção');
    return false;
  }
  return true;
}

const make = ({ windowMs, limit, keyGenerator = ipKey, skipSuccessfulRequests = false }) => rateLimit({
  windowMs,
  limit,
  keyGenerator,
  skipSuccessfulRequests,
  standardHeaders: true,
  legacyHeaders: false,
  handler,
});

/** Limite geral, para todas as rotas. */
const generalLimiter = () => make({ windowMs: 15 * MINUTE, limit: 300 });

/**
 * Limites das rotas sensíveis (força bruta e spam de email). Precisam vir depois do
 * express.json: o login usa o email do corpo na chave.
 */
function routeLimiters() {
  return [
    // login: só erros contam (quem acerta a senha não gasta tentativa)
    ['/api/v1/auth/login', [
      make({ windowMs: 15 * MINUTE, limit: 10, keyGenerator: ipAndEmailKey, skipSuccessfulRequests: true }),
      make({ windowMs: 15 * MINUTE, limit: 50, skipSuccessfulRequests: true }),
    ]],
    ['/api/v1/auth/register', [make({ windowMs: 60 * MINUTE, limit: 20 })]],
    ['/api/v1/auth/forgot-password', [
      make({ windowMs: 15 * MINUTE, limit: 5, keyGenerator: ipAndEmailKey }),
      make({ windowMs: 15 * MINUTE, limit: 20 }),
    ]],
    ['/api/v1/auth/validate-token', [make({ windowMs: 15 * MINUTE, limit: 10 })]],
    ['/api/v1/auth/reset-password', [make({ windowMs: 15 * MINUTE, limit: 10 })]],
    ['/api/v1/support', [make({ windowMs: 60 * MINUTE, limit: 10 })]],
    ['/api/v1/reports', [make({ windowMs: 60 * MINUTE, limit: 20 })]],
  ];
}

module.exports = { generalLimiter, routeLimiters, rateLimitDisabled, ipAndEmailKey, normalizedEmail, MESSAGE };
