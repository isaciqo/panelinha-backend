const crypto = require('crypto');
const jwt = require('jsonwebtoken');

// Opções fixas: o verify só aceita HS256 emitido e destinado ao Panelinha
const JWT_ALGORITHM = 'HS256';
const JWT_ISSUER = 'panelinha';
const JWT_AUDIENCE = 'panelinha';

const verifyOptions = () => ({ algorithms: [JWT_ALGORITHM], issuer: JWT_ISSUER, audience: JWT_AUDIENCE });

/**
 * Token de acesso de 24h (padrão). O payload leva só o user_id e o instante de emissão
 * em ms (iatMs): o iat padrão é em segundos e não basta para revogar sessões emitidas
 * no mesmo segundo do logout ou da troca de senha. Nome e email vêm do banco.
 * (Token curto + refresh em cookie HttpOnly fica para depois.)
 */
class TokenService {
  constructor() {
    this.secret = process.env.JWT_SECRET;
    if (!this.secret) throw new Error('JWT_SECRET env var is required');
    // chave montada uma vez só: passar a string faz o jsonwebtoken recriar o KeyObject a cada requisição
    this.key = crypto.createSecretKey(Buffer.from(this.secret, 'utf8'));
    this.expiresIn = process.env.JWT_EXPIRES_IN || '24h';
  }

  generate({ user_id }) {
    return jwt.sign({ user_id, iatMs: Date.now() }, this.key, {
      algorithm: JWT_ALGORITHM,
      expiresIn: this.expiresIn,
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });
  }

  verify(token) {
    return jwt.verify(token, this.key, verifyOptions());
  }
}

module.exports = TokenService;
module.exports.JWT_ALGORITHM = JWT_ALGORITHM;
module.exports.JWT_ISSUER = JWT_ISSUER;
module.exports.JWT_AUDIENCE = JWT_AUDIENCE;
module.exports.verifyOptions = verifyOptions;
