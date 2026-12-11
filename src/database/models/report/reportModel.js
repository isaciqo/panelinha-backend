const mongoose = require('mongoose');

const REPORT_CATEGORIES = ['violence', 'offense_discrimination', 'harassment', 'unfair_play', 'unpaid', 'other'];
/** Categorias que pedem atenção imediata da equipe */
const SEVERE_CATEGORIES = ['violence', 'offense_discrimination', 'harassment'];

const reportSchema = new mongoose.Schema({
  report_id: { type: String, required: true, unique: true },
  reporterId: { type: String, required: true },
  reportedUserId: { type: String, required: true },
  eventId: { type: String, default: null },
  category: { type: String, required: true, enum: REPORT_CATEGORIES },
  description: { type: String, required: true, trim: true, maxlength: 1000 },
  severe: { type: Boolean, default: false },
}, { timestamps: true });

reportSchema.index({ reportedUserId: 1, createdAt: -1 });
reportSchema.index({ reporterId: 1, reportedUserId: 1, eventId: 1 });

module.exports = mongoose.model('Report', reportSchema);
module.exports.REPORT_CATEGORIES = REPORT_CATEGORIES;
module.exports.SEVERE_CATEGORIES = SEVERE_CATEGORIES;
