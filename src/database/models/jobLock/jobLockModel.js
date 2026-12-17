const mongoose = require('mongoose');

/**
 * Trava dos jobs agendados: com várias instâncias da API, só quem segura a
 * trava roda o ciclo. Se a instância morrer, a trava expira em lockedUntil.
 */
const jobLockSchema = new mongoose.Schema({
  name: { type: String, required: true, unique: true },
  owner: { type: String, required: true },
  lockedUntil: { type: Date, required: true },
}, { timestamps: true, collection: 'jobLocks' });

module.exports = mongoose.model('JobLock', jobLockSchema);
