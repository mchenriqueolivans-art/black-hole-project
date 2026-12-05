# Histórico de alterações

## Em desenvolvimento (branch `redesign/v2`) — Plano Mestre

### Guildas: times, taxa, plano Pro e nova página · Início: luas do Hermes e do Hidra (Claude) (05/12/2026)

- **Guilda com até 12 integrantes** em todos os jogos (antes 100; Fate Trigger 30).
- **Sublíderes** (até 2) e **times dentro da guilda** no formato do jogo: Free Fire 4 + 2 reservas, VALORANT 5 + 2, Super Hero 4 + 1 (demais jogos 4 + 1 por enquanto). Cada jogador fica em um time só; o time só está pronto com os titulares e 1 reserva.
- **Taxa da guilda**: 0% a 30% do prêmio dos times, definida e dividida pelo líder (até 4 pessoas, a soma fecha na taxa). Por enquanto é registrada e exibida; o pagamento do prêmio ainda não desconta a taxa.
- **Plano mensal: Livre e Pro.** O Pro libera os **campeonatos exclusivos** (campo novo "Exclusivo para guildas assinantes" no painel; selo "Pro" no card). A sala de um exclusivo só abre para quem está numa guilda Pro do jogo. Assinar fica "Em breve" até o pagamento ser ligado.
- **Nova página da guilda** (layout "Escalação + histórico"): integrantes, taxa e plano à esquerda; escalação do time com abas por time no centro e o histórico de campeonatos (posição, time e data); conquistas e exclusivos Pro à direita.
- **Início:** o banner gigante do Hermes Optimizer saiu. No lugar, uma cena presa ("Capítulos") em que o buraco negro desliza e as luas do Hermes e do Hidra passam pelo centro com o card de cada um; a órbita se desenha com a rolagem.
- Migração 43 (`guildas_times_taxa_plano`): tabelas novas `guild_vices`, `guild_teams`, `guild_team_members`, `guild_fees`, `guild_fee_split`, `guild_plans` e a coluna `tournaments.exclusive_tier`. Só acrescenta.
- Testes em `test/guild-teams.test.js`; testes de limite de guilda atualizados para 12.

### Programa de afiliados: aba Afiliados no Meu perfil (Claude) (28/11/2026)

- **Nova aba `/afiliados`** (menu "Meu perfil ▾" → Afiliados), no modelo "Carteira" escolhido pelo dono: saldo em destaque com **olhinho para esconder** (lembrado no navegador), "Sacar via Pix", resumo (em saque, já recebido, ganho total), link de convite com Copiar e WhatsApp, os dois níveis e as movimentações.
- **Convite:** cada conta tem um código de 6 letras; `/c/CODIGO` guarda o convite por 30 dias (cookie `bh_ref`). Só uma conta **nova** criada pelo link fica ligada a quem convidou, uma vez só e nunca à própria conta.
- **Níveis Bronze → Ferro → Ouro → Diamante**, dois tipos:
  - **jogador**, por campeonatos homologados jogados: 0, 10, 25 e 50;
  - **afiliado**, por convidados ativos (já jogaram 1 campeonato homologado): 0, 5, 15 e 40.
- **Recompensas** com valor fixo, em reais inteiros, tudo em `src/referrals.js`. Foram calculadas sobre ~R$ 1 de lucro por inscrição (R$ 5 × 12 times, 20% de lucro):
  - quando um convidado sobe de nível, quem convidou ganha de ~10% (afiliado Bronze) a ~30% (afiliado Diamante) do lucro daquele trecho;
  - o convidado ganha R$ 1, R$ 1 e R$ 2.
  - Cada recompensa é gravada uma vez só (`UNIQUE`). A conferência roda ao homologar a final e ao abrir a aba.
- **Saque via Pix:** mínimo de R$ 10 e um pedido aberto por vez. A organização paga em até 3 dias úteis e marca no painel novo **/admin/afiliados** ("Marcar como pago" ou "Recusar", que devolve ao saldo).
- Migração 16 (`programa_de_afiliados`): colunas `invite_code`, `referred_by` e `referred_at` em `user_accounts`; tabelas `referral_rewards` e `referral_withdrawals`. Só acrescenta, não altera nada existente.
- Testes em `test/referrals.test.js`.

### Início: "Três jeitos de fazer parte" com rolagem mais longa (Claude) (24/11/2026)

- A seção fica presa na tela por **900 px** de rolagem (eram 400 px): cada um dos 3 passos dura ~300 px, uns 3 giros da rodinha do mouse, em vez de ~1. Fica entre o original (320vh, longo demais) e o anterior (curto demais).

### Ranking: trocar Jogadores/Guildas não muda mais o tamanho do site (Claude) (24/11/2026)

- A lista de jogadores é longa (aparece a barra de rolagem) e a de guildas é curta (a barra some): a página ficava ~17 px mais larga ou mais estreita e tudo "pulava". Agora o espaço da barra fica sempre reservado (`html{scrollbar-gutter:stable}` em `ui.css`, vale para o site todo) e o ranking tem altura mínima de uma tela, para o rodapé não subir de repente.

### Aba Jogos com a rolagem de antes (sem os pulinhos) · Aba atual em letras roxas (Claude) (24/11/2026)

- **Aba Jogos:** volta a rolagem suave de antes (a vitrine gira enquanto a página rola). A vitrine agora começa no topo da página e a rolagem acaba exatamente no último jogo (o rodapé some nesse modo), então não há mais a "subidinha" antes do primeiro jogo nem a "descida" depois do último.
- **Menu:** a aba atual não tem mais a caixa roxa. Fica com as letras em roxo, em negrito e com um brilho leve, mais o traço de luz embaixo.

### Ranking sem pódio e lembrando o jogo · Minhas guildas em linha · Jogos sem a página escorregar (Claude) (24/11/2026)

