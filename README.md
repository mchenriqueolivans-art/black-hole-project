# Hidra AC (Hidra Ant Cheater) — app do Windows

Anti-cheat de campeonato do **BLACK HOLE**. O jogador deixa o Hidra AC aberto durante a partida;
ele **só observa e relata** para o site (`blackholecup.com.br`). Não injeta nada no jogo, não lê a
memória do jogo, não muda nada no jogo e não usa driver de kernel. Ninguém é banido
automaticamente: o servidor transforma os achados em alertas que a staff revisa.

O contrato com o servidor está em [`docs/PROTOCOLO.md`](docs/PROTOCOLO.md).

## O que ele faz

- **Tela de código**: o jogador gera o código no site (`blackholecup.com.br/hidra`), digita
  `XXXX-XXXX` (com ou sem traço, maiúscula ou minúscula) e clica em **Conectar**.
- **Tela de status**: nome do jogador, estado (Protegido / Atenção / Banido / Sem conexão), jogo do
  campeonato aberto, os 8 serviços obrigatórios com ✓/✗ e o botão **Ativar serviços obrigatórios**.
- Fica na bandeja (perto do relógio). Fechar a janela só esconde; **Sair** no menu da bandeja avisa o
  servidor (`/api/ac/sair`) e fecha.
- Em segundo plano:
  - **batimento** (`/api/ac/sinal`) a cada `heartbeat_seconds` (ou `next_seconds` do servidor), atende
    os comandos `print` e `rescan` e baixa a política nova quando `policy_version` muda;
  - **varredura completa** a cada `scan_seconds` (com jogo aberto, `scan_seconds_in_game` se vier) e na
    hora em que o jogo abre; envia achados novos em `/api/ac/achados` (até 50 por envio, sem repetir na
    mesma execução); achado `high` gera print na hora;
  - **prints** em `/api/ac/print`: todos os monitores numa imagem só, na posição real de cada um
    (cada monitor até 1600 px, imagem até 3840 px, JPEG até 3 MB), com o número de cada monitor e marca
    d'água "Hidra AC · jogador · dd/MM HH:mm:ss · jogo". Captura por DXGI Desktop Duplication (pega jogo
    em tela cheia) com GDI de reserva; imagem toda preta vai com `X-AC-Note: tela-preta`.
    Periódicos a cada `print_minutes` (com jogo aberto, `print_minutes_in_game` se vier); com
    `print_only_in_game` só com jogo aberto; quando o jogo abre, print na hora. Print de achado grave e
    pedido da staff acontecem sempre.

- **Tela (identidade Hidra)**: toda desenhada (preto, vermelho e prata), logo da Hidra, emblema que pulsa
  na cor do estado. O jogador só vê: Protegido, Conectando…, Sem conexão, Precisa de administrador,
  Banido (com o motivo) ou a tela do código. **Alertas/achados nunca aparecem para o jogador**, só para a staff.
- **Trava de banimento**: no 403 `banned` com um `ban.id` ainda não mostrado neste PC
  (`%ProgramData%\HidraAC\bans.json`), cobre **todos os monitores** com a arte `assets/hidra-ban.jpg` e um
  cronômetro de **2 minutos**: o jogador não mexe em nada do PC — teclado e mouse engolidos por hook, cursor
  escondido/preso num pixel, jogo minimizado e `BlockInput` religado a cada segundo (se outro programa soltar).
  Sem acesso ao botão de iniciar/desligar (Ctrl+Alt+Del continua sendo do Windows). A liberação é garantida
  (fim normal, timer de 130 s, saída do processo; se algo travar, o Hidra se encerra 2 s depois e o Windows
  devolve mouse/teclado). Depois fica na tela "Banido" e consulta o servidor a cada 20 s (tirar o ban no painel vale quase na hora).
  `HidraAC.exe --ban-preview` mostra a trava por 8 s sem bloquear nada (Esc fecha).
- **Relatório de telagem** (`/api/ac/relatorio`, JSON em gzip): ao abrir, quando o jogo abre e no
  comando `report` da staff (no máximo 1 a cada 2 min, fora o pedido). Seções: USN Journal (lido com
  `FSCTL_READ_USN_JOURNAL`, caminho pelo id da pasta, teto de 20 s por volume), Prefetch (com última
  execução e nº de execuções do `.pf`), BAM, PCA, lixeira (`$I`), Downloads, Recent (`.lnk`) e logs de
  jogos (`game_log_dirs`). Só nomes, caminhos, datas e tamanhos; roda em thread de prioridade mínima.
  Sem admin, USN/Prefetch/BAM saem omitidos e marcados em `truncated`.
- **Assinaturas aprendidas** (v1.3): SHA-256 de executáveis (processos fora de `C:\Windows`, drivers que
  não são da Microsoft, DLLs do jogo, Downloads/Desktop/Temp), com assinante (Authenticode ou catálogo do
  Windows). Hashes novos vão em `/api/ac/arquivos`; `HASH_MATCH` e `STRING_MATCH` comparam com
  `signatures.hashes`/`strings` da política a cada varredura (assinatura nova da staff vale na hora).
  Teto de 300 hashes e ~15 s por varredura, prioridade mínima.
- **v1.4**: `pc` no 1º sinal; `paused` do sinal ("Parar análise") suspende tudo menos o sinal; `data`
  estruturado nos achados; `INJECTOR_IMPORTS` (tabela de importação do PE, 32/64 bits e delay-load),
  `MASQUERADE`, `ELEVATED_PROCESS`, `WINDOW_HIDDEN_FROM_CAPTURE`, `OVERLAY_WINDOW` e `GAME_HANDLE_ACCESS`
  (o jogo é aberto só com `PROCESS_QUERY_LIMITED_INFORMATION`, nunca leitura/escrita de memória).
  O relatório de telagem ganhou processos, janelas, acessos, drivers, serviços, tarefas, autoruns, IFEO,
  WMI, Defender, eventos, hosts, programas, certificados, UserAssist, crashes, conexões, rede, USB, PCI e
  injeção (Amcache ficou para depois).
