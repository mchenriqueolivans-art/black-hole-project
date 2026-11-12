# Decisões de arquitetura confirmadas

## Monorepo

Site, bot, domínio, banco e integrações permanecem juntos. Eles compartilham `package.json`, `src/index.js`, SQLite e a mesma suíte. Separar repositórios agora duplicaria contratos e perderia contexto sem corresponder à arquitetura real.

## Node.js 22.13 ou superior

O projeto usa `node:sqlite`; por isso o requisito de engine está fixado em `>=22.13.0` e o CI usa exatamente 22.13.0.

## SQLite de instância única

Persistência local foi escolhida para o estágio atual. O código e a documentação operacional assumem um único processo gravador, backups periódicos e migrações aditivas.

## Catálogo de jogos em código

Fate Trigger, VALORANT e SuperHero ficam em `src/games.js`, não em tabela `games`. `game_id` é validado na aplicação e usado para isolamento das entidades.

## Portal autenticado

O site completo exige login Discord. Login/OAuth, assets, saúde e webhook técnico são exceções explícitas. APIs devolvem 401; páginas preservam destino interno seguro.

## Pagamentos desligados por padrão

Código de produção existe, mas nenhuma cobrança deve ser liberada sem prontidão, credenciais corretas, homologação e autorização. `MP_PAYMENTS_ENABLED` é o interruptor central.

## Webhook durável e idempotente

Eventos são registrados antes do processamento, aceitam repetição segura e podem usar Cloudflare D1 como ponte externa. Valor, moeda, recebedor, ambiente e referência são conferidos antes de liberar uma vaga ou licença.

## Front-end sem SPA

O servidor gera HTML. CSS e JavaScript progressivo adicionam movimento e interações; formulários essenciais mantêm fluxo server-side quando aplicável. Assets são locais e versionados por hash.

## Histórico Git preservado

O novo GitHub recebe o histórico relevante existente. O estado atual do redesign será `main` remoto; a baseline local antiga será preservada com nome explícito, sem rebase ou squash.

## Scripts operacionais por allowlist

Somente scripts auditados e nomeados explicitamente no `.gitignore` são publicados. `scripts/configurar-mercado-pago.ps1`, `scripts/configurar-squarecloud-bot.js` e `scripts/homologar-assinatura-webhook.js` permanecem apenas locais porque os fluxos legados podem conservar controles financeiros incorretos, apontar para o aplicativo principal quando anunciam homologação ou deixar eventos sintéticos sem limpeza.

## Limites ainda abertos

- o ID de guilda de oito dígitos é apenas visual até existir contrato de backend;
- não há decisão confirmada sobre banco compartilhado para escala horizontal;
- não há licença raiz do código próprio;
- produção, Graphify e integrações reais precisam de validação externa.