- **Ranking:** jogadores ficam como guildas (uma lista só, sem pódio); o top 3 da lista continua em ouro, prata e bronze. As cartas da roda ficam **sem a frase do jogo**. A **busca fica colada em cima da roda**.
- **O ranking lembra o último jogo escolhido** (cookie `bh_rk_jogo`, 1 ano, HttpOnly): voltar para `/ranking` abre direto nele e só a classificação é atualizada. Cookie com jogo inválido é ignorado.
- **Minhas guildas:** cada guilda virou uma linha: a carta do jogo ao lado de um painel com logo, TAG, nome, jogo, descrição, cargo, membros, desde quando e o botão "Abrir guilda", tudo na cor do jogo. Com uma guilda só, a página não fica vazia.
- **Aba Jogos:** (substituído na entrada seguinte) testamos girar a vitrine sem rolar a página; o dono preferiu a rolagem de antes.

### Ranking com roda de jogos (3 à vista) · Editar perfil no perfil público (Claude) (24/11/2026)

- **Ranking:** título, troca Jogadores/Guildas e busca ficam à esquerda; à direita, **uma roda em 3D com as cartas da aba Jogos, 3 à vista** (a da frente e uma de cada lado, inclinadas). Setas, teclado e arrastar giram a roda e os outros jogos vão aparecendo; clicar numa carta do lado traz ela para a frente; clicar na da frente abre o ranking do jogo. A busca filtra a roda. Contador ("02 / 07") e nome do jogo embaixo, na cor do jogo. Sem JavaScript vira uma faixa que rola para o lado (`web/ui/ranking-ring.js`).
- O topo ficou mais baixo: numa tela de 1920×1080 o pódio e a primeira linha do ranking já aparecem sem rolar.
- Mais bonito: luz e "chão" da roda na cor do jogo da frente, pódio com ouro, prata e bronze e coroa no 1º, e as 3 primeiras posições da lista nas mesmas cores.
- **Perfil público:** quando o próprio dono abre (pelo olhinho "Ver como público"), aparece o botão **"Editar perfil"**, que volta para Meu perfil. Visitantes não veem.
- **Minhas guildas:** saiu o link "Ver todas as guildas" (fica só quando a pessoa ainda não tem guilda).

### Ranking compacto com as cartas da aba Jogos · Menu do perfil enxuto · Minhas guildas (Claude) (24/11/2026)

- **Ranking:** o seletor de jogo ocupa bem menos espaço. Usa **as mesmas cartas da aba Jogos** (arte, tipo, sigla, nome, frase e "Ver ranking →") em tamanho compacto, **5 por vez** no computador, com setas e busca. O escolhido ganha a borda **na cor do jogo** e o selo "✓ Selecionado". No celular, 2 por vez, só com sigla e nome.
- A carta da aba Jogos (`.bh-gc`) saiu de `games.css` e foi para `ui.css`, com a variante compacta `.bh-gc--sm`; o HTML compartilhado é `coverCard()` em `web/components/index.js`. A aba Jogos não muda.
- **Menu "Meu perfil ▾":** fica só **Meu perfil**, **Minhas guildas** (quando a pessoa tem guilda) e "Sair da conta". Saíram "Meu perfil público" e a linha de cada guilda.
- **Olhinho "Ver como público"** no canto do cartão de Meu perfil, que abre o perfil como os outros jogadores veem.
- **Minhas guildas** (`/minhas-guildas`, nova): uma carta de jogo por guilda (TAG, nome, cargo e membros). Clicar abre a guilda daquele jogo.
- Testes novos em `test/profile-menu-and-my-guilds.test.js`.

### Ranking: escolher o jogo num carrossel com os cards da aba Jogos (Claude) (24/11/2026)

- O seletor de jogo do `/ranking` deixa as miniaturas e passa a usar **os mesmos cards grandes da aba Jogos** (capa inteira, sigla, nome e chamada), **3 por vez**, num carrossel com **setas** (andam uma página; apagadas nas pontas) e a mesma busca por nome ou sigla.
- O jogo escolhido ganha borda roxa e o selo **"✓ Selecionado"**; ao abrir a página o carrossel já mostra o escolhido. Os outros cards ficam levemente apagados até passar o mouse.
- No celular: busca em largura total, sem setas, cards deslizando com o dedo (um e pouco por vez).
- Setas genéricas em `web/ui/interactions.js` (`data-carousel`, `data-carousel-prev`, `data-carousel-next`).

### Menu com aba atual destacada · "Sair" no menu do perfil · Modo de entrada da guilda (Claude) (23/11/2026)

- **Aba atual:** a aba da página aberta fica de outra cor (pílula roxa, texto claro em negrito) com um traço de luz embaixo. Página de jogo, guilda e campeonato acendem **Jogos**; resgatar código acende **Loja**; "Meu perfil" acende em `/minha-conta` e no próprio perfil público. O caminho da página entra no `requestContext` (`src/http.js`).
- **"Sair" mais difícil de achar:** saiu da barra. Agora fica no fim do menu **"Meu perfil ▾"** (com a foto), depois de um separador, em letra pequena: "Sair da conta". No celular, no fim do menu, também separado. Continua sendo POST com token.
- **Modo de entrada da guilda** (migração v12, coluna `esports_guilds.join_mode`): na configuração da guilda, aba **Entrada**, o líder escolhe **Pedir para entrar** (padrão, igual a antes: "Desejo entrar" + aceitar/recusar), **Somente com convite** (sem botão de pedido; o servidor também recusa) ou **Pública** (qualquer pessoa logada entra na hora com "Entrar na guilda", respeitando uma guilda por jogo e o limite de vagas). Convites funcionam nos três modos. A página mostra o modo em "Informações da guilda". Guildas existentes continuam em "Pedir para entrar".
- Testes novos em `test/guild-join-mode-and-nav.test.js`.

### Ranking: escolher o jogo com capas e busca · Vídeos de highlight no perfil (Claude) (23/11/2026)

- **Ranking (`/ranking`):** a fileira de botões dos jogos virou um seletor com a **capa de cada jogo**, o cartão **"Geral"** sempre em primeiro e uma **barra de busca** (nome ou sigla, sem diferenciar acento). O jogo escolhido fica com borda roxa e ✓, e a lista mostra "Mostrando <jogo>". No celular os cartões deslizam para o lado e o escolhido abre centralizado. Tudo continua sendo link (funciona sem JavaScript). Peças reutilizáveis: `gameSearch`, `gameSearchEmpty` e `gameSearchAttrs` em `web/components/index.js`; comportamento em `web/ui/interactions.js`.
- **Highlights no perfil:** na engrenagem de "Meu perfil", até **4 vídeos** (link https + título curto). YouTube aparece com a miniatura oficial; TikTok, Twitch e Instagram com o ícone da plataforma. O vídeo abre na plataforma em nova aba (a CSP não permite `<iframe>`). Aparece em "Meu perfil" e no perfil público (só quando há vídeos). Salvar a ficha sem os campos não apaga os vídeos. Dados em `profile_json.highlights`; sem migração.
- Testes novos em `test/ranking-picker-and-highlights.test.js`.

