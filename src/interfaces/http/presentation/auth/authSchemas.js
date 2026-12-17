const Joi = require('joi');
const { newPassword } = require('../../utils/passwordSchema');

module.exports = () => ({
  register: Joi.object({
    name: Joi.string().trim().min(2).max(100).required(),
    email: Joi.string().trim().email().required(),
    password: newPassword(),
    city: Joi.string().trim().min(2).max(100).optional(),
    acceptGuidelines: Joi.boolean().valid(true).required()
      .messages({ 'any.only': 'Aceite as regras de convivência para criar a conta', 'any.required': 'Aceite as regras de convivência para criar a conta' }),
  }),

  // Login aceita senhas antigas mais curtas que a regra atual
  login: Joi.object({
    email: Joi.string().trim().email().required(),
    password: Joi.string().max(200).required(),
  }),

  forgotPassword: Joi.object({
    email: Joi.string().trim().email().required(),
  }),

  validateToken: Joi.object({
    token: Joi.string().max(200).required(),
  }),

  resetPassword: Joi.object({
    token: Joi.string().max(200).required(),
    password: newPassword(),
  }),
});
