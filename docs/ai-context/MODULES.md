# Módulos e estado

| Área | Arquivos principais | Estado confirmado no código |
|---|---|---|
| Boot e configuração | `src/index.js`, `src/config.js` | Implementado; falha cedo quando configuração obrigatória do bot está ausente |
| Site HTTP | `src/http.js`, `src/routes/`, `src/http-kit.js` | Implementado; portal autenticado, CSP, headers e rate limit |
| Autenticação | `src/account-http.js`, `src/community.js` | OAuth Discord, sessões server-side, CSRF e logout POST implementados |
| Bot de campeonatos | `src/discord.js`, `src/bot/messages.js` | Comandos, anúncios, inscrições e mensagens multi-jogo implementados; visual de embeds ainda pode evoluir |
| Jogos | `src/games.js` | Fate Trigger, VALORANT e SuperHero registrados no catálogo compartilhado |
| Perfis | `src/profiles.js`, `web/components/profile.js` | Perfil competitivo separado por jogo implementado |
| Guildas | `src/community.js`, `web/components/guilds.js` | Criação, membros, liderança e convites do backend implementados; o ID visual de 8 dígitos da tela atual é demonstração e ainda não valida/entra na guilda |
| Torneios e inscrições | `src/store.js`, `src/site-registration.js`, `web/components/tournament.js` | Modos, vagas, escalações, inscrições e estados implementados |
| Ranking e resultados | `src/scoring.js`, `web/scoreboard.js`, `web/final.js` | Pontuação por queda, homologação, pódio, MVP parcial, CSV e auditoria implementados |
| Loja e licenças | `src/licensing.js`, `web/components/shop.js`, `web/ui/redeem.js` | Produtos, pedidos e resgate de código implementados; depende da confirmação de pagamento |
| Mercado Pago | `src/mercadopago.js`, `src/webhook-processor.js`, `src/reconciliation.js` | Checkout Pro, HMAC, idempotência, estorno e reconciliação implementados; produção permanece desativada por configuração |
| Gateway Cloudflare | `cloudflare/worker.mjs`, `src/bridge.js` | Worker/D1 e ponte Bearer implementados e testados localmente; estado ao vivo não foi reverificado nesta missão |
| Backups e migrações | `src/backup.js`, `src/migrations.js` | Migrações aditivas, integridade e rotação local implementadas; backup externo permanece pendente |
| UI e movimento | `web/components/`, `web/motion/`, `web/ui/` | Design preto-e-luz, Three.js/fallback, responsividade e redução de movimento implementados |
| Infraestrutura | `Dockerfile`, `compose.yaml`, `.github/workflows/ci.yml` | Empacotamento e CI definidos; nenhum deploy foi realizado nesta centralização |

## Estado por jogo

Os três jogos usam a mesma infraestrutura. `game_id` separa perfis, guildas e torneios. Não há, hoje, módulos de regra específicos para Fate Trigger, VALORANT ou SuperHero; diferenças são catálogo, identidade e dados associados.

## Funcionalidades explicitamente pendentes

- sistema real do ID de guilda com oito dígitos e rotação a cada dois minutos;
- homologação financeira ponta a ponta antes de dinheiro real;
- backup externo automático;
- auditoria formal Lighthouse/WCAG;
- medição de desempenho em hardware fraco;
- acabamento visual incremental ainda em andamento;
- lançamento de produção e tag 2.0.0.