### Páginas de jogo refeitas (Claude) (19/11/2026)

- **`/jogo/:id` recriada** (`web/components/game.js`, estilos novos em `web/game.css`): personagem oficial à esquerda do nome, painel de vidro com o campeonato do jogo (no GTA 6 o painel anuncia troca, leilão e mercado, ainda sem sistema por trás) e, abaixo, as guildas do jogo. Sem contadores e **sem lista de jogadores** (decisão do dono).
- **Organizações:** barra de vidro "ORGANIZAÇÕES - <sigla>" com os botões de criar/entrar; fora dela, um cartão por guilda com logo, nome, TAG, descrição e líder. Logo que não carrega dá lugar à TAG (`data-bh-img-fallback` em `web/ui/interactions.js`).
- **Cor por jogo:** variáveis `--ga-*` em `.bh-ga`; o padrão é roxo. **Fate Trigger é preto puro e branco**, com a Xiva (kit de artes enviado pelo dono), parada e sem efeitos.
- **Menu sem "Guildas"**: as guildas são encontradas na página de cada jogo.
- **Home:** "Conheça a BLACK HOLE" rola só até o mergulho das boas-vindas; links dos três perfis viraram botão de vidro.
- SuperHero passou a "Battle royale". **291/291 + check.** Publicado no commit `768365a`.

### Página de jogos com capas oficiais e GTA 6 (Claude) (19/11/2026)

- **Cartões com arte de capa** (`gameCard` em `web/components/index.js`, estilos em `web/ui.css`): cada jogo usa material OFICIAL em `web/images/jogo-<id>.webp`. Fate Trigger e SuperHero vêm do site antigo do dono; VALORANT é o retrato oficial da Jett montado sobre o vermelho do jogo; GTA 6 é o papel de parede "Jason e Lucia" da página de mídia da Rockstar. As artes pertencem às desenvolvedoras e entram só para identificar o jogo.
- **Quatro cartões por linha**, mais baixos, só com nome e frase. Os contadores de campeonatos e guildas saíram dos cartões com capa (decisão do dono) e continuam na página de cada jogo. Jogo sem capa mantém a sigla grande e os contadores.
- **GTA 6 cadastrado** (`id: gta-vi`) em `src/games.js` e nas opções dos comandos do bot (`src/discord.js`).
- **Correção:** a rota `/jogo/<id>` tinha a lista de jogos fixa e respondia 404 para jogo novo; agora segue o registro de `src/games.js`.
- Testes atualizados. **291/291 + check.**

### Home conduzida pela rolagem, no tema roxo (Claude) (19/11/2026)

- **Home nova** (`web/components/home.js`, `web/home.css`): sai o buraco negro 3D antigo e entra o VOID (`motion/void-hole.js`) FIXO atrás da página inteira, conduzido pela rolagem por `web/ui/home-scroll.js`. Títulos menores, sem cartões, botões roxos.
- **Cenas:** abertura presa em três tempos (texto some; o buraco negro toma a tela com "Bem-vindo à BLACK HOLE" no centro; sobe para o topo e entram quatro atalhos); três perfis em cena presa; manifesto que acende palavra por palavra; faixa dos jogos que acelera com a rolagem; comunidade com números que contam; final com o buraco negro subindo por baixo. Depois da abertura ele alterna os lados e o texto fica no lado oposto.
- **Como o scroll conduz o buraco negro:** cada `[data-scene]` vira pontos de passagem (posição, raio, energia, inclinação, brilho); o script interpola e escreve `container.voidStage`, que o `void-hole.js` lê a cada quadro. Sem `voidStage` (login) ele continua fixo.
- **Poeira:** camada de ~1.300 partículas em canvas 2D, na resolução do aparelho, por cima do disco.
- **Nitidez (vale também para o login):** o `void-hole.js` passou a desenhar em px do aparelho (até 1,5x) e deixou de tratar aba/painel em segundo plano como máquina lenta — antes isso derrubava a cena para a versão 2D de reserva.
- Sem JavaScript a home aparece inteira, empilhada. No celular os três perfis não prendem. Testes da home atualizados. **291/291 + check.**

### Site de volta ao ar e junção com a produção (Claude) (19/11/2026)

- O que estava em produção em 16/11 e só existia na pasta local de deploy entrou no repositório: loja de vidro, reforma das guildas (convites, cargos, logo), ficha do jogador e gráfico do perfil. Junção de três vias com o login VOID; o login VOID ficou.
- Removido o modo reduzido que vinha nesses arquivos e a demo visual do convite por ID. Testes antigos atualizados para as telas novas. **291/291 + check.**
- App novo na Square Cloud com o banco do snapshot de 16/11. Pagamentos seguem desligados. Falta o `DISCORD_CLIENT_SECRET` para o login funcionar.

### Login VOID — tema roxo e preto, buraco negro novo e abertura (Claude) (19/11/2026)

