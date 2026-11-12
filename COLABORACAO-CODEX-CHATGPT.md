# GUIA — COMO O CODEX / CHATGPT CONSTRÓI ESTE SITE (junto com o Claude)

> **Para que serve:** ensinar, de forma clara, **como um segundo assistente (Codex da OpenAI,
> ChatGPT, ou outro agente de código) ajuda a recriar/evoluir o site BLACK HOLE ESPORTS lado a lado
> com o Claude** — qual é o papel dele, que ferramentas/skills/conectores ajudam de verdade, e o
> passo a passo para ele conseguir trabalhar sem quebrar nada.
>
> **Idioma:** português. **Branch:** `redesign/v2`. **Leia antes:** `PLANO-MESTRE-BLACK-HOLE.txt`
> (regras de ouro) e `PROMPT-LOGIN-DASHBOARD-BLACK-HOLE.md` (o trabalho atual).
>
> *(Arquivo em `.md` = texto puro, abre e lê como qualquer TXT; dá para renomear para `.txt` se o
> dono preferir.)*

---

## 1. A IDEIA CENTRAL: o REPOSITÓRIO é a memória compartilhada

Claude e Codex **não conversam direto um com o outro.** Eles se entendem **através dos arquivos do
projeto**. Então a regra número um é:

> **Tudo que importa vira texto no repositório** — o plano, o progresso, as decisões, o que falta.
> Assim, qualquer assistente (ou humano) que abrir a pasta sabe exatamente onde paramos.

Os "cadernos" compartilhados são:
- `PLANO-MESTRE-BLACK-HOLE.txt` — regras de ouro, fases e histórico.
- `PROMPT-LOGIN-DASHBOARD-BLACK-HOLE.md` — o trabalho atual (login + dashboard), com passo a passo
  (seção 7) e progresso (seção 10).
- `CHANGELOG.md` — o que mudou a cada entrega.
- **As mensagens de commit do git** — contam a história em ordem.

**Antes de escrever qualquer código, o Codex LÊ esses arquivos.** Depois de cada entrega, ele
**ATUALIZA** o progresso neles. É assim que o bastão passa de um para o outro.

---

## 2. O QUE O CODEX CONSEGUE FAZER (realista) — e os dois modos de uso

Existem dois jeitos de o "amigo" ajudar, e eles são diferentes:

### Modo A — Codex como AGENTE (executa comandos no repositório)
É o mais poderoso. O agente (ex.: **Codex CLI**, ou Codex dentro de um editor/IDE) abre a pasta do
projeto e consegue, sozinho:
- **Ler e editar arquivos** (os componentes em `web/`, o CSS, o motor de animação).
- **Rodar comandos no terminal**: `npm run verify`, `npm test`, `npm run dev`, `git ...`.
- **Usar o git**: criar commits, trocar de branch, ver o histórico.
- Em muitos ambientes, **abrir um navegador/preview** para conferir a animação (essencial aqui).

### Modo B — ChatGPT como CONSELHEIRO (escreve, o humano executa)
No ChatGPT comum (web), ele **não roda comandos** nem publica nada. Ele:
- Lê os arquivos que o dono **colar** ou que vierem por um **conector de GitHub**.
- **Escreve o código/trechos** e explica.
- O **dono (ou o Claude)** cola o código no projeto, roda os testes e publica.

> **Resumo honesto:** o que cada agente consegue depende do ambiente dele. Este guia diz **o que é
> preciso** para cada tarefa; cada assistente usa a ferramenta equivalente que tiver. Não suponha
> que o Codex tem os mesmos conectores que o Claude — confirme no ambiente dele.

---

## 3. FERRAMENTAS, SKILLS E CONECTORES QUE AJUDAM (e como cada um obtém)

Para ESTE site, o que realmente ajuda — e de onde vem em cada assistente:

