# PROMPT — LOGIN + DASHBOARD com BURACO NEGRO INTERATIVO (scroll)

> **Para que serve este arquivo:** é o **briefing + prompt + passo a passo** que QUALQUER
> assistente (Claude, **Codex**, **ChatGPT** ou um humano) deve ler ANTES de mexer nas telas de
> **login** e **dashboard** do BLACK HOLE ESPORTS. Ele deixa tudo pronto para o trabalho seguir
> em sessões curtas, um passo por vez, sem quebrar o backend.
>
> **Dono:** Henrique · **Projeto:** BLACK HOLE ESPORTS (site + bot Discord) · **Branch:** `redesign/v2`
> **Idioma de trabalho:** **sempre português.** · **Data deste prompt:** 11/11/2026
>
> Leia TAMBÉM, antes de começar: `PLANO-MESTRE-BLACK-HOLE.txt` (regras de ouro e histórico),
> `CHANGELOG.md` e **`COLABORACAO-CODEX-CHATGPT.md`** (como o Codex/ChatGPT trabalha junto com o Claude:
> papéis, ferramentas e receita). Este arquivo NÃO substitui o Plano Mestre — é o recorte de
> LOGIN + DASHBOARD.

---

## DECISÃO ATUAL — 12/11/2026

O dono rejeitou o login com herói de scroll e pediu uma tela exclusiva de acesso, com animações,
sem navegação para o site. Ao esclarecer o alcance, confirmou: **“Bloquear todo o site até entrar”**.
Essa decisão substitui a abertura pública da Fase 3 e a coreografia antiga do login descrita no
histórico abaixo. O dashboard Terminal VOID permanece como está.

- Login independente em `web/components/login.js`, `web/login-gateway.css` e `web/ui/login.js`:
  cartão preto/dourado, imagem local do buraco negro, órbitas/respiração/brilho em CSS e uma única
  ação **Continuar com Discord**. Sem menu, links para o site, Three.js, Lenis ou palco de scroll.
- O portão central exige sessão nas páginas GET/HEAD e APIs do site, com retorno contextual seguro;
  APIs respondem `401` JSON. Login/OAuth, assets e endpoints técnicos mantêm os contratos necessários.
- A alteração de acesso e a correção de logout foram autorizadas neste pedido: POST com CSRF encerra
  sessão; GET antigo apenas confirma. O protocolo OAuth, callback, `afterLogin`, permissões e validação
  de `next` foram preservados. Isso não autoriza outras mudanças de backend fora do escopo.
- Entrega local: **227/227 + check**, revisões sem achados concretos e navegador com dados fictícios.
  Sem OAuth real do dono, push/deploy ou banco real alterado. Passo 7 de desempenho continua aberto.

---

## 0. COMO O CODEX / CHATGPT DEVE COMEÇAR (copie e cole)

> "Leia `PROMPT-LOGIN-DASHBOARD-BLACK-HOLE.md` e `PLANO-MESTRE-BLACK-HOLE.txt` na pasta
> `WinnersCup-Avancado`. Siga as REGRAS DE OURO. Rode `npm run verify` para ter a linha de base
> (tem que passar 100%). Trabalhe na branch `redesign/v2`. Faça **um passo pequeno por vez** da
> seção 7, testando com `npm run verify` e conferindo no navegador. **Pare em cada PARADA e peça
> aprovação do dono antes de seguir.** Preserve o backend; o portão privado e o logout autorizados
> em 12/11 já estão implementados. Não alterar OAuth, pagamentos, banco ou bot fora do escopo.
> NUNCA publique em produção. Responda em português."

Regra de convivência entre assistentes: **só um mexe no código por vez.** Quem pegar um passo,
marca `[em andamento]` na seção 7; ao terminar e ser aprovado, marca `[x]`. Se achar algo fora do
escopo, anota em "Perguntas em aberto" (seção 9) em vez de sair fazendo.

---

## 1. OBJETIVO (o que o dono quer)

O briefing de scroll abaixo é histórico para o login. A tela atual segue a decisão de 12/11 acima;
home e dashboard conservam suas direções próprias, sem reaplicar o antigo palco ao login.

1. **Buraco negro interativo de verdade**, guiado pelo **scroll do mouse**: ao rolar a página para
   baixo, a pessoa **interage** com a cena — o buraco negro reage (encolhe, desliza, gira mais
   rápido, muda de intensidade) e conduz a narrativa visual. Referências que o dono curte:
   `https://www.fragment.im/` e `https://www.mbidirectmail.com/` (e os vídeos R1–R3 do Plano Mestre).
2. Aplicar essa linguagem em **duas telas**:
   - **Tela de LOGIN** (hoje não existe tela nenhuma — ver seção 4).
   - **Tela de DASHBOARD** (hoje é a página "Minha conta", `/minha-conta` — ver seção 5).
3. **Pode recriar as duas telas do zero** se fizer sentido — desde que o backend continue intacto.
4. Evoluir **aos poucos, um ajuste por vez, sempre mostrando o resultado** para o dono aprovar.

O que já ficou pronto na HOME (serve de referência de qualidade): o buraco negro começa grande e
centralizado e, ao rolar, **encolhe e desliza para a direita** dentro de um "palco fixo"
(pinned stage). O objetivo agora é levar essa mesma sensação para login e dashboard.

---

## 2. REGRAS DE OURO (inquebráveis)

