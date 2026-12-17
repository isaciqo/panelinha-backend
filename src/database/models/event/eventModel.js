const mongoose = require('mongoose');
const { normalizeSearch } = require('../../../app/utils/escape');

const participantSchema = new mongoose.Schema({
  userId: { type: String, required: true },
  userName: { type: String, required: true },
  avatarUrl: { type: String, default: null },
  joinedAt: { type: Date, default: Date.now },
  /** Entrou pela lista de espera (sair depois disso, se faltava < 3h, não é furo) */
  promotedAt: { type: Date, default: null },
  /** Respondeu "Tô dentro" ao lembrete de 24h */
  confirmedAt: { type: Date, default: null },
  // pagamento: o app só registra; o dinheiro é combinado fora dele
  paidAt: { type: Date, default: null },
  paymentDisputedAt: { type: Date, default: null },
  /** Última vez que quem chamou apertou "Cobrar" */
  paymentRequestedAt: { type: Date, default: null },
  unpaidPenaltyId: { type: String, default: null },
  // falta marcada pelo organizador depois do jogo
  absentAt: { type: Date, default: null },
  absencePenaltyId: { type: String, default: null },
  absenceDisputedAt: { type: Date, default: null },
  absenceConfirmations: { type: [String], default: [] },
  absenceVoidedAt: { type: Date, default: null },
}, { _id: false });

const waitlistEntrySchema = new mongoose.Schema({
  userId: { type: String, required: true },
  userName: { type: String, required: true },
  avatarUrl: { type: String, default: null },
  joinedAt: { type: Date, default: Date.now },
}, { _id: false });

const eventSchema = new mongoose.Schema({
  event_id: { type: String, required: true, unique: true },
  sport: {
    type: String,
    required: true,
    enum: ['volleyball', 'football', 'basketball', 'tennis', 'other'],
  },
  // nome digitado pelo organizador quando sport = 'other' (ex.: "Futevôlei")
  customSport: { type: String, default: '', trim: true, maxlength: 40 },
  totalPlayers: { type: Number, required: true, min: 2, max: 50 },
  // mínimo para o jogo acontecer; se não bater até o prazo, o app cancela sozinho
  minPlayers: { type: Number, default: null, min: 2, max: 50 },
  minDeadlineHours: { type: Number, default: 3, min: 1, max: 48 },
  duration: { type: Number, required: true, min: 15, max: 480 },
  clubName: { type: String, required: true, trim: true },
  location: { type: String, required: true, trim: true },
  city: { type: String, required: true, trim: true },
  // cidade sem acento, minúscula e com espaços únicos: busca por prefixo usando índice
  cityNormalized: { type: String },
  dateTime: { type: Date, required: true },
  pricePerPerson: { type: Number, required: true, min: 0 },
  /** Aviso do organizador: pagar até esta data e hora (só aviso, não tira ninguém do jogo) */
  paymentDeadline: { type: Date, default: null },
  /** Recado opcional junto do prazo (ex.: "manda o comprovante no WhatsApp") */
  paymentNote: { type: String, default: '', trim: true, maxlength: 200 },
  preFilledPlayers: { type: Number, default: 0, min: 0 },
  skillLevel: { type: String, enum: ['easy', 'medium', 'hard', ''], default: '' },
  creatorId: { type: String, required: true },
  creatorName: { type: String, required: true },
  status: {
    type: String,
    enum: ['open', 'confirmed', 'cancelled'],
    default: 'open',
  },
  cancelReason: { type: String, default: null, maxlength: 300 },
  cancelledAt: { type: Date, default: null },
  /** Cancelado pelo app por não bater o mínimo (sem punição para ninguém) */
  autoCancelled: { type: Boolean, default: false },
  participants: { type: [participantSchema], default: [] },
  waitlist: { type: [waitlistEntrySchema], default: [] },
  kickedUsers: { type: [String], default: [] },
  // marcas dos jobs agendados (evitam repetir trabalho)
  reminderSentAt: { type: Date, default: null },
  settledAt: { type: Date, default: null },
  unpaidCheckedAt: { type: Date, default: null },
}, { timestamps: true });

// Índices conferidos com scripts/explain-queries.js (ver README)
// listagem padrão, filtro por dia, lembretes e cancelamento por mínimo
eventSchema.index({ status: 1, dateTime: 1 });
// listagem por cidade (prefixo em cityNormalized)
eventSchema.index({ cityNormalized: 1, status: 1, dateTime: 1 });
eventSchema.index({ sport: 1, status: 1, dateTime: 1 });
// "meus jogos", conflito de horário e pendências de pagamento
eventSchema.index({ 'participants.userId': 1, status: 1, dateTime: 1 });
// "meus jogos" (lado de quem chamou), reputação do organizador
eventSchema.index({ creatorId: 1, dateTime: -1 });
// jobs: jogos ainda não fechados / não cobrados
eventSchema.index({ settledAt: 1, dateTime: 1 });
eventSchema.index({ unpaidCheckedAt: 1, dateTime: 1 });

// mantém cityNormalized em dia ao criar/salvar
eventSchema.pre('save', async function () {
  if (this.isNew || this.isModified('city') || this.cityNormalized == null) {
    this.cityNormalized = normalizeSearch(this.city);
  }
});

// ... e ao editar a cidade por update (findOneAndUpdate, updateOne, updateMany)
eventSchema.pre(['findOneAndUpdate', 'updateOne', 'updateMany'], async function () {
  const update = this.getUpdate();
  if (!update || Array.isArray(update)) return;
  const city = update.$set?.city !== undefined ? update.$set.city : update.city;
  if (city === undefined) return;
  this.set('cityNormalized', normalizeSearch(city));
});

module.exports = mongoose.model('Event', eventSchema);
