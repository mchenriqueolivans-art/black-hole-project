# Integrações externas

## Discord

Usos confirmados: bot, comandos slash, modais, anúncios, notificações, OAuth2, identidade da conta e autorização da organização. Implementação em `src/discord.js` e `src/account-http.js`.

Variáveis: `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_GUILD_ID`, `ADMIN_DISCORD_IDS`, `STAFF_LOG_CHANNEL_ID`.

Estado: código e testes locais presentes. Credenciais e OAuth real não foram exercitados nesta centralização.

## Mercado Pago Checkout Pro

Usos confirmados: preferência de checkout, consulta da API, webhook assinado, idempotência, estorno, reconciliação e liberação de inscrição/licença somente após validação. Implementação em `src/mercadopago.js`, `src/routes/webhook.js`, `src/webhook-processor.js` e `src/reconciliation.js`.

Variáveis principais: `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET`, `MP_WEBHOOK_URL`, `MP_COLLECTOR_ID`, `MP_CREDENTIAL_MODE`, `MP_PAYMENTS_ENABLED`.

Estado: integração implementada, mas `MP_PAYMENTS_ENABLED=false` é o estado seguro. Homologação financeira real e autorização para cobrança continuam pendentes.

## Cloudflare Worker e D1

`cloudflare/worker.mjs` recebe notificações, valida assinatura, grava eventos no D1 e expõe leitura/ACK autenticados para a ponte em `src/bridge.js`. `cloudflare/README.md` registra um Worker e banco D1 históricos.

Estado: código e testes presentes. A existência e configuração ao vivo não foram reverificadas durante esta missão; não trate o registro documental como prova operacional atual.

## Square Cloud

O plano mestre registra ambientes de homologação e produção. A fonte do repositório não contém `squarecloud.app`; os diretórios irmãos `squarecloud-*` são cópias de pacote e ficam fora do GitHub.

Estado: deploy de homologação foi registrado anteriormente; produção não foi tocada nesta centralização e o estado ao vivo deve ser verificado antes de qualquer operação.

## GitHub Actions

`.github/workflows/ci.yml` instala com `npm ci` em Node 22.13.0 e executa `npm run verify` em push e pull request. Pagamentos ficam desativados no job.

## Bibliotecas vendorizadas

Three.js, GSAP/ScrollTrigger, Lenis, Phosphor Icons e a fonte Archivo são servidos localmente. Licenças e notas existentes ficam em `web/vendor/` e `web/fonts/`. O projeto não possui uma licença raiz declarada; o repositório deve permanecer privado até que o proprietário defina a política de licenciamento do código próprio.