1. **Preservar o backend fora do escopo autorizado.** A decisão de 12/11 acrescentou o portão
   privado e corrigiu o logout. OAuth do Discord, banco (`node:sqlite`), bot (`discord.js`),
   pagamentos e webhook mantêm seus contratos. Não ampliar essa autorização para outras mudanças.
2. **Pagamentos ficam DESLIGADOS.** `MP_PAYMENTS_ENABLED` continua `false`. Nada de cobrança real
   sem autorização escrita do dono.
3. **Segredos nunca entram no git.** Nada de `.env`, `DISCORD_TOKEN`, Access Token do Mercado Pago,
   client secret. Não imprimir segredo em log nem em resposta.
4. **Código do otimizador:** guardar **só o hash** (já é assim em `src/licensing.js`). Não mudar.
5. **Produção só com autorização explícita do dono + backup do banco antes.** O trabalho padrão vai
   para o app de **homologação** (preview), nunca para o app principal.
6. **Animação LIGADA por padrão**, mesmo que o Windows/navegador peça redução. A redução só vale se
   a PESSOA escolher (classe `html.bh-reduce` via `localStorage`, com controle próprio no login).
   **Nunca** voltar a usar `@media (prefers-reduced-motion)` para desligar animação.
7. **Sem CDN.** Todas as libs (Three.js, GSAP, ScrollTrigger, Lenis) são **fixas em `web/vendor/`**
   para respeitar a CSP. Não adicionar `<script src="https://cdn...">`.
8. **Passos pequenos e testados.** `npm run verify` (testes + `node --check`) tem que passar **antes
   e depois** de cada passo. Nunca afirmar que algo funciona sem conferir no navegador.
9. **Acessibilidade:** a cena 3D é decorativa (`aria-hidden`). A tela tem que funcionar e ser
   legível/navegável por teclado mesmo com a animação desligada ou sem WebGL.
10. **Responder em português.**

---

## 3. CONTEXTO TÉCNICO (stack e onde as coisas ficam)

- **Runtime:** Node.js + servidor HTTP próprio (sem framework) + `node:sqlite` + `discord.js`.
- **Hospedagem:** SquareCloud. **Homolog** = `https://blackholecup-homolog.squareweb.app` (app de
  preview, seguro para testar). **Produção** = app principal (NÃO publicar sem autorização).
- **Design system** (reaproveite TUDO, não reinvente):
  - `web/tokens.css` — variáveis de cor/espaço/tipo (ex.: `--bh-void`, `--bh-gold`, `--bh-space-*`).
    Classe `:root.bh-reduce` zera as durações.
  - `web/ui.css` — estilos dos componentes, do "palco fixo" (`.bh-void-stage`) e das revelações.
  - `web/components/index.js` — funções que geram HTML no servidor. As principais:
    - `page({title, body, description, modules})` — monta a página inteira (head, header, footer,
      carrega os `modules` JS). **Todo screen novo passa por aqui.**
    - `blackHoleHero(content, {tall})` — herói com buraco negro. `tall:true` cria o **palco fixo**
      (`<section class="bh-void-stage" data-bh-stage>` + `[data-blackhole]` sticky + conteúdo).
    - `button`, `glassCard`, `status`, `codeInput`, `header`, `footer`, etc.
- **Motor de animação:**
  - `web/motion/core.js` — script clássico. Liga GSAP + ScrollTrigger + Lenis (scroll suave).
    Expõe `window.BHMotion = { enabled, reduced, lenis, refresh(), onFrame(fn), setup(scope),
    heroChoreography(scope) }`. Faz as revelações (`data-reveal`, `data-reveal-group`) e a
    coreografia do herói no palco fixo (`[data-bh-hero-move]`).
  - `web/motion/blackhole.js` — módulo ES. Monta a cena Three.js dentro de **todo** elemento
    `[data-blackhole]`. **É AQUI que mora a interatividade com o scroll.** Resumo do que já faz:
    - Lê o progresso do scroll: se existir um ancestral `[data-bh-stage]`, mede `0→1` ao longo do
      palco; senão usa a própria seção.
    - `state.render(t, scroll, pointer)` recebe o tempo, o progresso do scroll (`0..1`) e o ponteiro
      do mouse (`-1..1`). Hoje: `e = smoothstep(scroll)`; ao rolar, `group.scale = 1 - e*0.5`
      (encolhe) e `group.position.x = e*2.3` (desliza p/ direita); a câmera reage de leve ao mouse.
    - Orçamento de desempenho: limita pixel ratio, cai de qualidade em telas fracas, **para** quando
      sai da tela (`IntersectionObserver`) ou a aba fica oculta.
    - Degrada com elegância: sem WebGL ou com `bh-reduce`, mantém o fundo estático de CSS e não faz
      nada.
- **Libs fixas:** `web/vendor/three.module.min.js`, `web/vendor/gsap.min.js`,
  `web/vendor/ScrollTrigger.min.js`, `web/vendor/lenis.min.js`.
- **Testes:** `npm test` (usa `node --test`, arquivos em `test/*.test.js`). `npm run check`
  (`node --check` em todos os arquivos). `npm run verify` roda os dois. Linha de base atual: **tudo
  verde**. O comportamento da animação é "travado" no fonte por `test/motion-preference.test.js`
  (não desligar pelo SO, usar palco fixo, ter botão de opt-out, etc.).
