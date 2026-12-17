const Joi = require('joi');
const { PASSWORD_MAX, checkPassword, MESSAGES } = require('../../../app/utils/passwordPolicy');

/**
 * Senha nova (cadastro, reset e troca). Os erros 'password.*' viram WEAK_PASSWORD
 * no errorHandler, com a mensagem abaixo.
 */
const newPassword = () => Joi.string()
  .max(PASSWORD_MAX)
  .required()
  .custom((value, helpers) => {
    const problem = checkPassword(value);
    return problem ? helpers.error(`password.${problem}`) : value;
  })
  .messages({ 'password.short': MESSAGES.short, 'password.common': MESSAGES.common });

module.exports = { newPassword, PASSWORD_MAX };
