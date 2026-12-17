/**
 * Contratos da API com o front (panelinha-your-game-connector/src/types/index.ts
 * e src/services/api.ts), escritos em Joi. Campos a mais são recusados de propósito:
 * assim um campo interno (ex.: password, cityNormalized) vazando na resposta quebra o teste.
 */
const Joi = require('joi');

const id = Joi.string().min(1);
const isoDate = Joi.string().isoDate();
const nullableIso = isoDate.allow(null);
const int = Joi.number().integer();

const SPORTS = ['volleyball', 'football', 'basketball', 'tennis', 'other'];
const CARDS = ['none', 'yellow', 'second_yellow', 'red'];
const FEEDBACK_TAGS = ['punctual', 'fair_play', 'good_vibes', 'right_level', 'late', 'aggressive', 'disrespectful', 'level_mismatch'];
const PENALTY_TYPES = ['late_leave', 'no_show', 'org_late_cancel', 'org_late_kick', 'unpaid', 'low_rating', 'forgiveness'];

// Participant: os campos privados são opcionais (dependem de quem está vendo)
const participant = Joi.object({
  userId: id.required(),
  userName: Joi.string().required(),
  avatarUrl: Joi.string().allow(null).required(),
  joinedAt: isoDate.required(),
  promotedAt: nullableIso,
  confirmedAt: nullableIso,
  paidAt: nullableIso,
  paymentDisputedAt: nullableIso,
  paymentRequestedAt: nullableIso,
  absentAt: nullableIso,
  absenceDisputedAt: nullableIso,
  absenceVoidedAt: nullableIso,
  absenceConfirmationCount: int.min(0),
  absenceConfirmedByMe: Joi.boolean(),
});

const waitlistEntry = Joi.object({
  userId: id.required(),
  userName: Joi.string().required(),
  avatarUrl: Joi.string().allow(null).required(),
  joinedAt: isoDate.required(),
});

const event = Joi.object({
  id: id.required(),
  sport: Joi.string().valid(...SPORTS).required(),
  customSport: Joi.string().allow('').required(),
  totalPlayers: int.min(2).required(),
  minPlayers: int.allow(null).required(),
  minDeadlineHours: int.allow(null).required(),
  duration: int.min(1).required(),
  clubName: Joi.string().required(),
  location: Joi.string().required(),
  city: Joi.string().required(),
  dateTime: isoDate.required(),
  pricePerPerson: Joi.number().min(0).required(),
  paymentDeadline: Joi.string().isoDate().allow(null).required(),
  paymentNote: Joi.string().allow('').required(),
  // só pro elenco, quando quem chamou cadastrou WhatsApp; nunca traz chave Pix
  organizerContact: Joi.object({ name: Joi.string().required(), whatsapp: Joi.string().pattern(/^\d{12,13}$/).required() }),
  preFilledPlayers: int.min(0).required(),
  skillLevel: Joi.string().valid('easy', 'medium', 'hard', '').required(),
  creatorId: id.required(),
  creatorName: Joi.string().required(),
  status: Joi.string().valid('open', 'confirmed', 'cancelled').required(),
  cancelReason: Joi.string().allow(null).required(),
  cancelledAt: nullableIso.required(),
  autoCancelled: Joi.boolean().required(),
  isPast: Joi.boolean().required(),
  participants: Joi.array().items(participant).required(),
  waitlist: Joi.array().items(waitlistEntry).required(),
  kickedUsers: Joi.array().items(id).required(),
  createdAt: isoDate.required(),
  updatedAt: isoDate,
});

const attendance = Joi.object({
  attended: int.min(0).required(),
  noShows: int.min(0).required(),
  total: int.min(0).required(),
  rate: Joi.number().min(0).max(100).allow(null).required(),
});

const tagCount = Joi.object({ tag: Joi.string().valid(...FEEDBACK_TAGS).required(), count: int.min(1).required() });

