/**
 * Roda `fn` em cada item com no máximo `limit` ao mesmo tempo.
 * Devolve os resultados na ordem dos itens; o primeiro erro rejeita (como Promise.all).
 */
async function mapLimit(items, limit, fn) {
  const list = [...items];
  const results = new Array(list.length);
  let next = 0;
  const worker = async () => {
    while (next < list.length) {
      const i = next++;
      results[i] = await fn(list[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(Math.max(limit, 1), list.length) }, worker));
  return results;
}

module.exports = { mapLimit };
