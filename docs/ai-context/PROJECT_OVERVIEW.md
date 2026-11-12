# BLACK HOLE — visão geral do projeto

## Resumo

BLACK HOLE CUP é uma aplicação privada de esports que reúne, no mesmo repositório, um site web, um bot Discord, gestão de campeonatos, contas e guildas, ranking, loja/licenciamento e integrações de pagamento. O código confirmado está em `WinnersCup-Avancado/`.

O produto usa um catálogo multi-jogo compartilhado. Os jogos cadastrados em `src/games.js` são:

- Fate Trigger (`fate-trigger`);
- VALORANT (`valorant`);
- SuperHero (`superhero`).

Esses registros selecionam e isolam perfis, torneios e guildas. Não foram encontrados motores de gameplay separados por jogo.

## Escopo do repositório

```text
WinnersCup-Avancado/
├── .github/workflows/       CI do GitHub
├── cloudflare/              gateway opcional de webhook
├── docs/ai-context/         contexto verificado para agentes de IA
├── scripts/                 operação, migração e homologação
├── src/                     servidor, bot e regras de domínio
├── test/                    suíte Node.js
├── web/                     renderização, estilos, assets e interações
├── Dockerfile               imagem da aplicação
├── compose.yaml             execução local com volume de dados
├── package.json             dependências e comandos
└── PLANO-MESTRE-BLACK-HOLE.txt
```

Ficam fora do repositório: `.env`, bancos SQLite, backups, logs, chaves, tokens, credenciais, pacotes de deploy e cópias operacionais. As pastas irmãs `Backups/`, `squarecloud-blackholecup-app/`, `squarecloud-blackholecup-homolog/` e o ZIP de homologação não são fontes independentes.

## Tecnologias confirmadas

- Node.js `>=22.13.0`, CommonJS;
- `discord.js` `^14.22.1`;
- `dotenv` `^16.6.1`;
- SQLite pelo módulo nativo `node:sqlite`;
- servidor HTTP nativo do Node.js;
- HTML renderizado no servidor, CSS e JavaScript sem framework SPA;
- Three.js, GSAP, ScrollTrigger e Lenis vendorizados localmente;
- Cloudflare Worker e D1 para a ponte de webhook opcional;
- Docker e Square Cloud como opções operacionais documentadas;
- GitHub Actions para `npm run verify`.

## Estado de confirmação

Confirmado no código: módulos, dependências, rotas, esquema, testes, CI e proteções de segredos. Registrado em documentação anterior, mas não reverificado ao vivo nesta centralização: estado atual dos deploys Square Cloud, Worker/D1 e credenciais das integrações. Não confirmado: homologação financeira real, desempenho de 60 fps em hardware fraco e conexão do Graphify.

## Leitura recomendada

1. `README.md` — operação geral;
2. `PLANO-MESTRE-BLACK-HOLE.txt` — histórico e fases;
3. `docs/ai-context/ARCHITECTURE.md` — fluxos técnicos;
4. `docs/ai-context/CURRENT_STATUS.md` — estado e pendências;
5. `docs/ai-context/HANDOFF.md` — continuação segura.
