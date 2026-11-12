# Handoff para agentes de IA

## Comece aqui

1. Confirme o diretório e o root Git.
2. Leia `PLANO-MESTRE-BLACK-HOLE.txt` e `docs/ai-context/CURRENT_STATUS.md`.
3. Rode `git status --short --branch` e não descarte mudanças do usuário.
4. Rode `npm ci` somente se `node_modules` estiver ausente ou inconsistente.
5. Rode `npm run verify` antes e depois de mudanças.

## Comandos

```powershell
npm ci
Copy-Item .env.example .env
npm run dev
npm run verify
npm run backup
```

`npm run dev` inicia o processo real e exige configuração Discord válida. A suíte de testes usa bancos temporários e mantém pagamentos desativados.

## Configuração

Nunca leia segredos para o chat nem os escreva em commits. Use `.env.example` como catálogo e configure `.env` apenas localmente. Os grupos são:

- Discord: token, client ID/secret, guild e administradores;
- Mercado Pago: access token, webhook secret/URL, collector e modo;
- ponte Cloudflare: base URL e bearer token;
- aplicação: URL pública, porta, bind, banco, marca, rate limit e backups.

## Onde alterar

- rota/página: `src/http.js`, `src/routes/`, `src/account-http.js`;
- dados/regra: `src/store.js`, `src/community.js`, `src/scoring.js`;
- migração nova: acrescente versão em `src/migrations.js`, nunca edite versão publicada;
- bot: `src/discord.js` e `src/bot/messages.js`;
- UI nova: `web/components/`, `web/ui/`, `web/motion/` e CSS correspondente;
- asset público: inclua na allowlist de `src/static-assets.js`;
- integração financeira: preserve `MP_PAYMENTS_ENABLED=false` sem autorização e homologação.

## Regras de continuidade

- preserve o fluxo em passos pequenos do plano mestre;
- diferencie local, homologação e produção;
- não afirme integração real sem teste externo;
- não use banco real em testes;
- mantenha Fate Trigger, VALORANT e SuperHero isolados por `game_id`;
- atualize testes, plano mestre e este status quando o comportamento mudar.

## Graphify

### Opção hospedada

Depois que o repositório privado estiver publicado:

1. conecte no Graphify a conta GitHub que possui `mchenriqueolivans-art/black-hole-project`;
2. conceda acesso somente a esse repositório privado, se a integração permitir seleção granular;
3. selecione a branch `main` e a raiz `/`;
4. use `docs/ai-context/PROJECT_OVERVIEW.md` como documento inicial e esta pasta como contexto prioritário;
5. exclua da indexação qualquer artefato local fora do Git, especialmente `.env`, bancos e backups;
6. após indexar, peça ao Graphify para identificar `src/index.js`, `src/http.js`, `src/discord.js` e `src/store.js` e compare a resposta com `ARCHITECTURE.md`.

Produto: `https://app.graphify.com/`. Os nomes exatos dos botões podem variar. Não conceda acesso a toda a conta se o produto oferecer escopo por repositório.

### Opção local

O projeto aberto `graphifyy` também pode gerar o grafo localmente, sem conceder acesso GitHub a um serviço externo. Consulte `https://www.graphiffy.com/docs`, instale conforme a documentação oficial e execute a análise na raiz deste repositório. Trate qualquer saída gerada como sensível porque ela representa a estrutura do código privado.

## Critério de confiança

Informação em `docs/ai-context/` vem do código e dos documentos versionados na data indicada. Estado de serviços externos deve ser tratado como pendente até uma verificação atual.
