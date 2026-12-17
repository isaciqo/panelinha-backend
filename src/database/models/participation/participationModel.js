const mongoose = require('mongoose');

const participationSchema = new mongoose.Schema({
  participation_id: { type: String, required: true, unique: true },
  userId: { type: String, required: true },
  eventId: { type: String, required: true },
  joinedAt: { type: Date, default: Date.now },
  leftAt: { type: Date, default: null },
  /** true quando a saída virou furo (mantido por compatibilidade) */
  penalty: { type: Boolean, default: false },
  /** Punição da saída tardia; anulada se a vaga for ocupada antes do jogo */
  penaltyId: { type: String, default: null },
  /** A saída tardia usou o coringa do mês */
  wildcard: { type: Boolean, default: false },
  kickReason: { type: String, default: null },
  kickNote: { type: String, default: null, maxlength: 300 },
}, { timestamps: true });

participationSchema.index({ userId: 1, eventId: 1 }, { unique: true });
// saída tardia perdoada (findByPenaltyId): só quem tem punição entra no índice
participationSchema.index({ penaltyId: 1 }, { partialFilterExpression: { penaltyId: { $gt: '' } } });
// remoções feitas nos jogos de um organizador (revisão de abuso)
participationSchema.index({ eventId: 1, leftAt: 1 });

module.exports = mongoose.model('Participation', participationSchema);