// ApiUser (User sem blockedUsers). Os campos do "próprio perfil" só vêm para a própria pessoa.
const user = Joi.object({
  id: id.required(),
  name: Joi.string().required(),
  email: Joi.string().email(),
  city: Joi.string().allow(null),
  avatarUrl: Joi.string().allow(null),
  averageRating: Joi.number().allow(null).required(),
  ratingCount: int.min(0).required(),
  gamesCreated: int.min(0).required(),
  gamesParticipated: int.min(0).required(),
  lastMinuteCancellations: int.min(0).required(),
  attendance: attendance.required(),
  card: Joi.string().valid(...CARDS).required(),
  suspended: Joi.boolean().required(),
  organizer: Joi.object({ called: int.required(), happened: int.required(), cancelled: int.required() }),
  tags: Joi.object({ positive: Joi.array().items(tagCount).required(), negative: Joi.array().items(tagCount).required() }),
  hasPendingPayment: Joi.boolean(),
  penaltyPoints: int.min(0),
  suspendedUntil: nullableIso,
  guidelinesAccepted: Joi.boolean(),
  wildcardAvailable: Joi.boolean(),
  lowRatingWarning: Joi.boolean(),
  whatsapp: Joi.string().pattern(/^\d{12,13}$/).allow(null),
  createdAt: isoDate.required(),
});

// perfil da própria pessoa: os campos privados são obrigatórios
const selfUser = user.keys({
  email: Joi.string().email().required(),
  penaltyPoints: int.min(0).required(),
  suspendedUntil: nullableIso.required(),
  guidelinesAccepted: Joi.boolean().required(),
  wildcardAvailable: Joi.boolean().required(),
  lowRatingWarning: Joi.boolean().required(),
  whatsapp: Joi.string().pattern(/^\d{12,13}$/).allow(null).required(),
});

// perfil de outra pessoa: nada privado
const publicUser = user.keys({
  email: Joi.forbidden(),
  penaltyPoints: Joi.forbidden(),
  suspendedUntil: Joi.forbidden(),
  guidelinesAccepted: Joi.forbidden(),
  wildcardAvailable: Joi.forbidden(),
  lowRatingWarning: Joi.forbidden(),
  whatsapp: Joi.forbidden(),
});

const authResponse = Joi.object({ user: selfUser.required(), token: Joi.string().min(10).required() });

const penalty = Joi.object({
  id: id.required(),
  type: Joi.string().valid(...PENALTY_TYPES).required(),
  points: int.required(),
  reason: Joi.string().required(),
  eventId: id.allow(null).required(),
  eventName: Joi.string().allow(null).required(),
  eventDate: nullableIso.required(),
  createdAt: isoDate.required(),
  voidedAt: nullableIso.required(),
  voidReason: Joi.string().allow(null).required(),
});

const penaltySummary = Joi.object({
  points: int.min(0).required(),
  card: Joi.string().valid(...CARDS).required(),
  suspendedUntil: nullableIso.required(),
  streak: int.min(0).required(),
  forgiveEvery: int.min(1).required(),
  thresholds: Joi.object({ yellow: int.required(), secondYellow: int.required(), red: int.required() }).required(),
  data: Joi.array().items(penalty).required(),
});

const feedback = Joi.object({
  id: id.required(),
  fromUserId: id.required(),
  fromUserName: Joi.string().required(),
  toUserId: id.required(),
  eventId: id.required(),
  rating: int.min(1).max(5).required(),
  tags: Joi.array().items(Joi.string().valid(...FEEDBACK_TAGS)).required(),
  comment: Joi.string().allow('').required(),
  createdAt: isoDate.required(),
});

const createdFeedback = feedback.keys({ revealed: Joi.boolean().required() });

const paginated = item => Joi.object({
  data: Joi.array().items(item).required(),
  meta: Joi.object({
    page: int.min(1).required(),
    limit: int.min(1).required(),
    total: int.min(0).required(),
    totalPages: int.min(0).required(),
  }).required(),
});

const eventAction = Joi.object({ event: event.required(), message: Joi.string().required() });

const leaveResult = eventAction.keys({
  penalty: Joi.boolean().required(),
  points: int.min(0).required(),
  wildcard: Joi.boolean().required(),
});

const userEvents = Joi.object({ data: Joi.array().items(event).required() });
const ratedUserIds = Joi.object({ ratedUserIds: Joi.array().items(id).required() });

// erro: o front lê `error` (código) e `message` (texto para o toast)
const error = Joi.object({
  error: Joi.string().pattern(/^[A-Z_]+$/).required(),
  message: Joi.string().min(1).required(),
  details: Joi.array().items(Joi.string()),
});

module.exports = {
  event,
  participant,
  waitlistEntry,
  user,
  selfUser,
  publicUser,
  authResponse,
  penalty,
  penaltySummary,
  feedback,
  createdFeedback,
  paginated,
  eventAction,
  leaveResult,
  userEvents,
  ratedUserIds,
  error,
};
