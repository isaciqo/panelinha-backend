const Joi = require('joi');

module.exports = () => ({
  create: Joi.object({
    toUserId: Joi.string().uuid().required(),
    eventId: Joi.string().uuid().required(),
    rating: Joi.number().integer().min(1).max(5).required(),
    tags: Joi.array().items(Joi.string().valid(
      'punctual', 'fair_play', 'good_vibes', 'right_level',
      'late', 'aggressive', 'disrespectful', 'level_mismatch',
    )).max(8).unique().default([]),
    comment: Joi.string().trim().max(500).allow('').default(''),
  }),

  getEventId: Joi.object({
    eventId: Joi.string().uuid().required(),
  }),

  getUserId: Joi.object({
    userId: Joi.string().uuid().required(),
  }),

  list: Joi.object({
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
  }),
});
