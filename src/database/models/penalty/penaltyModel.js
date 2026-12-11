const mongoose = require('mongoose');

/**
 * Cada ponto de punição (ou perdão) vira um registro, para que a pessoa veja
 * o motivo, o jogo e a data de tudo que pesa no cartão dela.
 * Os pontos não expiram (ver FUNCOES-EM-ESPERA.md); o perdão vem pela sequência
 * de jogos com presença, registrado como type 'forgiveness' com pontos negativos.
 */
const penaltySchema = new mongoose.Schema({
  penalty_id: { type: String, required: true, unique: true },
  userId: { type: String, required: true },
  eventId: { type: String, default: null },
  type: {
    type: String,
    required: true,
    enum: ['late_leave', 'no_show', 'org_late_cancel', 'org_late_kick', 'unpaid', 'low_rating', 'forgiveness'],
  },
  points: { type: Number, required: true },
  reason: { type: String, required: true, maxlength: 300 },
  voidedAt: { type: Date, default: null },
  voidReason: { type: String, default: null, maxlength: 300 },
}, { timestamps: true });

penaltySchema.index({ userId: 1, createdAt: -1 });
penaltySchema.index({ eventId: 1, type: 1, voidedAt: 1 });

module.exports = mongoose.model('Penalty', penaltySchema);
