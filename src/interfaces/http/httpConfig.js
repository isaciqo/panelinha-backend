const net = require('net');

const PROXY_PRESETS = ['loopback', 'linklocal', 'uniquelocal'];

function isCidr(value) {
  const [ip, bits, extra] = value.split('/');
  if (extra !== undefined || !/^\d+$/.test(bits || '')) return false;
  const version = net.isIP(ip);
  if (!version) return false;
  return Number(bits) <= (version === 4 ? 32 : 128);
}

/**
 * TRUST_PROXY: número de proxies na frente do app (ex.: 1) ou IPs/sub-redes dos proxies
 * (ex.: 10.0.0.1, 10.0.0.0/8, loopback). "true" confiaria em qualquer X-Forwarded-For
 * (fácil de forjar e driblar o limite): vira 1 com aviso. Devolve undefined para não confiar.
 */
function parseTrustProxy(raw, log = console) {
  const value = String(raw ?? '').trim();
  if (!value || value === 'false' || value === '0') return undefined;
  if (/^\d+$/.test(value)) return Number(value);
  if (value.toLowerCase() === 'true') {
    log.warn('[TRUST_PROXY] "true" confia em qualquer cabeçalho X-Forwarded-For. Usando 1 (um proxy). Configure o número exato de proxies.');
    return 1;
  }
  const parts = value.split(',').map(p => p.trim()).filter(Boolean);
  const valid = parts.every(p => PROXY_PRESETS.includes(p) || net.isIP(p) || isCidr(p));
  if (!valid) {
    log.warn(`[TRUST_PROXY] Valor inválido ignorado: "${value}". Use o número de proxies (ex.: 1) ou IPs/sub-redes.`);
    return undefined;
  }
  return parts;
}

/**
 * CORS_ORIGIN: lista separada por vírgula. Em produção, '*' é ignorado (com aviso):
 * liberar qualquer origem lá é quase sempre engano de configuração.
 */
function parseCorsOrigins(raw, nodeEnv, log = console) {
  let origins = String(raw || 'http://localhost:8080')
    .split(',')
    .map(o => o.trim())
    .filter(Boolean);
  if (origins.includes('*')) {
    if (nodeEnv === 'production') {
      log.warn('[CORS] "*" ignorado em CORS_ORIGIN em produção. Liste as origens do front.');
      origins = origins.filter(o => o !== '*');
    } else {
      return '*';
    }
  }
  return origins;
}

/** Swagger só fora de produção, ou em produção com SWAGGER_ENABLED=1. */
function swaggerEnabled(env = process.env) {
  return env.NODE_ENV !== 'production' || env.SWAGGER_ENABLED === '1';
}

module.exports = { parseTrustProxy, parseCorsOrigins, swaggerEnabled, isCidr };
