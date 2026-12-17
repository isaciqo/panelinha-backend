const crypto = require('crypto');

/** Token de redefinição: 256 bits aleatórios. Só o hash vai para o banco. */
function generateResetToken() {
  return crypto.randomBytes(32).toString('hex');
}

function hashResetToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

module.exports = { generateResetToken, hashResetToken };