- **Nova direção visual (decisão do dono):** sai o "preto e luz" minimalista, entra **roxo e preto** com fundo 100% preto (o roxo fica só na luz). Cores novas em `web/tokens.css` (`--bh-violet*`, `--bh-void-violet`).
- **Buraco negro novo, fixo e animado:** `web/motion/void-hole.js` (`[data-void-hole]`). Versão principal em **WebGL com lente gravitacional** (a luz é seguida em volta do buraco: disco de trás curvado por cima/baixo, anel de fótons, estrelas distorcidas; disco em órbita de Kepler com Doppler; bloom e grão só onde há luz). Reserva automática em canvas 2D (sem WebGL, renderizador de software, shader com falha ou máquina lenta) e qualidade adaptativa. Medido numa Intel Iris Xe integrada: ~7 ms/quadro a 1920×977.
- **Login premium** (`web/components/login.js` + `web/auth.css`): cartão de vidro compacto que escala com a altura da tela; o botão do Discord **acende o disco** no hover; o clique faz a **câmera mergulhar** no buraco negro (~1 s) e segue para o mesmo `/entrar/discord?next=…` (clique com modificador vai direto; cronômetro garante a ida; voltar pelo cache desfaz). Sem Three.js no login.
- **Abertura de ~3 s, só no login** (`web/motion/void-intro.js`, `[data-void-intro]`), inspirada na tela de identidade do SIED: pequeno buraco negro em anéis orbitais suga a poeira da tela, implode e a câmera mergulha nele até o login. O tempo é do CSS (some sozinha mesmo sem JavaScript); clique/tecla pula.
- **Site inteiro sem "Reduzir animações" (decisão explícita do dono):** removidos o botão do rodapé, o handler, `web/ui/auth.js`, as regras `.bh-reduce` e a leitura da escolha nos motores; `core.js` apaga o `bh-reduce` antigo salvo nos navegadores. `test/motion-preference.test.js` trava a decisão.
- OAuth Discord, `?next=` seguro, backend, pagamentos e bot **inalterados**. Testes do login reescritos para o novo visual. **237/237 + check.**

### Polimento geral — consistência preto-e-luz em todo o site (Claude) (12/11/2026)

- **Home:** conteúdo recriado no padrão novo — sem botão dourado (→ branco), sem cartões de vidro (→ blocos de fio), sem rótulos "01/02/03" nem eyebrow com middot. Membros em cartões-linha discretos; estatísticas em números grandes. Mantém a cena fixa do buraco negro. `web/components/home.js` + `web/home.css` (reusa `pages.css`).
- **Re-skin global (atinge TODAS as telas de uma vez, sem reescrever cada componente):** no `web/ui.css`, o `glassCard` deixou de ser o "vidro prata com chanfro" e virou um **bloco limpo de fio** (surface + borda + raio); o botão `variant="gold"` agora é **branco sólido** (a ação primária do novo visual); raio dos botões unificado em 6px. Com isso, jogo, torneio, loja/resgatar e painel admin herdam o padrão.
- 222/222 + check. Conferido no navegador (home e loja), sem erros no console.

### Cabeçalho refinado (Claude) (12/11/2026)

- O cabeçalho/menu (compartilhado por todas as páginas) foi alinhado ao padrão preto-e-luz, só no CSS (marcação e links inalterados): marca do "horizonte de eventos" **monocromática** (sem dourado), wordmark **"BLACK HOLE ESPORTS"** em maiúsculas espaçadas, nav discreta em cinza que acende no hover, blur/fio mais sutis. `web/ui.css`. 222/222 + check.

### Login obrigatório religado (Claude) (12/11/2026)

- A pedido do dono, o site volta a **exigir login** em todo o conteúdo: reaplicado o portão de `src/http.js` que leva o visitante à entrada, e as leituras de catálogo em `src/routes/api.js` voltam a exigir sessão. Só login/OAuth, assets e `/health` ficam antes da sessão; conta/admin e escritas seguem com seus controles e CSRF. Reposto `test/private-site.test.js` e as expectativas de "privado" em api/auth/community.
- Ambiente de teste passa a ser a **produção** (site novo, sem usuários), onde o Discord real permite o login — a homolog roda sem Discord. Produção publicada só com backup do banco antes.

### Home — buraco negro ancora no canto ao rolar (Claude) (12/11/2026)

- A pedido do dono: o buraco negro deixa de sumir depois do herói. A cena virou **fixa e persistente** na página inteira (`data-bh-dock` em `web/motion/blackhole.js`, lê a rolagem da página): no topo, grande e centralizado atrás do "Boas-Vindas"; ao rolar ~uma tela, **ancora no canto direito mostrando ~metade e fica girando** enquanto a pessoa lê o resto.
- `web/components/home.js` reestruturado (cena fixa + véu à esquerda + conteúdo puxado à esquerda no desktop, deixando a direita livre p/ o orbe) + novo `web/home.css`. A curva do modo `home` foi ajustada (ancora mais à direita, encolhe de leve, gira sempre).
- Testes atualizados (`blackhole-modes`, `motion-preference`, `login-screen`). **215/215 + check.** Conferido no navegador (desktop e celular), sem erros no console.
### Redesign do visual (Claude) — GUILDAS e PERFIL recriados (12/11/2026)

- Mesma linguagem (preto e luz) aplicada às páginas públicas, substituindo os cartões de vidro prata e os eyebrows em caixa-alta. Novo `web/pages.css` (escopado `.bh-pg`, via `page({styles})`), compartilhado pelas duas telas.
- **Guildas** (`web/components/guilds.js`): diretório com herói tipográfico "Guildas do VOID", guildas como listas-linha com fios, e "Criar / Entrar" como blocos de formulário limpos (sem vidro). Página da guilda com herói sobre o buraco negro 3D (modo `dashboard`), integrantes em linhas e o painel do líder (convite/editar/encerrar) em blocos. Endpoints e campos preservados.
- **Perfil** (`web/components/profile.js`): identidade sobre o buraco negro, estatísticas em números grandes, perfis por jogo e guildas em listas, histórico oficial em tabela. Só dados homologados no público.
- Formulários e dados reais preservados; sem código inline (CSP). **222/222 + check.** Conferido no navegador (diretório, página da guilda, perfil), sem erros no console. Aguardando aprovação do dono.

### Redesign do visual (Claude) — DASHBOARD "Minha conta" recriado (12/11/2026)

- Substitui o "Terminal VOID" (rail, painéis prata/dourado, arte PNG `void-observatory`) pela mesma linguagem do login: **preto e luz**. A identidade (o seu nome) vira o herói tipográfico sobre o buraco negro 3D real no modo `dashboard` (reage ao scroll); perfis, guildas e inscrições viram **listas limpas separadas por fios de 1px**, sem telhas.
- `web/components/account.js` reescrito + novo `web/account.css` (escopado em `.bh-dash`, carregado por `page({styles})` — novo parâmetro). Botões primários usam o branco padrão do design system (sem dourado); inputs seguem os campos escuros padrão. Formulários de perfil (criar/editar/remover) preservados: POST com CSRF, confirmação de remoção como `<details>` nativo, cancelar via `type="reset"` — tudo funciona sem JavaScript.
- Removidos o JS de navegação do console (`ui/account.js`) e seu teste (`account-interactions.test.js`), pois a navegação agora é por âncora nativa + scroll suave global. `test/dashboard-scene.test.js` reescrito para a nova estrutura, mantendo as garantias reais (dados escapados, sem vazamento entre contas, CSRF, criação/edição/remoção, controle de acesso ao preview, CSP sem inline). **222/222 + check.** Conferido no navegador (desktop e celular, sem erros no console). Aguardando aprovação do dono.

