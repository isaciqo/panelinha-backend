/**
 * Regra de senha para cadastro, reset e troca: mínimo de 8 caracteres e fora da
 * lista das senhas mais usadas (comparação sem diferenciar maiúsculas).
 * O login continua aceitando senhas antigas mais curtas.
 */
const PASSWORD_MIN = 8;
// bcrypt só considera os primeiros 72 bytes da senha
const PASSWORD_MAX = 72;

const COMMON_PASSWORDS = new Set([
  // sequências e repetições
  '12345678', '123456789', '1234567890', '12345678910', '0123456789', '01234567', '87654321', '98765432',
  '987654321', '9876543210', '11111111', '111111111', '1111111111', '00000000', '000000000', '22222222',
  '33333333', '44444444', '55555555', '66666666', '77777777', '88888888', '99999999', '12341234',
  '12121212', '11223344', '112233445566', '123123123', '123321123', '12344321', '1234512345', '123456123456',
  '147258369', '159753123', '159357456', '741852963', '963852741', '13579246', '24682468', '1q2w3e4r',
  '1q2w3e4r5t', '1qaz2wsx', 'qwer1234', 'qwerty123', 'qwertyui', 'qwertyuiop', 'asdfghjk', 'asdfghjkl',
  'zxcvbnm1', 'zxcvbnma', 'qazwsxedc', 'abcd1234', 'abc12345', 'abcdefgh', 'aaaaaaaa', 'a1b2c3d4',
  '1a2b3c4d', 'aa123456', 'a1234567', 'q1w2e3r4', 'q1w2e3r4t5', '123qwe123', '123abc123', 'abc123456',
  'qwe123456', 'asd123456', 'zaq12wsx', '!qaz2wsx', '1234qwer', 'qweasdzxc', '1qazxsw2', 'xxxxxxxx',
  // inglês
  'password', 'password1', 'password12', 'password123', 'passw0rd', 'p@ssw0rd', 'p@ssword', 'iloveyou',
  'iloveyou1', 'sunshine', 'princess', 'football', 'baseball', 'superman', 'trustno1', 'whatever',
  'welcome1', 'welcome123', 'starwars', 'computer', 'michelle', 'jennifer', 'charlie1', 'liverpool',
  'chelsea1', 'arsenal1', 'barcelona', 'mustang1', 'master123', 'letmein1', 'dragon123', 'monkey123',
  'shadow123', 'football1', 'basketball', 'pokemon1', 'minecraft', 'blink182', 'changeme', 'administrator',
  'admin123', 'admin1234', 'adminadmin', 'rootroot', 'internet', 'qwerty12', 'loveyou1', 'babygirl',
  'lovelove', 'test1234', 'testtest', 'samsung1', 'iloveu123', 'secret123', 'default1',
  // português
  'senha123', 'senha1234', 'senha12345', 'senhasenha', 'minhasenha', 'mudar123', 'mudarsenha', 'trocar123',
  'senhaforte', 'senha@123', 'senha.123', 'novasenha', 'teste123', 'teste1234', 'testando', 'brasil123',
  'brasil2014', 'brasil10', 'brasileiro', 'saopaulo', 'saopaulo1', 'riodejaneiro', 'flamengo', 'flamengo1',
  'flamengo10', 'flamengo123', 'mengao123', 'corinthians', 'corinthians1', 'timao123', 'palmeiras',
  'palmeiras1', 'verdao123', 'vasco123', 'vascodagama', 'fluminense', 'botafogo', 'botafogo1', 'gremio123',
  'internacional', 'cruzeiro', 'cruzeiro1', 'atletico', 'atleticomg', 'santos123', 'santosfc', 'bahia123',
  'saopaulofc', 'futebol1', 'futebol123', 'futebol10', 'neymar10', 'neymarjr', 'pele1940', 'ronaldinho',
  'jesuscristo', 'jesus123', 'jesusteama', 'deusefiel', 'deuseamor', 'deus1234', 'deus123456', 'eusoudedeus',
  'gabriel123', 'gabriela', 'mariana1', 'fernanda', 'amanda123', 'beatriz1', 'camila123', 'carolina',
  'juliana1', 'larissa1', 'leticia1', 'rafael123', 'lucas123', 'matheus1', 'pedro123', 'joao1234',
  'eduardo1', 'guilherme', 'gustavo1', 'rodrigo1', 'felipe123', 'bruno123', 'vitoria1', 'meuamor1',
  'teamo123', 'amorzinho', 'amoreterno', 'familia1', 'familia123', 'mamae123', 'papai123', 'mudar@123',
  'abcd@1234', 'panelinha', 'panelinha1', 'panelinha123', 'volei123', 'basquete', 'futsal123', 'pelada123',
  'qualquer1', 'qualquercoisa', 'naosei123', 'esqueci123', 'chocolate', 'chocolate1', 'morango1', 'estrela1',
  'cachorro', 'cachorro1', 'gatinho1', 'abacaxi1', 'batatinha', 'princesa', 'princesa1', 'docinho1',
]);

function isCommonPassword(password) {
  return COMMON_PASSWORDS.has(String(password).trim().toLowerCase());
}

/** Devolve o código do problema ('short' | 'common') ou null se a senha passa. */
function checkPassword(password) {
  if (typeof password !== 'string' || password.length < PASSWORD_MIN) return 'short';
  if (isCommonPassword(password)) return 'common';
  return null;
}

const MESSAGES = {
  short: `A senha precisa ter pelo menos ${PASSWORD_MIN} caracteres.`,
  common: 'Essa senha é muito fácil de adivinhar. Escolhe outra.',
};

module.exports = { PASSWORD_MIN, PASSWORD_MAX, COMMON_PASSWORDS, isCommonPassword, checkPassword, MESSAGES };
