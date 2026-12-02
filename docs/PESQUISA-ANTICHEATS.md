# Pesquisa: anti-cheats, telagem e rastros forenses — insumos para o Hidra AC

Data da pesquisa: 1 Dez 2026. Escopo: lado **defensivo** apenas (o que observar, como interpretar,
onde dá falso positivo). Nada aqui ensina a construir ou esconder cheat.

**Como ler**
- Toda afirmação tem link da fonte. Quando a fonte é comunidade/blog ou a busca não confirmou,
  aparece **[NÃO VERIFICADO]** ou **[CONFIRMAR NA PRÁTICA]**.
- O Hidra é C#/.NET, modo usuário, sem driver, só observa. Os códigos de achado propostos seguem o
  padrão já usado em `src/HidraAC/Core/Finding.cs` (`SERVICE_STOPPED`, `PREFETCH_EMPTY`,
  `DEVICE_MATCH`, etc.).
- Licenças: projetos GPL/AGPL servem só como **ideia**. Nada de copiar código.

---

## 1. Repositórios abertos (anti-cheat e ferramentas forenses)

Linguagem, licença e estrelas vieram da API do GitHub em 1 Dez 2026.

| Projeto | Linguagem / licença | O que detecta | Ideia reaproveitável (conceito) |
|---|---|---|---|
| [AlSch092/UltimateAntiCheat](https://github.com/AlSch092/UltimateAntiCheat) | C++ / AGPL-3.0 | Anti-cheat **modo usuário** educativo: integridade de `.text`/`.rdata`, detecção de *manual mapping* (PE em heap), processos externos com handle aberto para o processo protegido, heartbeat cliente-servidor a cada 60 s ([README](https://github.com/AlSch092/UltimateAntiCheat)) | Heartbeat com servidor já existe no Hidra. A ideia útil é **"quem tem handle aberto para o jogo"** — mas isso exige enumerar handles do sistema; ver P3. Não copiar (AGPL). |
| [donnaskiez/ac](https://raw.githubusercontent.com/donnaskiez/ac/master/README.md) | C / AGPL-3.0 | Anti-cheat **kernel** de pesquisa: stackwalk NMI/APC/DPC, validação de dispatch de drivers, detecção de hypervisor, **varredura do espaço de configuração PCI para achar dispositivo malicioso**, extração de HWID | Referência de que DMA é detectado olhando dispositivos PCI. Em modo usuário o Hidra só vê o que o PnP/SetupAPI mostra (ver seção 5). |
| [GrimAnticheat/Grim](https://github.com/GrimAnticheat/Grim) | Java / GPL-3.0 | Anti-cheat **do lado do servidor** de Minecraft: simula 1:1 o movimento possível do jogador e marca o que foge disso (reach, timer, speed, knockback) | Princípio: **o servidor decide**. Para jogos de terceiros não temos o servidor do jogo, mas dá para fazer análise de estatística de partida (P3). |
| [violetweather/Certael](https://github.com/violetweather/Certael) | C# (Rust no núcleo) / licença não identificada pela API | Framework **server-authoritative** para Godot/Unity/Unreal; regra explícita: "evidência de integridade do cliente sozinha não justifica ban permanente" | Adotar a mesma regra de política: achado do cliente **nunca** vira ban automático — já é a regra de ouro do `PROTOCOLO.md`. |
| [magicsword-io/LOLDrivers](https://github.com/magicsword-io/LOLDrivers) | YARA / Apache-2.0 | Catálogo de **drivers vulneráveis e maliciosos** com hashes (MD5/SHA1/SHA256/Authentihash). O arquivo [drivers.json](https://www.loldrivers.io/api/drivers.json) tinha **713 entradas** (588 "vulnerable driver", 125 "malicious") e 819 nomes de arquivo distintos em 1 Dez 2026 | Fonte principal para `signatures.drivers`. Licença permissiva: dá para importar a lista no servidor. |
| [spokwn/BAM-parser](https://github.com/spokwn/BAM-parser) | C++ / sem licença declarada | Lê BAM e **confere assinatura digital** de cada executável ([guia RedLotus](https://itzicehere.gitbook.io/redlotusguide/screenshare-tools/spoks-tools/bam-parser)) | Ideia: no achado `BAM_MATCH`, anexar "assinado? por quem?" e "o arquivo ainda existe?". |
| [spokwn/prefetch-parser](https://github.com/spokwn/prefetch-parser) | C++ / sem licença | Prefetch + BAM + YARA + assinatura ([guia](https://itzicehere.gitbook.io/redlotusguide/screenshare-tools/spoks-tools/prefetch-parser)) | Cruzar Prefetch com BAM (um confirma o outro). |
| [spokwn/JournalTrace](https://github.com/spokwn/JournalTrace) | C# / GPL-3.0 | Lê o USN Journal (`$UsnJrnl:$J`) | Usar a API documentada do journal (P1, seção 8). Não copiar (GPL). |
| [spokwn/pcasvc-executed](https://github.com/spokwn/pcasvc-executed) | C / sem licença | Execuções registradas pelo PcaSvc, com checagem de assinatura e de "arquivo substituído" via USN ([guia](https://itzicehere.gitbook.io/redlotusguide/screenshare-tools/spoks-tools/pcasvc-executed)) | Ler os arquivos PCA do Windows 11 (P1). |
| [Jammy108/AstroSS](https://github.com/Jammy108/AstroSS) | Python / GPL-3.0 | Ferramenta de telagem de Minecraft | Só referência. |
| [EricZimmerman/PECmd](https://github.com/EricZimmerman/PECmd), [AmcacheParser](https://github.com/EricZimmerman/AmcacheParser) | C# / MIT | Parsers de Prefetch e Amcache.hve | Licença MIT: dá para estudar o formato com tranquilidade. |
| [Yamato-Security/hayabusa](https://github.com/Yamato-Security/hayabusa) | Rust / AGPL-3.0 | Linha do tempo de Event Logs com regras Sigma | Ideia: regras declarativas por Event ID no servidor (não no cliente). |
| [Velocidex/velociraptor](https://github.com/Velocidex/velociraptor) | Go | Coleta forense; tem artefato pronto para PCA do Windows 11 ([Windows.System.AppCompatPCA](https://docs.velociraptor.app/exchange/artifacts/pages/windows.system.appcompatpca)) e SRUM ([Windows.Forensics.SRUM](https://docs.velociraptor.app/artifact_references/pages/windows.forensics.srum/)) | Referência de quais arquivos ler. |
| [kacos2000/Win10](https://github.com/kacos2000/Win10/blob/master/Bam/readme.md) | PowerShell / MPL-2.0 | Pesquisa sobre BAM e outros artefatos | Referência de formato do BAM. |
| [TheoBong/Echo](https://www.github.com/TheoBong/Echo) | (repositório bloqueado na API) | Plugin do Echo (telagem comercial). O próprio README avisa que ferramentas de telagem **são invasivas à privacidade** (segundo [resumo da busca](https://www.github.com/TheoBong/Echo)) | Lição: transparência e minimização são obrigatórias (seção 7). |

Projetos de **ataque** citados só para saber o nome dos rastros (não usar código):
[TheCruZ/kdmapper](https://github.com/TheCruZ/kdmapper) (MIT; descrição oficial: explora o driver Intel `iqvw64e.sys` para mapear drivers não assinados),
[DarthTon/Xenos](https://github.com/DarthTon/Xenos) (injetor de DLL, MIT),
[ufrisk/pcileech-fpga](https://github.com/ufrisk/pcileech-fpga) (firmware de placas DMA).

---

## 2. Anti-cheats famosos — o que é público e o que serve para um app sem kernel

| Anti-cheat | O que a fonte pública diz | Serve para o Hidra? |
|---|---|---|
| **Riot Vanguard** (VALORANT) | Três partes: cliente (modo usuário, detecta durante a partida), driver (kernel, checa memória/estado do sistema e protege o cliente) e plataforma; o driver sobe no boot para impedir cheat carregado antes ([Riot, mensagem dos times de segurança e privacidade](https://www.riotgames.com/en/news/a-message-about-vanguard-from-our-security-privacy-teams)). Exige TPM 2.0 / Secure Boot em Windows 11 ([requisitos](https://support.riotgames.com/riot/performance/vanguard-security-requirements)); modo **On-Demand** só em PCs com Secure Boot, TPM, VBS, HVCI e IOMMU ligados ([Tom's Hardware](https://www.tomshardware.com/video-games/pc-gaming/riot-vanguard-adds-an-on-demand-mode-that-stops-anti-cheat-loading-at-boot-on-secured-windows-11-pcs)). Em 18 Dez 2025 a Riot publicou que algumas placas-mãe diziam ter *Pre-Boot DMA Protection* ativo sem o IOMMU estar inicializado, abrindo janela para cheat DMA; CVEs Asus CVE-2025-11901, Gigabyte CVE-2025-14302, MSI CVE-2025-14303, ASRock CVE-2025-14304; restrição `VAN:Restriction` por conta/HWID exige ligar recursos de segurança ou atualizar BIOS ([Riot](https://riotgames.com/en/news/vanguard-security-update-motherboard)); a Riot checa IOMMU no BIOS ([suporte: enabling IOMMU](https://support.riotgames.com/en-us/riot/support-tools/enabling-iommu)). | **Sim, a ideia de "postura de segurança"**: em modo usuário dá para *ler* se VBS/HVCI/DMA protection estão ativos (seção 8, P1) e exigir isso só nas fases finais. |
| **FACEIT AC** (CS2) | TPM 2.0 e Secure Boot obrigatórios para todos a partir de 25 Nov 2025; exigir TPM, Secure Boot e **IOMMU com VBS** é para bloquear drivers vulneráveis e dispositivos DMA; IOMMU aplicado em ondas; Windows 11 obrigatório em Out 2026 ([FAQ de requisitos](https://support.faceit.com/hc/en-us/articles/23117181142556), [TPM](https://support.faceit.com/hc/en-us/articles/4407006362002-Enabling-TPM-2-0)). As páginas da FACEIT devolveram 403 no fetch; dados vieram do resumo da busca **[CONFIRMAR NA PRÁTICA]**. "IOMMU+VBS desde Ago 2025 acima de 3000 Elo" vem só de guia de terceiros ([refrag.gg](https://refrag.gg/blog/cs2-secure-boot-tpm-guide)) **[NÃO VERIFICADO]**. | **Sim**: mesma ideia de exigir postura (P1 leitura, P2 exigência por campeonato). |
| **Easy Anti-Cheat** (Fortnite) | No Windows usa driver kernel + processo modo usuário ([Wikipedia](https://en.wikipedia.org/wiki/Easy_Anti-Cheat)); Epic diz que EAC precisa de acesso kernel ([Epic, erro 1275](https://www.epicgames.com/help/c-202300000001639/c-202300000001736/a202300000010435?lang=en-US)); no Linux/Proton roda só em espaço de usuário, com detecção mais limitada ([Wikipedia](https://en.wikipedia.org/wiki/Easy_Anti-Cheat)); o site cita heurísticas, análise de gameplay e denúncias ([easy.ac](https://easy.ac/)). Falso positivo conhecido: DLL da AMD `amdihk64.dll` rejeitada como "untrusted system file" ([Microsoft Q&A](https://learn.microsoft.com/en-us/answers/questions/5840101/easy-anti-cheat-untrusted-system-file-globalrootde)). | O Fortnite já roda EAC: o Hidra **não deve** mexer no processo do jogo (risco de o EAC acusar o Hidra). Manter só observação externa. |
| **BattlEye** | Varre o sistema "em modo usuário e kernel", com rotinas específicas e heurísticas; componente servidor controla o tempo de resposta do cliente e remove infratores; ban global ([battleye.com/about](https://www.battleye.com/about/)). A página não fala de screenshots nem HWID; não achei fonte oficial sobre screenshots do BattlEye **[NÃO VERIFICADO]**. | Ideia útil: **heartbeat com prazo** — cliente que para de responder vira alerta (Hidra já manda `sinal`). |
| **PunkBuster** (histórico) | Admin pede screenshot de um jogador ou o servidor tira aleatoriamente; limite de 3 prints por jogador a cada 10 min e intervalo mínimo de 30 s; prints chegam incompletos às vezes e cheats podem limpar o que aparece no print ([Wikipedia](https://en.wikipedia.org/wiki/PunkBuster), [PBBans](https://www.pbbans.com/info-center-pbssguide.html), [NFO](https://forums.nfoservers.com/viewtopic.php?p=33778)). | **Sim**: o Hidra já tem print periódico + `command:"print"`. Copiar a ideia de **limite de frequência** (privacidade e desempenho) e aceitar que print é prova fraca. |
| **ESEA** | Não achei documentação pública atual sobre o cliente (screenshots etc.) **[NÃO VERIFICADO]**. | — |
| **Valve VAC** | Desde 2002; ban permanente dado só pelo VAC ou funcionários; Valve não diz qual cheat detectou ([Wikipedia](https://en.wikipedia.org/wiki/Valve_Anti-Cheat), [Valve Developer](https://developer.valvesoftware.com/wiki/VAC)). VACnet (GDC 2018): aprendizado de máquina que manda casos ao Overwatch (revisão de replay por jogadores); caso enviado por humano dá condenação em 15–30%, enviado pelo VACnet em 80–95% ([PC Gamer](https://www.pcgamer.com/vacnet-csgo)). Falso positivo famoso: AMD Anti-Lag+ em 2023 gerou bans no CS2 por desviar funções de DLL ([Wikipedia](https://en.wikipedia.org/wiki/Valve_Anti-Cheat)). | **Sim**: fila de revisão priorizada (servidor ordena alertas por pontuação; staff decide) e **não revelar** qual assinatura pegou. |
| **Activision RICOCHET** (CoD) | Relatório MW III (Nov 2023): modelo de ML aponta comportamento suspeito em replays e prioriza para o time; "ML não dá ban" ([Call of Duty](https://www.callofduty.com/blog/2023/11/call-of-duty-ricochet-anti-cheat-modern-warfare-III-progress-report)). BO7 Season 02 (Fev 2026): detecções para **dispositivos de entrada não aprovados** que simulam mira/recuo perfeitos, analisando tempo, consistência e padrão de resposta da entrada; "não há uma assinatura única", então detectam classes de comportamento ([Call of Duty](https://www.callofduty.com/blog/2026/02/call-of-duty-black-ops-7-ricochet-anti-cheat-season-02) — a página não abriu no fetch; conteúdo vem do resumo da busca **[CONFIRMAR NA PRÁTICA]**). Nome "Cronus Zen e XIM" aparece só em matéria de terceiro ([Analytics Insight](https://www.analyticsinsight.net/gaming/7-warzone-anti-cheat-updates-ricochet-rolled-out-in-2026)) **[NÃO VERIFICADO]**. | **Sim**: para "cabo" o caminho sério é **análise de entrada/estatística**, não só VID/PID (seção 5). |
| **BlackBox** (ligas de Free Fire emulador) | Não oficial da Garena; usado em CS:GO, Valorant e Free Fire; prints da tela/jogo, scanner de processos, detecção de injeção, scanner de memória, ban por hardware; em 10 Nov 2020 passou a detectar alteração de registro ("regedit") ([Free Fire Mania](https://www.freefiremania.com.br/noticia/dacruz-e-acusado-de-trapaca-com-regedit-veja-como-funciona-o-blackbox.html)). A NFA baniu jogadores por "modificação de registros" detectada pelo BlackBox (2021) ([Free Fire Mania](https://www.freefiremania.com.br/noticia/blackn444-ghost-loud-jordan-e-gs-lista-de-banidos-por-regedit-no-blackbox.html)). | **Concorrente direto**. "Regedit" do Free Fire = alteração de registro que mexe na mira do emulador ([Free Fire Mania](https://www.freefiremania.com.br/noticia/regedit-free-fire-saiba-o-que-e-e-como-funciona-no-jogo.html)) → Hidra precisa vigiar **chaves do emulador** (P2). |

**Resumo do que cabe num app sem kernel:** (1) checar postura de segurança do Windows (VBS/HVCI,
blocklist de drivers, Secure Boot, DMA protection); (2) heartbeat com prazo; (3) prints com limite
de frequência; (4) servidor prioriza, humano decide; (5) estatística de entrada para "cabo";
(6) drivers vulneráveis por hash (LOLDrivers). Memória do jogo, stackwalk e varredura PCI de baixo
nível ficam fora (precisam de kernel ou violariam a regra de não tocar no jogo).

---

## 3. Telagem (screenshare) — prática, ferramentas e artefatos

### 3.1 Como as ligas fazem

- Procedimento típico (PikaNetwork, Minecraft): congela o jogador, ~5 min para instalar AnyDesk/
  TeamViewer, scan automático com **Echo ou Ocean** + inspeção manual, sessão inteira gravada; ban
  só com prova que bata com a regra; dúvida decide a favor do jogador
  ([PikaNetwork](https://support.pika-network.net/articles/screenshare-info)).
- A mesma página lista o que **precisa estar funcionando**, senão é punido como tentativa de burlar a
  telagem: Background Activity Moderator (BAM), PcaSvc, SysMain, DPS, CDPUserSvc_(números),
  EventLog, DcomLaunch, Activities Cache, Data Usage/DusmSvc, Agendador de Tarefas, Arquivos
  recentes/Jump Lists. E avisa que esses serviços podem ser desligados **de propósito ou por
  programas de desempenho** ([PikaNetwork](https://support.pika-network.net/articles/screenshare-info)).
- Echo: comercial, exige chave de API; suporta Rust, Minecraft, DayZ, Roblox, CS2 segundo avaliações
  ([Trustpilot](https://ca.trustpilot.com/review/echo.ac)); ferramentas do Echo: visualizador de BAM,
  parser do USN Journal, visualizador de UserAssist, busca de strings em memória de processo e
  histórico de USB ([guia RedLotus](https://itzicehere.gitbook.io/redlotusguide/screenshare-tools/echos-tools/tools-mentioned)).
- Ocean: anuncia scan em ~60 s, FiveM, Minecraft e +10 jogos, plano grátis
  ([Product Hunt](https://www.producthunt.com/posts/1079098)) — só material de marketing
  **[NÃO VERIFICADO]**. Paladin, Avenge e "Detect": não achei fonte confiável **[NÃO VERIFICADO]**.
- Brasil / Free Fire: na final presencial da Liga LBR (Abr 2022) fiscais varreram as máquinas antes
  das partidas e acharam programas "não recomendados" em 4 PCs da própria organização; a liga só
  anunciaria o campeão após análise dos registros das máquinas
  ([Free Fire Mania](https://www.freefiremania.com.br/noticia/liga-lbr-se-pronunciar-apos-4-pcs-do-campeonato-serem-pegos-com-artificios-ilegais.html)).
  Na EstrelaBet Super Liga a equipe Golpistas teria sido desclassificada após anticheat achar
  programa irregular — veio só do resumo da busca e o link exato não foi aberto
  ([Free Fire Mania, provável matéria](https://www.freefiremania.com.br/noticia/free-fire-famosa-organizacao-emulador-e-pega-usando-hack-em-campeonato.html))
  **[NÃO VERIFICADO]**.
  Não achei regulamento oficial que torne um anti-cheat específico obrigatório **[NÃO VERIFICADO]**.
- Guia comunitário mais completo sobre telagem: **RedLotus SS Guide**
  ([índice](https://itzicehere.gitbook.io/redlotusguide/llms.txt)). É material de comunidade,
  mas cita os artefatos com precisão e bate com fontes de DFIR.

### 3.2 Por que as ligas exigem esses 8 serviços (o ponto mais importante)

Cada serviço **alimenta um rastro** que a telagem usa. Serviço parado = rastro some = a liga não
consegue provar nada. Por isso "serviço parado" é tratado como tentativa de burla.

| Serviço | Rastro que ele produz | Onde fica | Fonte | Risco de falso positivo |
|---|---|---|---|---|
| **SysMain** (antigo Superfetch) | **Prefetch** (`.pf` com nome do exe, horários e contagem de execuções). Se SysMain não está RUNNING, o Prefetch para | `C:\Windows\Prefetch`; liga/desliga em `HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\Memory Management\PrefetchParameters` valor `EnablePrefetcher` (0 = desligado, 3 = padrão) | [RedLotus: Prefetch evasion](https://itzicehere.gitbook.io/redlotusguide/screensharing-general-knowledge/seventh-section-manual-ss-techniques/windows-prefetch-analysis/troubleshooting-and-evasion-detection) | **Alto**: "otimizadores" e guias de SSD desligam SysMain. Atenção: o próprio otimizador BLACK HOLE não pode desligar SysMain. |
| **PcaSvc** (Program Compatibility Assistant) | No Windows 11 22H2+: `PcaAppLaunchDic.txt` (caminho do exe + última execução, UTC, só lançamentos pela interface gráfica) e `PcaGeneralDb0/1.txt` (falhas de instalador, **driver bloqueado**, saída anormal). Também alimenta `AppCompatFlags`. A memória do serviço guarda strings de execução | `C:\Windows\appcompat\pca\`; registro `HKCU\Software\Microsoft\Windows NT\CurrentVersion\AppCompatFlags\Compatibility Assistant\Store` | [Sygnia](https://www.sygnia.co/blog/new-windows-11-pca-artifact/), [RedLotus: PcaSvc](https://itzicehere.gitbook.io/redlotusguide/screensharing-general-knowledge/seventh-section-manual-ss-techniques/specific-processes-to-analyze-and-search-patterns/5-pcasvc), [RedLotus: chaves](https://itzicehere.gitbook.io/redlotusguide/screensharing-general-knowledge/seventh-section-manual-ss-techniques/regedit-registry-explorer/forensically-relevant-registry-keyslocations) | Médio. Pode ser desligado por política `DisablePCA` em `HKLM\SOFTWARE\Policies\Microsoft\Windows\AppCompat` ou `HKCU\...` ([RedLotus](https://itzicehere.gitbook.io/redlotusguide/screensharing-general-knowledge/eighth-section-common-bypass-techniques-in-screensharing/artifact-and-system-manipulation/disabling-system-features-via-registrygroup-policy)). |
| **DPS** (Diagnostic Policy Service) | Hospeda o **SRUM** (banco `SRUDB.dat`: execução de processos, bytes de rede por app, 30–60 dias). A memória do svchost do DPS guarda caminhos de executáveis rodados | `C:\Windows\System32\sru\SRUDB.dat` | [SRUM é parte do DPS (gHacks)](https://www.ghacks.net/2017/06/28/networkusageview-lists-windows-network-usage-data), [RedLotus: SRUM](https://itzicehere.gitbook.io/redlotusguide/screensharing-general-knowledge/ninth-section-more-artifact-analysis-for-screensharing/srum-analysis), [RedLotus: DPS](https://itzicehere.gitbook.io/redlotusguide/screensharing-general-knowledge/seventh-section-manual-ss-techniques/specific-processes-to-analyze-and-search-patterns/4-svchostexe), [Magnet](https://www.magnetforensics.com/blog/srum-forensic-analysis-of-windows-system-resource-utilization-monitor/) | Médio: gente desliga DPS por CPU/disco alto ([Microsoft Q&A](https://learn.microsoft.com/en-us/archive/msdn-technet-forums/cf6ceadd-4bb4-4668-b8fb-8ccf7d067e31)). |
| **DusmSvc** (Data Usage) | Uso de dados por aplicativo (a tela "Uso de dados" do Windows). Ligação exata com as tabelas de rede do SRUM **[NÃO VERIFICADO]** — a lista da PikaNetwork inclui "Data Usage/DusmSvc" | — | [PikaNetwork](https://support.pika-network.net/articles/screenshare-info) | Médio (debloaters). |
| **EventLog** | Todos os `.evtx`. Sem ele não há 1102/104 (log limpo), 7036 (serviço parou), 4616 (hora alterada), 3079 (USN apagado), 7045 (serviço/driver instalado) | `C:\Windows\System32\winevt\Logs` | [RedLotus: eventos-chave](https://itzicehere.gitbook.io/redlotusguide/screensharing-general-knowledge/seventh-section-manual-ss-techniques/event-viewer/key-event-logs-and-ids-for-screensharing), [RedLotus: limpeza de log](https://itzicehere.gitbook.io/redlotusguide/screensharing-general-knowledge/eighth-section-common-bypass-techniques-in-screensharing/artifact-clearing-techniques/event-log-clearingmanipulation) | **Baixo**: quase ninguém para o EventLog sem querer. Parado = severidade alta. |
| **CDPSvc** (Connected Devices Platform; e o par por usuário **CDPUserSvc_xxxxx**) | **Activities Cache / Linha do Tempo**: apps abertos, arquivos, início/fim, ~30 dias | `C:\Users\<user>\AppData\Local\ConnectedDevicesPlatform\<id>\ActivitiesCache.db` (+ `-wal`/`-shm`) | [RedLotus: Activities Cache](https://itzicehere.gitbook.io/redlotusguide/screensharing-general-knowledge/ninth-section-more-artifact-analysis-for-screensharing/activities-cache-analysis), [Group-IB](https://www.group-ib.com/blog/windows10-timeline-for-forensics/), [Artifacts KB](https://artifacts-kb.readthedocs.io/en/latest/_sources/sources/windows/ActivitiesCacheDatabase.md.txt) | Médio. **Observação:** o Hidra hoje vigia `CDPSvc`; a PikaNetwork fala em `CDPUserSvc_*`. Vale vigiar os dois. |
| **DiagTrack** (Connected User Experiences and Telemetry) | `EventTranscript.db` (SQLite com evidência de execução que **não some quando os Event Logs são limpos**); `AutoLogger-Diagtrack-Listener.etl` pode ter criação de processo com caminho e linha de comando; o Activities Cache geralmente depende do DiagTrack rodando | `C:\ProgramData\Microsoft\Diagnosis\...` (caminho exato **[CONFIRMAR NA PRÁTICA]**) | [Kroll: EventTranscript](https://www.kroll.com/en/insights/publications/cyber/forensically-unpacking-eventtranscript/eventtranscript-files-and-their-relation-diagtrack), [InfoGuard](https://labs.infoguard.ch/velociraptor/autologgerdiagtracklistener/), [RedLotus](https://itzicehere.gitbook.io/redlotusguide/screensharing-general-knowledge/ninth-section-more-artifact-analysis-for-screensharing/activities-cache-analysis) | **Alto**: muita gente desliga telemetria por privacidade (O&O ShutUp, debloat). Tratar como aviso, não como prova. |
| **SSDPSRV** (SSDP Discovery) | Descoberta UPnP na rede local (porta UDP 1900) ([Microsoft](https://learn.microsoft.com/en-us/previous-versions/windows/desktop/ics/ssdp-upnp-dependency)). **Não achei nenhuma fonte ligando SSDPSRV a rastro forense ou a telagem** **[NÃO VERIFICADO]** | — | — | **Alto**: o benchmark CIS (nível 1) **recomenda desligar** SSDPSRV ([Tenable/CIS Win11](https://www.tenable.com/audits/items/CIS_Microsoft_Windows_11_Stand-alone_v4.0.0_L1.audit:9bc6e6a1089372cba3108ddf7cfb05d9)). Sugestão: rebaixar para severidade `low` ou tirar da lista obrigatória. |

Outros serviços que a telagem exige e o Hidra ainda **não** vigia: **bam** (o próprio driver/serviço
do BAM), **DcomLaunch/PlugPlay** (memória com caminhos de `.jar` executados), **Schedule**
(Agendador de Tarefas) ([PikaNetwork](https://support.pika-network.net/articles/screenshare-info),
[RedLotus: PlugPlay](https://itzicehere.gitbook.io/redlotusguide/screensharing-general-knowledge/seventh-section-manual-ss-techniques/specific-processes-to-analyze-and-search-patterns/3-plugplay-service)).

**Serviço "rodando" mas sem funcionar:** a técnica descrita como mais furtiva é **suspender threads**
dentro do svchost do serviço (SysMain, PcaSvc, EventLog, DPS): o serviço continua "Running" no
`sc query`, mas não grava nada. A detecção é olhar as threads desse processo e achar estado
"Suspended" ([RedLotus: Service Thread Suspension](https://itzicehere.gitbook.io/redlotusguide/screensharing-general-knowledge/eighth-section-common-bypass-techniques-in-screensharing/artifact-and-system-manipulation/service-thread-suspension)).
Em .NET isso é observável sem tocar no jogo: `Process.GetProcessById(pid).Threads` →
`ThreadState == Wait` e `WaitReason == Suspended` (P1).

### 3.3 Artefatos que a telagem lê (mapa para o Hidra)

| Artefato | Onde | O que prova | Observações / fonte |
|---|---|---|---|
| Prefetch | `C:\Windows\Prefetch\*.pf` | Execução, horários, contagem | Apagar pasta, atributo oculto, ACL alterada, `EnablePrefetcher=0` são sinais de burla ([RedLotus](https://itzicehere.gitbook.io/redlotusguide/screensharing-general-knowledge/seventh-section-manual-ss-techniques/windows-prefetch-analysis/troubleshooting-and-evasion-detection)). Pasta vazia **com SysMain rodando** = forte indício de limpeza ([RedLotus](https://itzicehere.gitbook.io/redlotusguide/screensharing-general-knowledge/eighth-section-common-bypass-techniques-in-screensharing/artifact-clearing-techniques/prefetch-clearing)). |
| BAM | `HKLM\SYSTEM\CurrentControlSet\Services\bam\State\UserSettings\{SID}` | Caminho + última execução | Alvo comum de limpeza; *Last Write Time* recente da chave pode indicar mexida ([RedLotus](https://itzicehere.gitbook.io/redlotusguide/screensharing-general-knowledge/eighth-section-common-bypass-techniques-in-screensharing/artifact-clearing-techniques/registry-clearing)). |
| UserAssist | `HKCU\Software\Microsoft\Windows\CurrentVersion\Explorer\UserAssist\{GUID}\Count` | Programas abertos pela interface, contagem, última vez; nomes em **ROT-13**; guarda o nome **no momento da execução** (renomear depois não apaga) | [RedLotus: UserAssist](https://itzicehere.gitbook.io/redlotusguide/advanced-explanation-of-artifacts/program-execution/userassist) |
| PCA (Win 11) | `C:\Windows\appcompat\pca\PcaAppLaunchDic.txt` (ANSI/CP-1252, `caminho|data`), `PcaGeneralDb0/1.txt` (UTF-16LE, 8 campos) | Execução por GUI; tipo de registro 1 = **driver bloqueado** | Caminhos ficam minúsculos, sem letra de drive e com `%USERNAME%`; linha corta no 1º caractere não-ANSI ([Sygnia](https://www.sygnia.co/blog/new-windows-11-pca-artifact/)). Fontes divergem na codificação ([Andrea Fortuna](https://andreafortuna.org/2026/03/19/windows11-pca-artifact/)) — testar em máquina real. |
| ShimCache / AppCompatCache | `HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\AppCompatCache` | Windows "viu" o arquivo; **no Win10/11 não prova execução** e só é gravado no desligamento | [Cyber Triage](https://www.cybertriage.com/blog/shimcache-and-amcache-forensic-analysis-2026/), [Magnet](https://www.magnetforensics.com/blog/shimcache-vs-amcache-key-windows-forensic-artifacts/) — baixo valor para partida em andamento. |
| Amcache.hve | `C:\Windows\AppCompat\Programs\Amcache.hve` | Caminho + **SHA1** do executável; persiste após desinstalar | [RedLotus](https://itzicehere.gitbook.io/redlotusguide/screensharing-general-knowledge/ninth-section-more-artifact-analysis-for-screensharing/amcachesyscacherecentfilecache-analysis), [ANSSI](https://cyber.gouv.fr/sites/default/files/2019/01/anssi-coriin_2019-analysis_amcache.pdf). Arquivo travado pelo sistema: leitura em modo usuário é trabalhosa (P3). |
| USN Journal | `$Extend\$UsnJrnl:$J` em cada volume NTFS | Criação/exclusão/renomeio de arquivos; prova limpeza de Prefetch (`FILE_DELETE` em `.pf`) | Apagar o journal gera **Event 3079** (Application) e o journal novo fica pequeno e com entrada mais antiga recente ([RedLotus](https://itzicehere.gitbook.io/redlotusguide/screensharing-general-knowledge/eighth-section-common-bypass-techniques-in-screensharing/artifact-clearing-techniques/usn-journal-clearing)). API: `FSCTL_QUERY_USN_JOURNAL` → `UsnJournalID` muda quando o journal é recriado ([Microsoft](https://learn.microsoft.com/en-us/windows/win32/api/winioctl/ns-winioctl-usn_journal_data_v0)). FAT32/exFAT (pendrive) **não tem journal** ([RedLotus](https://itzicehere.gitbook.io/redlotusguide/screensharing-general-knowledge/eighth-section-common-bypass-techniques-in-screensharing/environment-and-hardware-bypasses/external-usb-drives)). |
| Event Logs | `winevt\Logs` | Security **1102** (log de segurança limpo), System **104** (outro log limpo), System **7036** (serviço parou/iniciou), Security **4616** (hora alterada; suspeito se feito por `cmd`/`powershell`), Application **3079** (USN apagado) | [RedLotus](https://itzicehere.gitbook.io/redlotusguide/screensharing-general-knowledge/seventh-section-manual-ss-techniques/event-viewer/key-event-logs-and-ids-for-screensharing). System **7045** = serviço instalado, inclui driver kernel ([Splunk](https://research.splunk.com/endpoint/9216ef3d-066a-4958-8f27-c84589465e62), [Microsoft Tech Community](https://techcommunity.microsoft.com/blog/microsoftsecurityexperts/strategies-to-monitor-and-prevent-vulnerable-driver-attacks/4103985)). |
| Defender | Log `Microsoft-Windows-Windows Defender/Operational` | **1116** ameaça detectada, **1117** ação tomada, **5001** proteção em tempo real desligada, **5007** configuração alterada, **5013** alteração bloqueada pelo Tamper Protection | [Microsoft](https://learn.microsoft.com/en-us/defender-endpoint/troubleshoot-microsoft-defender-antivirus). Defender costuma classificar cheats como `HackTool:`/`VulnerableDriver:` — o nome da ameaça vira assinatura. |
| Agendador de Tarefas | `C:\Windows\System32\Tasks`, `HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Schedule\TaskCache`; log TaskScheduler/Operational 106 (criada), 141 (apagada), 200/201 (execução) | Persistência / execução escondida | [RedLotus](https://itzicehere.gitbook.io/redlotusguide/screensharing-general-knowledge/eighth-section-common-bypass-techniques-in-screensharing/task-scheduler-bypass-techniques/detection) |
| Recentes / Jump Lists / OpenSave MRU / RecentDocs | `shell:recent`, `HKCU\...\Explorer\RecentDocs`, `HKCU\...\Explorer\ComDlg32\OpenSavePidlMRU` | Arquivos abertos (configs, DLLs) | [RedLotus: chaves](https://itzicehere.gitbook.io/redlotusguide/screensharing-general-knowledge/seventh-section-manual-ss-techniques/regedit-registry-explorer/forensically-relevant-registry-keyslocations). **Alto custo de privacidade** (nomes de documentos pessoais). |
| USB / dispositivos | `HKLM\SYSTEM\CurrentControlSet\Enum\USBSTOR`; histórico tipo USBDeview | Pendrive/aparelho ligado antes da partida | [RedLotus](https://itzicehere.gitbook.io/redlotusguide/screensharing-general-knowledge/eighth-section-common-bypass-techniques-in-screensharing/environment-and-hardware-bypasses/external-usb-drives). Eventos Kernel-PnP 400/410 **[NÃO VERIFICADO]**. |
| Políticas que travam a telagem | `HKCU\Software\Policies\Microsoft\Windows\System\DisableCMD`, `HKCU\...\Policies\Explorer` (`NoRun`, `NoDrives`), `HKLM\SOFTWARE\Microsoft\Command Processor\Autorun` | Obstrução da verificação | [RedLotus: políticas](https://itzicehere.gitbook.io/redlotusguide/screensharing-general-knowledge/eighth-section-common-bypass-techniques-in-screensharing/artifact-and-system-manipulation/disabling-system-features-via-registrygroup-policy), [RedLotus: chaves](https://itzicehere.gitbook.io/redlotusguide/screensharing-general-knowledge/seventh-section-manual-ss-techniques/regedit-registry-explorer/forensically-relevant-registry-keyslocations) |
| Macros de mouse (software) | Configs das marcas: Logitech G HUB `%localappdata%\LGHUB\settings.db`, Razer `C:\ProgramData\Razer\Synapse3\`, Bloody7 `...\Bloody7\Data\Mouse\English\ScriptsMacros\GunLib\`, Corsair `%appdata%\Corsair\CUE`, etc. | Macro de clique/recuo; **data de modificação recente** é o sinal | [RedLotus: macros por software](https://itzicehere.gitbook.io/redlotusguide/screensharing-minecraft-knowledge/sixth-section-mouse-macro-and-input-analysis-in-screensharing/2-macro-analysis/detecting-software-based-macros). Macro **na memória do mouse** não deixa arquivo: só teste de botões ([RedLotus](https://itzicehere.gitbook.io/redlotusguide/screensharing-minecraft-knowledge/sixth-section-mouse-macro-and-input-analysis-in-screensharing/2-macro-analysis/detecting-on-board-macros)). |

---

## 4. Assinaturas para a política do servidor

Formato atual (`Policy.cs`): `{"match":"...","label":"...","severity":"low|medium|high"}` em
`signatures.processes|windows|drivers|modules|devices`.

### 4.1 Drivers (`signatures.drivers`) — fonte: LOLDrivers

Contagem de amostras conferida no `drivers.json` em 1 Dez 2026. "Uso legítimo" vem das fontes
citadas; onde não há fonte, está marcado.

| match | Por que importa | Uso legítimo comum (falso positivo) | Severidade sugerida |
|---|---|---|---|
| `dbk64` / `dbk32` | Driver do Cheat Engine; `dbk64.sys` está no LOLDrivers (2 amostras) e é citado como detectado por anti-cheats ([Scrut1ny/Windows-Spoofer](https://github.com/Scrut1ny/Windows-Spoofer)) | Quase nenhum num PC de campeonato | **high** |
| `iqvw64e` | Driver Intel explorado pelo kdmapper ([kdmapper](https://github.com/TheCruZ/kdmapper)); no LOLDrivers; bloqueado pela blocklist da Microsoft em sistemas atualizados ([DeepWiki](https://deepwiki.com/TheCruZ/kdmapper)) | Ferramenta de diagnóstico de rede Intel (rara) | **high** |
| `capcom` | No LOLDrivers (7 amostras) | Driver antigo de jogo da Capcom **[NÃO VERIFICADO]** | high |
| `gdrv` | No LOLDrivers (13) | Utilitários Gigabyte **[CONFIRMAR NA PRÁTICA]** | medium |
| `rtcore64` / `rtcore32` | CVE-2019-16098: leitura/escrita arbitrária de memória ([NVD](https://nvd.nist.gov/vuln/detail/CVE-2019-16098)); usado por ransomware BlackByte ([Sophos](https://www.sophos.com/en-us/blog/blackbyte-ransomware-returns)); 76 amostras no LOLDrivers | **MSI Afterburner** (muito comum em gamer) | **low** se Afterburner instalado; medium sem |
| `winring0` / `winring0x64` | CVE-2020-14979; Defender detecta como `VulnerableDriver:WinNT/Winring0` desde ~Mar 2025 ([Microsoft](https://support.microsoft.com/en-us/windows/security/threat-malware-protection/microsoft-defender-antivirus-alert-vulnerabledriver-winnt-winring0), [Neowin](https://www.neowin.net/news/windows-1110-is-flagging-winring0-on-your-pc-monitoring-fan-control-apps-heres-why/)) | Fan Control, OpenRGB, LibreHardwareMonitor, Razer Synapse, SteelSeries Engine ([Neowin](https://www.neowin.net/news/windows-1110-is-flagging-winring0-on-your-pc-monitoring-fan-control-apps-heres-why/)) | **low** |
| `kprocesshacker` | No LOLDrivers (2) | Process Hacker / System Informer ([MIT, GitHub](https://github.com/winsiderss/systeminformer)) — ferramenta de admin legítima, mas também usada para matar/suspender processos | medium |
| `procexp152` / `procexp` | No LOLDrivers (31) | **Process Explorer** (Sysinternals) | low |
| `mhyprot2` / `mhyprot` | No LOLDrivers (10) | Anti-cheat do Genshin Impact **[CONFIRMAR NA PRÁTICA]** | low |
| `asio` / `asio64` / `asupio64` | No LOLDrivers (37 / 4) | Utilitários ASUS **[CONFIRMAR NA PRÁTICA]** | low |
| `aswarpot` | No LOLDrivers (42) | Avast anti-rootkit **[CONFIRMAR NA PRÁTICA]** | low |
| `nvoclock`, `amdryzenmasterdriver` | No LOLDrivers (26 / 11) | Overclock NVIDIA / AMD Ryzen Master | low |
| `elbycdio` | No LOLDrivers (42) | Virtual CloneDrive / Elaborate Bytes **[CONFIRMAR NA PRÁTICA]** | low |
| `atillk64`, `amifldrv64`, `ntiolib`, `ntiolib_x64`, `msio64`, `glckio2`, `rwdrv`, `physmem`, `phymemx64`, `inpoutx64`, `winio64`, `winio32`, `directio64`, `rtkio64`, `eneio64`, `ene`, `echo_driver`, `zamguard64`, `truesight`, `iobitunlocker`, `rzpnk`, `nicm`, `nscm`, `kevp64`, `pdfwkrnl`, `wnbios`, `atszio64`, `bs_def64`, `viragt64`, `segwindrvx64`, `lgdcatcher`, `hwrwdrv`, `gpcidrv64`, `piddrv64`, `fiddrv64`, `msrhook`, `speedfan`, `asrdrv101`, `dbutil_2_3` | Todos presentes no LOLDrivers como "vulnerable driver" (conferido) | Variado (RGB, BIOS flash, monitoramento) | low por padrão; **subir para high** se o driver foi instalado/carregado nas últimas 24 h (Event 7045) e não há programa do fabricante instalado |
| `gmer64` | No LOLDrivers como **malicious** (2) | Anti-rootkit GMER | medium |

**Melhor que nome: hash.** Nome de driver é trivial de trocar. O LOLDrivers traz SHA256 e
Authentihash por amostra; o servidor pode mandar a lista de hashes e o Hidra comparar o hash do
arquivo de cada driver carregado (P2). Lembrar: o kdmapper carrega o driver vulnerável, usa e
descarrega — então o driver pode **não estar** na lista de carregados na hora do scan; o rastro que
sobra é Event 7045, Prefetch/BAM do executável e o PCA ([kdmapper](https://github.com/TheCruZ/kdmapper),
[Splunk](https://research.splunk.com/endpoint/9216ef3d-066a-4958-8f27-c84589465e62)).

### 4.2 Processos e janelas (`signatures.processes` / `signatures.windows`)

| match | O que é | Severidade | Falso positivo |
|---|---|---|---|
| `cheatengine` / janela `cheat engine` | Cheat Engine ([GitHub oficial](https://github.com/cheat-engine/cheat-engine)) | high | Baixo em PC de campeonato |
| `x64dbg`, `x32dbg` | Debugger ([GitHub](https://github.com/x64dbg/x64dbg)) | medium (high se o jogo estiver aberto) | Desenvolvedores / estudantes |
| `reclass` | ReClass.NET, editor de estruturas de memória ([GitHub](https://github.com/ReClassNET/ReClass.NET)) | high | Raro |
| `xenos`, `extreme injector`, `injector` | Injetores de DLL ([Xenos](https://github.com/DarthTon/Xenos)); "Extreme Injector" sem fonte primária **[NÃO VERIFICADO]** | high | `injector` sozinho é genérico demais: usar só em título de janela |
| `kdmapper` | Mapeador de driver ([GitHub](https://github.com/TheCruZ/kdmapper)) | high | Nenhum legítimo |
| `systeminformer`, `processhacker` | System Informer / Process Hacker ([GitHub](https://github.com/winsiderss/systeminformer)) | low (informativo) | Usuários avançados; também é a ferramenta usada para suspender threads de serviço ([RedLotus](https://itzicehere.gitbook.io/redlotusguide/screensharing-general-knowledge/eighth-section-common-bypass-techniques-in-screensharing/artifact-and-system-manipulation/service-thread-suspension)) |
| `autohotkey` | Macros por script ([autohotkey.com](https://www.autohotkey.com/)); nome exato do executável (v1/v2, 32/64) **[CONFIRMAR NA PRÁTICA]** | medium durante partida | Muito usado para atalhos comuns |
| `fsutil` / `wevtutil` executados (via Prefetch/BAM, não processo vivo) | Ferramentas usadas para apagar USN e logs ([RedLotus](https://itzicehere.gitbook.io/redlotusguide/screensharing-general-knowledge/eighth-section-common-bypass-techniques-in-screensharing/artifact-clearing-techniques/usn-journal-clearing)) | medium; high se casar com 3079/1102/104 | Admins de sistema |
| `ccleaner`, `bleachbit` (execução recente) | Limpam Prefetch/MRU ([RedLotus](https://itzicehere.gitbook.io/redlotusguide/screensharing-general-knowledge/eighth-section-common-bypass-techniques-in-screensharing/artifact-clearing-techniques/prefetch-clearing)) | low | Uso comum de manutenção |

Nomes de cheats comerciais mudam toda semana e são vendidos com nome aleatório; não encontrei lista
pública confiável e não vou inventar uma. Recomendação: a staff alimenta a lista no servidor a
partir dos próprios casos (o Hidra já recebe a política por `GET /api/ac/politica`).

### 4.3 Módulos dentro do jogo (`signatures.modules`)

Módulos **legítimos** que aparecem dentro do processo do jogo e **não** devem gerar alerta (lista de
permissão):

| Módulo | De quem | Fonte |
|---|---|---|
| `gameoverlayrenderer64.dll` | Overlay da Steam | Conferido em `C:\Program Files (x86)\Steam\` nesta máquina |
| `DiscordHook64.dll` | Overlay do Discord | Conferido em `%LOCALAPPDATA%\Discord\app-*\modules\discord_hook-1\` nesta máquina |
| `graphics-hook64.dll` | Captura de jogo do OBS (injeta o hook no jogo) | [guia awesome-game-security](https://tessl.io/registry/skills/github/gmh5225/awesome-game-security/anti-cheat-systems) — banir isso gera falso positivo em streamers |
| `RTSSHooks64.dll` | RivaTuner (contador de FPS do Afterburner) | **[CONFIRMAR NA PRÁTICA]** |
| `amdihk64.dll`, DLLs da NVIDIA | Drivers de vídeo | [Microsoft Q&A](https://learn.microsoft.com/en-us/answers/questions/5840101/easy-anti-cheat-untrusted-system-file-globalrootde) |

O achado `MODULE_SUSPICIOUS_DIR` (DLL fora de Windows/Program Files) já existe; os overlays acima
moram em pastas de usuário (Discord em `%LOCALAPPDATA%`) — precisam estar na lista de permissão.

---

## 5. Cheats de hardware (o "cabo")

### 5.1 O que cada aparelho é e como aparece para o Windows

| Aparelho | O que faz | Como aparece num PC (o que modo usuário vê) | Fonte |
|---|---|---|---|
| **Placa DMA (FPGA PCIe)** — Squirrel, Screamer, LeetDMA etc. | Lê a memória do PC **sem passar pela CPU nem pelo Windows**; normalmente um **segundo PC** processa e desenha | Um dispositivo PCI. O firmware público de referência (pcileech-fpga) aparece por padrão como **"Xilinx Ethernet Adapter", Device ID 0x0666** (`PCI\VEN_10EE&DEV_0666`), e o README ensina a trocar o ID ([pcileech-fpga NeTV2](https://github.com/ufrisk/pcileech-fpga/blob/master/NeTV2), [issue com lspci](https://github.com/ufrisk/pcileech-fpga/issues/41)). Firmwares pagos imitam placas reais (rede/som/NVMe) **[NÃO VERIFICADO — prática relatada, sem fonte primária]** | [Riot](https://riotgames.com/en/news/vanguard-security-update-motherboard), [pci.ids: 10EE = Xilinx](https://pci-ids.ucw.cz/v2.2/pci.ids) |
| **KMBox / KMBox Net** | Caixa que fica entre o mouse e o PC e recebe comandos de movimento de outro PC ou da rede | Aparece como mouse HID (às vezes clonando o VID/PID do mouse real) e, conforme o modelo, um conversor serial. Chip WCH CH340/CH9350 (`VID_1A86`) **[NÃO VERIFICADO]** | `1A86` = QinHeng/WCH em [usb.ids](http://www.linux-usb.org/usb.ids) |
| **Cronus Zen / CronusMax** (Collective Minds) | Adaptador de controle com scripts (anti-recuo, rapid fire); feito para console, também liga em PC | ID USB oficial **não encontrado**. `VID_2508` aparece num Titan One que era "CronusMax rebatizado" segundo fórum do GIMX ([GIMX](https://gimx.fr/forum/viewtopic.php?p=6301)) **[NÃO VERIFICADO para o Zen]**. Modelos 2020 micro-USB e 2023 USB-C ([Speednation](https://speednation.co.nz/products/collective-minds-cronus-zen)) | — |
| **Titan Two / Titan One** (ConsoleTuner) | Igual ao Cronus | Ficha técnica do Titan Two: **`2508:0032`**, bootloader **`2508:8032`** ([ficha, PDF](https://m.media-amazon.com/images/I/91A8FN3IOeS.pdf)) | — |
| **Strike Pack** (Collective Minds) | Acoplado ao controle de console (mods) | Sem ID público encontrado **[NÃO VERIFICADO]**; uso em PC é raro | — |
| **XIM Apex / Matrix** | Converte mouse+teclado em "controle" com ajuste de mira | Sem ID público encontrado **[NÃO VERIFICADO]** | — |
| **Arduino Leonardo/Micro** (ATmega32U4) | Placa que se apresenta como **mouse/teclado de verdade** (HID); usado em "color bot" (um programa olha a tela e manda a placa mover o mouse) | `VID_2341` (Arduino SA), ex.: Leonardo `8036`, Micro `8037`, bootloaders `0036`/`0037`; também `VID_2A03` (Arduino.org) ([usb.ids](http://www.linux-usb.org/usb.ids)). Clones baratos usam CH340 (`VID_1A86`) | usb.ids |
| **Teensy** (PJRC) | Mesma ideia (HID programável) | `VID_16C0` (Van Ooijen, compartilhado) com PIDs Teensy: `047E` Mouse, `0482` Keyboard+Mouse+Joystick, `0487` Serial+Keyboard+Mouse+Joystick, `0478` bootloader ([usb.ids](http://www.linux-usb.org/usb.ids)) | usb.ids |
| **Raspberry Pi Pico** (RP2040/RP2350) | Mesma ideia | `VID_2E8A` (Raspberry Pi); `0003` = RP2040 em modo boot; o VID é sublicenciado para muitas placas de terceiros ([raspberrypi/usb-pid](https://github.com/raspberrypi/usb-pid)) | — |

Sinal mais forte que o VID: **dispositivo composto estranho** — um "mouse" que também é porta serial
(CDC) ou teclado+mouse+joystick ao mesmo tempo, ou **mais um mouse HID** além do mouse real
(o Hidra já tem `DEVICE_MULTIPLE_MICE`). Isso é inferência de projeto, não fonte publicada
**[NÃO VERIFICADO]**.

### 5.2 O que os anti-cheats grandes fazem com hardware

- **Riot**: trata DMA como a forma de cheat mais eficaz e cara; exige IOMMU e, desde Dez 2025, BIOS
  atualizado nas placas afetadas; restrição por conta/HWID quando vê "comportamento suspeito de
  hardware" ([Riot](https://riotgames.com/en/news/vanguard-security-update-motherboard)). Matéria de
  2026 diz que a restrição de IOMMU inutiliza firmware de cheat em SATA/NVMe
  ([TweakTown](https://www.tweaktown.com/news/111774/valorants-vanguard-anti-cheat-now-destroys-dma-cheat-firmware/index.html))
  **[NÃO VERIFICADO na fonte da Riot]**.
- **FACEIT**: IOMMU + VBS para bloquear DMA e drivers vulneráveis, aplicado em ondas
  ([FAQ](https://support.faceit.com/hc/en-us/articles/23117181142556)).
- **Microsoft**: a *Kernel DMA Protection* usa o IOMMU para impedir que periférico PCIe
  hot-plug (Thunderbolt/USB4/CFexpress) faça DMA sem driver compatível; **não protege durante o
  boot**; checa-se em Segurança do Windows ou `msinfo32` ("Kernel DMA Protection: On")
  ([Microsoft](https://learn.microsoft.com/en-us/windows/security/hardware-security/kernel-dma-protection-for-thunderbolt)).
  Atenção: o texto da Microsoft fala de portas **externas**; placa DMA em slot PCIe interno depende do
  IOMMU/firmware (é exatamente o problema que a Riot descreveu).
- **Activision**: para Cronus/XIM-like, detecção por **comportamento da entrada** (tempo, consistência),
  porque não há assinatura única ([Call of Duty, BO7 S02](https://www.callofduty.com/blog/2026/02/call-of-duty-black-ops-7-ricochet-anti-cheat-season-02))
  **[CONFIRMAR — página não abriu]**.
- **EAC**: não achei material público específico sobre DMA/hardware **[NÃO VERIFICADO]**.

### 5.3 Limites honestos do modo usuário

1. VID/PID **é configurável** no firmware de Arduino/Pico/Teensy e de placas DMA (o próprio README
   do pcileech-fpga explica trocar o ID). Assinatura de VID pega só o preguiçoso.
2. Com **segundo PC** (DMA, KMBox Net), o PC do jogador não roda nenhum processo de cheat: não há
   Prefetch, BAM nem janela. Sobra: dispositivo PCI/USB, postura de IOMMU e estatística de jogo.
3. Sem driver não dá para ler espaço de configuração PCI nem testar IOMMU de verdade (o donnaskiez/ac
   faz isso em kernel). O Hidra só lê o que o PnP expõe.
4. Por isso a estratégia certa é **camadas**: assinatura de dispositivo (barata) + mudança de
   dispositivos durante a partida (`DEVICE_CONNECTED/REMOVED`) + mouses múltiplos + entrada injetada
   + postura de segurança + revisão humana de print/vídeo.

### 5.4 Tabela para colar em `signatures.devices`

O `match` é comparado com o *instance id* PnP (ex.: `USB\VID_2341&PID_8036\...`,
`PCI\VEN_10EE&DEV_0666&...`). Sugestão: usar o par VID+PID quando o VID for compartilhado.

```json
[
  {"match":"VEN_10EE&DEV_0666","label":"FPGA Xilinx com ID padrão do pcileech (placa DMA)","severity":"high"},
  {"match":"VEN_10EE","label":"Dispositivo PCI Xilinx/AMD FPGA (possível DMA) — conferir: placas de áudio RME também usam","severity":"medium"},
  {"match":"VID_2508&PID_0032","label":"ConsoleTuner Titan Two","severity":"high"},
  {"match":"VID_2508&PID_8032","label":"ConsoleTuner Titan Two (bootloader)","severity":"high"},
  {"match":"VID_2508","label":"ConsoleTuner/Cronus (família Titan/CronusMax)","severity":"high"},
  {"match":"VID_2341","label":"Arduino (pode emular mouse/teclado)","severity":"medium"},
  {"match":"VID_2A03","label":"Arduino.org (pode emular mouse/teclado)","severity":"medium"},
  {"match":"VID_16C0&PID_047E","label":"Teensy Mouse","severity":"high"},
  {"match":"VID_16C0&PID_0482","label":"Teensyduino Teclado+Mouse+Joystick","severity":"high"},
  {"match":"VID_16C0&PID_0487","label":"Teensyduino Serial+Teclado+Mouse+Joystick","severity":"high"},
  {"match":"VID_16C0&PID_0478","label":"Teensy em modo bootloader","severity":"medium"},
  {"match":"VID_2E8A","label":"Raspberry Pi RP2040/RP2350 (pode emular mouse/teclado)","severity":"medium"},
  {"match":"VID_1A86","label":"Chip WCH CH340/CH9350 (conversor serial; usado em clones de Arduino e caixas tipo KMBox)","severity":"low"},
  {"match":"VID_239A","label":"Adafruit (placa programável)","severity":"low"},
  {"match":"VID_1209","label":"pid.codes (hardware aberto genérico)","severity":"low"}
]
```

Fontes dos IDs: [usb.ids](http://www.linux-usb.org/usb.ids) (versão 2026.11.25: `2341` Arduino SA,
`2A03` dog hunter AG/Arduino.org, `16C0` Van Ooijen com PIDs Teensy, `1A86` QinHeng, `239A` Adafruit,
`1209` Generic/pid.codes), [pci.ids](https://pci-ids.ucw.cz/v2.2/pci.ids) (`10EE` Xilinx; entre os
dispositivos 10EE estão **RME Digi96/Hammerfall** — placas de áudio de estúdio — e aceleradores
Alveo), [raspberrypi/usb-pid](https://github.com/raspberrypi/usb-pid) (`2E8A`), ficha do Titan Two
(`2508:0032`), [pcileech-fpga](https://github.com/ufrisk/pcileech-fpga/blob/master/NeTV2) (`0666`).

**Correção para a política atual:** o `Policy.cs` rotula `VID_2508` como "Cronus Zen". A única
fonte confirmada liga `2508` ao **Titan Two** (ConsoleTuner); a ligação com Cronus é relato de fórum.
Rótulo sugerido: "ConsoleTuner/Cronus (família Titan/CronusMax)".

**Falsos positivos de hardware**
- Arduino/Pico/Teensy: hobby, faculdade, teclados mecânicos customizados (QMK/RP2040), simuladores
  de corrida (button boxes). Por isso `medium` e sempre com revisão.
- CH340 (`1A86`): está em praticamente todo conversor USB-serial barato. Só vale **combinado** com
  outro sinal (ex.: mouse extra).
- `VEN_10EE`: interfaces de áudio RME (pci.ids), placas de desenvolvimento FPGA.
- Mouses gamers legítimos às vezes expõem várias interfaces HID (teclado para macros, controle de
  consumo) — `DEVICE_MULTIPLE_MICE` precisa contar **mouses físicos**, não interfaces.
- Não temos IDs confirmados para **Cronus Zen, XIM, Strike Pack, KMBox**: a staff deve plugar um
  aparelho de verdade numa máquina de teste e registrar o *instance id* antes de publicar regra.

---

## 6. Tipos de cheat e os rastros que deixam

Modelo de ameaça conceitual. "Checagem Hidra" usa os códigos existentes e os propostos na seção 8.

| Categoria | Rastros típicos num PC Windows | Checagem do Hidra que pega |
|---|---|---|
| **Leitor externo de memória** (ESP/aimbot num processo separado) | Processo com nome/janela suspeitos; Prefetch/BAM/PCA/UserAssist do executável; às vezes driver para ler memória (ver kernel) | `PROCESS_MATCH`, `WINDOW_MATCH`, `PREFETCH_MATCH`, `BAM_MATCH`, `PCA_MATCH`*, `USERASSIST_MATCH`* |
| **DLL injetada** | Módulo estranho no processo do jogo; injetor no Prefetch/BAM; DLL em `%TEMP%`/Downloads | `MODULE_MATCH`, `MODULE_SUSPICIOUS_DIR`, `GAME_MODULES_UNREADABLE` (o jogo bloqueou leitura — normal em jogos com anti-cheat próprio) |
| **Cheat de kernel** (driver próprio ou mapeado via driver vulnerável) | Event **7045** (serviço/driver instalado) com nome aleatório; driver do LOLDrivers carregado ou instalado recentemente; Prefetch/BAM do mapper; PCA tipo "driver bloqueado"; Defender `VulnerableDriver:`/`HackTool:` | `DRIVER_MATCH`, `DRIVER_SERVICE_INSTALLED`*, `DRIVER_VULNERABLE`*, `DEFENDER_DETECTION`*, `SECURITY_POSTURE`* (HVCI/blocklist desligados facilitam) |
| **DMA (placa PCIe + 2º PC)** | Dispositivo PCI novo/estranho (`VEN_10EE`, rede/som sem driver); IOMMU/Kernel DMA Protection desligados; **nada** em Prefetch/BAM | `DEVICE_MATCH`, `DEVICE_CONNECTED`, `SECURITY_POSTURE`*, revisão de print/estatística |
| **Macro / no-recoil por software** | Processo AutoHotkey/software de mouse; configs de macro com data recente; **entrada injetada** (flag `LLMHF_INJECTED`) | `PROCESS_MATCH`, `MACRO_CONFIG_CHANGED`*, `INPUT_INJECTED`* |
| **Macro na memória do mouse** | Nenhum arquivo; só comportamento (cadência de clique perfeita) | Fora do alcance do cliente → estatística no servidor / teste de botões na telagem ([RedLotus](https://itzicehere.gitbook.io/redlotusguide/screensharing-minecraft-knowledge/sixth-section-mouse-macro-and-input-analysis-in-screensharing/2-macro-analysis/detecting-on-board-macros)) |
| **Color/pixel bot** (lê a tela, move mouse) | Programa de captura de tela + Arduino/Pico/KMBox como mouse; mouse extra; Python/AutoHotkey rodando | `DEVICE_MATCH`, `DEVICE_MULTIPLE_MICE`, `INPUT_SECOND_DEVICE`*, `PROCESS_MATCH` |
| **Cronus/Titan/XIM** | Aparelho USB com ID próprio ou clonando controle; em PC às vezes software de configuração (Zen Studio, Gtuner) | `DEVICE_MATCH`, `PROCESS_MATCH` (nomes do software **[CONFIRMAR NA PRÁTICA]**) |
| **Trainer** (Cheat Engine e afins) | Processo/janela; driver `dbk64`; Prefetch/BAM | `PROCESS_MATCH`, `WINDOW_MATCH`, `DRIVER_MATCH` |
| **"Regedit" do Free Fire (emulador)** | Alteração de registro que mexe na mira do emulador ([Free Fire Mania](https://www.freefiremania.com.br/noticia/regedit-free-fire-saiba-o-que-e-e-como-funciona-no-jogo.html)); execução de `regedit.exe`/`reg.exe` ou `.reg` aberto | `EMULATOR_REG_CHANGED`*, `PREFETCH_MATCH` (regedit/reg) |
| **Spoofer de HWID** | MachineGuid/serial de disco/MAC trocados; `NetworkAddress` definido no adaptador; UUID de placa genérico; driver mapeado (ver kernel) | `HWID_CHANGED`* (servidor compara hashes entre sessões), `DRIVER_SERVICE_INSTALLED`* |
| **Overlay ESP** (janela transparente por cima do jogo) | Janela topmost, transparente, "click-through", sem título ou título aleatório, do tamanho da tela | `OVERLAY_WINDOW`* (com lista de permissão: Discord, Steam, OBS, NVIDIA, Xbox Game Bar) |
| **Antiforense / burla da telagem** | Serviços parados ou com threads suspensas; Prefetch vazio/desligado; USN recriado (3079); logs limpos (1102/104); hora alterada (4616); políticas `DisablePCA`/`DisableCMD` | `SERVICE_STOPPED`, `SERVICE_DISABLED`, `SERVICE_THREADS_SUSPENDED`*, `PREFETCH_EMPTY`, `PREFETCH_DISABLED`*, `USN_JOURNAL_RESET`*, `EVENTLOG_CLEARED`, `TIME_CHANGED`*, `POLICY_TAMPER`* |

\* código novo proposto na seção 8.

---

## 7. Falsos positivos e privacidade (LGPD)

### 7.1 Armadilhas de falso positivo

- **Overlays legítimos dentro do jogo**: Steam (`gameoverlayrenderer64.dll`), Discord
  (`DiscordHook64.dll`), OBS (`graphics-hook64.dll`), RivaTuner, NVIDIA/AMD (seção 4.3). Precedente:
  AMD Anti-Lag+ gerou bans no CS2 em 2023 ([Wikipedia](https://en.wikipedia.org/wiki/Valve_Anti-Cheat)).
- **Drivers de monitoramento/RGB** estão no LOLDrivers (RTCore64 do Afterburner, WinRing0 de fan
  control/RGB) — detecção do Defender para WinRing0 virou polêmica justamente por isso
  ([Neowin](https://www.neowin.net/news/windows-1110-is-flagging-winring0-on-your-pc-monitoring-fan-control-apps-heres-why/),
  [Fan Control #3017](https://github.com/Rem0o/FanControl.Releases/discussions/3017)).
- **Serviços desligados por otimizadores**: SysMain, DiagTrack, DPS, SSDPSRV são alvos clássicos de
  "debloat" e de guias de desempenho; a PikaNetwork reconhece isso
  ([PikaNetwork](https://support.pika-network.net/articles/screenshare-info)). **O otimizador
  BLACK HOLE 1.0.0 precisa ser auditado** para não desligar nenhum dos serviços exigidos — senão a
  própria plataforma gera falso positivo.
- **Antivírus de terceiros** também carregam drivers e podem abrir handle para o jogo; Avast
  (`aswarpot`) está no LOLDrivers.
- **Ferramentas de acessibilidade** (teclado virtual, ampliador, leitores de tela, software de
  mouse adaptado) usam entrada injetada e janelas sobrepostas. `INPUT_INJECTED` e `OVERLAY_WINDOW`
  não podem ser severidade alta sozinhos **[inferência de projeto]**.
- **Prefetch vazio** é normal se o SysMain estiver parado ou `EnablePrefetcher=0` por configuração de
  SSD — o achado tem de informar as três coisas juntas.
- **Event 104/1102** aparece em PC recém-formatado ou após ferramentas de manutenção; olhar a data
  (antes/durante o campeonato).
- **PCs da organização** (presencial): a Liga LBR achou programas instalados pela própria
  organização nas máquinas alugadas ([Free Fire Mania](https://www.freefiremania.com.br/noticia/liga-lbr-se-pronunciar-apos-4-pcs-do-campeonato-serem-pegos-com-artificios-ilegais.html)).
  Em evento presencial, fazer **varredura de linha de base** antes de entregar o PC ao jogador.

### 7.2 Prints de tela e LGPD

- Princípios que se aplicam diretamente ([Lei 13.709/2018, art. 6](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm)):
  **finalidade** (propósito legítimo, específico e informado), **adequação**, **necessidade**
  (mínimo necessário, proporcional) e **transparência**.
- Base legal (art. 7): execução de contrato a pedido do titular (inc. V — regulamento aceito na
  inscrição) e/ou legítimo interesse (inc. IX), salvo quando prevalecerem direitos do titular; o
  consentimento (inc. I) é alternativa, mas pode ser retirado no meio do campeonato.
- **Menores** (art. 14): tratamento no melhor interesse; para **crianças** (até 12 anos), consentimento
  específico e em destaque de pelo menos um dos pais/responsável (§1º). O público de Free Fire é
  jovem — formulário de inscrição deve coletar o aceite do responsável. Existe ainda o chamado
  "ECA Digital" (Lei 15.211/2025) citado no cenário de Free Fire
  ([Free Fire Mania](https://www.freefiremania.com.br/noticia/lei-felca-free-fire-emulador.html));
  número/obrigações aplicáveis a anti-cheat **[CONFIRMAR com jurídico]**.
- **Eliminação** após o fim do tratamento (art. 16) → prazo de retenção curto para prints
  (ex.: apagar X dias após homologação do resultado, guardando só os que viraram prova de caso).
- **Direitos do titular** (art. 18) → o jogador precisa conseguir pedir acesso aos prints e achados
  dele.
- Práticas concretas: print **só com jogo aberto e em primeiro plano**; limite de frequência (o
  PunkBuster limitava a 3 por 10 min — [Wikipedia](https://en.wikipedia.org/wiki/PunkBuster));
  aviso visível de "Hidra ativo"; não coletar conteúdo de Jump Lists/RecentDocs/ActivitiesCache
  inteiro — mandar **só** os itens que casaram com assinatura; HWID já vai em hash (bom);
  acesso aos prints restrito à staff com log de quem viu. A própria comunidade de telagem admite que
  essas ferramentas são invasivas ([Echo README](https://www.github.com/TheoBong/Echo),
  [fórum Cfx.re](https://forum.cfx.re/t/privacy-vs-security-pc-scans-as-an-anti-cheat-measure/5279078)).

---

## 8. O que aplicar no Hidra AC

Legenda: **o que ler** (caminho/API exatos) → **código** → **severidade** → **risco de falso
positivo (FP)**. Tudo em modo usuário, sem tocar no processo do jogo.

### P1 — fazer já (alto valor, baixo custo)

1. **Threads suspensas nos serviços exigidos**
   - Ler: para cada serviço da política, PID via `QueryServiceStatusEx` (ou `Win32_Service.ProcessId`);
     `Process.GetProcessById(pid).Threads` → contar threads com `ThreadState == Wait` e
     `WaitReason == ThreadWaitReason.Suspended`. Comparar com o total (svchost compartilhado tem
     threads de outros serviços).
   - Código: `SERVICE_THREADS_SUSPENDED` (detalhe: serviço, suspensas/total).
   - Severidade: high se ≥1 suspensa em EventLog/SysMain/PcaSvc/DPS; medium nos demais.
   - FP: baixo (Windows não deixa threads de serviço suspensas por padrão). Fonte do método:
     [RedLotus](https://itzicehere.gitbook.io/redlotusguide/screensharing-general-knowledge/eighth-section-common-bypass-techniques-in-screensharing/artifact-and-system-manipulation/service-thread-suspension).

2. **Prefetch desligado no registro**
   - Ler: `HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\Memory Management\PrefetchParameters\EnablePrefetcher` (DWORD).
   - Código: `PREFETCH_DISABLED` (valor lido).
   - Severidade: medium (0 = desligado); juntar com `PREFETCH_EMPTY` e estado do SysMain num achado só.
   - FP: médio (guias de SSD). Fonte: [RedLotus](https://itzicehere.gitbook.io/redlotusguide/screensharing-general-knowledge/seventh-section-manual-ss-techniques/windows-prefetch-analysis/troubleshooting-and-evasion-detection).

3. **USN Journal recriado / apagado**
   - Ler: `DeviceIoControl(\\.\C:, FSCTL_QUERY_USN_JOURNAL)` → guardar `UsnJournalID`,
     `FirstUsn`, `NextUsn` por volume entre varreduras; e Event Log **Application 3079**.
   - Código: `USN_JOURNAL_RESET` (ID mudou durante a sessão ou 3079 nas últimas 24 h).
   - Severidade: high.
   - FP: baixo (recriar journal é raro; `chkdsk`/formatação de volume secundário podem causar —
     mostrar volume). Fontes: [Microsoft](https://learn.microsoft.com/en-us/windows/win32/api/winioctl/ns-winioctl-usn_journal_data_v0),
     [RedLotus](https://itzicehere.gitbook.io/redlotusguide/screensharing-general-knowledge/eighth-section-common-bypass-techniques-in-screensharing/artifact-clearing-techniques/usn-journal-clearing).

4. **Mais Event IDs de burla** (ampliar o `EVENTLOG_CLEARED` atual)
   - Ler (`EventLogReader`, últimas 24 h): System **7036** com "EventLog"/serviços exigidos
     parando; Security **4616** (hora alterada — ver processo); System **7045** (serviço instalado;
     filtrar tipo kernel driver).
   - Códigos: `EVENTLOG_SERVICE_RESTART`, `TIME_CHANGED`, `DRIVER_SERVICE_INSTALLED`.
   - Severidade: 7036-EventLog high; 4616 por `cmd`/`powershell` high, por `svchost` ignorar;
     7045 driver medium (high se nome aleatório ou caminho em `%TEMP%`/Downloads).
   - FP: 7045 aparece em instalação de qualquer driver (GPU, periféricos) → mandar nome e caminho
     para revisão. Fontes: [RedLotus](https://itzicehere.gitbook.io/redlotusguide/screensharing-general-knowledge/seventh-section-manual-ss-techniques/event-viewer/key-event-logs-and-ids-for-screensharing),
     [Splunk](https://research.splunk.com/endpoint/9216ef3d-066a-4958-8f27-c84589465e62).

5. **Lista de drivers do LOLDrivers no servidor + rebaixar os legítimos**
   - Servidor: importar nomes (e hashes, P2) de [drivers.json](https://www.loldrivers.io/api/drivers.json)
     (Apache-2.0) com severidade da tabela 4.1.
   - Código: `DRIVER_MATCH` (já existe) com campo `lol:true`.
   - Severidade: conforme 4.1 (dbk64/iqvw64e high; RTCore64/WinRing0 low).
   - FP: alto se tudo for high — por isso a tabela.

6. **Postura de segurança do Windows** (só leitura, relatada no `sinal`)
   - Ler: WMI `root\Microsoft\Windows\DeviceGuard` → `Win32_DeviceGuard`:
     `VirtualizationBasedSecurityStatus` (2 = rodando), `SecurityServicesRunning` contém 2 (HVCI),
     `AvailableSecurityProperties` contém 3 (DMA protection disponível), `CodeIntegrityPolicyEnforcementStatus`
     ([Microsoft](https://learn.microsoft.com/en-us/windows/security/hardware-security/enable-virtualization-based-protection-of-code-integrity));
     blocklist de drivers vulneráveis ligada (padrão desde Windows 11 2022 e forçada com HVCI —
     [Microsoft](https://learn.microsoft.com/en-us/windows/security/application-security/application-control/app-control-for-business/design/microsoft-recommended-driver-block-rules));
     Secure Boot via `HKLM\SYSTEM\CurrentControlSet\Control\SecureBoot\State\UEFISecureBootEnabled`
     **[CONFIRMAR NA PRÁTICA]**; test-signing via `bcdedit`/`NtQuerySystemInformation(SystemCodeIntegrityInformation)` **[CONFIRMAR]**.
   - Código: `SECURITY_POSTURE` (só informativo) e, quando a política do campeonato exigir,
     `SECURITY_REQUIREMENT_MISSING`.
   - Severidade: info/low por padrão; medium quando exigido pela fase (ex.: final).
   - FP: PCs antigos sem IOMMU/TPM — por isso exigir só por fase, como a FACEIT faz em ondas.

7. **Entrada injetada durante a partida**
   - Ler: hook `WH_MOUSE_LL`/`WH_KEYBOARD_LL` no próprio Hidra (não no jogo); contar eventos com
     `LLMHF_INJECTED` (0x1) / `LLMHF_LOWER_IL_INJECTED` (0x2) enquanto o jogo está em foco
     ([Microsoft](https://learn.microsoft.com/en-us/windows/win32/api/winuser/ns-winuser-msllhookstruct)).
     Mandar contagem e taxa, nunca o conteúdo digitado.
   - Código: `INPUT_INJECTED`.
   - Severidade: medium (taxa alta e contínua) / low (esporádica).
   - FP: acessibilidade, teclado virtual, AnyDesk/TeamViewer, software de mouse. **Não pega** Arduino
     /KMBox (eles são hardware de verdade).
   - Cuidado: hook de baixo nível adiciona latência se o callback for lento — manter o callback
     mínimo.

8. **Ajustes de política nos serviços**
   - Adicionar `bam`, `CDPUserSvc_*` (por usuário), `Schedule`, `DcomLaunch` à vigilância
     ([PikaNetwork](https://support.pika-network.net/articles/screenshare-info)).
   - Rebaixar `SSDPSRV` para low (sem rastro forense conhecido; CIS recomenda desligar —
     [Tenable/CIS](https://www.tenable.com/audits/items/CIS_Microsoft_Windows_11_Stand-alone_v4.0.0_L1.audit:9bc6e6a1089372cba3108ddf7cfb05d9))
     e `DiagTrack` para medium (privacidade).
   - Código: `SERVICE_STOPPED`/`SERVICE_DISABLED` (existentes).

9. **Assinaturas de dispositivo corrigidas** — colar a tabela 5.4 e trocar o rótulo de `VID_2508`.
   Código `DEVICE_MATCH` (existente).

10. **Lista de permissão de módulos/overlays** (seção 4.3) para não gerar `MODULE_SUSPICIOUS_DIR`
    em Discord/Steam/OBS/RTSS.

### P2 — próxima rodada

11. **PCA do Windows 11**
    - Ler: `C:\Windows\appcompat\pca\PcaAppLaunchDic.txt` (CP-1252, `caminho|data UTC`) e
      `PcaGeneralDb0.txt`/`PcaGeneralDb1.txt` (UTF-16LE, 8 campos por `|`; tipo 1 = driver
      bloqueado). Só Windows 11 22H2+ ([Sygnia](https://www.sygnia.co/blog/new-windows-11-pca-artifact/)).
      Também ver política `DisablePCA` em `HKLM\SOFTWARE\Policies\Microsoft\Windows\AppCompat` e `HKCU\...`.
    - Códigos: `PCA_MATCH`, `PCA_DRIVER_BLOCKED`, `PCA_DISABLED`.
    - Severidade: match = mesma da assinatura; driver bloqueado = medium; DisablePCA = medium.
    - FP: baixo; atenção à codificação divergente entre fontes ([Andrea Fortuna](https://andreafortuna.org/2026/03/19/windows11-pca-artifact/)).

12. **UserAssist**
    - Ler: `HKCU\Software\Microsoft\Windows\CurrentVersion\Explorer\UserAssist\{CEBFF5CD-ACE2-4F4F-9178-9926F41749EA}\Count`
      e `{F4E57C4B-2036-45F0-A9AB-443BCFE33D9F}\Count`; decodificar ROT-13; comparar com assinaturas
      ([RedLotus](https://itzicehere.gitbook.io/redlotusguide/advanced-explanation-of-artifacts/program-execution/userassist)).
      Detalhe: o Hidra roda como admin — ler o HKCU **do usuário logado** (via SID em `HKU`), não do
      contexto do processo.
    - Códigos: `USERASSIST_MATCH`; `USERASSIST_EMPTY` (chave vazia num PC em uso).
    - Severidade: match conforme assinatura; vazio = low.
    - FP: limpadores (CCleaner) esvaziam.

13. **Hash de drivers carregados contra LOLDrivers**
    - Ler: caminho de cada driver (`EnumDeviceDrivers` + `GetDeviceDriverFileName` ou
      `Win32_SystemDriver.PathName`) → SHA256 do arquivo → comparar com hashes mandados pelo servidor.
    - Código: `DRIVER_VULNERABLE` (com nome do LOLDrivers e categoria vulnerable/malicious).
    - Severidade: malicious = high; vulnerable = conforme 4.1.
    - FP: igual 4.1.

14. **Defender**
    - Ler: log `Microsoft-Windows-Windows Defender/Operational` IDs 1116/1117 (nome da ameaça),
      5001 (tempo real desligado), 5007 (config alterada) nas últimas 24 h
      ([Microsoft](https://learn.microsoft.com/en-us/defender-endpoint/troubleshoot-microsoft-defender-antivirus)).
    - Código: `DEFENDER_DETECTION` (nome tipo `HackTool:`/`VulnerableDriver:`), `DEFENDER_DISABLED`.
    - Severidade: HackTool/Trojan relacionado a jogo = high; 5001 = medium.
    - FP: gamers desligam Defender por desempenho; usuários com outro antivírus.

15. **Segundo mouse realmente usado** (melhoria do `DEVICE_MULTIPLE_MICE`)
    - Ler: Raw Input com `RIDEV_INPUTSINK` no Hidra; `RAWINPUTHEADER.hDevice` de cada movimento →
      `GetRawInputDeviceInfo(RIDI_DEVICENAME)` dá o caminho com VID/PID. Contar **quais** mouses
      geram movimento com o jogo em foco ([Microsoft](https://learn.microsoft.com/en-us/windows/win32/inputdev/about-raw-input)).
    - Código: `INPUT_SECOND_DEVICE` (dois ou mais mouses mandando movimento na mesma janela de tempo).
    - Severidade: medium; high se um deles casar com `signatures.devices`.
    - FP: notebook com touchpad + mouse; mesa digitalizadora.

16. **Registro do emulador (Free Fire)**
    - Ler: data de última escrita e valores das chaves do emulador usado (BlueStacks/MSI App Player/
      LDPlayer etc.) — **chaves exatas [CONFIRMAR NA PRÁTICA]** instalando cada emulador numa VM e
      vendo onde ele grava sensibilidade/config; mais Prefetch/BAM de `regedit.exe`/`reg.exe`.
    - Código: `EMULATOR_REG_CHANGED`.
    - Severidade: medium (alteração na janela da partida); revisão humana obrigatória.
    - FP: o jogador ajustando o emulador legitimamente.

17. **Políticas que travam verificação**
    - Ler: `HKCU\Software\Policies\Microsoft\Windows\System\DisableCMD`,
      `HKCU\Software\Microsoft\Windows\CurrentVersion\Policies\Explorer\NoRun|NoDrives`,
      `HKLM\SOFTWARE\Microsoft\Command Processor\AutoRun`
      ([RedLotus](https://itzicehere.gitbook.io/redlotusguide/screensharing-general-knowledge/eighth-section-common-bypass-techniques-in-screensharing/artifact-and-system-manipulation/disabling-system-features-via-registrygroup-policy)).
    - Código: `POLICY_TAMPER`. Severidade: medium. FP: PCs de empresa/escola.

18. **Janela overlay suspeita**
    - Ler: `EnumWindows` → estilos estendidos `WS_EX_TOPMOST` + `WS_EX_LAYERED` + `WS_EX_TRANSPARENT`,
      visível, cobrindo o monitor do jogo, processo fora da lista de permissão.
    - Código: `OVERLAY_WINDOW`. Severidade: low/medium (só informativo + print).
    - FP: alto (Discord, Steam, NVIDIA, Xbox Game Bar, OBS, gravadores) — lista de permissão obrigatória.

19. **Configs de macro dos softwares de mouse**
    - Ler: data de modificação dos arquivos citados na seção 3.3 (G HUB `settings.db`, Synapse,
      Bloody7 `ScriptsMacros`, iCUE) — **só a data**, não o conteúdo.
    - Código: `MACRO_CONFIG_CHANGED`. Severidade: low (alterado nas últimas 2 h). FP: alto.

### P3 — avaliar depois

20. **Amcache.hve** (SHA1 de executáveis já rodados) — arquivo travado pelo sistema; exige cópia via
    VSS ou leitura NTFS crua. Código `AMCACHE_MATCH` (hash). FP baixo, custo alto.
    ([RedLotus](https://itzicehere.gitbook.io/redlotusguide/screensharing-general-knowledge/ninth-section-more-artifact-analysis-for-screensharing/amcachesyscacherecentfilecache-analysis))
21. **Leitura de registros do USN** (`FSCTL_READ_USN_JOURNAL`) filtrando `FILE_DELETE` em
    `\Windows\Prefetch\*.pf` em massa → `PREFETCH_MASS_DELETE` (high). Volume de dados grande;
    rodar só na varredura completa.
22. **SRUM / ActivitiesCache / EventTranscript.db** — bancos ESE/SQLite com 30–60 dias de histórico;
    muito valor, muito dado pessoal. Só com finalidade clara e só os itens que casarem.
23. **Handles abertos para o processo do jogo** (`NtQuerySystemInformation(SystemHandleInformation)`)
    → `GAME_HANDLE_OPEN` por processo não confiável. Ideia do UltimateAntiCheat; FP alto (antivírus,
    overlays, o próprio EAC/Vanguard). Atenção: não abrir handle com escrita no jogo.
24. **HWID mais robusto / spoofer**: servidor guardar histórico dos hashes (`machine`, `board`,
    `disk`) e alertar quando 1 componente muda entre sessões e os outros não → `HWID_CHANGED`;
    UUID genérico (já tratado no protocolo). Comparar SMBIOS com outras fontes e checar
    `NetworkAddress` do adaptador são ideias de fontes fracas
    ([clubhouseac](https://clubhouseac.shop/research/hwid-rotation-smbios)) **[NÃO VERIFICADO]**.
25. **Estatística de partida no servidor** (padrão VACnet/RICOCHET): cadência de clique, tempo de
    reação, headshot%, comparados com o histórico do próprio jogador → fila priorizada para a staff.
    Exige dados do jogo (placar/replay) que hoje não temos para jogos de terceiros.
26. **Linha de base em evento presencial**: varredura completa logo após formatar o PC da
    organização; diferenças depois disso viram achados (resposta direta ao caso Liga LBR).