- **1.2.0 (v1.5)**: `pc` completo (sistema, placa, GPUs com VRAM/driver, discos SSD/HDD/NVMe, monitores
  com nome e Hz, adaptadores/VPN, contas Steam, início dos serviços, `scan_ms`) no 1º sinal e a cada 10 min,
  coletado em segundo plano com teto de ~3 s.
- **1.3.0 (segurança)**: `hwid` junto com o `pc`; `SELF_TAMPER` para DLL estranha dentro do próprio Hidra;
  DACL do processo (Everyone/Usuários não encerram, suspendem, escrevem memória nem criam thread —
  Administradores elevados e SYSTEM ainda podem, e o dono do processo pode trocar a DACL); tarefa
  "Hidra AC Guarda" a cada 1 min com `--guard` (reabre o Hidra se ele cair com um jogo da política aberto;
  é outra tarefa porque o Agendador não aceita ação diferente por gatilho); `%ProgramData%\HidraAC` só para
  Administradores/SYSTEM; TLS 1.2/1.3 com validação de certificado padrão e resposta até 1 MB.
- **1.4.0 (v1.6, menu escondido)**: comando `teste-menu` (só quando a staff manda; nunca automático): com o
  jogo aberto, aviso na bandeja "A organização fez um teste de menu", print "antes" e, para cada tecla de
  `menu_probe_keys` (padrão Insert, Home, End, Delete, F8, RightShift), aperta a tecla (desce e sobe na mesma
  chamada; a soltura é garantida mesmo em erro), espera 700 ms, fotografa janelas e tela (print com
  `X-AC-Note: teste-menu: <tecla>`), aperta de novo para fechar, espera 400 ms e faz uma miniatura de
  conferência. Achado `MENU_PROBE` (high se surgiu janela nova sem assinatura/escondida da captura, ou se
  a tela do jogo mudou > 3% e voltou ao fechar; senão info "nada apareceu"). As teclas do próprio Hidra não
  contam como `INPUT_INJECTED`. Limite: não dá para saber se o jogador está digitando no chat naquele
  instante. Reforços: janela de classe ImGui/GLFW de processo sem assinatura (ou CEF fora da allowlist) =
  `OVERLAY_WINDOW` high; `WINDOW_HIDDEN_FROM_CAPTURE` vira high sem assinatura ou em Temp/Downloads; um
  aviso por processo+classe a cada 30 min; prints levam `X-AC-Hidden-Windows: n` quando há janela escondida.
- **1.5.0 (v1.7, congelamento e limites)**: um vigia de 1 s numa thread própria compara `GetTickCount64`
  (conta o sono) com `QueryUnbiasedInterruptTime` (não conta): os dois saltaram > 20 s = o processo do Hidra
  foi congelado com o PC acordado → `APP_SUSPENDED` high; só o primeiro saltou = PC dormiu (só log).
  Envios falhando (rede/429/5xx) por > 45 s sem congelamento → `HEARTBEAT_GAP` info ao voltar. Achados que
  não saem vão para `%ProgramData%\HidraAC\pendentes.json` (máx. 1000) e são reenviados quando a conexão volta,
  inclusive na próxima abertura. Espera entre tentativas 5, 10, 20, 40, 60 s (teto 60) — nada sai em rajada.
  Tetos do app por hora (abaixo dos do servidor): 100 prints (70 automáticos), 300 achados, 10 telagens;
  15.000 arquivos distintos por execução. `X-AC-Note` limpo para 40 caracteres de `[A-Za-z0-9_ :.-]`.
- **1.6.0 (v1.8, revisão independente)**: 401/403/426 só contam com o `error` do servidor (HTML de proxy =
  falha passageira); `APP_SUSPENDED` high só com jogo aberto; tempo por chamada 10 s/120 s; intervalos no
  relógio monotônico; PE truncado não derruba a varredura (`scan_errors` no sinal); hwid salvo no pareamento;
  lote recusado 3x vai para `rejeitados.json`; telagem cortada até caber em 4 MB. Teste de menu confere o foco
  antes de cada tecla (`sem_foco`), só teclas que não escrevem, e ignora o jogo, o pai confiável e a pasta do
  jogo. Listas de permissão só valem com assinatura válida (`data.lista`); overlays conhecidos embutidos;
  driver assinado = medium. Instala em `%ProgramFiles%\HidraAC`, pasta de dados só de administradores (sem
  junction), nada extraído para `%TEMP%`, `counters` no sinal, `--server` só no build de teste.
- **1.7.0 (v1.9, teste de menu coberto)**: o `teste-menu` não avisa mais o jogador (o balão da bandeja saiu).
  Durante as teclas, o monitor do jogo fica coberto pela tela "Conectando o computador ao sistema..." (logo da
  Hidra + anel girando), que não rouba o foco (`WS_EX_NOACTIVATE`, `SW_SHOWNOACTIVATE`) e fica fora dos prints
  (`WDA_EXCLUDEFROMCAPTURE`; Windows sem isso = sem cobertura). Jogo que perde o foco/minimiza com ela = a
  cobertura sai e o teste segue. Mouse/teclado bloqueados (`BlockInput` numa thread própria, a mesma que manda as
  teclas) com teto de 30 s e liberação garantida (fim, erro, app fechando; thread presa = processo encerrado).
  1 print por tecla (inclusive sem foco), enviados depois do teste. `MENU_PROBE` ganhou `data.cobertura` e
  `data.bloqueio`.
- **1.7.1 (janela no canto)**: a janela principal ficou 20% menor e sempre abre no canto inferior direito do
  monitor principal, acima da barra de tarefas (ao iniciar, ao abrir pela bandeja, ao mudar a resolução ou a
  escala). Em tela baixa ela encolhe para caber (`UI/WindowPlacement.cs`). Sem mudança de protocolo.