### Redesign do visual (Claude) — tela de LOGIN recriada (12/11/2026)

- O dono considerou o visual anterior (painéis prata/dourado, arte PNG, muito ornamento) amador. Recriação com linguagem madura e minimalista: **um material só — preto e luz**. Sem prata/dourado na interface; o único calor vem do disco do buraco negro 3D real (não mais um PNG).
- `web/components/login.js` reescrito: documento isolado que carrega só `tokens.css` + o novo `web/auth.css`, a cena `motion/blackhole.js` no modo `login` e um script mínimo de acessibilidade (`web/ui/auth.js`, só o controle de reduzir animações). Tipografia como protagonista — "ENTRE NO VOID" monumental usando o eixo de largura do Archivo; uma única ação branca "Continuar com Discord" (glifo recolorido por máscara CSS, sem CDN).
- **Nada do fluxo de OAuth mudou:** botão → `/entrar/discord` com `?next=` interno; `begin()`/callback/afterLogin intactos. Hook `data-login-discord` preservado para os testes de integração.
- O WIP anterior do Codex foi preservado na tag `visual-codex`. `test/login-screen.test.js` atualizado para a nova cena/estrutura; **236/236 + check**. Conferido no navegador (desktop e celular, sem erros no console). Aguardando o dono aprovar a direção antes de recriar o dashboard.

### Login independente + site privado (12/11/2026)

- O dono rejeitou o login com herói de scroll e confirmou: **“Bloquear todo o site até entrar”**. Esta decisão substitui a abertura pública da Fase 3 e o visual anterior do login. A tela agora é independente, sem menu, marca com link ou caminhos para navegar pelo site; oferece uma única entrada real com Discord.
- Novo cartão de acesso preto/dourado, arte local `void-gateway.png` gerada com ImageGen (1145×1374 px) e quatro ícones Phosphor locais, MIT. Órbitas, respiração, brilho e entrada suave usam CSS; o login não carrega Three.js, Lenis nem palco de scroll. A redução de movimento é instantânea e persiste sem recarregar.
- Portão central no servidor: visitante recebe redirecionamento contextual nas páginas GET/HEAD e `401` JSON nas APIs. Login, início/callback OAuth, assets e endpoints técnicos de saúde/webhook continuam com seus contratos. Sessão, permissões, CSRF, `next` seguro e destino administrativo preservados. Sair agora usa POST com CSRF; GET antigo mostra confirmação sem encerrar a sessão.
- `npm run verify`: **227/227 + check**. Testes cobrem a tela independente, acesso fechado/contextual, logout e seis comportamentos do script real de login. Revisões independentes sem achados concretos.
- Navegador com SQLite temporário e credenciais fictícias: 390 px sem excesso horizontal (375/375), 320 px com 305/305 e CTA terminando em 498 px, dentro dos 740 px de altura; desktops 1366×768 e 1440×1024 sem excesso horizontal ou vertical. Rotas `/`, `/guildas?game=valorant` e `/admin` preservam retorno e destino; conta fictícia entra pelo helper QA, sai por POST e volta ao login. Permissões em details, teclado e redução persistida/restaurada conferidos. QA visual antes/depois passou (`design-qa.md`); viewport restaurado e prévia entregue. **Não houve OAuth com conta real do dono.** Sem push/deploy ou alteração de banco real; comprovação de desempenho em hardware fraco permanece pendente.

### Login — Passo 7b: largura móvel, contraste e fallback (12/11/2026)

- O fundo decorativo do login agora usa `overflow:clip` somente no contêiner da cena sobreposta. O disco de CSS de 120vw deixa de ampliar o documento, preservando o sticky e o foco/texto acima dele. Cabeçalho compacto permite quebra natural da marca e reserva espaço para o menu.
- Cor do botão respeita `--btn-fg` no login: texto `#0d0d0d` sobre dourado `#d6b26a`, contraste calculado de **2,01:1 para 9,66:1**. OAuth, `next`, endpoints e backend preservados.
- `npm run verify`: **209/209 + check**. Seis testes executam o módulo real em VM: WebGL ausente, contexto nulo, consulta que lança erro, redução salva, classe de redução com storage bloqueado e falha do renderer. Conferem fallback sem canvas/ticker/eventos, limpeza e idempotência. Revisão independente sem regressão concreta no CSS.
- Navegador local com dados fictícios: em 390 px, clientWidth/scrollWidth passaram de 375/459 para 375/375; em 320 px, de 305/375 para 305/305, inclusive com menu aberto. Sticky preservado durante rolagem; opt-out removeu o canvas e foi restaurado. Ausência de WebGL simulada somente pelo servidor QA manteve fundo estático, canvas ausente e CTA com `next` em 390/320 px. Desktop 1440×1024 conferido com e sem WebGL; teclado abre/fecha o menu e foca seus links em 320 px. Sem avisos/erros de console. Subpasso **7b** entregue localmente; Passo 7 global continua aberto para comprovar 60fps em hardware fraco. Avaliação visual do dono continua futura; homologação do Passo 8 depende de autorização. Sem push/deploy ou alteração de banco real.

### Terminal VOID — Passo 7a: controles dos perfis (12/11/2026)

- Criar e editar perfil ganharam Cancelar: restaura apenas o formulário correspondente, fecha seu painel e devolve o foco ao summary. Cancelar a edição também recolhe sua confirmação de remoção, sem alterar outros perfis.
- Remover perfil agora exige abrir uma confirmação nativa em details, fechada por padrão. Voltar fecha apenas essa confirmação e preserva o rascunho da edição. O POST com CSRF só ocorre ao confirmar; formulários separados, sem formulários aninhados nem endpoints novos.
- `npm run verify`: **203/203 + check**. Revisão independente sem achados. Navegador com banco temporário: desktop 1440×1024 e celular 390×844; cancelamento de formulário inválido, reset/foco, preservação do rascunho e criação/remoção isolada conferidos. Sem excesso horizontal no celular ou erros/avisos de console. Entrega restrita ao subpasso **7a/UX**; Passo 7 global continua aberto, incluindo login no celular e teste dedicado do login sem WebGL. Nenhum push/deploy ou alteração de backend/banco real.

