/**
 * Mongo para testes e scripts de medição.
 * - Com TEST_MONGODB_URI (ex.: Docker em mongodb://127.0.0.1:27018): usa esse servidor
 *   com um banco novo por execução (`<prefixo><data>_<aleatório>`) e apaga o banco no fim.
 * - Sem a variável: sobe um mongodb-memory-server (baixa o mongod na primeira vez; bom para CI).
 */
const { randomBytes } = require('crypto');
const os = require('os');

// O driver 7 carrega 'os' com import() dinâmico, que o Jest não permite sem
// --experimental-vm-modules (o handshake sai vazio e o Mongo recusa). Passar o módulo resolve.
const mongoOptions = { runtimeAdapters: { os } };

/** Troca (ou põe) o nome do banco numa URI mongodb://... mantendo as opções. */
function withDbName(uri, dbName) {
  const m = /^(mongodb(?:\+srv)?:\/\/[^/?]+)(?:\/[^?]*)?(\?.*)?$/.exec(uri);
  if (!m) throw new Error(`TEST_MONGODB_URI inválida: ${uri}`);
  return `${m[1]}/${dbName}${m[2] || ''}`;
}

/**
 * Devolve { uri, dbName, stop }. `uri` já aponta para o banco da execução.
 * `stop()` apaga o banco (servidor externo) ou derruba o servidor em memória.
 */
async function startTestMongo(prefix = 'panelinha_test_') {
  const external = process.env.TEST_MONGODB_URI;
  if (external) {
    const dbName = `${prefix}${Date.now()}_${randomBytes(3).toString('hex')}`;
    const uri = withDbName(external, dbName);
    return {
      uri,
      dbName,
      external: true,
      async stop() {
        // conexão própria: funciona mesmo se o mongoose do chamador já desconectou
        const mongoose = require('mongoose');
        const conn = await mongoose.createConnection(uri, mongoOptions).asPromise();
        try {
          await conn.dropDatabase();
        } finally {
          await conn.close();
        }
      },
    };
  }
  const { MongoMemoryServer } = require('mongodb-memory-server');
  const mongod = await MongoMemoryServer.create();
  const dbName = `${prefix}mem`;
  return {
    uri: withDbName(mongod.getUri(), dbName),
    dbName,
    external: false,
    stop: () => mongod.stop(),
  };
}

module.exports = { startTestMongo, withDbName, mongoOptions };
