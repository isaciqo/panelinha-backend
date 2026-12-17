const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  user_id: { type: String, required: true, unique: true },
  name: { type: String, required: true, trim: true },
  /** Palavras do nome sem acento e minúsculas, para a busca por prefixo usar índice */
  nameTokens: { type: [String], default: undefined },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  password: { type: String, required: true },
  city: { type: String, default: null, trim: true },
  avatarUrl: { type: String, default: null },
  /** WhatsApp só com dígitos, com DDI 55 (opcional). Só o elenco dos jogos que a pessoa organiza vê. */
  whatsapp: { type: String, default: null, match: /^\d{12,13}$/ },
  averageRating: { type: Number, default: 0, min: 0, max: 5 },
  /** Avaliações já reveladas (a média só aparece a partir de 3) */
  ratingCount: { type: Number, default: 0 },
  gamesCreated: { type: Number, default: 0 },
  gamesParticipated: { type: Number, default: 0 },
  /** "Furos": saídas tardias + faltas */
  lastMinuteCancellations: { type: Number, default: 0 },
  // presença: jogos encerrados em que estava no elenco e foi, e em que faltou
  gamesAttended: { type: Number, default: 0 },
  noShows: { type: Number, default: 0 },
  attendanceStreak: { type: Number, default: 0 },
  // escada de cartões
  penaltyPoints: { type: Number, default: 0 },
  suspendedUntil: { type: Date, default: null },
  redCards: { type: Number, default: 0 },
  /** Mês (YYYY-MM, horário de Brasília) em que o coringa já foi usado */
  wildcardMonth: { type: String, default: null },
  guidelinesAcceptedAt: { type: Date, default: null },
  // piso de nota: aviso antes de punir
  lowRatingWarnedAt: { type: Date, default: null },
  lowRatingWarnedCount: { type: Number, default: 0 },
  /** Última vez que um padrão de abuso foi enviado para revisão da equipe */
  reviewFlaggedAt: { type: Date, default: null },
  passwordChangedAt: { type: Date, default: null },
  /** Logout: tokens emitidos antes disso deixam de valer */
  sessionsRevokedAt: { type: Date, default: null },
  /** Conta excluída pela pessoa (dados anonimizados; o registro fica pelo histórico dos jogos) */
  deletedAt: { type: Date, default: null },
  passwordChangeLogs: {
    type: [{
      changedAt: { type: Date, required: true },
      method: { type: String, enum: ['reset', 'change'], required: true },
    }],
    default: [],
    select: false,
  },
}, { timestamps: true });

userSchema.index({ nameTokens: 1 });

module.exports = mongoose.model('User', userSchema);