### Terminal VOID — movimento e usabilidade (12/11/2026)

- Arte do buraco negro ganhou aproximação/giro discretos ligados ao scroll por CSS nativo, em wrapper separado do hover. Sem loop de JavaScript; fallback por `@supports` e opt-out completo. Corrigida a prioridade da regra que deixava o hover ativo mesmo com redução de movimento.
- Navegação acompanha rolagem manual no celular após debounce, preservando a escolha explícita no desktop com colunas simultâneas. Clique com Ctrl/Meta/Shift/Alt ou botão alternativo mantém o comportamento nativo; documento sem rolagem não pula para a última seção.
- Novo perfil por deep link foca Jogo. Edições têm nome acessível específico, alvo de toque maior, metadados/nav mais legíveis e cards internos de comunidade moldurados.
- `npm run verify`: **201/201 + check**. Revisão de código e QA visual/navegador em desktop/celular, teclado, formulário aberto e opt-out passaram. Detalhes em `design-qa.md`. Nenhuma publicação/push ou alteração de backend/banco real.

### Minha conta — recriação Terminal VOID aprovada (11/11/2026, data local)

- Após rejeição da moldura inicial, o dono aprovou os conceitos Terminal VOID e editorial prata. A conta foi recriada combinando navegação lateral, identidade com arte do buraco negro, painel prata de perfis, inscrições como capitão e comunidade. Uma coluna com navegação horizontal no celular.
- Consultas, dados, endpoints e CSRF preservados. Formulários nativos de criação/edição/remoção; labels associadas. Novo módulo controla âncoras, barra fixa e aba ativa. O CTA de criação é um único summary, funcional sem JS.
- Arte PNG própria gerada com ImageGen e ícones locais Phosphor 2.1.1 (MIT, licença/proveniência preservadas). Allowlist explícita e cache versionado; sem CDN. A conta usa arte raster com hover opcional; home/login e seu motor Three.js não mudam. Coreografia ao scroll continua futura.
- `npm run verify`: **187/187 + check**. Conferido em navegador com banco temporário: criar/editar/remover, navegação/deep link, teclado, opt-out, mobile e estado vazio. QA visual com referência/captura juntas passou após ajustes; relatório `design-qa.md`. Nada publicado na homolog/produção ou GitHub.

### Login + Dashboard — Passo 5: moldura do dashboard (11/11/2026, data local)

- `myAccount` usa um palco em grade sobreposta com cena decorativa `data-bh-mode="dashboard"`, sticky durante a rolagem, e conteúdo acima dela. O véu escuro preserva a leitura; a decoração não captura cliques. Sem mudar dados, formulários, CSRF, backend ou curva dashboard (Passo 6).
- CSS restrito à conta, com recorte do fundo e quebra de nomes longos. Conta real e preview administrativo usam a mesma moldura, mantendo a restrição do preview.
- Cinco testes novos cobrem estrutura, dados escapados/isolados, módulo/CSP, formulários reais com CSRF e autorização. `npm run verify`: **187/187 + check**. Revisão independente sem achados acionáveis.
- Navegador com SQLite temporário e dados fictícios: desktop/celular, rolagem, salvar perfil, teclado, apelido longo, conta vazia, opt-out e ausência de WebGL simulada pelo servidor QA. Sem excesso horizontal na conta nos cenários verificados. Aguardando aprovação do layout antes do Passo 6; nenhuma publicação.

### Login + Dashboard — Passo 4: tela ligada ao fluxo real (11/11/2026, data local)

- `/entrar`, `/login`, `/cadastrar` e `/admin/login` mostram a tela de login; o botão inicia o mesmo OAuth em `/entrar/discord`. A tela sozinha não emite cookie/state. O destino administrativo via `destination=admin` preserva o retorno e a reautenticação sem conceder permissões.
- `begin()`, callback e `afterLogin` preservados. Componente e servidor usam `safeReturnPath`; retorno ao próprio iniciador é recusado. Nova rota coberta pelo limite por IP. Preview administrativo mantido.
- Testes seguem o botão real e cobrem aliases, retorno contextual/externo, state/cookies, sessão existente, organização e rate limit. `npm run verify`: **182/182 + check**. Revisão independente sem achados no escopo.
- Conferido no navegador local com banco temporário e credenciais fictícias: desktop/celular, rolagem, teclado, opt-out e botão → Discord. Login com conta real e teste dedicado sem WebGL pendentes. Sobra horizontal no celular registrada para o Passo 7. Nada publicado na homolog ou produção.

### Login + Dashboard — Passo 3: curva de scroll do login (12/11/2026)

- `web/motion/blackhole.js`: o modo `login` ganhou curva própria — ao rolar, a câmera mergulha (z 6.2 → 3.9), o disco e o giro aceleram com um relógio próprio (soma `dt`, sem pulo de fase), o disco intensifica, o anel de fótons brilha mais, leve deriva para a direita e as estrelas vêm ao encontro. O texto da tela segue preso por cima. Dashboard continua clonando a home.
- `test/blackhole-modes.test.js` atualizado (login tem curva própria; dashboard clona); total 178. Conferido no navegador local (topo / meio / fim, ~120 fps, sem erros). Aguardando o dono aprovar a sensação.

### Login + Dashboard — Passo 2: tela de login (estrutura, só preview) (12/11/2026)

