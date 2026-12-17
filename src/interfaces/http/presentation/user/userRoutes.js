const authMiddleware = require('../../middlewares/authMiddleware');
const userSchemas = require('./userSchemas')();

module.exports = [
  {
    method: 'post',
    path: '/users/:id/block',
    handler: 'userController.blockUser',
    middlewares: [authMiddleware],
    validation: { params: userSchemas.getById },
    swagger: {
      tags: ['Users'],
      summary: 'Bloquear um usuário',
      security: [{ BearerAuth: [] }],
      parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string', format: 'uuid' } }],
      responses: {
        204: { description: 'Usuário bloqueado' },
        400: { description: 'INVALID_INPUT' },
        401: { description: 'UNAUTHORIZED' },
        404: { description: 'USER_NOT_FOUND' },
      },
    },
  },
  {
    method: 'delete',
    path: '/users/:id/block',
    handler: 'userController.unblockUser',
    middlewares: [authMiddleware],
    validation: { params: userSchemas.getById },
    swagger: {
      tags: ['Users'],
      summary: 'Desbloquear um usuário',
      security: [{ BearerAuth: [] }],
      parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string', format: 'uuid' } }],
      responses: {
        204: { description: 'Usuário desbloqueado' },
        401: { description: 'UNAUTHORIZED' },
        404: { description: 'USER_NOT_FOUND' },
      },
    },
  },
  {
    method: 'get',
    path: '/users',
    handler: 'userController.listUsers',
    middlewares: [authMiddleware],
    validation: { query: userSchemas.list },
    swagger: {
      tags: ['Users'],
      summary: 'Buscar pessoas pelo nome (cada palavra casa com o começo de uma palavra do nome)',
      security: [{ BearerAuth: [] }],
      parameters: [
        { in: 'query', name: 'search', required: true, schema: { type: 'string', minLength: 2, maxLength: 100 } },
        { in: 'query', name: 'limit', schema: { type: 'integer', default: 20, maximum: 20 } },
      ],
      responses: {
        200: { description: '{ data: [{ id, name, city, avatarUrl }] } — no máximo 20, só dados públicos' },
        400: { description: 'INVALID_INPUT — termo de busca ausente ou curto' },
        401: { description: 'UNAUTHORIZED' },
      },
    },
  },
  {
    method: 'get',
    path: '/users/me/blocks',
    handler: 'userController.listBlocks',
    middlewares: [authMiddleware],
    swagger: {
      tags: ['Users'],
      summary: 'Listar IDs dos usuários que eu bloqueei',
      security: [{ BearerAuth: [] }],
      responses: {
        200: { description: '{ blockedIds: string[] }' },
        401: { description: 'UNAUTHORIZED' },
      },
    },
  },
  {
    method: 'get',
    path: '/users/me/export',
    handler: 'userController.exportMyData',
    middlewares: [authMiddleware],
    swagger: {
      tags: ['Users'],
      summary: 'Exportar meus dados (LGPD): perfil, jogos criados, participações, avaliações, pontos, denúncias feitas e bloqueios',
      security: [{ BearerAuth: [] }],
      responses: {
        200: { description: 'JSON com todos os dados da conta (sem o hash da senha)' },
        401: { description: 'UNAUTHORIZED' },
      },
    },
  },
  {
    method: 'delete',
    path: '/users/me',
    handler: 'userController.deleteAccount',
    middlewares: [authMiddleware],
    validation: { body: userSchemas.deleteAccount },
    swagger: {
      tags: ['Users'],
      summary: 'Excluir minha conta (LGPD): anonimiza o perfil, sai dos jogos futuros sem punição e encerra as sessões',
      security: [{ BearerAuth: [] }],
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['password'],
              properties: { password: { type: 'string', description: 'Senha atual, para confirmar' } },
            },
          },
        },
      },
      responses: {
        204: { description: 'Conta excluída' },
        400: { description: 'INVALID_PASSWORD | INVALID_INPUT' },
        401: { description: 'UNAUTHORIZED' },
        409: { description: 'ORGANIZING_FUTURE_GAMES — passe a organização ou cancele os jogos futuros antes' },
      },
    },
  },
  {
    method: 'get',
    path: '/users/me/penalties',
    handler: 'userController.listMyPenalties',
    middlewares: [authMiddleware],
    swagger: {
      tags: ['Users'],
      summary: 'Meus pontos e cartões: cada punição com motivo, jogo e data',
      security: [{ BearerAuth: [] }],
      responses: { 200: { description: 'Pontos, cartão, suspensão e histórico' } },
    },
  },
  {
    method: 'post',
    path: '/users/me/guidelines',
    handler: 'userController.acceptGuidelines',
    middlewares: [authMiddleware],
    swagger: {
      tags: ['Users'],
      summary: 'Aceitar as regras de convivência (exigido antes do primeiro jogo)',
      security: [{ BearerAuth: [] }],
      responses: { 200: { description: 'Usuário atualizado' } },
    },
  },
  {
    method: 'get',
    path: '/users/:id/events',
    handler: 'userController.listUserEvents',
    middlewares: [authMiddleware],
    validation: { params: userSchemas.getById },
    swagger: {
      tags: ['Users'],
      summary: 'Eventos criados ou com participação do usuário (todos os status, inclusive passados)',
      security: [{ BearerAuth: [] }],
      parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string', format: 'uuid' } }],
      responses: {
        200: { description: '{ data: Event[] }' },
        401: { description: 'UNAUTHORIZED' },
        404: { description: 'USER_NOT_FOUND' },
      },
    },
  },
  {
    method: 'get',
    path: '/users/:id',
    handler: 'userController.getUser',
    middlewares: [authMiddleware],
    validation: { params: userSchemas.getById },
    swagger: {
      tags: ['Users'],
      summary: 'Buscar perfil de um usuário por ID',
      security: [{ BearerAuth: [] }],
      parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string', format: 'uuid' } }],
      responses: {
        200: { description: 'Perfil do usuário' },
        401: { description: 'UNAUTHORIZED' },
        404: { description: 'USER_NOT_FOUND' },
      },
    },
  },
  {
    method: 'patch',
    path: '/users/me/password',
    handler: 'userController.changePassword',
    middlewares: [authMiddleware],
    validation: { body: userSchemas.changePassword },
    swagger: {
      tags: ['Users'],
      summary: 'Alterar senha do usuário autenticado',
      security: [{ BearerAuth: [] }],
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['currentPassword', 'newPassword'],
              properties: {
                currentPassword: { type: 'string' },
                newPassword: { type: 'string', minLength: 8, maxLength: 72, description: 'Senhas muito comuns são recusadas (WEAK_PASSWORD)' },
              },
            },
          },
        },
      },
      responses: {
        200: { description: 'Senha alterada. Retorna { token } novo — as outras sessões são encerradas' },
        400: { description: 'INVALID_PASSWORD, INVALID_INPUT ou WEAK_PASSWORD' },
        401: { description: 'UNAUTHORIZED' },
        404: { description: 'USER_NOT_FOUND' },
      },
    },
  },
  {
    method: 'patch',
    path: '/users/me',
    handler: 'userController.updateProfile',
    middlewares: [authMiddleware],
    validation: { body: userSchemas.updateProfile },
    swagger: {
      tags: ['Users'],
      summary: 'Atualizar perfil do usuário autenticado',
      security: [{ BearerAuth: [] }],
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                name: { type: 'string', minLength: 2, maxLength: 100 },
                city: { type: 'string', maxLength: 100, description: 'Vazio remove a cidade' },
                whatsapp: { type: 'string', maxLength: 25, description: 'Aceita máscara; guardado só com dígitos e DDI 55. Vazio remove. Quem estiver nos jogos que você organiza vê esse número; ninguém mais' },
              },
            },
          },
        },
      },
      responses: {
        200: { description: 'Perfil atualizado (whatsapp vem só no próprio perfil)' },
        400: { description: 'INVALID_WHATSAPP | INVALID_INPUT' },
        401: { description: 'UNAUTHORIZED' },
      },
    },
  },
];