| Precisa de… | Para quê (neste projeto) | Como o Claude (aqui) obtém | Como o Codex/ChatGPT obtém |
|---|---|---|---|
| **Acesso ao repositório** | Ler/editar `web/`, `src/`, CSS, testes | Já roda dentro da pasta | Codex CLI/IDE abre a pasta; ChatGPT via **conector do GitHub** ou colando arquivos |
| **Rodar testes** (`node --test`) | `npm run verify` tem que passar | Terminal embutido | Codex CLI roda no terminal; no ChatGPT, o humano roda |
| **Git** | Commits, branch `redesign/v2`, histórico | Terminal/git embutido | `git` no terminal do Codex; ChatGPT orienta o humano |
| **Navegador/preview** | **Ver** o buraco negro 3D reagindo ao scroll (não dá para validar animação sem olhar) | Navegador embutido no app | Ferramenta de browser do Codex, OU o dono abre a homolog e manda print |
| **Deploy homolog** | Publicar no app de preview SquareCloud | CLI do SquareCloud já autenticada neste projeto | Precisa da **CLI do SquareCloud autenticada** no ambiente do Codex, ou o dono publica |
| **Docs de libs** | Three.js, GSAP, ScrollTrigger, Lenis (o 3D e o scroll) | Conhecimento + web | Conhecimento do modelo + busca/web se tiver |

**Skills/plugins úteis por categoria** (use o equivalente que o ambiente oferecer):
- **Automação de navegador** (abrir a página, rolar, tirar print) — crucial porque o entregável é
  *movimento*; teste de código não vê animação.
- **Integração com GitHub** (ler o repo, abrir PR) — para o ChatGPT enxergar o código.
- **Execução de código/terminal** (rodar `npm`, `git`) — para o Codex agir sozinho.
- **Deploy (SquareCloud)** — só com as credenciais certas; senão, o dono publica.

> ⚠️ **Nunca** peça ou cole **segredos** (`.env`, token do Discord, chave do Mercado Pago) em
> nenhum chat/conector. O deploy usa credenciais que já estão no ambiente, não no texto.

---

## 4. DIVISÃO DE TRABALHO — Claude × Codex (sugestão)

Ambos sabem programar; a divisão abaixo evita pisar no pé um do outro e usa a força de cada um:

- **Claude (arquiteto/curador):** desenha a interação do buraco negro, decide a arquitetura (ex.: o
  "modo" por tela), escreve os trechos sensíveis (motor de animação, fluxo de login), **revisa** o
  que o Codex entrega e conversa com o dono sobre o visual.
- **Codex (executor/força bruta):** implementa passos mecânicos e repetitivos, cria componentes a
  partir do padrão existente, escreve/ajusta **testes**, faz refatorações amplas, roda o `verify`.
- **Os dois revisam o commit um do outro** antes de seguir. Quem revisa procura: backend intacto,
  segredo nenhum, `verify` verde, e animação conferida no navegador.

**Regra de ouro da convivência:** **um escreve por vez nos mesmos arquivos.** Antes de pegar um
passo, marque-o como `[em andamento]` na seção 7 do PROMPT (com o seu nome: "Codex" ou "Claude").
Terminou e foi aprovado? Marque `[x]`. Nunca dois mexendo no mesmo arquivo ao mesmo tempo.

---

## 5. RECEITA — como o Codex constrói/recria o site do zero (passo a passo)

> Siga **em ordem**, em passos pequenos. Depois de cada um: `npm run verify` verde + conferir no
> navegador + **mostrar ao dono** + esperar "pode seguir".

1. **Preparar o ambiente.** Ter Node.js instalado. Na pasta `WinnersCup-Avancado`, rodar
   `npm install` (se faltar `node_modules`) e **`npm run verify`** para a linha de base (tem que
   passar 100%). Confirmar a branch: `git rev-parse --abbrev-ref HEAD` deve dizer `redesign/v2`.
2. **Entender a base (sem editar).** Ler `PLANO-MESTRE-BLACK-HOLE.txt`,
   `PROMPT-LOGIN-DASHBOARD-BLACK-HOLE.md` e, no código: `web/components/index.js` (gera as páginas),
   `web/motion/core.js` e `web/motion/blackhole.js` (animação), `web/tokens.css` + `web/ui.css`
   (estilo), `web/components/account.js` (dashboard) e `src/account-http.js` (login).