- `web/components/login.js`: nova tela "Entrar no VOID" — palco do buraco negro no modo `login` com o texto já SOBRE a cena desde o topo (variante `data-bh-overlay` do `blackHoleHero`), botão "Continuar com Discord" apontando para a rota do OAuth e preservando só um `?next=` interno, "Voltar ao início", nota de escopo (identify, guilds) e seção "Por que entrar".
- `blackHoleHero(content,{tall,mode,overlay})` ganhou `mode` (vira `data-bh-mode`) e `overlay`; a home não muda (sem atributo).
- Servida só em `/admin/preview/login` (organização). **O fluxo real de `/entrar` não mudou** (continua indo direto ao Discord) — o Passo 4 faz a troca.
- `test/login-screen.test.js` (4); total 178. Conferido no navegador local (desktop e celular): texto e botão visíveis no topo sobre o buraco negro, sem erros no console. Aguardando o dono aprovar o layout.

### Login + Dashboard com buraco negro interativo — Passo 1: cena por "modo" (12/11/2026)

- Novo briefing/passo a passo para Codex/ChatGPT: `PROMPT-LOGIN-DASHBOARD-BLACK-HOLE.md` e `COLABORACAO-CODEX-CHATGPT.md` (11/11).
- `web/motion/blackhole.js`: a coreografia do scroll agora é **por tela** — tabela `MODES` (`home`, `login`, `dashboard`) lida de `data-bh-mode` no `[data-blackhole]`; sem atributo (ou nome desconhecido) é `home`. Login e dashboard, por enquanto, clonam a home. A curva da home manteve os mesmos números (encolhe até ~metade e vai para a direita). O modo resolvido fica em `data-bh-mode-resolved` / `container.bhBlackhole.mode`.
- `test/blackhole-modes.test.js` (5); total 174. Conferido no navegador local (modo "home", sem erros no console). Aguardando aprovação do dono para o Passo 2.

### Correção — animações ligadas por padrão (10/11/2026)

- As animações (buraco negro 3D e revelações no scroll) deixaram de depender do `prefers-reduced-motion` do sistema, que PCs otimizados reportam — por isso não apareciam no PC do dono.
- Agora ficam **ligadas por padrão**; a redução só ocorre quando a pessoa escolhe (botão "Reduzir animações" no rodapé, salvo no navegador).
- `test/motion-preference.test.js` (3); total 168. Conferido no navegador com o reduced-motion do sistema ligado: o 3D renderiza.

### Fase 12 — Segurança, backups e CI (10/11/2026)

- Cabeçalhos reforçados: HSTS, Permissions-Policy, Cross-Origin-Opener-Policy (além da CSP estrita já existente).
- Backup automático agendado do SQLite (verificado), configurável; CI (`.github/workflows/ci.yml`) roda `npm run verify`.
- Auditoria de segurança do código novo (local em `docs/`). `test/ops.test.js` (3); total 165.

### Fase 11 — Pagamento do Otimizador, ligado ao fluxo (10/11/2026)

- `mercadopago.checkoutOrder` + rota `POST /loja/comprar` (cria pedido + checkout; só com pagamentos ligados).
- Webhook roteia por referência: pedido do Otimizador → `licensing.applyVerifiedOrderPayment` (gera código na aprovação, revoga no estorno, revisão em divergência).
- Bot manda o código na DM quando a compra é confirmada.
- `test/optimizer-payment.test.js` (6); total 162. **Pagamentos seguem desligados**; homologação real e domínio final ficam pendentes.

### Fase 10 — Loja do Otimizador por código (10/11/2026)

- Migração 4: `products`, `orders`, `license_codes` (guarda só o hash do código).
- `src/licensing.js`: código gerado só na confirmação do pagamento, uso único, idempotente, estorno revoga; validação no servidor.
- Site: `/loja` e `/resgatar` (com a animação do vídeo R1), API `POST /api/me/redeem`; painel `/admin/loja` (produtos, inventário, revogar); bot `/codigo`.
- `test/licensing.test.js` (9) + `test/shop-routes.test.js` (6); total 156. Compra real e webhook ficam para a Fase 11.

### Fase 9 — Bot Discord: integração com o site novo (10/11/2026)

- `src/bot/messages.js`: textos/embeds do bot como funções puras ({title, lines, url}), testáveis e o ponto único para reestilizar.
- Novos comandos: `/void` (boas-vindas + site), `/perfil [usuario] [jogo]`, `/guilda info|listar` — reusando store/community/profiles.
- Bot existente (`/campeonato`, `/minha-inscricao`, pagamento) mantido intacto.
- `test/bot-messages.test.js`: 7 testes (141 no total). Os comandos aparecem no Discord quando o bot reiniciar.

### Fase 8 — Painel administrativo no visual novo (10/11/2026)

- `web/components/admin.js`: `/admin` (dashboard com stats, criar campeonato e lista) e `/admin/torneio/:id` (gestão) no design system.
- Todos os endpoints mantidos; financeiro é só leitura; placar avançado segue no visual antigo por enquanto.
- `test/admin-ui.test.js`: 4 testes (134 no total).

### Deploy de homologação (10/11/2026)

- Visual novo publicado no app **Preview** da Square Cloud: https://blackholecup-homolog.squareweb.app (site sem bot, banco de preview).
- Verificado no ar: páginas e assets (Three.js, GSAP, fonte) com 200 e compressão brotli.
- **Produção não foi tocada.** Promover para produção exige backup do banco real e autorização.

### Fase 7 — Troca final: visual novo no ar (10/11/2026)

- As rotas públicas passaram a usar o visual novo: `/`, `/jogo/:slug`, `/torneio/:id`, `/perfil/:id`, `/guilda/:id`, `/minha-conta`, `/guildas`.
- A tarja de pré-visualização ficou só nas rotas `/admin/preview/*`.
- Páginas especializadas (placar, resultado homologado, `/jogo/legacy`) e o painel `/admin/*` seguem no visual antigo (Fase 8).
- Testes que checavam o visual antigo dessas rotas foram atualizados. `npm test`: 130 testes.

### Fase 7 — Guildas, conta e torneio no visual novo (10/11/2026)

- `web/components/account.js`: Minha conta nova com o **formulário de perfil por jogo** (novos endpoints `POST /perfil/jogo` e `/perfil/jogo/remover`).
- `web/components/guilds.js`: diretório e página de guilda, com criar/entrar e os controles do líder.
- `web/components/tournament.js`: página pública de torneio (vagas, premiação, classificação, equipes).
- Tudo em `/admin/preview/*`, só para a organização; backend inalterado. `npm test`: 130 testes (6 novos).
- Falta a troca final das rotas públicas (precisa do OK do dono).

