# API de campanhas WhatsApp

API para criar campanhas de mensagens em massa, disparar o envio por um provedor externo e acompanhar o andamento de cada mensagem.

## 1. Como eu entendi o problema

A empresa precisa enviar WhatsApp em massa a partir de campanhas. Cada campanha tem um texto com variáveis, por exemplo `Olá {{nome}}, seu pedido {{pedido}} saiu para entrega.`, e uma lista de contatos com telefone e os valores dessas variáveis.

A API precisa:

- criar a campanha e cadastrar os contatos;
- iniciar o envio;
- mostrar quantas mensagens foram enviadas, entregues, lidas ou falharam, com o motivo de cada falha.

Regras que identifiquei no enunciado e no `fakeProvider.js`:

- Os contatos vêm de planilhas e podem ter telefone inválido, repetido ou informação faltando.
- Uma campanha pode ter milhares de contatos, então o envio não pode acontecer no próprio request HTTP.
- O provedor simulado tem latência de 50 a 200 ms.
- Telefone terminado em `0000` é falha definitiva (`400` / `invalid_number`).
- Payload inválido (`to` ou `body` fora do esperado, ou `body` vazio) é falha definitiva (`400` / `invalid_payload`).
- Uma fração das chamadas falha de forma temporária (`503` / `provider_unavailable`), controlada por `FAKE_FAIL_RATE` (padrão `0.2`).
- Depois do envio, o provedor avisa o resultado em `POST /webhooks/provider` com `event_id`, `provider_message_id` e `status` (`delivered`, `read` ou `failed`).
- Esses avisos podem chegar repetidos e fora de ordem.

Premissas que assumi onde o enunciado não fecha a regra:

- Este teste não exige autenticação.
- O telefone é normalizado para dígitos e aceito com 10 a 15 dígitos.
- Telefone vazio, curto demais ou que não seja string/número é rejeitado no cadastro.
- Telefone terminado em `0000` é rejeitado já no cadastro, porque o provedor nunca aceitaria esse número.
- Telefone duplicado na mesma campanha: o primeiro válido entra; os seguintes saem com `duplicate_phone`.
- As variáveis obrigatórias são extraídas de `{{chave}}`. Contato sem alguma delas sai com `missing_variable`.
- Linha que não é objeto sai com `invalid_contact`. `variables` que não é objeto sai com `invalid_variables`. Valor presente, mas inutilizável, sai com `invalid_variable`.
- A campanha é aceita mesmo com contatos ruins, desde que exista pelo menos um contato válido. A resposta traz o relatório dos rejeitados.
- Id de campanha que não é UUID retorna `400 invalid_campaign_id`.
- Template vazio, lista vazia ou nenhum contato válido retorna `400`.
- O envio só começa em campanha `draft`. Um segundo start, inclusive simultâneo, retorna `409`.
- `POST /campaigns/:id/send` responde `202` e o worker envia em background.
- O corpo final é a interpolação do template. Corpo vazio não é enviado ao provedor.
- Webhook com payload inválido retorna `400`.
- `event_id` repetido retorna `200` e não altera o estado.
- `provider_message_id` desconhecido retorna `200` com `ignored`, para o provedor não reenviar em loop. O evento fica registrado.
- A ordem de sucesso é `sent < delivered < read`. Evento atrasado não rebaixa status. `read` pode chegar antes de `delivered`.
- `failed` via webhook só vale se a mensagem ainda não estiver `delivered` ou `read`.
- Falha `503` tem até 5 tentativas, com backoff de 1s, 2s, 4s, 8s e 16s. Depois disso a mensagem fica `failed` com `provider_unavailable`.
- Falha `400` do provedor não tem retry.

## 2. Decisões e por quê

- **TypeScript + Fastify + Prisma + PostgreSQL.** O enunciado pede Node.js 18+ e banco relacional. Fastify é leve e já traz logger e schema HTTP. Prisma deixa o modelo explícito e as migrations reproduzíveis. PostgreSQL permite `SELECT FOR UPDATE SKIP LOCKED`, que é a base da fila deste desenho.
- **Aceitação parcial dos contatos.** Recusar a planilha inteira por causa de algumas linhas ruins travaria a operação. Persistir os válidos e devolver os rejeitados com o motivo permite corrigir só o que falhou.
- **API e worker separados.** O request de start só enfileira as mensagens. O worker busca lotes, chama o provedor e trata retry. Isso isola a latência de 50–200 ms e as falhas 503.
- **Fila no próprio PostgreSQL.** Para o prazo do teste, um worker com `SKIP LOCKED` evita Redis e ainda processa milhares de mensagens com segurança entre concorrentes. Se o processo cair, o lock expira e a mensagem volta a ser elegível.
- **Máquina de estados monotônica.** Webhook repetido ou fora de ordem é esperado. Por isso `event_id` é único e o status só avança.
- **`fakeProvider.js` intacto.** O arquivo é importado como está. A aplicação só envolve a chamada para classificar `400`, `503` e erro inesperado.
- **OpenAPI em `/docs`.** Além do README, a API pode ser explorada pelo Swagger fora de produção.

Com mais tempo, ou em produção, eu trocaria a fila em PostgreSQL por Redis + BullMQ. Isso daria retry nativo, delayed jobs, métricas de fila e menos carga de polling no banco. Mantive o desenho atual porque entrega o pedido com menos peças no `docker compose`.

## Segurança básica

O teste não pede autenticação, e o webhook precisa continuar aceitando o payload do enunciado sem token. Por isso a proteção ficou no essencial para subir e avaliar a API com menos superfície exposta:

- **Helmet.** A API envia cabeçalhos HTTP de segurança. Em produção, a Content Security Policy também fica ativa.
- **Rate limit.** Cada origem tem um teto de requisições por janela (`RATE_LIMIT_MAX` e `RATE_LIMIT_WINDOW_MS`). O excesso retorna `429` com `rate_limited`.
- **Limite de body.** O Fastify recusa payload acima de `BODY_LIMIT_BYTES`.
- **Limites de entrada.** Nome, template, quantidade de contatos, valor de variável e IDs do webhook têm tamanho máximo. Isso evita payload abusivo sem mudar o contrato das rotas.
- **Validação do webhook.** `event_id`, `provider_message_id` e `status` continuam obrigatórios. Status fora de `delivered`, `read` e `failed` retorna `400`.
- **Swagger só fora de produção.** `/docs` ajuda no desenvolvimento e some quando `NODE_ENV=production`, que é o modo do Compose.
- **Processo sem root.** A imagem Docker executa a API e o worker com o usuário `node`.
- **PostgreSQL só em localhost.** No Compose, a porta `5432` fica publicada em `127.0.0.1`.
- **Segredos fora do Git.** O `.env` não entra no repositório. O Compose aceita `POSTGRES_PASSWORD` e, se a variável não existir, usa o padrão local `campaigns` para o `docker compose up` continuar subindo.

Ficaram de fora autenticação de usuário, autorização por dono da campanha e assinatura HMAC do webhook. Isso entra na seção do que eu faria em produção.

## 3. Como rodar o projeto e os testes

### Com Docker

```bash
docker compose up --build
```

A API sobe em `http://localhost:3000`. Fora de produção, o Swagger fica em `http://localhost:3000/docs`.

O Compose sobe sem `.env`, com usuário, senha e banco padrão `campaigns`. O PostgreSQL fica publicado só em `127.0.0.1:5432`.

Para reduzir falhas temporárias do provedor durante um teste manual:

```bash
FAKE_FAIL_RATE=0 docker compose up --build
```

### Sem Docker

É preciso Node.js 18+, PostgreSQL e as variáveis de `.env.example`. Troque `POSTGRES_PASSWORD` e alinhe o `DATABASE_URL`. O `DATABASE_URL` deve forçar `TimeZone=UTC`, porque o worker compara `next_attempt_at` com timestamps gravados em UTC.

```bash
cp .env.example .env
npm install
npx prisma migrate deploy
npm run build
npm start
```

Em outro terminal:

```bash
npm run start:worker
```

### Testes

Com o banco disponível e `DATABASE_URL` apontando para ele:

```bash
npm test
```

Os testes cobrem cadastro parcial, interpolação, start sequencial e simultâneo, retry de `503`, falha `400` sem retry, webhook duplicado/fora de ordem, ids inválidos e totais da campanha.

### Exemplos de chamadas

Criar campanha:

```bash
curl -X POST http://localhost:3000/campaigns \
  -H "Content-Type: application/json" \
  -d "{
    \"name\": \"Pedido saiu\",
    \"template\": \"Olá {{nome}}, seu pedido {{pedido}} saiu para entrega.\",
    \"contacts\": [
      { \"phone\": \"5511988881111\", \"variables\": { \"nome\": \"Ana\", \"pedido\": \"123\" } },
      { \"phone\": \"5511988880000\", \"variables\": { \"nome\": \"Bruno\", \"pedido\": \"456\" } },
      { \"phone\": \"5511988881111\", \"variables\": { \"nome\": \"Ana 2\", \"pedido\": \"789\" } }
    ]
  }"
```

A resposta `201` traz os aceitos e os rejeitados (`invalid_number`, `duplicate_phone`, `missing_variable`, `invalid_variable`, `invalid_variables`, `invalid_contact`, `missing_phone`, `invalid_phone`).

Iniciar envio:

```bash
curl -X POST http://localhost:3000/campaigns/ID_DA_CAMPANHA/send
```

Acompanhar totais:

```bash
curl http://localhost:3000/campaigns/ID_DA_CAMPANHA
```

Listar falhas com motivo:

```bash
curl "http://localhost:3000/campaigns/ID_DA_CAMPANHA/messages?status=failed"
```

Simular o aviso do provedor. O `provider_message_id` sai na listagem de mensagens depois do envio:

```bash
curl -X POST http://localhost:3000/webhooks/provider \
  -H "Content-Type: application/json" \
  -d "{
    \"event_id\": \"evt_001\",
    \"provider_message_id\": \"pm_8f2c\",
    \"status\": \"delivered\"
  }"
```

Healthcheck:

```bash
curl http://localhost:3000/health
```

## 4. O que ficou de fora e o que eu faria com mais tempo ou em produção

- Autenticação, autorização e multi-tenant.
- Upload de CSV/XLSX. Hoje a API recebe JSON; o relatório de rejeição já prepara o tratamento da planilha.
- Redis + BullMQ no lugar da fila em PostgreSQL.
- Rate limit, circuit breaker e métricas do provedor real.
- Observabilidade: tracing, dashboard de fila e alertas de falha.
- Paginação e filtros mais ricos no acompanhamento.
- Assinatura/HMAC no webhook.
- Testes de carga com milhares de contatos.

O prazo do teste pediu prioridade no fluxo principal: cadastro tolerante a planilha suja, envio assíncrono, retry das falhas passageiras e webhook idempotente.
