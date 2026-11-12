# Banco de dados

## Tecnologia e arquivo

O projeto usa SQLite pelo módulo `node:sqlite`. O caminho vem de `DB_PATH`; o padrão de desenvolvimento fica sob `data/`. Todo banco e seus arquivos WAL/SHM são ignorados pelo Git e não devem ser enviados ao Graphify.

## Estrutura confirmada

### Campeonatos e resultados

- `tournaments`
- `registrations`
- `players`
- `matches`
- `player_match_stats`
- `round_settings`
- `official_rounds`
- `official_tournaments`

### Contas e comunidade

- `user_accounts`
- `account_sessions`
- `oauth_login_states`
- `player_profiles`
- `esports_guilds`
- `esports_guild_members`
- `player_claims`

### Pagamentos, webhooks e loja

- `payment_events`
- `webhook_events`
- `products`
- `orders`
- `license_codes`

### Operação

- `audit_logs`
- `schema_migrations`

## Criação e migrações

`src/schema.sql` cria a linha de base. `src/store.js` e `src/community.js` garantem tabelas e colunas históricas necessárias. `src/migrations.js` registra migrações versionadas, crescentes e transacionais:

1. perfis competitivos por jogo;
2. índices de relacionamento;
3. destino interno do OAuth;
4. loja, pedidos e códigos de licença.

As migrações publicadas são aditivas; o próprio arquivo proíbe DROP e reconstrução destrutiva. Uma falha executa rollback e não registra a versão.

## Dados sensíveis

O banco pode conter IDs e nomes do Discord, escalações, histórico administrativo, IDs de pagamento e estados de sessão. Backups também herdam essa sensibilidade. Para produção, mantenha acesso restrito, retenção definida e tratamento compatível com a LGPD.

## Operação segura

- somente um processo deve gravar o mesmo arquivo SQLite;
- faça backup validado antes de migração/deploy;
- não mantenha WAL em pasta sincronizada;
- não publique `data/`, `backups/`, `_backups/`, `*.sqlite*` ou `*.db*`;
- testes usam bancos temporários e não precisam de credenciais reais.

Nenhum banco real foi aberto, migrado ou publicado durante a centralização para GitHub.