- **Deploy homolog (como foi feito):** montar uma pasta limpa só com o necessário (`src`, `web`,
  `package.json`, `package-lock.json`, `squarecloud.app`, `squarecloud.ignore` + launcher) e rodar
  `squarecloud app commit <APP_ID_HOMOLOG> --restart`. O `APP_ID` do homolog está anotado no
  histórico do Plano Mestre / na memória do projeto. **Conferir a URL do homolog no navegador depois.**

---

## 4. ESTADO ATUAL — TELA DE LOGIN

- **Recriação independente concluída localmente em 12/11.** As rotas `GET /entrar`, `/login`,
  `/cadastrar` e `/admin/login` mostram o portal exclusivo de acesso. Marca não linkada, cartão
  de login e uma única ação Discord substituem o header/menu, o link Voltar e a seção institucional.
  Arte raster local com animações CSS; sem WebGL, Three.js, Lenis ou herói de scroll.
  O botão **Continuar com Discord** chama
  `/entrar/discord`, que inicia o mesmo `begin()` em `src/account-http.js` (escopo
  `identify guilds`, retorno em `/admin/callback`). A tela sozinha não cria state nem cookie OAuth.
  `/admin/login` transporta `destination=admin`; a permissão continua sendo verificada no callback.
- É **site privado com login contextual**: qualquer página do site exige sessão. Visitantes seguem
  para `/entrar?next=<caminho>` (admin preserva seu destino) e, depois do Discord, voltam para onde
  queriam (`afterLogin`). APIs sem sessão recebem `401` JSON; endpoints técnicos são preservados.
- **Não há senha.** "Entrou com Discord. Nenhuma senha é guardada."
- A tela explica primeiro acesso e permissões em details nativo. Redução de movimento é aplicada
  na hora, persiste e não recarrega. Clique OAuth mantém navegação nativa e informa a conexão;
  retorno pelo cache do navegador limpa esse estado. Logout é POST com CSRF; GET só confirma.

### O que "melhorar o login" significa aqui
Uma **tela exclusiva de login**, bonita e independente, aparece antes do salto para o Discord.
O foco é entrar: cartão de acesso legível, decoração animada e um botão **"Continuar com Discord"**, sem
navegação institucional. Quem já tem sessão comum segue ao destino; admin permite reautenticação.

> ⚠️ **Sem quebrar o OAuth:** o fluxo de segurança (state cookie, callback, `afterLogin`, `next`)
> continua igual. A tela nova é só uma **camada visual** na frente: o botão "Continuar com Discord"
> aponta para a rota que dispara `begin()` (preservando o `?next=`). O retorno usa o mesmo
> validador no componente e no servidor; o próprio iniciador OAuth não pode ser usado como retorno.

### 💡 Conceito criativo da tela inicial (histórico; não aplicado ao login atual)
Ideia que o dono lançou (e deu carta branca para recriar/ignorar/melhorar): **a pessoa abre o site e
dá de cara com um buraco negro que "solta" as coisas para fora da singularidade** — as palavras de
boas-vindas, e talvez até os **menus/CTAs**, **emergem do centro** como se fossem expelidos pelo
buraco negro. Variações para explorar:
- **Emissão (jato):** título, subtítulo e botões nascem do núcleo e se espalham para a posição final
  (os menus "saem" do buraco negro).
- **Reverso (atração):** ao rolar/sair, as palavras e menus são **sugados** de volta para o centro —
  bom para a transição de saída ou para o momento de "entrar no VOID" (clicar em login).
- **Híbrido:** emite ao entrar, suga ao rolar para a próxima seção (conecta com o palco fixo da home).
Tecnicamente dá para fazer com GSAP (timeline a partir do centro, `scale/opacity/translate` dos
blocos de texto) sincronizada com o `state.render` do buraco negro — tudo respeitando `bh-reduce`
(sem movimento, o texto aparece normal e legível). Vale testar primeiro como **enriquecimento do
herói inicial** e, se agradar, reaproveitar na tela de login. **Decidir intensidade com o dono.**

---

## 5. ESTADO ATUAL — TELA DE DASHBOARD (`/minha-conta`)

- Rota: `GET /minha-conta` → `newAccount.myAccount(session)` em `web/components/account.js`.
  (Há um preview restrito à organização em `/admin/preview/conta` para testar o visual.)
- **Visual recriado a pedido do dono**, após rejeição da moldura inicial do Passo 5 e aprovação
  das referências Terminal VOID e editorial prata. O layout atual combina navegação lateral,
  cartão de identidade com arte própria do buraco negro, perfis em painel prata, inscrições como
  capitão e comunidade em painel separado. No celular vira uma coluna com navegação horizontal.
- Componente `.bh-console`: dados reais e formulários POST/CSRF preservados. A arte raster é
  independente de WebGL, com hover desligável pelo opt-out. A conta não carrega o antigo canvas
  de fundo. A home mantém Three.js; o login atual usa arte raster e animações CSS independentes.
- `ui/account.js` controla âncoras, offset da barra e destino ativo; criar/editar/remover funcionam
  com formulários nativos. A arte agora aproxima/gira discretamente ao scroll com CSS, separado
  do hover, e respeita o opt-out. No celular a aba acompanha a leitura; no desktop mantém o clique.
  Variações de contexto/cor por seção continuam como refinamento futuro.
- Criar/editar têm Cancelar com reset restrito ao próprio formulário, fechamento do painel e foco
  no seu summary. Remover usa confirmação nativa em details; Voltar preserva o rascunho da edição.
  Os POSTs com CSRF continuam separados, sem formulários aninhados nem endpoints novos.

