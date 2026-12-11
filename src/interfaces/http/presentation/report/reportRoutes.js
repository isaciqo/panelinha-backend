const Joi = require('joi');
const authMiddleware = require('../../middlewares/authMiddleware');

const createSchema = Joi.object({
  reportedUserId: Joi.string().uuid().required(),
  eventId: Joi.string().uuid().allow(null).optional(),
  category: Joi.string().valid('violence', 'offense_discrimination', 'harassment', 'unfair_play', 'unpaid', 'other').required(),
  description: Joi.string().trim().min(10).max(1000).required(),
});

module.exports = [
  {
    method: 'post',
    path: '/reports',
    handler: 'reportController.create',
    middlewares: [authMiddleware],
    validation: { body: createSchema },
    swagger: {
      tags: ['Reports'],
      summary: 'Denunciar alguém (vai para a equipe; categorias graves chegam como urgentes)',
      security: [{ BearerAuth: [] }],
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['reportedUserId', 'category', 'description'],
              properties: {
                reportedUserId: { type: 'string', format: 'uuid' },
                eventId: { type: 'string', format: 'uuid' },
                category: { type: 'string', enum: ['violence', 'offense_discrimination', 'harassment', 'unfair_play', 'unpaid', 'other'] },
                description: { type: 'string', minLength: 10, maxLength: 1000 },
              },
            },
          },
        },
      },
      responses: {
        201: { description: 'Denúncia registrada, com protocolo' },
        400: { description: 'SELF_REPORT | DUPLICATE_REPORT' },
      },
    },
  },
];
