const mongoose = require('mongoose');

const POSITIVE_TAGS = ['punctual', 'fair_play', 'good_vibes', 'right_level'];
const NEGATIVE_TAGS = ['late', 'aggressive', 'disrespectful', 'level_mismatch'];

const feedbackSchema = new mongoose.Schema({
  feedback_id: { type: String, required: true, unique: true },
  fromUserId: { type: String, required: true },
  fromUserName: { type: String, required: true },
  toUserId: { type: String, required: true },
  eventId: { type: String, required: true },
  rating: { type: Number, required: true, min: 1, max: 5 },
  tags: { type: [{ type: String, enum: [...POSITIVE_TAGS, ...NEGATIVE_TAGS] }], default: [] },
  comment: { type: String, default: '', trim: true, maxlength: 500 },
  // Avaliação cega: só aparece quando os dois se avaliaram ou quando chega revealAt
  revealAt: { type: Date, default: null },
  revealedAt: { type: Date, default: null },
}, { timestamps: true });

feedbackSchema.index({ fromUserId: 1, toUserId: 1, eventId: 1 }, { unique: true });
// lista e média das recebidas: a ordem do índice já é a da tela (sem ordenar em memória)
feedbackSchema.index({ toUserId: 1, revealedAt: -1, createdAt: -1 });
feedbackSchema.index({ revealedAt: 1, revealAt: 1 });

module.exports = mongoose.model('Feedback', feedbackSchema);
module.exports.POSITIVE_TAGS = POSITIVE_TAGS;
module.exports.NEGATIVE_TAGS = NEGATIVE_TAGS;