### O que "melhorar o dashboard" significa aqui
Transformar em um **painel/cockpit** com o buraco negro como **fundo vivo que reage ao scroll**: ao
descer pelas seções (perfis → guildas → inscrições), o buraco negro se transforma (vai para um canto
virando um "orbe de comando", muda intensidade/cor por seção, acelera o giro). O conteúdo
(dados REAIS da conta) continua o mesmo; muda a **moldura** e a **interatividade**.

---

## 6. A VISÃO DO BURACO NEGRO INTERATIVO (design de interação)

Pense no scroll como a **linha do tempo** de uma cena. `scroll = 0` (topo) → estado "grande e
centralizado". Conforme desce, a cena responde. Ferramenta já pronta: `state.render(t, scroll,
pointer)` em `blackhole.js` — basta **parametrizar o comportamento por tela**.

**Sugestão de arquitetura (limpa e testável):** dar um "modo" ao elemento, ex.:
`<div data-blackhole data-bh-mode="login">` / `data-bh-mode="dashboard"` / `data-bh-mode="home"`.
No `blackhole.js`, ler `container.dataset.bhMode` e escolher a curva de `render` correspondente.
Assim cada tela tem sua coreografia sem `if` espalhado e sem quebrar a home.

Ideias de reação ao scroll (a REFINAR com o dono, seção 9):
- **Login:** cena quase em tela cheia; rolar "puxa" a pessoa para dentro do buraco (câmera aproxima,
  disco acelera, anel de fótons brilha) e revela o botão "Continuar com Discord". Reage também ao
  mouse (parallax leve).
- **Dashboard:** buraco negro começa como fundo amplo; ao rolar para a 1ª seção ele encolhe para um
  canto (orbe), e a cada seção muda de "humor" (cor do disco/intensidade) para marcar contexto
  (identidade → comunidade → competição).

**Não negociável na interação:** continua tudo desligável (`bh-reduce`), continua parando fora da
tela, continua caindo para fundo estático sem WebGL, continua 60fps (orçamento de pixel ratio).

---

## 7. PLANO PASSO A PASSO (um de cada vez, com PARADA para aprovar)

> Faça **na ordem**. Depois de cada passo: `npm run verify` verde + conferir no navegador +
> **mostrar ao dono** + esperar "pode seguir". Marque `[x]` aqui e registre no `CHANGELOG.md`.

- [x] **Passo 1 — Fundação da cena por "modo".** Em `blackhole.js`, ler `data-bh-mode` e extrair a
  curva de `render` atual para o modo `home` (sem mudar o visual da home). Criar stubs `login` e
  `dashboard` que, por ora, só clonam o comportamento base. Travar no teste que os três modos
  existem. **PARADA: aprovar a refatoração (home continua idêntica).**
  → **FEITO 12/11/2026 (Claude).** Tabela `MODES` + `resolveMode()` em `blackhole.js`; teste
  `test/blackhole-modes.test.js`; conferido no navegador. **Aguardando o dono aprovar na PARADA.**
- [x] **Passo 2 — Tela de login (estrutura).** Criar componente `web/components/login.js` com
  `loginScreen({next})` usando `page()` + um palco de buraco negro (`data-bh-mode="login"`) e o
  botão "Continuar com Discord" que preserva o `?next=`. Servir em um preview
  (ex.: `/admin/preview/login`) para testar sem mexer no fluxo real ainda. **PARADA: aprovar layout.**
  → **FEITO 12/11/2026 (Claude).** `web/components/login.js` (+ `blackHoleHero` com `mode`/`overlay`),
  preview em `/admin/preview/login`, `test/login-screen.test.js`; conferido no navegador (desktop e
  celular). **Aguardando o dono aprovar o layout na PARADA.**
- [x] **Passo 3 — Interação de scroll do login.** Implementar a curva `login` em `blackhole.js`
  (aproximar/intensificar ao rolar). Ajustar `aos poucos` com o dono. **PARADA: aprovar a sensação.**
  → **FEITO 12/11/2026 (Claude).** Curva `login` em `MODES` (mergulho da câmera 6.2 → 3.9, disco e
  giro acelerando com relógio próprio, anel de fótons e disco mais brilhantes, estrelas vindo ao
  encontro); travado em `test/blackhole-modes.test.js`; conferido no navegador (~120 fps, sem erros).
  **Aguardando o dono aprovar a sensação na PARADA.**
- [x] **Passo 4 — Ligar a tela de login no fluxo real.** Fazer `GET /entrar` (e irmãs) **mostrarem**
  a tela nova em vez do redirect direto, com o botão disparando `begin()`. Preservar
  `state cookie`, `callback`, `afterLogin`, `next`. Testes de OAuth continuam passando.
  **PARADA OBRIGATÓRIA: mexe no caminho de login — aprovar antes.**
  → **FEITO localmente 11/11/2026 (Codex, retomando o trabalho iniciado por Claude).**
  Tela → `/entrar/discord` → `begin()`, com retorno seguro e destino administrativo preservados.
  182/182 testes + check; conferido no navegador em desktop/celular, teclado e redução de animações.
  **APROVADO pelo dono; seguir para o Passo 5. Nada publicado na homolog ou produção.**
- [x] **Passo 5 — Dashboard (moldura com buraco negro).** Em `account.js`, envolver o conteúdo de
  `myAccount` num palco/fundo `data-bh-mode="dashboard"` sem alterar os dados. Testar no preview
  `/admin/preview/conta`. **PARADA: aprovar layout.**
  → **FEITO localmente 11/11/2026 (Codex).** Palco em grade sobreposta, cena sticky decorativa,
  conteúdo legível e formulários no fluxo normal; mesmo componente na conta real e preview restrito.
  **187/187 + check**; navegador desktop/celular, rolagem, edição real em SQLite temporário,
  teclado, nomes longos, conta vazia, opt-out e fallback sem WebGL simulado.
  **Aguardando aprovação visual antes do Passo 6; sem publicação.**
  → **SUBSTITUÍDO por recriação visual aprovada (11/11/2026).** O dono rejeitou esta moldura e
  aprovou dois conceitos anexados; o Terminal VOID atual combina esses conceitos. Ver registro abaixo.
- [~] **Passo 6 — Interação de scroll do dashboard (adaptado ao Terminal VOID aprovado).** Implementar a curva `dashboard` (orbe no canto,
  mudança de humor por seção). Refinar com o dono. **PARADA: aprovar a sensação.**
  → **6a FEITO 12/11/2026 (Codex):** aproximação/giro ao scroll da arte contida, hover independente,
  opt-out corrigido e navegação de leitura móvel. 201/201 + check; conferido no navegador.
  A arte permanece raster; não foi implementada uma simulação física 3D nem troca de cor por seção.
  O orbe fora do cartão foi substituído pela composição visual aprovada do Terminal VOID.
- [ ] **Passo 7 — Polimento + acessibilidade + desempenho.** Conferir teclado, foco, contraste,
  fallback sem WebGL, `bh-reduce`, 60fps em PC fraco e no celular. Atualizar
  `test/motion-preference.test.js` para travar os novos comportamentos.
  - [x] **7a — UX dos controles de perfil (12/11/2026, Codex).** Cancelar criação/edição restaura
    somente o formulário correspondente, fecha o painel e foca seu summary. Remoção tem confirmação
    nativa fechada por padrão; Voltar preserva o rascunho da edição. Sem formulários aninhados ou
    endpoints novos. **203/203 + check**; revisão independente sem achados. Navegador com banco
    temporário desktop/celular passou. Este subpasso não conclui o Passo 7; as pendências de largura
    móvel/fallback do login foram tratadas no 7b abaixo. Sem push/deploy.
  - [x] **7b — Login móvel, contraste e fallback (12/11/2026, Codex).** Decoração sobreposta recortada
    com `overflow:clip`, sem criar contêiner de rolagem ou cortar texto/foco. Marca do cabeçalho compacto
    pode quebrar e o menu mantém espaço. Botão dourado usa texto escuro, contraste calculado de 9,66:1.
    **209/209 + check**; seis regressões em VM do módulo real cobrem ausência/falha de WebGL e opt-out.
    Navegador em 390/320 px sem excesso horizontal, inclusive menu aberto; sticky, opt-out e fallback
    sem WebGL simulado conferidos, com CTA/`next` preservados. Desktop e teclado também conferidos.
    Passo 7 global permanece aberto para comprovar 60fps em hardware fraco; avaliação visual do dono
    continua futura. Homologação do Passo 8 depende de autorização; sem push/deploy.
  - [x] **7c — Login independente + site privado (12/11/2026, Codex).** Após rejeição do herói,
    o dono confirmou bloqueio de todo o site até entrar. Portal próprio sem navegação ao site,
    arte local/órbitas CSS, controle instantâneo de movimento e entrada única com Discord.
    Portão no servidor protege páginas/APIs, com `next` e destino admin preservados; logout usa
    POST/CSRF e GET de confirmação sem mutação. **227/227 + check**, revisões sem achados e navegador
    local com dados fictícios. Este subpasso substitui o visual de login dos Passos 2/3/7b e a
    abertura pública da Fase 3; não conclui medição em hardware fraco nem autoriza publicação.
- [ ] **Passo 8 — Deploy na homolog + revisão final do dono.** Publicar no app de homologação e
  conferir na URL. **Produção fica fora** até autorização explícita + backup.

> Cada passo é pequeno de propósito. Se um passo ficar grande, **quebre em sub-passos** e peça
> aprovação em cada parada.

---

## 8. CRITÉRIOS DE ACEITE (Definition of Done de cada tela)

- Na home/dashboard, preservar suas interações aprovadas. O login atual usa arte animada em CSS,
  sem palco de scroll; a decoração não pode atrapalhar o cartão ou o acesso.
- A home **não muda** (a refatoração por "modo" não pode regredir a home).
- Login: existe uma tela de marca com "Continuar com Discord"; o OAuth funciona igual; `?next=` é
  respeitado; nenhum teste de login quebra.
- Dashboard: mesmos dados reais da conta, com a moldura/fundo vivo; formulários (perfil por jogo,
  guildas) continuam funcionando com CSRF.
- `npm run verify` 100% verde. Conferido no navegador (print para o dono).
- Funciona com animação desligada (`bh-reduce`) e sem WebGL. 60fps em máquina fraca.
- Visitante não acessa páginas/APIs do site sem sessão; OAuth e endpoints técnicos preservados.
- Nada de segredo no git. Backend preservado fora do portão/logout autorizados. Nada publicado sem OK.

---

## 9. PERGUNTAS EM ABERTO (DETALHES para o dono definir — seção que vamos preencher juntos)

Estas decisões o dono quis deixar "para seguir depois com os detalhes". Preencher antes/ durante os
passos correspondentes:

1. **Login (implementado no Passo 4):** visitantes veem a intro também com `next`; sessão comum
   já existente segue ao destino. A entrada administrativa continua permitindo novo OAuth.
2. **Login:** texto/subtítulo da tela, e se entra algum selo ("THE VOID"), tagline ou contagem de
   membros reais.
3. **Dashboard:** o buraco negro vira **orbe fixo no canto** o tempo todo, ou some depois do herói?
   Qual canto?
4. **Dashboard:** cada seção muda a **cor do disco** (ex.: dourado → prata → vermelho)? Quais cores?
5. **Intensidade da interação:** sutil e elegante (estilo fragment.im) ou mais "dramático"?
6. **Celular:** a mesma interação de scroll ou uma versão simplificada (o 3D pesa mais no touch)?
7. **Admin dashboard (`/admin`):** entra agora também, ou só "Minha conta" por enquanto?
8. **Conceito "buraco negro soltando as palavras/menus":** aplicar? Em qual tela (herói inicial da
   home, login, ou ambos)? **Emissão**, **reverso (atração)** ou **híbrido**? Quão intenso?

---

## 10. REGISTRO DE PROGRESSO (atualizar a cada passo)

- 11/11/2026 — Prompt criado por Claude (Opus). Mapeado: login = OAuth Discord via `begin()` (sem
  tela visual hoje); dashboard = `myAccount` em `web/components/account.js` (`/minha-conta`), sem
  buraco negro. Motor reaproveitável: `blackhole.js` + `core.js` + palco fixo. Próximo: Passo 1.
- 12/11/2026 — **Passo 1 FEITO (Claude).** `blackhole.js` ganhou a tabela `MODES` (home / login /
  dashboard), lida de `data-bh-mode` no `[data-blackhole]` (sem atributo, ou nome desconhecido, =
  home). Login e dashboard por enquanto clonam a home. A curva da home ficou com os MESMOS números
  (encolhe até ~metade, vai para a direita). Travado em `test/blackhole-modes.test.js` (174/174).
  Conferido no navegador local: modo resolvido "home", nenhum erro no console, buraco negro grande e
  centralizado no topo e pequeno à direita ao rolar. O modo resolvido fica exposto em
  `data-bh-mode-resolved` e em `container.bhBlackhole.mode` para conferência.
  **Aguardando o dono aprovar (PARADA) antes do Passo 2.**
- 12/11/2026 — Passo 1 APROVADO pelo dono. **Passo 2 FEITO (Claude):** tela de login em
  `web/components/login.js` (`loginScreen({next,preview})`): palco no modo `login` com o texto já
  sobre o buraco negro desde o topo (nova opção `overlay` do `blackHoleHero` → `data-bh-overlay`,
  CSS `margin-top:-100vh` no bloco de texto), "Continuar com Discord" → `/entrar?next=` (só caminho
  interno; externo é descartado), "Voltar ao início", nota de escopo e seção "Por que entrar".
  Preview só da organização em `/admin/preview/login`. O fluxo real de `/entrar` NÃO mudou (teste
  garante o 302 para o Discord). `test/login-screen.test.js` (4) — 178/178. Conferido no navegador
  local, desktop e celular: título e botão visíveis no topo, sem erros no console.
  **Aguardando o dono aprovar o layout (PARADA) antes do Passo 3.**
- 12/11/2026 — Passo 2 APROVADO pelo dono. **Passo 3 FEITO (Claude):** curva `login` própria em
  `blackhole.js` (`MODES.login`): ao rolar, a câmera mergulha (z 6.2 → 3.9, y 0.9 → 0.45), o disco e
  o giro aceleram com um relógio próprio (`s.clock += dt*(1+e*1.6)` — somar dt evita pulo de fase),
  o disco intensifica (`uIntensity` 1 → 1.25), o anel de fótons brilha (opacidade 0.8 → 1), leve
  deriva para a direita (x = e*0.7) e as estrelas vêm ao encontro (z = e*4). O texto segue preso por
  cima. Dashboard continua clonando a home. 178/178. Conferido no navegador local: topo / meio / fim,
  ~120 fps, sem erros no console. **Aguardando o dono aprovar a sensação (PARADA) antes do Passo 4.**
- 11/11/2026 (data local) — **Passo 4 FEITO (Codex).** Retomadas três alterações parciais deixadas
  por Claude. Linha de base: 175/178 (expectativas antigas do botão e preview removido).
  `/entrar`, `/login`, `/cadastrar`, `/admin/login` agora renderizam `loginScreen`; o botão inicia
  o OAuth por `/entrar/discord`, protegido pelo limitador existente. `destination=admin` preserva
  o destino/reautenticação da organização, sem conceder privilégios. `begin`, callback e
  `afterLogin` mantidos; `safeNext` usa `safeReturnPath`, que também bloqueia retorno ao iniciador.
  Preview administrativo mantido. Helpers de teste seguem o botão real; aliases, state somente
  após clique, retorno contextual, destinos maliciosos, admin, sessão existente e rate limit cobertos.
  `npm run verify`: **182/182 + check**, revisão independente sem achados no escopo.
  Navegador local com SQLite temporário e credenciais fictícias: desktop/celular, rolagem, teclado,
  opt-out (canvas removido) e botão → URL OAuth do Discord, sem erros de console no login.
  **Não houve autenticação real com conta Discord.** A simulação de ausência de WebGL pela
  ferramenta não foi suportada; conferir esse cenário no Passo 7. Observada sobra horizontal
  de ~84 px no celular (390 px de viewport), mesmo com caixas de conteúdo dentro da tela;
  registrar para o polimento do Passo 7, sem alterar CSS ou animação neste passo.
  Prints e logs locais em `_work/codex-login-step4/` (ignorados pelo Git).
  **PARADA antes do Passo 5 e de qualquer publicação; homolog e produção não alteradas.**
- 11/11/2026 (data local) — Passo 4 APROVADO pelo dono. **Passo 5 FEITO (Codex).**
  `myAccount` ganhou palco `.bh-account-stage[data-bh-stage]`, uma cena decorativa no modo
  `dashboard`, e `.bh-account-content` acima dela. Grade sobreposta mantém a cena sticky sem
  acrescentar espaço vazio; só a decoração é recortada e usa `pointer-events:none`. Véu escuro
  mantém a leitura e as regras de largura/quebra de títulos ficam restritas à conta.
  Nenhuma alteração em backend, dados, actions, CSRF ou curva do dashboard.
  `test/dashboard-scene.test.js` (5 novos): dados escapados e isolados por sessão, estrutura da
  cena, módulo/CSP, create/edit/remove com CSRF e acesso ao preview. RED observado antes do
  frontend (3 falhas por ausência da cena/módulo); seletivos 11/11, **verify 187/187 + check**.
  Revisão independente sem achados acionáveis. Navegador com dados fictícios/SQLite temporário:
  topo, rolagem (cena fica em top=0 enquanto conteúdo sobe), salvar perfil, teclado, celular
  390×844, formulário expandido, apelido de 32 caracteres sem espaços e conta sem guilda/inscrição.
  Nenhuma rolagem horizontal nesses cenários (clientWidth=scrollWidth=375, descontada a barra).
  Opt-out removeu canvas; simulação de `supportsWebGL()=false` no servidor QA temporário confirmou
  `.is-static`, canvas ausente, conteúdo legível e nenhum erro no console. A simulação não faz parte
  do código do produto. O cenário sem WebGL do login e o polimento global seguem no Passo 7.
  Prints/logs em `_work/codex-dashboard-step5/` (ignorados pelo Git).
  **PARADA para aprovação do layout antes do Passo 6. Nada publicado na homolog ou produção.**
- 11/11/2026 (data local) — **RECRIAÇÃO VISUAL APROVADA E IMPLEMENTADA (Codex).** O dono rejeitou
  a moldura inicial e aprovou as imagens Terminal VOID (rail/três colunas) e editorial (perfis prata).
  Esses dois alvos foram combinados no componente real: identidade com arte própria, navegação,
  painel prata de perfis, inscrições como capitão e guildas separadas. Sem inventar estatísticas.
  Arte PNG gerada pelo ImageGen; 8 ícones Phosphor regular 2.1.1 locais, MIT, proveniência em
  `web/vendor/phosphor/README.md`; allowlist explícita de assets e check do novo módulo.
  `ui/account.js` respeita offsets do desktop/celular, abre o deep link do formulário e mantém
  destino ativo. A criação usa summary nativo único, inclusive sem JS; labels associadas aos campos.
  RED observado no contrato novo antes da implementação. Testes finais **187/187 + check**.
  Revisão de código identificou offset/aba ativa/hover; corrigidos e conferidos no navegador.
  QA visual comparou referência e captura juntas, corrigiu CTA duplicado e acabamento das superfícies,
  recapturou e passou (`design-qa.md`). Polimento P3 restante: metadados/nav e ornamentos mais discretos.
  Navegador: criar, editar, remover, hashes/deep link, teclado, opt-out, conta vazia e celular
  390×844 sem excesso horizontal, inclusive formulário aberto. Sem erros de console.
  O buraco negro do cartão é arte raster com hover; não afirmar que a coreografia ao scroll está pronta.
  Home/login e backend de conta/OAuth/pagamentos/banco não alterados. Preview local com SQLite
  temporário e dados fictícios mantido para revisão. Homolog/produção e GitHub não alterados.
- 12/11/2026 — **REFINO DO TERMINAL VOID (Codex), continuação solicitada pelo dono.** Wrapper da
  arte ganhou CSS scroll timeline (zoom/translação/giro discretos), independente do hover, sem loop
  de JS e com fallback @supports. Corrigido hover que sobrepunha o opt-out por especificidade.
  Metadados e navegação mais legíveis, alvo de Editar maior, cards da comunidade com moldura.
  Foco do novo perfil começa em Jogo e cada edição anuncia seu jogo. Cliques modificados preservados.
  Navegação móvel acompanha leitura após debounce; desktop não arbitra entre colunas simultâneas.
  Guarda impede escolher última seção em documento sem rolagem. Testes do script real observaram
  RED de foco/modificadores/guarda antes das correções; **201/201 + check** ao final.
  Navegador conferiu mudança de transformação ao scroll, matriz/animation none no opt-out sob hover,
  aba Guildas no fim móvel, deep link focando Jogo, teclado e editor sem excesso horizontal.
  QA visual comparou alvo e captura juntos e passou; nenhuma regressão concreta na revisão.
  6a concluído; cores/contexto por seção continuam futuros. Nada publicado ou enviado ao GitHub.
- 12/11/2026 — **7a/UX: CONTROLES DE PERFIL (Codex), continuação solicitada pelo dono.** Cancelar
  criação/edição usa reset restrito ao próprio formulário, fecha o painel e devolve foco ao summary;
  ao cancelar edição, a confirmação interna de remoção também fica fechada. Remoção agora exige
  abrir um details nativo, fechado por padrão, e confirmar o POST existente com CSRF. Voltar fecha
  apenas a confirmação e mantém os dados digitados na edição. Formulários continuam separados,
  sem aninhamento, novos endpoints ou alterações de backend/banco real.
  **203/203 + check**; revisão independente sem achados. Navegador com banco temporário: desktop
  1440×1024 e celular 390×844. Cancelar com apelido inválido de um caractere não acionou validação;
  edição restaurou valores originais/foco e criação restaurou jogo/apelido/região antes de fechar.
  Voltar preservou o rascunho. Criar PerfilQA em SuperHero e confirmar sua remoção manteve perfis
  Fate Trigger/VALORANT, guilda e inscrição intactos. No celular clientWidth=scrollWidth=375 px;
  confirmação com 305,6 px de largura, sem corte. Sem erros ou avisos no console.
  Somente o subpasso 7a/UX está entregue; Passo 7 global permanece aberto, com login móvel e teste
  dedicado do login sem WebGL pendentes. Nenhum push/deploy; homolog e produção não alteradas.
- 12/11/2026 — **7b: LOGIN MÓVEL, CONTRASTE E FALLBACK (Codex), próximo passo solicitado pelo dono.**
  RED no navegador: viewport 390 px com clientWidth 375/scrollWidth 459; viewport 320 px com 305/375,
  incluindo menu fora da largura. O fallback decorativo de 120vw e o cabeçalho sem quebra eram as causas.
  `overflow:clip` agora atua somente no nó decorativo da cena sobreposta; header compacto permite quebra
  natural da marca e mantém menu com `flex:none`. GREEN: 375/375 em 390 px e 305/305 em 320 px, inclusive
  menu aberto. Sticky continua em top 0 após scrollY 285,6; texto/foco não ficam no nó recortado.
  CTA corrigido para respeitar a cor do botão: `#0d0d0d` sobre `#d6b26a`, contraste calculado 2,01→9,66:1.
  **209/209 + check**. Seis testes em VM executam o módulo real nos cenários WebGL ausente, contexto
  nulo, erro ao consultar contexto, opt-out salvo, classe de redução com storage bloqueado e falha
  do renderer. Conferem canvas ausente/removido, nenhum ticker/evento de cena e montagem idempotente.
  Navegador com SQLite temporário: opt-out da UI removeu canvas e foi restaurado. Servidor QA simulou
  ausência de WebGL em 390/320 px: `.is-static`, nenhum canvas e CTA/`next` preservados. Essa simulação
  não entrou no produto. Revisão independente do CSS sem achados concretos.
  Desktop 1440×1024: clientWidth=scrollWidth=1425; fallback `.is-static` sem canvas e modo normal
  `.is-live` com um canvas. Teclado em 320 px: Enter abre o menu, Tab foca Início e Enter recolhe o
  summary, sem excesso horizontal. Nenhum aviso/erro de console no login.
  7b entregue localmente; Passo 7 global continua aberto para comprovar 60fps em hardware fraco;
  viewport reduzido não equivale a dispositivo físico. Avaliação visual do dono continua futura.
  Homologação do Passo 8 exige autorização própria. Sem push/deploy, backend ou banco real alterados.
