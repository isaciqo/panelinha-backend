const jwt = require('jsonwebtoken');
const User = require('../../../database/models/user/userModel');
const authCache = require('../../../app/utils/authCache');
const { verifyOptions } = require('../../../app/services/TokenService');

const unauthorized = (res, message) =>
  res.status(401).json({ error: 'UNAUTHORIZED', message });

/** Dados mínimos para validar a sessão (com cache curto, ver authCache). */
async function loadAuthState(userId) {
  const cached = authCache.get(userId);
  if (cached) return cached;

  const user = await User.findOne({ user_id: userId })
    .select('user_id passwordChangedAt sessionsRevokedAt deletedAt')
    .lean();
  const state = {
    exists: !!user,
    deleted: !!(user && user.deletedAt),
    passwordChangedAt: user?.passwordChangedAt ? new Date(user.passwordChangedAt).getTime() : null,
    sessionsRevokedAt: user?.sessionsRevokedAt ? new Date(user.sessionsRevokedAt).getTime() : null,
  };
  authCache.set(userId, state);
  return state;
}

/**
 * Emitido antes de `cutoffMs`? Usa o iatMs (precisão de ms) quando existe; tokens antigos
 * só têm iat em segundos, comparado com o segundo do corte.
 */
function issuedBefore(decoded, cutoffMs) {
  if (!cutoffMs) return false;
  if (typeof decoded.iatMs === 'number') return decoded.iatMs < cutoffMs;
  return decoded.iat < Math.floor(cutoffMs / 1000);
}

/**
 * Valida o JWT (HS256, issuer e audience fixos) e confirma que a conta existe, não foi
 * excluída, não trocou a senha nem saiu de todas as sessões depois da emissão do token.
 * req.user leva só o user_id: dados da pessoa devem ser lidos do banco.
 */
const authMiddleware = async (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return unauthorized(res, 'Token de autorização ausente');
  }

  const token = authHeader.slice('Bearer '.length).trim();

  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET, verifyOptions());
  } catch {
    return unauthorized(res, 'Token inválido ou expirado');
  }

  if (!decoded || typeof decoded.user_id !== 'string') {
    return unauthorized(res, 'Token inválido ou expirado');
  }

  try {
    const state = await loadAuthState(decoded.user_id);

    if (!state.exists || state.deleted) {
      return unauthorized(res, 'Usuário não encontrado');
    }

    if (issuedBefore(decoded, state.passwordChangedAt)) {
      return unauthorized(res, 'Sessão expirada após troca de senha. Entre novamente.');
    }

    if (issuedBefore(decoded, state.sessionsRevokedAt)) {
      return unauthorized(res, 'Sessão encerrada. Entra de novo.');
    }

    req.user = { user_id: decoded.user_id };
    return next();
  } catch (err) {
    return next(err);
  }
};

module.exports = authMiddleware;
module.exports.issuedBefore = issuedBefore;
