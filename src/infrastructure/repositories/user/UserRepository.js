const User = require('../../../database/models/user/userModel');
const { formatUser } = require('../../../app/utils/formatters');
const { escapeRegex } = require('../../../app/utils/escape');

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
      { new: true },
    );
  }

  async findByEmail(email) {
    return User.findOne({ email: email.toLowerCase() });
  }

  async create(data) {
    const user = new User(data);
    return user.save();
  }

  async update(user_id, data) {
    return User.findOneAndUpdate({ user_id }, data, { new: true, runValidators: true });
  }

  /** Usuários com dados antigos: avaliações sem o contador novo. */
  async findLegacyRated() {
    return User.find({ averageRating: { $gt: 0 }, ratingCount: 0 }).select('user_id').limit(5000).lean();
  }

  async findAll({ page = 1, limit = 20, search } = {}) {
    const skip = (page - 1) * limit;
    const query = search
      ? { name: { $regex: escapeRegex(search), $options: 'i' } }
      : {};

    const [data, total] = await Promise.all([
      User.find(query).sort({ name: 1 }).skip(skip).limit(limit).lean(),
      User.countDocuments(query),
    ]);

    // Listagem pública: nunca expõe email
    return { data: data.map(u => formatUser(u)), total };
  }
}

module.exports = UserRepository;
