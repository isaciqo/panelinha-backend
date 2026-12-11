const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const DEFAULT_DURATION_MIN = 60;

const eventStart = event => new Date(event.dateTime).getTime();
const eventEnd = event => eventStart(event) + (event.duration || DEFAULT_DURATION_MIN) * MINUTE;

/** Mês corrente no horário de Brasília, no formato YYYY-MM (usado pelo coringa mensal). */
function monthKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' })
    .formatToParts(date);
  const y = parts.find(p => p.type === 'year').value;
  const m = parts.find(p => p.type === 'month').value;
  return `${y}-${m}`;
}

/** Data e hora legíveis no horário de Brasília (para emails e motivos de punição). */
function formatWhen(date) {
  return new Date(date).toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
  });
}

module.exports = { MINUTE, HOUR, DAY, DEFAULT_DURATION_MIN, eventStart, eventEnd, monthKey, formatWhen };
