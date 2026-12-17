const User = require('../../../database/models/user/userModel');
const { escapeRegex, stripAccents } = require('../../../app/utils/escape');

/** "  Zé  da Silva " → ['ze', 'da', 'silva'] (sem acento, minúsculas, sem repetição) */
function nameTokensOf(name) {
  const words = stripAccents(name || '').toLowerCase().split(/\s+/).filter(Boolean);
  return [...new Set(words)];
}

/** Se o update mexe no nome, atualiza junto as palavras usadas na busca. */
function withNameTokens(data) {
  if (!data || typeof data !== 'object') return data;
  if (typeof data.name === 'string') return { ...data, nameTokens: nameTokensOf(data.name) };
  if (data.$set && typeof data.$set.name === 'string') {
    return { ...data, $set: { ...data.$set, nameTokens: nameTokensOf(data.$set.name) } };
  }
  return data;
}

// Campos que a busca de pessoas devolve (nada de email, estatística ou pontos)
const PUBLIC_SEARCH_FIELDS = 'user_id name city avatarUrl';
const SEARCH_MAX = 20;

class UserRepository {
  async findById(user_id) {
    return User.findOne({ user_id });
  }

  async findByIds(ids) {
    if (!ids || ids.length === 0) return [];
    return User.find({ user_id: { $in: ids } }).lean();
  }

  /** Usa o coringa do mês só se ainda não foi usado nele. Devolve null se já tinha usado. */
  async useWildcard(user_id, key) {
    return User.findOneAndUpdate(
      { user_id, wildcardMonth: { $ne: key } },
      { $set: { wildcardMonth: key } },
      { returnDocument: 'after' },
    );
  }

  async findByEmail(email) {
    return User.findOne({ email: email.toLowerCase() });
  }

  async create(data) {
    const user = new User(withNameTokens(data));
    return user.save();
  }

  async update(user_id, data) {
    return User.findOneAndUpdate({ user_id }, withNameTokens(data), { returnDocument: 'after', runValidators: true });
  }

  /** Usuários com dados antigos: avaliações sem o contador novo. */
  async findLegacyRated() {
    return User.find({ averageRating: { $gt: 0 }, ratingCount: 0 }).select('user_id').limit(5000).lean();
  }

  /**
   * Busca por nome: cada palavra digitada precisa ser o começo de alguma palavra do nome
   * ("ana sil" acha "Ana da Silva"). Usa o índice de nameTokens; contas excluídas ficam de fora.
   */
  async searchByName(search, { limit = SEARCH_MAX } = {}) {
    const words = nameTokensOf(search).slice(0, 5);
    if (words.length === 0) return [];
    return User.find({
      nameTokens: { $all: words.map(w => new RegExp(`^${escapeRegex(w)}`)) },
      deletedAt: null,
    })
      .select(PUBLIC_SEARCH_FIELDS)
      .sort({ name: 1 })
      .limit(Math.min(limit, SEARCH_MAX))
      .lean();
  }

  /** Migração única: preenche nameTokens de quem foi cadastrado antes do campo existir. */
  async backfillNameTokens({ batchSize = 500 } = {}) {
    let total = 0;
    for (;;) {
      const users = await User.find({ nameTokens: { $exists: false } })
        .select('user_id name')
        .limit(batchSize)
        .lean();
      if (users.length === 0) return total;
      await User.bulkWrite(users.map(u => ({
        updateOne: {
          filter: { user_id: u.user_id },
          update: { $set: { nameTokens: nameTokensOf(u.name) } },
        },
      })));
      total += users.length;
    }
  }
}

module.exports = UserRepository;
module.exports.nameTokensOf = nameTokensOf;