### Fase 7 — Área de jogo e perfil de jogador (em andamento, 10/11/2026)

- `web/components/game.js`: área de cada jogo (`/admin/preview/jogo/:slug`) com visão geral, campeonatos, guildas e ranking — isolada por jogo.
- `web/components/profile.js`: perfil de jogador (`/admin/preview/perfil/:id`) inspirado no goatroyale — perfis por jogo, estatísticas e histórico homologado.
- Ambas em preview, só para a organização; dados reais; conferidas no navegador.
- `npm test`: 124 testes (4 novos). Faltam guildas/conta/torneio e a troca final das rotas públicas.

### Fase 6 — Protótipo da nova home (10/11/2026)

- `web/components/home.js`: nova home em `/admin/preview/home` (só organização), com o buraco negro 3D, seções institucionais e os 3 módulos de jogo.
- Contadores e membros vêm do banco; rascunhos e dados de outro jogo não aparecem.
- Conferida no navegador em desktop e mobile. **Não** substitui a home atual: aguarda aprovação.
- `npm test`: 120 testes (4 novos).

### Fase 5 — Buraco negro 3D (10/11/2026)

- `web/motion/blackhole.js`: cena Three.js com horizonte de eventos, anel de fótons e disco de acreção animado (shader).
- Reage ao scroll e ao ponteiro; pausa fora da tela e com a aba oculta; limita o pixel ratio em telas fracas.
- Sem WebGL ou com `prefers-reduced-motion`, mantém o disco estático desenhado em CSS, sem criar canvas.
- `blackHoleHero()` e suporte a `<script type="module">` em `page()`; `.gitattributes` preserva os binários.
- `npm test`: 116 testes (5 novos). Cena conferida no navegador; ainda não está em página pública.

### Fase 4 — Design system e motor de animação (10/11/2026)

- `web/tokens.css` e `web/ui.css`: identidade BLACK HOLE (preto/prata/branco + dourado), fonte Archivo, componentes.
- `web/components/`: botões, card de vidro, cards de jogo/guilda/torneio, tabela, estado vazio, modal, campo de código.
- `web/motion/core.js`: scroll suave (Lenis) e revelações (GSAP/ScrollTrigger), respeitando `prefers-reduced-motion`.
- GSAP 3.13.0, Lenis 1.3.4, Three.js 0.171.0 e a fonte entram no projeto em versão fixa (sem CDN), servidos com brotli/gzip e cache longo.
- Galeria interna em `/admin/ui`; CSP ganhou `font-src`, `worker-src blob:` e `connect-src` para o 3D, sem afrouxar o resto.
- `npm test`: 111 testes (11 novos). Base conferida no navegador; páginas públicas ainda usam o visual antigo.

### Fase 3 — Site aberto e login contextual (10/11/2026)

- Visitantes passam a ver home, jogos, torneios publicados, guildas, perfis e a API pública sem login.
- Áreas de conta e o painel levam ao login Discord e devolvem a pessoa à página de origem.
- `safeReturnPath` impede redirecionamento para fora do site; migração 3 guarda o destino junto do `state`.
- Menu adapta-se a visitante, membro e organização; sem botão "Entrar" no cabeçalho.
- `npm test`: 101 testes passaram (11 novos); testes que conferiam o portal fechado foram reescritos.

### Fase 2 — API e organização do servidor (10/11/2026)

- `src/http.js` passou a só rotear; rotas movidas sem mudar URLs para `src/routes/` (`public`, `admin`, `webhook`, `api`) e utilitários em `src/http-kit.js`.
- API JSON nova: `/api/games`, `/api/guilds`, `/api/tournaments`, `/api/players/:id`, `/api/me` e `PUT`/`DELETE /api/me/profiles/:jogo`.
- `src/validate.js`: validação de entrada e erros padronizados (`{"error","message"}`).
- `src/rate-limit.js`: limite de login por IP e de escritas por conta, configuráveis no `.env`.
- Removido o login de painel antigo em memória, que não era mais chamado por nenhuma rota.
- `npm test`: 90 testes passaram (13 novos em `test/api.test.js`); `npm run check` aprovado.
- O site continua exigindo login para tudo; abrir páginas públicas é a Fase 3.

### Fase 1 — Fundação de dados multi-jogo (10/11/2026)

- `src/migrations.js`: migrações versionadas e transacionais, registradas em `schema_migrations`.
- Migração 1: tabela `player_profiles` (perfil competitivo por conta Discord e por jogo).
- Migração 2: índices de relacionamento para consultas de perfil e histórico.
- `src/profiles.js`: criar, atualizar, consultar e remover perfis, sempre por jogo. Ainda sem rota.
- `src/backup.js` e `npm run backup`: cópia consistente (VACUUM INTO), verificada e com rotação.
- `npm test`: 77 testes passaram (10 novos em `test/foundation.test.js`); `npm run check` aprovado.
- Não publicado. Ao publicar, as migrações 1 e 2 rodam no banco de produção no primeiro início.

### Fase 0 — Preparação (10/11/2026)

- `PLANO-MESTRE-BLACK-HOLE.txt` e script `npm run verify` (testes + checagem).

## 1.1.0 — Central de pontuação, quedas e MVP

- Placar público: classificação por quedas, pontos, vitórias, kills e mortes.
- Administração de resultados por queda, com edição/remoção, bônus e total manual justificado.
- Regras customizáveis por colocação; pontos por kill, penalidade por morte e recálculo automático.
- Estatísticas de cada jogador por partida; soma ao time e ranking MVP.
- Administração de partidas: nome, mapa/arena, estado e data/horário de início.
- Exportação CSV da classificação e dos resultados.
- Comando Discord `/campeonato placar` e novas opções de mortes/bônus no `/campeonato resultado`.
- Esquema SQLite com migrações incrementais dos campos antigos.
- Seis demonstrações HTML; capturas do placar e editor; layout responsivo verificado.
- `npm test`: 19 testes passaram; `npm run check`: scripts compilam (sintaxe).

## 1.0.0 — Primeira base

- Bot Discord, cadastro de equipes/jogadores, pagamentos Mercado Pago e painel web.
- Confirmação via API, webhook, revisão e auditoria financeira.
- 9 testes da lógica inicial.