- 12/11/2026 — **7c: LOGIN INDEPENDENTE + SITE PRIVADO (Codex).** O dono rejeitou o herói de
  scroll e confirmou **“Bloquear todo o site até entrar”**. Portal novo com marca não linkada,
  cartão de acesso e uma ação Discord, sem menu/links ao site. Arte local ImageGen de 1145×1374 px
  e quatro ícones Phosphor MIT; órbitas, respiração, brilho e entrada suave em CSS. Sem Three.js,
  Lenis ou palco de scroll no login. Opt-out instantâneo, persistido sem recarregar; permissões
  em details nativo e estado de conexão limpo ao voltar pelo cache do navegador.
  Portão no servidor protege páginas GET/HEAD e APIs; preserva login/OAuth, assets e endpoints
  técnicos. Retorno seguro, destino admin, papéis e CSRF mantidos. POST /sair encerra sessão com
  CSRF; GET antigo apenas confirma. Esta decisão substitui a abertura pública da Fase 3.
  **227/227 + check**, revisões independentes sem achados. Navegador com SQLite temporário e
  credenciais fictícias: 390 px com clientWidth=scrollWidth=375, 320 px com 305=305 e CTA até y498
  dentro da altura de 740 px; desktops 1366×768 e 1440×1024 sem excesso horizontal ou vertical.
  Em 1440 px, clientWidth=scrollWidth=1440 e altura=scrollHeight=1024. QA visual antes/depois passou,
  com captura final em `_work/login-gateway/desktop-final.png`; viewport restaurado e prévia entregue.
  Rotas protegidas conservam o destino,
  conta fake via helper QA permite conferir saída por POST e retorno obrigatório ao gateway.
  Teclado, permissões e redução persistida/restaurada conferidos. Não houve OAuth com conta real
  do dono. Passo 7 global permanece aberto para desempenho em hardware fraco; sem push/deploy,
  alteração de banco real ou autorização implícita de publicação.
