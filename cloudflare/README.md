# BLACK HOLE CUP — gateway Cloudflare Workers

## Recursos existentes (Cloudflare Free)

- Worker: `blackholecup-mp-webhook`
- URL base: https://blackholecup-mp-webhook.blackholecup-esports.workers.dev
- Webhook: https://blackholecup-mp-webhook.blackholecup-esports.workers.dev/webhooks/mercadopago
- D1: `blackholecup-webhook-events`
- Arquivo-fonte versionavel: `cloudflare/worker.mjs`
- Banco D1 ligado ao Worker pelo binding `EVENTS_DB`

### Fluxo seguro

1. Mercado Pago envia POST ao endpoint publico.
2. Worker valida HMAC `x-signature`, `x-request-id` e identificador `data.id`.
3. Worker grava o evento no D1; so apos gravar responde 200.
4. Bot consulta `GET /internal/events` usando `Authorization: Bearer <MP_BRIDGE_TOKEN>`.
5. Bot busca o recurso de pagamento diretamente na API Mercado Pago e valida o pagamento no SQLite.
6. So apos sucesso, bot confirma o evento em `POST /internal/events/{id}/ack`.
7. Eventos nao confirmados continuam na fila para novo processamento.

**Atenção:** a fila so e um transporte de eventos; nao confirma inscricoes. Retornos do navegador tambem nao confirmam nada.

### Chave privada da ponte configurada localmente

O arquivo `scripts/configurar-ponte-privada.ps1` pode gerar uma nova chave no computador do proprietário, grava `MP_BRIDGE_TOKEN` e as URLs do gateway no `.env`, sem habilitar pagamentos. **A chave atual já está configurada nas duas pontas e autenticada. Não a gere novamente sem planejar também a rotação do segredo no Worker.**

Na máquina DESKTOP-ROKBEE1, execute `& '.\\scripts\\configurar-ponte-privada.ps1' -CopiarChave` dentro da pasta do projeto para copiar temporariamente a chave à área de transferência. Abra Workers & Pages > `blackholecup-mp-webhook` > Settings > Variables and Secrets e crie um segredo do tipo Secret chamado **BRIDGE_TOKEN**. Cole com Ctrl+V e publique. Limpe a área de transferência após salvar. Nunca divulgue a chave no chat.

### Segredos exigidos para registrar e operar o webhook real (ambos já configurados nesta verificação)

No Worker `blackholecup-mp-webhook`, em Settings > Variables and Secrets:

- `MP_WEBHOOK_SECRET`: assinatura secreta dos Webhooks de **Produção** da aplicacao Mercado Pago.
- `BRIDGE_TOKEN`: segredo aleatorio forte, com pelo menos 32 caracteres; compartilhe somente com o processo do bot no servidor.

Na configuracao privada `.env` do bot:

- `MP_WEBHOOK_URL`: URL de webhook Cloudflare acima.
- `MP_BRIDGE_BASE_URL`: URL base Cloudflare acima.
- `MP_BRIDGE_TOKEN`: mesmo segredo de `BRIDGE_TOKEN` do Worker.
- `MP_ACCESS_TOKEN`: Access Token de producao do Mercado Pago.
- `MP_WEBHOOK_SECRET`: assinatura secreta do webhook (apenas para rotas locais equivalentes).
- `MP_COLLECTOR_ID`: ID do recebedor confirmado pela API.
- `MP_CREDENTIAL_MODE=production`.
- `PUBLIC_BASE_URL`: endereco HTTPS do **site**, que precisa estar no ar para URLs de retorno e login; nao usar o endpoint do Worker como substituto de site.
- `MP_PAYMENTS_ENABLED=false` ate homologacao comprovada.

Jamais coloque credenciais ou tokens em repositórios, logs, prints ou mensagens.

### Endpoints

| Rota | Acesso | Resultado sem secrets |
| --- | --- | --- |
| GET /health | Publico | 200 |
| POST /webhooks/mercadopago | Mercado Pago assinado | 503 |
| GET /internal/events | Bearer token privado | 503 |
| POST /internal/events/:id/ack | Bearer token privado | 503 |

A fila D1 permanece protegida mesmo sem segredos, por nao expor uma rota de leitura publica.

## Estado operacional (09/11/2026)

O Worker esta publicado no endereco Workers.dev. Confirmados:
- `GET /health`: HTTP 200 por HTTPS publico;
- `GET /internal/events` com token privado do PC: HTTP 200;
- `GET https://api.mercadopago.com/users/me`: HTTP 200 e recebedor corresponde ao configurado;
- `MP_WEBHOOK_SECRET` e `BRIDGE_TOKEN`: presentes como secrets no Worker e configurados localmente;
- Teste assinado sintetico: HMAC falsa HTTP 401; HMAC correta HTTP 200; evento localizado via ponte autenticada e excluido do D1 por identificador exato (sem pagamento criado);
- `MP_PAYMENTS_ENABLED=false`: cobrancas reais continuam desativadas.

**Cadastro da URL na aplicação Mercado Pago ainda não foi confirmado.** A homologacao com pagamento real, site publico permanente e operacao continua do bot tambem permanecem pendentes. Não mudar `MP_PAYMENTS_ENABLED` sem homologacao e autorizacao.

### Como repetir o smoke test sem dinheiro

Use `node scripts/smoke-webhook-cloudflare.js --live-signed-probe` apenas enquanto `MP_PAYMENTS_ENABLED=false`. O teste cria uma notificação sintética assinada e **não cria pagamento**. Depois elimine estritamente o evento sintético do D1 pelo `PROBE_REQUEST_ID` e `PROBE_EVENT_ID` impressos no terminal; não apague notificações reais. Antes de repetir, confirme que a fila não está sendo processada por um servidor com pagamentos ativos.

## Manutencao

`npm test` inclui testes de Worker e da ponte. `npm run check` faz verificacao sintatica.

Para futuras atualizacoes, preservar o binding `EVENTS_DB` e os secrets de Worker. Manter uma copia privada do codigo e backup do banco; nao apagar o D1 ou o Worker com eventos pendentes.
