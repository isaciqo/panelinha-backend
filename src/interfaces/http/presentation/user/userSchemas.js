const Joi = require('joi');
const { newPassword } = require('../../utils/passwordSchema');

module.exports = () => ({
  getById: Joi.object({
    id: Joi.string().uuid().required(),
  }),

  // Busca de pessoas: termo obrigatório e no máximo 20 resultados
  list: Joi.object({
    search: Joi.string().trim().min(2).max(100).required()
      .messages({
        'string.min': 'Digita pelo menos 2 letras pra buscar.',
        'string.empty': 'Digita pelo menos 2 letras pra buscar.',
        'any.required': 'Digita pelo menos 2 letras pra buscar.',
      }),
    limit: Joi.number().integer().min(1).max(20).default(20),
  }),

  updateProfile: Joi.object({
    name: Joi.string().trim().min(2).max(100).optional(),
    // string vazia = remover a cidade
    city: Joi.string().trim().max(100).allow('').optional(),
    // aceita máscara; o servidor guarda só dígitos com DDI 55
    whatsapp: Joi.string().trim().pattern(/^[\d\s()+-]*$/).max(25).allow('').optional(),
  }).min(1),

  changePassword: Joi.object({
    currentPassword: Joi.string().required(),
    newPassword: newPassword(),
  }),

  deleteAccount: Joi.object({
    password: Joi.string().max(200).required(),
  }),
});