3. **Rodar o site localmente para ver.** `npm run dev` sobe o servidor (Node, sem framework). Abrir
   no navegador. Para ver as telas-protótipo sem login há rotas de preview em `/admin/preview/...`.
   **Olhar a animação rolar** — é o critério de verdade.
4. **Pegar o PRIMEIRO passo pendente** da seção 7 do PROMPT (começa pela "fundação da cena por
   modo"). Implementar **só aquele passo**.
5. **Testar e travar.** `npm run verify`. Se mudou comportamento de animação, atualizar
   `test/motion-preference.test.js` para "travar" o novo comportamento no fonte.
6. **Conferir no navegador** (rolar a tela, testar com teclado, testar com animação desligada via o
   botão de opt-out). Tirar print para o dono.
7. **Registrar.** Marcar `[x]` na seção 7 do PROMPT, escrever uma linha no `CHANGELOG.md` e atualizar
   o "Registro de progresso".
8. **Commitar** com mensagem clara (em português), sem segredo. **Não publicar em produção.**
9. **PARADA:** mostrar ao dono e esperar aprovação antes do próximo passo.
10. **Publicar na homolog** (quando o dono pedir): empacotar a pasta limpa e
    `squarecloud app commit <APP_ID_HOMOLOG> --restart`; conferir na URL do homolog. Produção fica
    fora até autorização + backup.

---

## 6. COMANDOS ESSENCIAIS (cola rápida)

```bash
# linha de base (SEMPRE antes e depois de mexer)
npm run verify           # = npm test (node --test) + npm run check (node --check)

npm test                 # só os testes
npm run dev              # sobe o servidor local com --watch (para ver no navegador)
npm run backup           # backup do banco (nunca commitar o arquivo de banco)

git rev-parse --abbrev-ref HEAD      # confirmar branch redesign/v2
git status --short                   # ver o que mudou
git add <arquivos> && git commit -m "mensagem clara em pt"
```

Deploy na homologação (só quando o dono pedir, com a CLI autenticada):
```bash
squarecloud app commit <APP_ID_HOMOLOG> --restart
```

---

## 7. ERROS COMUNS (e como NÃO cometer)

- **Quebrar o backend.** Não mexer em OAuth, rotas de API, banco, bot, pagamentos. É só frontend.
- **Vazar segredo.** Nunca colar/commitar `.env`, token, chave. Se precisar de credencial para
  deploy, usa o ambiente — não o texto.
- **Usar CDN.** Libs são fixas em `web/vendor/` (CSP). Nada de `<script src="https://cdn...">`.
- **Desligar animação pelo SO.** Animação é LIGADA por padrão; só reduz pela escolha da pessoa
  (`html.bh-reduce` via `localStorage`). Nada de `@media (prefers-reduced-motion)` zerando tudo.
- **"Achar" que funciona.** Teste de código não vê animação — **sempre** conferir no navegador.
- **Publicar em produção.** Só com autorização explícita do dono + backup antes.
- **Dois agentes no mesmo arquivo.** Combinar antes (marcadores `[em andamento]`).

---

## 8. CHECKLIST ANTES DE ENTREGAR UM PASSO

- [ ] `npm run verify` 100% verde.
- [ ] Conferido no navegador (rolagem + teclado + animação desligada + sem WebGL).
- [ ] Backend intacto; nenhum segredo no diff; sem CDN.
- [ ] Marcado `[x]` na seção 7 do PROMPT + linha no `CHANGELOG.md` + progresso atualizado.
- [ ] Commit em português, claro. Nada publicado em produção.
- [ ] Print/resumo enviado ao dono, aguardando "pode seguir".

---

## 9. REGISTRO

- 11/11/2026 — Guia criado por Claude (Opus) a pedido do dono, para o Codex/ChatGPT colaborarem na
  construção do site. Complementa `PROMPT-LOGIN-DASHBOARD-BLACK-HOLE.md`.
