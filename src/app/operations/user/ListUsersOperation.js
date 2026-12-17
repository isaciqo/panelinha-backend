const AppError = require('../../../interfaces/http/errors/AppError');

const MIN_SEARCH = 2;

class ListUsersOperation {
  constructor({ userRepository }) {
    this.userRepository = userRepository;
  }

  /** Busca de pessoas por nome: exige termo, devolve no máximo 20 e só dados públicos. */
  async execute({ search, limit = 20 } = {}) {
    const term = String(search || '').trim();
    if (term.length < MIN_SEARCH) {
      throw new AppError('SEARCH_TOO_SHORT', `Digita pelo menos ${MIN_SEARCH} letras pra buscar.`, 400);
    }

    const users = await this.userRepository.searchByName(term, { limit: Math.min(Number(limit) || 20, 20) });

    return {
      data: users.map(u => ({
        id: u.user_id,
        name: u.name,
        city: u.city || null,
        avatarUrl: u.avatarUrl || null,
      })),
    };
  }
}

module.exports = ListUsersOperation;
