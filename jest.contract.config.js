// Testes que precisam de Mongo de verdade (contrato da API + integração com o banco):
// `npm run test:contract`. Com TEST_MONGODB_URI usa esse servidor; sem ela, mongodb-memory-server.
module.exports = {
  testEnvironment: 'node',
  testMatch: ['<rootDir>/tests/contract/**/*.test.js', '<rootDir>/tests/integration/**/*.test.js'],
  testTimeout: 180000,
};
