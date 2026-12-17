// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  // Sem corpo, query nem valores no log: só rota e id da requisição
  const route = req.route && req.route.path ? req.route.path : String(req.path || '').slice(0, 120);
  const context = `[${req.method}] ${route} req=${req.id || '-'}`;

  if (err.isAppError) {
    console.warn(`[AppError] ${context} → ${err.statusCode} ${err.code}`);
    return res.status(err.statusCode).json({
      error: err.code,
      message: err.message,
    });
  }

  // Erros do express.json(): JSON malformado ou corpo grande demais
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'INVALID_JSON', message: 'JSON inválido no corpo da requisição' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'PAYLOAD_TOO_LARGE', message: 'Corpo da requisição muito grande' });
  }

  if (err.isJoi || err.name === 'ValidationError') {
    const items = err.details || [];
    // Senha nova fraca (curta ou comum): código próprio, com a mensagem do problema
    const weak = items.find(d => typeof d.type === 'string' && d.type.startsWith('password.'));
    if (weak) {
      console.warn(`[Validation] ${context} → WEAK_PASSWORD`);
      return res.status(400).json({ error: 'WEAK_PASSWORD', message: weak.message });
    }
    const details = items.length ? items.map(d => d.message) : [err.message];
    // Só os nomes dos campos: as mensagens podem repetir o valor enviado
    const fields = items.map(d => (d.path || []).join('.')).filter(Boolean);
    console.warn(`[Validation] ${context} campos=${fields.join(',') || '-'}`);
    return res.status(400).json({
      error: 'INVALID_INPUT',
      message: 'Algum campo está faltando ou errado. Confere e tenta de novo.',
      details,
    });
  }

  if (err.name === 'CastError') {
    return res.status(400).json({ error: 'INVALID_INPUT', message: 'Algum campo está faltando ou errado. Confere e tenta de novo.' });
  }

  if (err.code === 11000) {
    // keyValue traz o valor (ex.: email): loga só o nome do campo
    console.warn(`[DuplicateKey] ${context} campos=${Object.keys(err.keyValue || {}).join(',')}`);
    return res.status(409).json({
      error: 'DUPLICATE_KEY',
      message: 'Registro duplicado',
    });
  }

  console.error(`[UnhandledError] ${context} ${err.name || 'Error'}: ${err.message}\n${err.stack || ''}`);
  return res.status(500).json({
    error: 'INTERNAL_SERVER_ERROR',
    message: 'Algo deu errado do nosso lado. Tenta de novo daqui a pouco.',
  });
};

module.exports = errorHandler;
