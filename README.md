# Panelinha (backend)

API do Panelinha: Node 22, Express, MongoDB (Mongoose). `npm start` sobe a API; a configuração está em `.env.example`.

## Testes, contrato e desempenho

| Comando | O que faz | Precisa de Mongo? |
|---|---|---|
| `npm test` | testes unitários (rápidos, com mocks) | não |
| `npm run test:contract` | sobe o app de verdade e confere se o JSON das rotas bate com o que o front espera (`tests/contract/schemas.js`); também roda os testes de integração com o banco (`tests/integration/`: trava dos jobs, busca por cidade) | sim |
| `npm run perf` | teste de carga com autocannon (req/s, p50/p97.5/p99, erros); falha se houver erro, resposta não-2xx ou p99 acima do limite | sim |
| `npm run explain:queries` | cria ~20 mil jogos e mostra o plano (`explain("executionStats")`) das consultas principais: índice usado, documentos examinados x devolvidos, ms | sim |

Os três últimos escolhem o Mongo assim:

- **Docker (recomendado no dia a dia):** defina `TEST_MONGODB_URI`. Cada execução usa um banco novo (`panelinha_contract_*`, `panelinha_perf_*`) e apaga no fim.

  ```bash
  docker run -d --name panelinha-teste-mongo -p 127.0.0.1:27018:27017 mongo:8
  TEST_MONGODB_URI=mongodb://127.0.0.1:27018 npm run test:contract
  TEST_MONGODB_URI=mongodb://127.0.0.1:27018 npm run perf
  ```

- **Sem Docker (CI):** sem `TEST_MONGODB_URI`, sobe um `mongodb-memory-server`. Na primeira vez ele baixa o binário do mongod (cerca de 100 MB no Linux e mais de 600 MB no Windows), então a primeira execução demora.

Opções do `npm run perf`: `PERF_P99_MS` (limite do p99 em ms, padrão 300), `PERF_DURATION` (segundos por rota, padrão 10), `PERF_CONNECTIONS` (padrão 10), `PERF_WARMUP` (segundos de aquecimento, padrão 2), `PERF_EVENTS` (jogos criados, padrão 5000). O app roda com `DISABLE_JOBS=1` e `DISABLE_RATE_LIMIT=1` (este só vale fora de produção). Com Mongo no Docker Desktop (Windows/Mac), cada ida ao banco custa uns 2 a 3 ms a mais, e a cauda (p99) oscila bastante. Compare medições feitas na mesma máquina.

`explain:queries` aceita `EVENTS` e `USERS` (volume) e `JSON=1` (saída em JSON, para comparar antes e depois de mexer em índices).

## Jobs agendados

Os jobs (lembretes, cancelamento por mínimo, presença, cobranças e avaliações) rodam a cada minuto dentro da API. Com mais de uma instância, uma trava na coleção `jobLocks` garante que só uma roda cada ciclo. Se a instância morrer, a trava expira em 5 minutos. `DISABLE_JOBS=1` desliga os jobs.
