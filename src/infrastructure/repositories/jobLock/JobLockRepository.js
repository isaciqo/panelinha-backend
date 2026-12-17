const JobLock = require('../../../database/models/jobLock/jobLockModel');

class JobLockRepository {
  /**
   * Tenta pegar a trava `name` por `ttlMs`. Só consegue se ela não existir ou já
   * tiver expirado; a troca é atômica no banco. Devolve true se pegou.
   */
  async acquire(name, owner, ttlMs, now = new Date()) {
    try {
      const doc = await JobLock.findOneAndUpdate(
        { name, lockedUntil: { $lte: now } },
        { $set: { owner, lockedUntil: new Date(now.getTime() + ttlMs) } },
        { upsert: true, returnDocument: 'after' },
      ).lean();
      return !!doc && doc.owner === owner;
    } catch (err) {
      // trava existe e está valendo: o upsert tenta inserir e bate no índice único
      if (err.code === 11000) return false;
      throw err;
    }
  }

  /** Solta a trava, se ainda for de `owner`. */
  async release(name, owner) {
    const res = await JobLock.updateOne({ name, owner }, { $set: { lockedUntil: new Date(0) } });
    return res.modifiedCount > 0;
  }
}

module.exports = JobLockRepository;
