const Joi = require('joi');

const VALID_SPORTS = ['volleyball', 'football', 'basketball', 'tennis', 'other'];
const VALID_STATUSES = ['open', 'confirmed', 'cancelled'];
const STATUS_LIST_PATTERN = new RegExp(`^(${VALID_STATUSES.join('|')})(,(${VALID_STATUSES.join('|')}))*$`);

module.exports = () => ({
  create: Joi.object({
    sport: Joi.string().valid(...VALID_SPORTS).required(),
    // obrigatório quando o esporte é "Outro"; descartado nos demais
    customSport: Joi.when('sport', {
      is: 'other',
      then: Joi.string().trim().min(2).max(40).required(),
      otherwise: Joi.string().allow('').optional().strip(),
    }),
    totalPlayers: Joi.number().integer().min(2).max(50).required(),
    minPlayers: Joi.number().integer().min(2).max(50).allow(null).optional(),
    minDeadlineHours: Joi.number().integer().min(1).max(48).optional(),
    duration: Joi.number().integer().min(15).max(480).required(),
    clubName: Joi.string().trim().min(2).max(200).required(),
    location: Joi.string().trim().min(2).max(200).required(),
    city: Joi.string().trim().min(2).max(100).required(),
    dateTime: Joi.date().iso().greater('now').required(),
    pricePerPerson: Joi.number().min(0).required(),
    paymentDeadline: Joi.date().iso().allow(null).optional(),
    paymentNote: Joi.string().trim().max(200).allow('').optional(),
    preFilledPlayers: Joi.number().integer().min(0).max(49).default(0),
    skillLevel: Joi.string().valid('easy', 'medium', 'hard', '').default(''),
  }),

  update: Joi.object({
    sport: Joi.string().valid(...VALID_SPORTS).optional(),
    customSport: Joi.string().trim().max(40).allow('').optional(),
    totalPlayers: Joi.number().integer().min(2).max(50).optional(),
    minPlayers: Joi.number().integer().min(2).max(50).allow(null).optional(),
    minDeadlineHours: Joi.number().integer().min(1).max(48).optional(),
    duration: Joi.number().integer().min(15).max(480).optional(),
    clubName: Joi.string().trim().min(2).max(200).optional(),
    location: Joi.string().trim().min(2).max(200).optional(),
    city: Joi.string().trim().min(2).max(100).optional(),
    dateTime: Joi.date().iso().greater('now').optional(),
    pricePerPerson: Joi.number().min(0).optional(),
    paymentDeadline: Joi.date().iso().allow(null).optional(),
    paymentNote: Joi.string().trim().max(200).allow('').optional(),
    preFilledPlayers: Joi.number().integer().min(0).max(49).optional(),
    skillLevel: Joi.string().valid('easy', 'medium', 'hard', '').optional(),
  }).min(1),

  kick: Joi.object({
    userId: Joi.string().uuid().required(),
    reason: Joi.string().valid('behavior', 'unpaid', 'level', 'spot_for_other', 'other').required(),
    note: Joi.string().trim().max(300).allow('').optional(),
  }),

  cancel: Joi.object({
    reason: Joi.string().trim().min(3).max(300).required(),
  }),

  absence: Joi.object({
    userId: Joi.string().uuid().required(),
    absent: Joi.boolean().required(),
  }),

  payment: Joi.object({
    userId: Joi.string().uuid().required(),
    paid: Joi.boolean().required(),
  }),

  paymentDispute: Joi.object({
    note: Joi.string().trim().max(500).allow('').optional(),
  }),

  transfer: Joi.object({
    userId: Joi.string().uuid().required(),
  }),

  byIdAndUser: Joi.object({
    id: Joi.string().uuid().required(),
    userId: Joi.string().uuid().required(),
  }),

  getById: Joi.object({
    id: Joi.string().uuid().required(),
  }),

  list: Joi.object({
    sport: Joi.string().valid(...VALID_SPORTS).optional(),
    city: Joi.string().max(100).optional(),
    date: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).optional(),
    // um status ou vários separados por vírgula (ex.: open,confirmed)
    status: Joi.string().pattern(STATUS_LIST_PATTERN).optional(),
    // fuso do cliente em minutos, como Date#getTimezoneOffset (UTC-3 → 180)
    tzOffset: Joi.number().integer().min(-840).max(840).optional(),
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
  }),
});
