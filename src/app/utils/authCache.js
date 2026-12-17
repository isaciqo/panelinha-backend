/**
 * Cache curto (por instância) do que o authMiddleware precisa checar a cada pedido:
 * se a conta existe, se foi excluída e quando a senha mudou / as sessões foram encerradas.
 * Evita uma ida ao banco por requisição. Troca de senha, reset, logout e exclusão
 * chamam invalidate() na hora; com mais de uma instância, as outras demoram até TTL_MS.
 */
const TTL_MS = 30 * 1000;
const MAX_ENTRIES = 5000;

const entries = new Map();

function get(userId) {
  const hit = entries.get(userId);
  if (!hit) return undefined;
  if (hit.expiresAt <= Date.now()) {
    entries.delete(userId);
    return undefined;
  }
  return hit.data;
}

function set(userId, data) {
  entries.delete(userId);
  // Map guarda a ordem de inserção: o primeiro é o mais antigo
  while (entries.size >= MAX_ENTRIES) {
    entries.delete(entries.keys().next().value);
  }
  entries.set(userId, { data, expiresAt: Date.now() + TTL_MS });
}

function invalidate(userId) {
  entries.delete(userId);
}

function clear() {
  entries.clear();
}

function size() {
  return entries.size;
}

module.exports = { get, set, invalidate, clear, size, TTL_MS, MAX_ENTRIES };