- **1.8.0 (v1.10, roxo + aviso de ban)**: tema roxo do site (#7C3AED) com a logo/dragões em roxo
  (`assets/hidra-logo-app.png`, a logo oficial com o matiz girado — mesma arte) e ícone novo. A tela de banido
  continua vermelha, agora em tela cheia em qualquer monitor (arte 2x em `assets/hidra-ban-hd.jpg`; fora do 16:9 as
  bordas da arte se estendem até a beira, sem faixa preta) e com o motivo numa pílula legível. Quando alguém é banido,
  os outros PCs conectados recebem `ban_notice` e mostram um aviso pequeno no canto com som por 10 s
  (`UI/BanNoticeToast.cs`). `--notice-smoke` mostra o aviso de verdade por 2 s.
- **1.9.0 (v1.11, revisão da queda)**: diário de sessão em disco (`sessao.dat`, DPAPI), `prev_run` no 1º sinal
  (`APP_KILLED`, `PC_POWER_CUT`, `APP_CRASHED`, `USB_PANIC`…), USB ao vivo (`USB_REMOVED_IN_REVIEW`) e cabo de
  pânico configurado (`DEADMAN_TRIGGER`).
- **1.10.0 (v1.12, painel e hardware externo)**: detecção mais precisa do painel de cheat e do hardware que
  controla o jogo. `CHEAT_PANEL`: nota 0..10 por janela de fora do Hidra/jogo (`PanelRules`) — classe de menu
  (ImGui/GLFW/CEF/SDL), assinatura ausente/inválida, exe fora das pastas de confiança, janela flutuante fora da
  barra de tarefas, clique atravessando a tela (ESP), cobertura ≥ 50% do monitor, semitransparente (layered com
  alpha ≤ 200) e painel que **abre e fecha durante a partida** (`PanelTracker`, chave processo+classe);
  Discord/Steam/NVIDIA assinado e listados descontam 4 pontos e a família do jogo 3 — abaixo da nota 2 não sai
  nada. Quando a nota acusa vale `CHEAT_PANEL` (com `data.motivos`, `nota`, `cobertura_janela`, `varreduras`);
  os caminhos antigos `OVERLAY_WINDOW`/ImGui/CEF seguem para o resto. Hardware externo: o Hidra passa a registrar
  **Raw Input** (`WM_INPUT`, `RIM_TYPEMOUSE`/`KEYBOARD`, `RAW_MOUSEHARDWARE`/`RAWDATA.HARD`) e atribui o movimento
  a um aparelho físico pelo `hDevice` → caminho do dispositivo → `VID/PID`; `INPUT_SECOND_DEVICE` sai quando dois
  ou mais aparelhos se mexem com o jogo em foco, e a severidade vem de `signatures.devices` quando bate
  (13 assinaturas embutidas: pcileech/Xilinx, Cronus/Titan, Arduino, Teensy `047E/0482/0487/0478`, pid.codes,
  CH340, Adafruit, RP2040). Sem assinatura, dois aparelhos = `low` e três = `medium` (touchpad + mouse fica em low).
  `INPUT_REGULARITY`: cadência do ponteiro com relógio monótono (`Stopwatch.GetTimestamp`, e não `TickCount64`
  que tem granularidade de 15,6 ms) — Cv ≤ 3% = `high` (metrônomo), Cv ≤ 8% = `medium`; exige ≥ 150 movimentos e
  média entre 1,5 e 200 ms. Hooks globais não enxergam Arduino/KMBox (o teclado nem chega a existir na máquina),
  por isso a leitura por comportamento é independente do hook.
- **1.11.0 (v1.13, o cheat que ja foi apagado + trava de 2 min)**: tres frentes.
  (a) **Botao de banir = PC inteiro parado**: a trava passa de 40 s para **120 s** em todos os monitores, com
  hook `WH_MOUSE_LL` junto do de teclado (antes só `BlockInput`, que outro programa solta no meio), cursor
  escondido/preso e reforço `BlockInput(true)` a cada segundo (`BanLockRules.ReassertEvery`). Rede de seguranca
  em 130 s (`BanArt.SafetySeconds`).
  (b) **Rastro do cheat que ja foi apagado**: Prefetch/BAM so conhecem o que existe hoje, entao agora leem-se
  `%WINDIR%\appcompat\pca\Pca*.txt` (`PcaCheck`, janela `pca_window_hours` = 48 h) e `Amcache.hve` sem VSS
  (`AmcacheReader`, UTF-16LE nos dois alinhamentos). Códigos `PCA_MATCH`, `PCA_DRIVER_BLOCKED`, `PCA_DISABLED`
  e `AMCACHE_MATCH`; o PCA fala quando o arquivo **sumiu** (ou quando Prefetch está desligado/velho), assim o
  mesmo lancamento nao aparece tres vezes.
  (c) **O "mouse falso"**: `EMULATOR_REG_CHANGED` compara duas fotos do registro entre varreduras
  (`HKCU\Control Panel\Mouse` + subchaves de emulador — BlueStacks/LDPlayer/Nox/MEmu/Gameloop…), a primeira
  varredura só fotografa e o achado diz se `regedit` foi aberto nas ultimas 2 h (`MouseRegCheck`).
- **1.12.0 (v1.14, fase da partida + cheat recompilado)**: duas frentes.
  (a) **Todo achado carimba em que fase o PC está**: `fase` (`sem_jogo` | `aberto` | `em_partida`), `em_jogo` e,
  durante a partida, `jogo_segundos`/`alt_tabs`. Quem mede é `GameWatcher` + `GameTracker` (leitura a cada 1 s no
  laço de varredura e no sinal, `MenuProber.ForegroundPid()`): lacuna acima de 20 s não conta como tempo de jogo,
  relógio voltando não subtrai, troca de processo zera a memória anterior (mas os totais da execução ficam) e só
  sai/volta com ≥ 5 s fora da frente vira alt-tab — quem fecha o jogo sem voltar não gera alt-tab. O carimbo é
  centralizado no `Scanner.StampGamePhase`, então vale para **todo** achado de qualquer verificação (e se o próprio
  check escrever `fase`, ganha o check). `fase`/`em_foco`/`segundos_em_partida`/`alt_tabs` também vão no `game` do
  sinal e no `--selftest`.
  (b) **O cheat recompilado ou renomeado**: o SHA-256 muda no rebuild, entao a impressao digital agora guarda um
  perfil estrutural do PE (tamanho + DLLs importadas + funções importadas, lidas de graça na tabela de importação
  que já era parseada) — `PeProfile`/`PeProfileRules`. Arquivos sem assinatura ja lidos (inclusive de varreduras
  anteriores desta execução) são comparados por balde barato (bits do PE + nº de DLLs + faixa de funções), com
  pontuação `55% funções + 30% DLLs + 15% tamanho`; parecido exige ≥ 8 funções em comum e ≥ 70% de pontos, e sai
  no máximo 6 pares (4000 comparações) por varredura, `process`/`module`/`driver` primeiro (`FINGERPRINT_NEAR`,
  `medium` quando um dos lados está vivo no jogo). Cada arquivo no `/api/ac/arquivos` leva `pe_id` (16 hex) para o
  servidor correlacionar o mesmo perfil entre PCs.
- **1.13.0 (v1.15, o Hidra diz que estava olhando)**: cobertura de evidencia em `EVIDENCE_COVERAGE` (uma vez por
  abertura, nunca por varredura): `data.fontes` com nome → valor lido (`null` = morta), `vivas`, `total`,
  `mortas` com o motivo deduzido dos próprios stats (`DisablePCA=1`, `EnablePrefetcher=0`, …) e a fase da
  partida carimbada. Chave de stat ausente = verificação nem foi consultada (sai da conta: `drivers` sem
  assinaturas na política e `modulos_do_jogo` com o jogo fechado não são fonte morta). `EVIDENCE_GAP` só por
  mudança: a fonte precisa ter dado evidencia nesta execução e ficar zero em 2 varreduras seguidas, 1 aviso por
  fonte, `medium` em partida e `low` fora; quem nunca ligou não é acusado. Zero syscall nova — os números já eram
  escritos em `ctx.Stats` pelos checks; `EvidenceRules` só declara os nomes das fontes e o `Scanner` emite uma vez.
- **Aprimoramentos do `CHEAT_PANEL` (aditivos, sem versão nova ainda)**: janela escondida da captura volta a sair
  como `WINDOW_HIDDEN_FROM_CAPTURE` junto do painel; o painel nunca fica abaixo do `OVERLAY_WINDOW` por classe da
  mesma janela (`data.painel.piso`); barra de tarefas/explorer sem cara de overlay e janela cloaked não viram
  painel; cobertura e clique inferido só contam com a janela acima do jogo na ordem das janelas; o desconto de
  Discord/Steam/NVIDIA/Game Bar/AMD/Overwolf exige o assinante esperado; o anti-spam não segura uma subida de
  severidade por 30 min; `PanelTracker` usa o início do processo (pid reaproveitado) e tem memória limitada.
  Detalhe da nota na chave nova `data.painel` (`pontos`, `assinante`, `transparencia_tipo`, `acima_do_jogo`, …).
  Ver `docs/PROTOCOLO.md`, v1.12 › aprimoramentos.
- **Aprimoramentos do Raw Input (aditivos, sem versão nova ainda)**: o `WM_INPUT` passa a ser lido de verdade
  (`DispatchMessageW` + `GetRawInputData` + parser com o deslocamento certo no x64/x86) e `input_raw` só diz `true`
  com registro aceito e laço vivo; teclado deixa de contar como aparelho de ponteiro e evento de mouse vazio não
  conta; anel da cadência em ordem cronológica e sem corrida; cadência por aparelho além da misturada
  (`data.dispositivo`, `aparelhos_analisados`) e contexto de polling/passo no `INPUT_REGULARITY` (só dados, nota
  igual); `INPUT_SECOND_DEVICE` ganha `janelas_com_movimento`/`janelas_simultaneas` (250 ms), `eventos` e `tipos`;
  código novo `INPUT_DEVICE_CLONE` (mesmo VID/PID em duas unidades físicas, `low`/`medium`, nunca `high`); counters
  `raw_eventos`, `raw_eventos_jogo`, `raw_sem_aparelho`, `raw_registrado`, `raw_descartados_fila` e
  `cadencia_aparelhos_excedentes`. Ver `docs/PROTOCOLO.md`, v1.12 › Raw Input.
- **Aprimoramentos da 1.11.0 (aditivos, sem versão nova ainda)**: trava de 2 min mais robusta (mesma duração e
  mesmo desenho): cursor devolvido certo no fim, reforço do `BlockInput` que não conta "já bloqueado" e hooks de
  teclado/mouse reinstalados a cada 5 s e logo após a primeira pintura. `PCA_MATCH` não diz mais "JA APAGADO" de
  arquivo que está em outra unidade (`caminho_resolvido`, `caminho_sem_letra`, `unidades_conferidas`), lê o PCA
  ANSI na code page do Windows, só deixa o lançamento fresco para o Prefetch quando ele está gravando de verdade
  (`prefetch_cobre`: EnablePrefetcher + SysMain + admin) e ganha `produto`/`versao`/`mensagem`/`ocorrencias_pca`;
  drivers barrados e `PCA_MATCH` têm cada um seu teto de 15; `PCA_DISABLED` diz `onde`. `AMCACHE_MATCH` lê nome
  acentuado/cirílico, guarda a leitura parcial em timeout, varre `.LOG1/.LOG2` (`fonte_log`) e traz a hora da chave
  (`ultima_gravacao_utc`, `idade_dias` — histórico, nunca sobe severidade); stats `amcache_erro`/`amcache_ms`.
  `EMULATOR_REG_CHANGED` diz qual dica casou (`dicas_emulador`), o software de mouse aberto, `so_ponteiro`, lê
  Tencent/NetEase só pelos filhos de emulador e fotografa `UpperFilters`/`LowerFilters` de mouse/teclado
  (`filtros_entrada`). Ver `docs/PROTOCOLO.md`, v1.13 › aprimoramentos.
- **Aprimoramentos da 1.12.0 (aditivos, sem versão nova ainda)**: a fase da partida é lida num laço próprio de
  1 s (também durante a varredura), com trava e soma em milissegundos; `em_partida` vale para qualquer executável
  do mesmo jogo, o PID guardado é conferido pelo nome (PID reaproveitado não vira partida) e, sem jogo aberto, a
  lista completa de processos só é lida a cada 5 s. A fase passa a ir também nos achados de fora da varredura
  (`APP_SUSPENDED`, `MENU_PROBE`, `USB_REMOVED_IN_REVIEW`, `HEARTBEAT_GAP`, religamento de serviço), com
  `fase_idade_s` e `desde_a_abertura`. `/api/ac/arquivos` ganha `pe_imp_id` (tabela de importação sem o tamanho)
  e o `pe_id`, que saía sempre vazio, agora sai preenchido; a staff pode cadastrar perfis em
  `signatures.pe_profiles` → código novo `PE_PROFILE_MATCH` (no máximo `medium`). `FINGERPRINT_NEAR` ganha
  segunda passada entre baldes vizinhos (rebuild com uma DLL a mais, 63 → 65 funções), baldes do jogo primeiro,
  comparação memorizada (`near_compared`/`near_memo` no `--selftest`) e `data.contexto` (mesmo caminho, mesma
  pasta, existe, outra prova, APIs fora do runtime, passada, `perfil_imp`) — só informativo, nada é rebaixado.
  Ver `docs/PROTOCOLO.md`, v1.16 · parte 1.
- **Aprimoramentos da 1.13.0 (aditivos, sem versão nova ainda)**: a cobertura de evidência roda isolada (se ela
  falhar, a varredura sai inteira com um erro `evidence:` a mais). Verificação que lança exceção antes de gravar o
  stat conta como "falhou" em vez de sumir da conta: `EVIDENCE_COVERAGE.data.falharam` (fonte → exceção) e
  `EVIDENCE_GAP` com `data.causa` (`zero`|`falha`) e `data.erro`. O gap re-arma depois de 2 leituras boas seguidas,
  com teto de 3 avisos por fonte por execução (`data.aviso`), e um aviso `low` ainda aberto sobe uma única vez
  para `medium` quando a partida começa (`data.escalado`, `data.continua_desde`). A cobertura ganha
  `data.motivos` (fonte → motivo, inteiro; `data.mortas` igual) e o gap ganha `data.detalhe_fonte` (USN sem
  journal × sem acesso, erro do registro do mouse, política do PCA, EnablePrefetcher). Ver `docs/PROTOCOLO.md`,
  v1.16 · parte 2.
- **Vigia de ban depois de "Desconectar este PC" (correção pedida pelo dono)**: antes, quem desconectava e era
  banido depois não via a tela de ban. Agora, antes de apagar, o token vai para `vigia.dat` (mesma proteção do
  `device.dat`, no máximo 3, o mais novo fica) e o site recebe `sair` com `"motivo":"desconectado"`. A cada 30 s
  (e logo ao abrir o app) um `GET /api/ac/politica` com cada token de vigia: `403 banned` = tela de banido, trava
  (mesma regra de 1 por `ban.id` / 10 min) e o vigia de liberação de sempre; `401 revoked` = o token sai da lista;
  rede/proxy = tenta de novo. Parear de novo **não** apaga a lista. Com vigia, as tarefas do Windows ficam (se o
  interruptor estava ligado). Ver `docs/PROTOCOLO.md`, v1.16 · parte 3.
- **1.14.0 (v1.16, fechamento do ramo aprimora-drael)**: junta os aprimoramentos da 1.12.0/1.13.0 e o vigia de ban
  (partes 1–3) e corrige o que os revisores acharam (parte 4): token de vigia vence em 30 dias; PC compartilhado
  com outra conta pareada só recebe `WATCH_TOKEN_BANNED` (`info`) em vez de tela de ban/trava, a não ser com
  `ban.escopo = "maquina"`; `HEARTBEAT_GAP` com a fase do início da queda + `fase_no_envio`; `foco_por` na partida;
  `INPUT_REGULARITY` com teto `low` quando o polling USB explica o passo (`severidade_sem_teto`); segundo aparelho
  só com movimento relativo (`fora_da_conta`); `INPUT_DEVICE_CLONE` só com movimento simultâneo; `CHEAT_PANEL` volta
  à nota do main (cloaked e z-order viram dado) com desconto de shell só numa lista fechada; `EVIDENCE_GAP` de
  exceção pede 3 varreduras e fica `low`, escalada vira `info`, fontes que oscilam avisam 1 vez; Amcache/PCA mais
  leves (LOG a cada 10 min, parcial somado, code page do sistema). Ver `docs/PROTOCOLO.md`, v1.16 · parte 4.
- **1.17.0 (v1.19, as 4 fontes da telagem)**: quatro pistas novas para a staff. **Nenhuma bane** (o auto-ban
  continua só para arquivo marcado "Hacker confirmado"), todas rodam com prioridade mínima, têm teto de itens e de
  tempo e funcionam sem administrador.
  - **Uso de dados** (`DataUsageCheck`, `Platform/NetUsageReader.cs`): o mesmo histórico da tela "Uso de dados" do
    Windows (SRUM, entregue pelo serviço DusmSvc), lido pela API do Windows `GetAttributedNetworkUsageAsync` por COM
    feito à mão na combase.dll (sem pacote novo, sem copiar o SRUDB.dat). Janelas de 2 h, 24 h, 7 d e
    `data_usage_days` (30). Mostra programa que usou a internet **mesmo depois de apagado**. Tetos: 12 perfis, 2000
    programas, 8 s; leitura guardada por 10 min. Códigos `DATA_USAGE_MATCH` (nome de cheat que usou 1 MB+) e
    `DATA_USAGE_GONE` (exe apagado de pasta de usuário que usou 1 MB+ em 7 d, fora de pastas de programas conhecidos
    e sem outra cópia do mesmo nome ainda no disco — atualização automática não conta). Telagem: seção `uso_dados`.
  - **Data de compilação** (`Core/PeStamp.cs`, no `FingerprintCheck`): o TimeDateStamp do cabeçalho do exe, lido do
    bloco que o hash já leu (zero leitura extra). Só vale data de 2005 até agora+2 d, fora da lista de bloqueio
    (0, 0xFFFFFFFF, Delphi e o apphost/singlefilehost do .NET 8.0.33 — a MESMA lista do site;
    `tools/datas-apphost.ps1` regera), sem REPRO e que não seja .NET. Vai ao site em `pe_ts`/`pe_maq`/`pe_repro`
    (`/api/ac/arquivos`) e compara com `signatures.pe_timestamps` (famílias salvas pela staff): `PE_STAMP_MATCH`.
    Data repetida em 3+ arquivos deste PC ou em arquivo assinado = comum, não conta.
  - **Diário USN no log Ntfs** (`UsnCheck`): eventos 500 (criado) e 501 (apagado) de
    `Microsoft-Windows-Ntfs/Operational`, 7 dias. O 501 só conta se o diário daquele volume hoje é outro (o
    SearchIndexer gera 501 com o mesmo id todo dia). `NTFS_USN_DELETED` (fsutil nas últimas 24 h = high, o único
    que pode passar de medium; a staff decide) e `NTFS_USN_CREATED` (low). Na rajada de limpeza conta como o
    mesmo ato do `USN_JOURNAL_RESET`.
  - **Nome aleatório** (`RandomNameCheck`, `Core/RandomNameRules.cs`): nota de 0 a ~11 (poucas vogais, pares de
    letras raros, consoantes seguidas, letra↔dígito, caixa sorteada, entropia); 5+ = aleatório. Dicionário de
    ~300 palavras e exceções (GUID, hex, instaladores) tiram nomes de verdade. Sozinho nunca vira achado: precisa de
    assinatura que não seja válida e de outra pista (pasta de usuário, rodou nas últimas 48 h, usou rede, apagado,
    data de família, injetor). `RANDOM_NAME_EXE` low/medium.
  - BAM (7 d) e Amcache alimentam `ctx.RecentExecs`; exe que ainda existe entra nas impressões digitais com a fonte
    `rastro` (e `uso_dados`), até 150 por varredura. Cobertura: fontes novas `uso_de_dados` e `eventos_ntfs`.
    Ver `docs/PROTOCOLO.md`, v1.19.
- **Sempre como administrador**: o exe pede administrador; se abrir sem, ele se relança com UAC
  (uma vez só, marcado com `--elevado`). Recusou o UAC = mensagem e fecha.
- **Ambiente do .NET limpo (segurança, 2026-12-06)**: qualquer programa da conta grava variáveis em
  `HKCU\Environment` sem admin, e as tarefas rodam o Hidra elevado com esse ambiente. O runtime .NET carrega a DLL
  do profiler (`CORECLR_ENABLE_PROFILING` + `CORECLR_PROFILER_PATH`) **antes do Main**, então o Hidra não consegue
  se limpar sozinho depois. Por isso:
  - **Lançador nativo** `HidraAC-Iniciar.exe` (`launcher/`): vem embutido no exe único, o Hidra instalado grava ele
    em `%ProgramFiles%\HidraAC` e as duas tarefas passam a abri-lo (tarefa antiga que abria o `HidraAC.exe` é
    recriada na próxima abertura). Ele não lê nada do .NET, carrega DLLs só do System32, apaga `CORECLR_*`,
    `COREHOST_*`, `DOTNET_*`, `COMPlus_*`, `COR_ENABLE_PROFILING` e `COR_PROFILER*` e abre o `HidraAC.exe` da mesma
    pasta com os mesmos argumentos (sem console; com `--guard` nunca mostra janela de erro). Pacote sem o lançador:
    as tarefas abrem o `HidraAC.exe` direto, como antes, e **a variante do profiler continua aberta**.
  - O exe sai com `StartupHookSupport=false` (o runtime ignora `DOTNET_STARTUP_HOOKS`).
  - Segunda camada (só detecta, não impede): elevado, se o Hidra achar no ambiente o profiler ligado
    (`CORECLR_ENABLE_PROFILING`, `CORECLR_ENABLE_NOTIFICATION_PROFILERS` ou `COR_ENABLE_PROFILING` diferente de
    zero), `DOTNET_STARTUP_HOOKS`, JIT/GC alternativo ou porta de diagnóstico, reabre sem as variáveis do runtime
    (marcado com `--ambiente-limpo`, uma vez só) e a varredura manda `SELF_TAMPER` "Ambiente do .NET adulterado".
    Quando isso acontece sem o lançador, a DLL do profiler já rodou no primeiro processo. `DOTNET_ROOT`, telemetria
    do SDK e sobra de agente APM (`CORECLR_PROFILER`/`*_PATH` sem o interruptor ligado) não contam.
  - Ainda sem lançador: abrir o `HidraAC.exe` baixado na mão (primeira instalação) pelo UAC.
- **Abrir junto com o Windows** (ligado por padrão, interruptor na janela): depois de parear, cria a
  tarefa agendada "Hidra AC" (no logon do usuário, privilégios mais altos, sem UAC, sem limite de tempo,
  não para na bateria). Se o exe mudar de lugar, a tarefa é atualizada na próxima abertura. "Desconectar
  este PC" ou token revogado apagam a tarefa — a não ser que haja token de vigia (ver acima), aí ela fica.
- **Já pareado, abre só na bandeja** (sem janela na frente do jogo). A janela aparece sem token (tela do
  código) ou no clique do ícone.
- **Serviços ligados automaticamente** (`auto_fix_services` na política, com admin): na abertura e a cada
  varredura, os obrigatórios parados/desativados são religados. Os achados `SERVICE_STOPPED`/`DISABLED`
  continuam (evidência) e vêm seguidos de `SERVICE_RESTORED`; serviço que estava ligado e foi desligado
  durante a execução gera `SERVICE_TURNED_OFF_DURING_RUN`. Os vigiados (`watch_services`) só são relatados.

### Verificações (`src/HidraAC/Checks`)

| Verificação | O que olha | Códigos |
|---|---|---|
| `ServicesCheck` | serviços obrigatórios e vigiados (`watch_services`, aceita `CDPUserSvc_*`); desativado = `severity`, parado = um nível abaixo | `SERVICE_STOPPED`, `SERVICE_DISABLED` |
| `ServiceThreadsCheck` | threads suspensas no processo de cada serviço rodando (confere 2x) | `SERVICE_THREADS_SUSPENDED` |
| `ProcessCheck` | nomes dos processos e títulos das janelas visíveis | `PROCESS_MATCH`, `WINDOW_MATCH` |
| `DriverCheck` | drivers carregados (psapi; sem admin usa WMI) | `DRIVER_MATCH` |
| `GameCheck` | DLLs no processo do jogo (32 ou 64 bits), menos as de `module_allowlist` | `MODULE_MATCH`, `MODULE_SUSPICIOUS_DIR`, `GAME_MODULES_UNREADABLE` |
| `PrefetchCheck` | `C:\Windows\Prefetch` (24 h) e `EnablePrefetcher`; nomes das últimas 48 h para o nome aleatório | `PREFETCH_MATCH`, `PREFETCH_EMPTY`, `PREFETCH_DISABLED` |
| `BamCheck` | registro BAM (execuções nas últimas 24 h; 7 d viram `rastro` para impressões digitais e nome aleatório) | `BAM_MATCH` |
| `EventLogCheck` | logs limpos nos últimos 7 dias (Security 1102 / System 104) | `EVENTLOG_CLEARED` |
| `EventIntegrityCheck` | 24 h: System 7036 (serviço vigiado parando), Security 4616 (hora alterada fora do svchost), System 7045 (driver instalado) | `EVENTLOG_SERVICE_RESTART`, `TIME_CHANGED`, `DRIVER_SERVICE_INSTALLED` |
| `UsnCheck` | `UsnJournalID` de cada volume NTFS (muda = journal recriado), Application 3079 e `Microsoft-Windows-Ntfs/Operational` 500/501 (7 d) | `USN_JOURNAL_RESET`, `NTFS_USN_DELETED`, `NTFS_USN_CREATED` |
| `PcaCheck` | `%WINDIR%\appcompat\pca\Pca*.txt` (48 h, `pca_window_hours`): o exe que existiu ontem e sumiu | `PCA_MATCH`, `PCA_DRIVER_BLOCKED`, `PCA_DISABLED` |
| `AmcacheCheck` | hive `Amcache.hve` sem VSS (`AmcacheReader`): executáveis lançados nesta máquina | `AMCACHE_MATCH` |
| `MouseRegCheck` | duas fotos do registro entre varreduras (`HKCU\Control Panel\Mouse` + subchaves de emulador + filtros das classes mouse/teclado em HKLM) | `EMULATOR_REG_CHANGED` |
| `DataUsageCheck` | "Uso de dados" do Windows (SRUM pela API, sem admin): programa que usou a internet, mesmo apagado | `DATA_USAGE_MATCH`, `DATA_USAGE_GONE` |
| `FingerprintCheck` | impressões digitais dos arquivos já lidos: hash conhecido, strings suspeitas, **perfil de PE** para achar o mesmo cheat recompilado/renomeado (`PeProfileRules`) e **data de compilação** igual à de uma família salva (`PeStampRules`) | `HASH_MATCH`, `STRING_MATCH`, `INJECTOR_IMPORTS`, `FINGERPRINT_NEAR`, `PE_STAMP_MATCH` |
| `RandomNameCheck` | nome de exe com letras sorteadas, somado a outras pistas (sem assinatura, pasta de usuário, rodou, rede, apagado...) | `RANDOM_NAME_EXE` |
| `DeviceCheck` | aparelhos PnP (cabo: DMA, Cronus, KMBox, Arduino...); mouses externos sem touchpad nem teclado | `DEVICE_MATCH`, `DEVICE_CONNECTED`, `DEVICE_REMOVED`, `DEVICE_MULTIPLE_MICE` |
| `PostureCheck` | VBS/HVCI/DMA (Win32_DeviceGuard) e Secure Boot, 1x por execução | `SECURITY_POSTURE` |
| `InputCheck` | hook de mouse/teclado **no próprio Hidra** (eventos injetados com o jogo em foco) **+** Raw Input (qual aparelho físico mexeu o ponteiro) **+** cadência do ponteiro (relógio monótono, ≤1024 instantes) | `INPUT_INJECTED`, `INPUT_SECOND_DEVICE`, `INPUT_REGULARITY`, `INPUT_DEVICE_CLONE` |
| `SelfCheck` | depurador no Hidra AC, .exe alterado, DLL estranha e variável do .NET que carrega código no Hidra (profiler `CORECLR_*`/`COR_PROFILER*`, `DOTNET_STARTUP_HOOKS`, JIT/GC alternativo, porta de diagnóstico) no processo, no usuário ou na máquina | `DEBUGGER`, `SELF_TAMPER` |
| `AdminCheck` | aberto sem administrador | `NOT_ADMIN` |
| `WindowCaptureCheck` | janelas escondidas da captura, classes de menu (ImGui/GLFW/CEF), overlays por cima do jogo e nota 0..10 do painel de cheat (`PanelRules`) com acompanhamento entre varreduras (`PanelTracker`) | `WINDOW_HIDDEN_FROM_CAPTURE`, `OVERLAY_WINDOW`, `CHEAT_PANEL` |
| vigia de congelamento (`Agent`) | relógio de 1 s numa thread própria; falhas de envio seguidas | `APP_SUSPENDED`, `HEARTBEAT_GAP` |
| comando `teste-menu` | aperta as teclas de `menu_probe_keys` e compara janelas e tela (só a pedido da staff) | `MENU_PROBE` |

Cada verificação roda isolada: se uma falhar, as outras continuam.

### Onde ficam os arquivos no PC

- Programa (1.6.0+): `%ProgramFiles%\HidraAC\HidraAC.exe` (a primeira execução elevada copia para lá e relança).
- Token do aparelho: `%ProgramData%\HidraAC\device.dat` (protegido com DPAPI da máquina; pasta só de
  Administradores/SYSTEM, criada elevada; junction/symlink é recusado). Segurança (2026-12-06): se a pasta já
  existia com dono que não é Administradores/SYSTEM (alguém sem admin criou antes), o Hidra elevado move para
  `%ProgramData%\HidraAC.suspeita-<ticks>` e cria de novo; o que já estava dentro passa a ter dono Administradores.
- Tokens de vigia (depois de "Desconectar este PC"): `%ProgramData%\HidraAC\vigia.dat` (mesma proteção do
  `device.dat`; no máximo 3; some quando a lista fica vazia).
- Fila de achados: `%ProgramData%\HidraAC\pendentes.json` e `rejeitados.json`.
- Logs: `%ProgramData%\HidraAC\logs\hidra-AAAAMMDD.log` (guarda 7 dias; o token nunca vai para o log). Pasta ou
  arquivo do log que vira junction/symlink: não grava, e a poda pula o que for link.

## Como compilar

Precisa do .NET SDK 8.

```bash
dotnet build                                            # app + testes (manifesto pede administrador)
dotnet build src/HidraAC -p:HidraTestManifest=true      # app sem pedir administrador (para testar aqui)
```

O app normal pede administrador (UAC), porque Prefetch, BAM e o log Security só abrem assim.
Com `-p:HidraTestManifest=true` ele abre sem UAC e roda com verificação reduzida (`NOT_ADMIN`).

## Como testar

```bash
dotnet run --project tests/HidraAC.Tests                 # testes de lógica (sem rede)
dotnet run --project tests/HidraAC.Tests -- --ui-preview C:\temp\telas   # salva PNGs das telas
dotnet run --project tests/HidraAC.Tests -- --agent-smoke                  # liga o agente 12 s sem servidor
dotnet run --project tests/HidraAC.Tests -- --tray-smoke                   # janela escondida quando ja pareado
dotnet run --project tests/HidraAC.Tests -- --ban-smoke                    # trava de banimento (previa, fora da tela)
dotnet run --project tests/HidraAC.Tests -- --ui-stress                    # 200x abre/fecha/estados/escalas, zero excecao
dotnet run --project tests/HidraAC.Tests -- --cover-smoke [pasta]          # cobertura do teste de menu ~1 s no monitor principal (sem bloquear): foco, fora do print; [pasta] = previa PNG
dotnet run --project tests/HidraAC.Tests -- --net-usage-smoke             # Uso de dados de verdade: 10 maiores, apagados e o que seria acusado neste PC
dotnet run --project tests/HidraAC.Tests -- --make-icon src/HidraAC/Assets/hidra.ico   # regera o icone da logo
```

Autoteste no PC (sem rede, usa a política de exemplo embutida e imprime JSON):

```bash
dotnet build src/HidraAC -p:HidraTestManifest=true
src/HidraAC/bin/Debug/net8.0-windows/HidraAC.exe --selftest
```

O `--selftest` também tira um print de teste e grava em `%TEMP%\hidra-selftest-print.jpg` (só no PC, não envia).

## Como publicar (um único HidraAC.exe)

**Antes do publish, gere o lançador** (precisa do Visual Studio 2022 com "Desenvolvimento para desktop com C++"):

```powershell
powershell -ExecutionPolicy Bypass -File launcher\build-launcher.ps1
```

Sai `launcher/bin/HidraAC-Iniciar.exe`, que o publish embute dentro do `HidraAC.exe` (continua um arquivo só para
baixar; as partes e o índice não mudam). Sem esse passo o publish avisa ("pacote sai SEM o lançador") e o Hidra
funciona como antes, só que sem a proteção do profiler (ver "Ambiente do .NET limpo").

```bash
dotnet publish src/HidraAC/HidraAC.csproj -c Release -r win-x64 \
  -p:PublishSingleFile=true -p:SelfContained=true -p:PublishTrimmed=false -o dist
```

Sai `dist/HidraAC.exe` (~70 MB, não precisa instalar .NET). Ele pede administrador ao abrir.
Para um .exe de teste que não pede administrador, some `-p:HidraTestManifest=true` e use outra pasta em `-o`.

O `-p:PublishSingleFile=true` também liga a constante `HIDRA_SINGLE_FILE`: o app sabe que é o exe único pelo
build, não por arquivo ao lado dele (antes um `HidraAC.dll` qualquer em Downloads fazia o Hidra rodar dali e isentar
a pasta no `SELF_TAMPER`). Sem a constante o exe não se instala em Arquivos de Programas. As tarefas agendadas só
são criadas apontando para `%ProgramFiles%\HidraAC\HidraAC.exe` (fora do build de teste).

**Atualização automática: assinar o índice.** Depois de gerar as partes `HidraAC.exe.NNN` e o `HidraAC.json`, e
antes de subir o índice, assine no PC do dono (a chave privada nunca vai para o servidor nem para o GitHub):

```bash
node tools/assinar-atualizacao.js caminho/para/HidraAC.json            # usa a chave padrão em Backups
node tools/assinar-atualizacao.js caminho/para/HidraAC.json outra.pem  # ou outra chave
node tools/assinar-atualizacao.js --conferir-chave                     # só confere se a chave é a do app
```

Ele grava o campo `"sig"` no índice. O app recusa oferta sem assinatura válida antes de baixar. Detalhes em
`docs/PROTOCOLO.md`, v1.18 · "Assinatura da oferta".

## Como rodar contra um servidor local

```bash
dotnet build src/HidraAC -p:HidraTestManifest=true
src/HidraAC/bin/Debug/net8.0-windows/HidraAC.exe --server http://127.0.0.1:8911
```

Só no **build de teste** (`-p:HidraTestManifest=true`): HTTP é aceito para `127.0.0.1` e `localhost`;
qualquer outro endereço precisa ser `https://`. O build normal só aceita `https://blackholecup.com.br`
(ou `www.`). Sem `--server`, usa `https://blackholecup.com.br`. O token salvo vale só para o servidor em que foi
pareado.

