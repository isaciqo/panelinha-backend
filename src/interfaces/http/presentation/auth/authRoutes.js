const authSchemas = require('./authSchemas')();
const authMiddleware = require('../../middlewares/authMiddleware');

module.exports = [
  {
    method: 'post',
    path: '/auth/register',
    handler: 'authController.register',
    middlewares: [],
    validation: { body: authSchemas.register },
    swagger: {
      tags: ['Auth'],
      summary: 'Registrar novo usuário',
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['name', 'email', 'password'],
              properties: {
                name: { type: 'string', minLength: 2, maxLength: 100, example: 'Carlos Silva' },
                email: { type: 'string', format: 'email', example: 'carlos@email.com' },
                password: { type: 'string', minLength: 8, maxLength: 72, example: 'quadra-de-areia-7', description: 'Mínimo 8 caracteres; senhas muito comuns são recusadas (WEAK_PASSWORD)' },
                city: { type: 'string', minLength: 2, maxLength: 100, example: 'São Paulo' },
              },
            },
          },
        },
      },
      responses: {
        201: { description: 'Usuário criado com sucesso, retorna token JWT' },
        400: { description: 'INVALID_INPUT — Campos inválidos | WEAK_PASSWORD — senha curta ou comum demais' },
        409: { description: 'EMAIL_ALREADY_EXISTS — Email já cadastrado' },
        429: { description: 'TOO_MANY_REQUESTS' },
      },
    },
  },
  {
    method: 'post',
    path: '/auth/login',
    handler: 'authController.login',
    middlewares: [],
    validation: { body: authSchemas.login },
    swagger: {
      tags: ['Auth'],
      summary: 'Autenticar usuário',
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['email', 'password'],
              properties: {
                email: { type: 'string', format: 'email', example: 'carlos@email.com' },
                password: { type: 'string', example: 'senha123' },
              },
            },
          },
        },
      },
      responses: {
        200: { description: 'Login realizado, retorna token JWT e dados do usuário' },
        401: { description: 'INVALID_CREDENTIALS — Email ou senha incorretos' },
        429: { description: 'TOO_MANY_REQUESTS' },
      },
    },
  },
  {
    method: 'post',
    path: '/auth/forgot-password',
    handler: 'authController.forgotPassword',
    middlewares: [],
    validation: { body: authSchemas.forgotPassword },
    swagger: {
      tags: ['Auth'],
      summary: 'Solicitar recuperação de senha',
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['email'],
              properties: {
                email: { type: 'string', format: 'email', example: 'carlos@email.com' },
              },
            },
          },
        },
      },
      responses: {
        200: { description: 'Instruções enviadas (ou email não encontrado, mesma resposta por segurança)' },
        429: { description: 'TOO_MANY_REQUESTS' },
      },
    },
  },
  {
    method: 'post',
    path: '/auth/validate-token',
    handler: 'authController.validateToken',
    middlewares: [],
    validation: { body: authSchemas.validateToken },
    swagger: {
      tags: ['Auth'],
      summary: 'Validar token de recuperação de senha',
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['token'],
              properties: {
                token: { type: 'string', example: 'abc123...' },
              },
            },
          },
        },
      },
      responses: {
        200: { description: '{ valid: true }' },
        400: { description: 'TOKEN_EXPIRED | TOKEN_ALREADY_USED' },
        404: { description: 'INVALID_TOKEN — Token não encontrado' },
      },
    },
  },
  {
    method: 'post',
    path: '/auth/reset-password',
    handler: 'authController.resetPassword',
    middlewares: [],
    validation: { body: authSchemas.resetPassword },
    swagger: {
      tags: ['Auth'],
      summary: 'Redefinir senha com token válido',
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['token', 'password'],
              properties: {
                token: { type: 'string', example: 'abc123...' },
                password: { type: 'string', minLength: 8, maxLength: 72, example: 'quadra-de-areia-8', description: 'Mínimo 8 caracteres; senhas muito comuns são recusadas (WEAK_PASSWORD)' },
              },
            },
          },
        },
      },
      responses: {
        200: { description: 'Senha redefinida com sucesso' },
        400: { description: 'TOKEN_EXPIRED | TOKEN_ALREADY_USED | INVALID_INPUT | WEAK_PASSWORD' },
        429: { description: 'TOO_MANY_REQUESTS' },
        404: { description: 'INVALID_TOKEN — Token não encontrado' },
      },
    },
  },
  {
    method: 'post',
    path: '/auth/logout',
    handler: 'authController.logout',
    middlewares: [authMiddleware],
    swagger: {
      tags: ['Auth'],
      summary: 'Sair: encerra todas as sessões da conta (tokens emitidos antes deixam de valer)',
      security: [{ BearerAuth: [] }],
      responses: {
        204: { description: 'Sessões encerradas' },
        401: { description: 'UNAUTHORIZED' },
      },
    },
  },
];
