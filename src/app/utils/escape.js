function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Cada letra vira uma classe com as variações acentuadas: "sao paulo" casa com "São Paulo" e vice-versa.
// Maiúsculas acentuadas vão explícitas: não dependemos do 'i' do Mongo para letras fora do ASCII.
const ACCENT_CLASSES = {
  a: 'aáàâãäÁÀÂÃÄ', e: 'eéèêëÉÈÊË', i: 'iíìîïÍÌÎÏ', o: 'oóòôõöÓÒÔÕÖ', u: 'uúùûüÚÙÛÜ', c: 'cçÇ', n: 'nñÑ',
};

function stripAccents(value) {
  return String(value).normalize('NFD').replace(/[̀-ͯ]/g, '');
}

// Forma de busca: sem acento, minúscula e com espaços únicos ("  SÃO   Paulo " → "sao paulo").
function normalizeSearch(value) {
  return stripAccents(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

// Regex (para usar com a opção 'i') que ignora acentos e espaços repetidos.
function accentInsensitiveRegex(value) {
  return stripAccents(value)
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .map(word => escapeRegex(word).replace(/[aeiouncç]/g, ch => `[${ACCENT_CLASSES[ch]}]`))
    .join('\\s+');
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

module.exports = { escapeRegex, escapeHtml, stripAccents, normalizeSearch, accentInsensitiveRegex };
