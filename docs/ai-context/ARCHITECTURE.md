# Arquitetura técnica

## Forma do sistema

O projeto é um monorepo e, na configuração principal, um único processo Node.js inicia o bot Discord, o servidor HTTP, o processador de webhooks, a reconciliação de pagamentos e o agendador de backups.

```text
Discord ───────┐
               ├──> src/index.js ──> domínio/store ──> SQLite local
Navegador ─> HTTP ┤       │
               │       Discord bot
Mercado Pago ──┘       reconciliação
      │
      └─> Cloudflare Worker/D1 ──ponte autenticada──> processo Node (opcional)
```

O SQLite pressupõe uma única instância gravadora. Escalar horizontalmente sem trocar a camada de persistência não está suportado.

## Pontos de entrada

| Ponto | Responsabilidade |
|---|---|
| `src/index.js` | boot geral, bot, HTTP, reconciliação e estado de pagamentos |
| `src/http.js` | roteador principal, portal autenticado e composição dos subroteadores |
| `src/discord.js` | cliente Discord, comandos, modais e notificações |
| `src/store.js` | acesso SQLite e regras de persistência de torneios/resultados/pagamentos |
| `cloudflare/worker.mjs` | recebimento durável de webhook e fila D1 externa |
| `web/components/*.js` | páginas novas renderizadas no servidor |
| `web/views.js` | telas legadas e composição histórica |

## Camadas do servidor

- `src/routes/public.js`: páginas e API pública de leitura.
- `src/routes/api.js`: API JSON autenticada.
- `src/routes/admin.js`: operações da organização.
- `src/routes/webhook.js`: entrada Mercado Pago.
- `src/account-http.js`: OAuth Discord, conta, perfis, guildas e inscrições.
- `src/http-kit.js`: cookies, respostas, CSP e utilitários HTTP.
- `src/request-context.js`: sessão corrente via `AsyncLocalStorage`.

O portal está fechado para visitantes por decisão registrada: páginas e APIs exigem sessão, exceto login/OAuth, assets, saúde e webhook técnico. Rotas administrativas exigem autorização adicional e as mutações usam CSRF.

## Domínio

- `src/games.js`: catálogo canônico de jogos.
- `src/community.js`: contas, sessões, guildas e vínculos de jogadores.
- `src/profiles.js`: perfil competitivo por jogo.
- `src/site-registration.js`: inscrição web em campeonatos.
- `src/scoring.js`: regras e cálculo de pontuação.
- `src/licensing.js`: produtos, pedidos e códigos de licença.
- `src/webhook-processor.js`: processamento idempotente de notificações.
- `src/reconciliation.js`: repetição, consulta e ponte Cloudflare.

## Front-end

As páginas são HTML gerado no servidor. O design system fica em `web/tokens.css`, `web/ui.css` e `web/components/index.js`. A cena do buraco negro usa módulos locais em `web/motion/`; o login atual usa uma composição independente com fallback e opção de reduzir movimento. Assets públicos são allowlisted e versionados por hash em `src/static-assets.js`.

## Testes e CI

`npm test` executa `node --test test/*.test.js`. `npm run check` aplica `node --check` aos pontos de entrada JavaScript. `npm run verify` executa ambos. `.github/workflows/ci.yml` usa Node 22.13.0 e roda a verificação em push e pull request.

Não existe etapa de compilação do JavaScript; a aplicação é interpretada diretamente pelo Node. O Dockerfile empacota o mesmo runtime.
