# Hidra AC — protocolo app ↔ servidor (v1.19 · app 1.17.0)

> Versão atual do protocolo: **v1.19** (app **1.17.0**, 2026-12-06). As seções abaixo vêm em ordem: a base
> (v1/v1.1) e depois o que cada versão acrescentou. Nomes de rotas e códigos nunca mudam entre versões.

Hidra AC (Hidra Ant Cheater) é o anti-cheat de campeonato do BLACK HOLE. Ele roda no PC do
jogador durante a partida e conversa com o site (`WinnersCup-Avancado`, módulo `src/hidra-ac.js`).

Regra de ouro: **o app só observa e relata**. Ninguém é banido automaticamente; o servidor
transforma achados em alertas que a staff revisa no painel `/admin/hidra`.

## Endereço

- Produção: `https://blackholecup.com.br`
- O build normal (o que o jogador baixa) só aceita `https://blackholecup.com.br` (ou `www.`), porta padrão;
  qualquer outro `--server` é recusado (app 1.6.0).
- Testes: só o **build de teste** (`-p:HidraTestManifest=true`) aceita `--server http://127.0.0.1:<porta>`
  (HTTP só para `127.0.0.1`/`localhost`) ou outro `https://`.

Todas as respostas são JSON UTF-8:
- sucesso `{"ok":true, ...}`
- erro `{"ok":false,"error":"codigo_estavel","message":"texto para a pessoa"}`

## Autenticação

1. O jogador entra no site com Discord, abre `/hidra` e clica em **Gerar código**. Sai um código
   de 8 caracteres (`XXXX-XXXX`, alfabeto `ABCDEFGHJKMNPQRSTUVWXYZ23456789`), válido por 10 minutos e
   de uso único.
2. O app manda o código em `POST /api/ac/parear` e recebe um **token de aparelho** (64 hex).
3. Depois disso toda chamada leva `Authorization: Bearer <token>`. O servidor guarda só o SHA-256
   do token. O token não expira sozinho; a pessoa (em `/hidra`) ou a staff podem revogar.
4. Resposta `401 {"error":"revoked"}` em qualquer rota = token inválido/revogado: o app apaga o token
   salvo e volta para a tela de código.
5. Resposta `403 {"error":"banned"}` = conta ou máquina banida: o app mostra a mensagem e para de enviar.
6. Resposta `426 {"error":"outdated"}` = versão do app abaixo de `min_app_version`: o app pede atualização.
7. **O que vale é o `error` do JSON, não só o status** (app 1.6.0): 401/403/426 sem corpo JSON do servidor ou
   com outro `error` (página HTML de proxy, Cloudflare, portal de Wi-Fi) contam como falha passageira — o app
   não desconecta, não mostra "banido" e tenta de novo com espera. Um 200 sem JSON também é passageira.

## Identificação da máquina (hwid)

O app nunca manda o valor bruto: manda **SHA-256 hex (minúsculo)** de cada componente, com o prefixo
`hidra:` antes de hashear (ex.: `sha256("hidra:" + MachineGuid)`):

| campo     | origem                                                                 |
|-----------|------------------------------------------------------------------------|
| `machine` | `HKLM\SOFTWARE\Microsoft\Cryptography\MachineGuid`                     |
| `board`   | WMI `Win32_ComputerSystemProduct.UUID` (vazio se genérico: só `0`/`F`/`FFFFFFFF-…`/`03000200-0400-0500-0006-000700080009`) |
| `disk`    | WMI `Win32_DiskDrive.SerialNumber` do disco do sistema (aparado)       |

Campo ausente/ilegível = `""`. Banimento por máquina vale quando **2 ou mais** componentes batem.

O `hwid` vai no `POST /api/ac/parear` **e também no sinal** (`POST /api/ac/sinal`, junto com o campo `pc`:
no 1º sinal e a cada 10 min; app 1.3.0+) para o servidor conferir com o PC pareado (`DEVICE_MISMATCH`). Desde
o app 1.6.0 o hwid do pareamento fica salvo no `device.dat`: componente que não deu para ler agora (WMI lento)
ou disco lido pelo plano B (`Index 0` em vez do disco do sistema) usa o valor salvo, para não gerar
`DEVICE_MISMATCH` falso.

## Rotas

### `POST /api/ac/parear` (sem token)

```json
{ "code":"ABCD-2345",
  "hwid":{"machine":"<hex>","board":"<hex|''>","disk":"<hex|''>"},
  "device_name":"PC-DO-JOGADOR",
  "app_version":"1.0.0",
  "build_hash":"<sha256 hex do próprio .exe>" }
```
→ `200 {"ok":true,"token":"<64 hex>","player":{"discord_id":"…","name":"…"},"policy":{…}}`
→ `400 invalid_code` · `403 banned` · `426 outdated` · `429 rate_limited`

### `GET /api/ac/politica`
→ `200 {"ok":true,"policy":{…}}` (formato abaixo). O app busca de novo quando o `policy_version`
do sinal mudar.

### `POST /api/ac/sinal` (batimento, a cada `heartbeat_seconds`)

```json
{ "seq":12, "boot_id":"<uuid gerado a cada abertura do app>",
  "state":"protegido|alerta|parado",
  "game":{"id":"superhero","running":true},
  "services":[{"name":"SysMain","running":true,"start":"auto|manual|disabled|unknown"}],
  "findings_open":0, "app_version":"1.0.0", "build_hash":"<hex>", "debugger":false,
  "admin":true }
```
→ `200 {"ok":true,"next_seconds":15,"policy_version":"…","command":null|"print"|"rescan"}`
- `seq` cresce dentro do mesmo `boot_id`. `seq` repetido ou menor → `409 stale` (o app ignora e segue).
- `game.id` é `null` quando nenhum jogo da política está aberto.
- `command:"print"` = staff pediu um print agora; `"rescan"` = refazer a varredura completa agora.

### `POST /api/ac/achados`

```json
{ "boot_id":"…", "findings":[
  {"code":"PROCESS_MATCH","severity":"high","label":"Cheat Engine",
   "detail":"cheatengine-x86_64.exe (pid 4312)","observed_at":"2026-12-01T22:10:00Z"} ] }
```
Máximo 50 por envio; `detail` até 300 caracteres. → `200 {"ok":true,"accepted":1}`.
O servidor junta repetidos (mesmo `code`+`label`+`detail` do mesmo aparelho em 30 minutos).

Códigos de achado:

| code                     | quando                                                                 |
|--------------------------|------------------------------------------------------------------------|
| `PROCESS_MATCH`          | processo aberto bate com `signatures.processes`                        |
| `WINDOW_MATCH`           | título de janela visível bate com `signatures.windows`                 |
| `DRIVER_MATCH`           | driver carregado bate com `signatures.drivers`                         |
| `MODULE_MATCH`           | DLL carregada no processo do jogo bate com `signatures.modules`        |
| `MODULE_SUSPICIOUS_DIR`  | DLL no processo do jogo vinda de pasta em `suspicious_dirs`            |
| `GAME_MODULES_UNREADABLE`| não deu para listar as DLLs do jogo (normal se o jogo se protege) — `info` |
| `SERVICE_STOPPED`        | serviço obrigatório parado                                             |
| `SERVICE_DISABLED`       | serviço obrigatório desativado (detail `<nome>: desativado`) ou que **não existe** no Windows (detail `<nome>: não existe`). Se a própria lista de serviços do Windows falhar, o app não manda nada (app 1.6.0) |
| `PREFETCH_MATCH`         | arquivo .pf recente (24 h) com nome que bate com `signatures.processes`|
| `PREFETCH_EMPTY`         | pasta Prefetch com menos de `prefetch_min_files` arquivos (limpeza)    |
| `BAM_MATCH`              | registro BAM mostra execução recente (24 h) de programa da lista       |
| `EVENTLOG_CLEARED`       | evento 1102 (Security) ou 104 (System) nos últimos 7 dias              |
| `DEBUGGER`               | depurador ligado ao próprio Hidra AC                                   |
| `SELF_TAMPER`            | hash do próprio .exe mudou durante a execução, **ou DLL estranha carregada dentro do processo do Hidra** (fora de `C:\Windows\System32`/`SysWOW64`/`WinSxS` e da pasta do próprio app, e sem assinatura válida de um assinante aceito; label "DLL estranha no Hidra AC", data `caminho`, `assinatura`, `assinante`, `motivo`) |
| `NOT_ADMIN`              | app sem privilégio de administrador (varredura incompleta) — `medium`  |
| `DEVICE_MATCH`           | aparelho USB/PCI/HID presente bate com `signatures.devices` (DMA, Cronus, KMBox, Arduino…) |
| `DEVICE_CONNECTED`       | aparelho USB/HID/PCI novo plugado durante a execução — `low`           |
| `DEVICE_REMOVED`         | aparelho USB/HID/PCI removido durante a execução — `info`              |
| `DEVICE_MULTIPLE_MICE`   | mais de 2 mouses FÍSICOS externos (sem touchpad) — `low`              |
| `SERVICE_THREADS_SUSPENDED` | serviço obrigatório "rodando" com threads suspensas (finge que roda). `high` em EventLog/SysMain/PcaSvc/DPS, `medium` nos demais. detail: serviço, suspensas/total |
| `PREFETCH_DISABLED`      | `...PrefetchParametersEnablePrefetcher` = 0 — `medium`             |
| `USN_JOURNAL_RESET`      | `UsnJournalID` de um volume mudou durante a execução, ou evento Application 3079 nas últimas 24 h — `high` |
| `EVENTLOG_SERVICE_RESTART` | System 7036 com EventLog/serviço obrigatório parando (24 h) — `high` p/ EventLog, `medium` demais |
| `TIME_CHANGED`           | Security 4616 (24 h) feito por processo que não é svchost — `high`. Desde o app 1.6.0 ignora salto < 2 s e origem vazia/kernel |
| `DRIVER_SERVICE_INSTALLED` | System 7045 tipo kernel driver (24 h). Desde o app 1.6.0: com assinatura válida `medium` (+ `assinante`); sem assinatura válida (ou arquivo que sumiu) `high` |
| `SECURITY_POSTURE`       | 1× por execução, `info`: VBS/HVCI/proteção DMA/Secure Boot (detail curto, ex. `vbs=on hvci=off dma=on secureboot=on`) |
| `INPUT_INJECTED`         | eventos de mouse/teclado com `LLMHF_INJECTED` enquanto o jogo está em foco; só contagem/taxa — `low`/`medium`. Desde o app 1.10.0 roda mesmo com hook desligado se houver monitor (mas sem hook nada é visto) |
| `INPUT_SECOND_DEVICE`    | Raw Input atribuiu movimento do ponteiro a ≥ 2 aparelhos físicos ao mesmo tempo com o jogo em foco; severidade vem de `signatures.devices` quando bate, senão 2 aparelhos = `low`, 3 = `medium` |
| `INPUT_REGULARITY`       | cadência do ponteiro regular demais para mão humana (Cv ≤ 3% = `high`, ≤ 8% = `medium`; exige ≥ 150 movimentos e média entre 1,5 e 200 ms) |
| `INPUT_DEVICE_CLONE`     | (aditivo) a mesma chave `VID/PID` mexeu o ponteiro vinda de ≥ 2 unidades físicas (clone do mouse) — `low`, `medium` só se as duas mexeram na mesma janela de 250 ms; nunca `high`. data: `chave`, `unidades`, `janelas_simultaneas` (ver v1.12 › `INPUT_DEVICE_CLONE`) |
| `CHEAT_PANEL`            | nota 0..10 da janela que fica por cima do jogo (`PanelRules`); ≥ 6 = `high`, ≥ 4 = `medium`, ≥ 2 = `low`, abaixo disso nada. data: `nota`, `cobertura_janela`, `motivos`, `classe`, `reabriu`, `varreduras`, `transparencia`, `click_through`, `captura`; e (aditivo) `painel` — objeto plano com `pontos`, `assinante`, `lista`, `transparencia_tipo`, `piso`, `acima_do_jogo`, `click_through_fonte`, `assinante_confere` (ver v1.12 › aprimoramentos) |
| `PCA_MATCH`              | o programa das assinaturas rodou e o rastro sobrou nos `Pca*.txt` mesmo com o `.exe` **já apagado** (janela `pca_window_hours`). data: `caminho`, `data_utc`, `fonte`, `apagado`, `assinante`, `status`; e (aditivo) `prefetch_cobre`, `produto`, `versao`, `mensagem`, `ocorrencias_pca`, `caminho_resolvido`, `caminho_sem_letra`, `unidades_conferidas` (ver v1.13 › aprimoramentos) — `apagado` agora considera as outras unidades |
| `PCA_DRIVER_BLOCKED`     | driver barrado pelo PCA (status 1 ou mensagem com "block"+"driver") — `medium`. data: `caminho`, `status`, `fonte`; e `data_utc` (já mandado desde a 1.11.0) e (aditivo) `produto`, `versao`, `mensagem` |
| `PCA_DISABLED`           | `DisablePCA=1` em `SOFTWARE\Policies\Microsoft\Windows\AppCompat` (HKLM/HKCU) — `medium`. data (aditivo): `onde` (`hklm`\|`hkcu`\|`hklm+hkcu`), `hklm`, `hkcu` |
| `AMCACHE_MATCH`          | nome de executável das assinaturas que está no `Amcache.hve`; casa por NOME (o hive grava caminho de dispositivo). data: `nome`, `caminho_amcache`, `ocorrencias`, `fonte`, `apagado`; e (aditivo) `ultima_gravacao_utc`, `idade_dias`, `fonte_log` |
| `EMULATOR_REG_CHANGED`   | valores do registro trocados entre duas varreduras (`HKCU\Control Panel\Mouse` + chaves de emulador + `UpperFilters`/`LowerFilters` das classes mouse/teclado) — `medium`. data: `valores_mudados`, `detalhes`, `chaves_emulador`, `regedit_recente`; e (aditivo) `dicas_emulador`, `software_mouse`, `so_ponteiro`, `filtros_entrada` |

Severidades: `info`, `low`, `medium`, `high`. A severidade de assinatura vem da política.

### `POST /api/ac/print`
Corpo = JPEG cru (`Content-Type: image/jpeg`), até **3 MB**, largura máxima **3840 px** (todos os monitores
lado a lado, cada um até 1600 px — ver "Prints e monitores").
Cabeçalhos: `X-AC-Boot: <boot_id>`, `X-AC-Reason: periodico|achado|pedido`.
→ `200 {"ok":true,"id":123}`

### `POST /api/ac/sair`
`{"boot_id":"…"}` quando o jogador fecha o app normalmente → o painel mostra "fechou o app".

Aditivo (app 1.14.0, ver "v1.16 · parte 3"): no botão **Desconectar este PC** o app manda o mesmo corpo com um campo
novo, `{"boot_id":"…","motivo":"desconectado"}`. O sair de sempre (menu da bandeja) continua **sem** `motivo` (o
corpo é byte a byte o antigo). Servidor antigo ignora o campo desconhecido.

## Política (`policy`)

```json
{ "version":"2026.12.01-1",
  "min_app_version":"1.0.0",
  "heartbeat_seconds":15, "scan_seconds":60, "print_minutes":3,
  "prefetch_min_files":10,
  "required_services":[{"name":"PcaSvc","label":"PcaSvc","severity":"high"}, … 8 serviços …],
  "watch_services":[{"name":"bam","label":"BAM","severity":"high"}],
  "module_allowlist":["gameoverlayrenderer","discordhook","graphics-hook","rtsshooks"],
  "games":[{"id":"superhero","name":"Super Hero","exe":["SuperHero.exe"]}],
  "suspicious_dirs":["\\AppData\\Local\\Temp\\","\\Downloads\\","\\Desktop\\"],
  "signatures":{
    "processes":[{"match":"cheatengine","label":"Cheat Engine","severity":"high"}],
    "windows":[{"match":"cheat engine","label":"Cheat Engine","severity":"high"}],
    "drivers":[{"match":"dbk64","label":"Driver do Cheat Engine","severity":"high"}],
    "modules":[{"match":"speedhack","label":"Speedhack","severity":"high"}],
    "devices":[{"match":"VID_2341","label":"Arduino","severity":"medium"}] } }
```
Comparação: sem diferenciar maiúsculas, **trecho contido** no nome do processo (sem `.exe`), no
título da janela, no nome do driver, no nome da DLL ou no nome do arquivo .pf / caminho do BAM.
`games[].exe` compara o nome do processo inteiro (com `.exe`), sem diferenciar maiúsculas.

Os 8 serviços obrigatórios (regra das ligas): `PcaSvc`, `DPS`, `DusmSvc` (Data Usage), `EventLog`,
`SysMain`, `SSDPSRV`, `CDPSvc`, `DiagTrack`.

## Mudanças da v1.1 (2026-12-01)

- `required_services[].severity`: gravidade quando o serviço está **desativado**; **parado** vale um nível
  abaixo (high→medium→low→info). Sem o campo, vale o comportamento da v1 (desativado high, parado medium).
- `watch_services`: serviços do sistema vigiados além dos 8 (mesmos códigos SERVICE_STOPPED/DISABLED,
  mesma regra de severidade). Não aparecem na tela do jogador nem no botão "Ativar serviços".
- `module_allowlist`: trechos (sem diferenciar maiúsculas) do nome da DLL que **nunca** geram
  `MODULE_MATCH`/`MODULE_SUSPICIOUS_DIR` (overlays de Steam, Discord, OBS, RivaTuner, vídeo).
- Novos códigos de achado na tabela acima. O servidor ignora códigos que não conhece.

## Prints e monitores (v1.1, 2026-12-01)

- Política: `print_only_in_game` (bool; ausente = false) e `print_minutes_in_game` (número). Com
  `print_only_in_game=true`, prints **periódicos** só acontecem com um jogo da política aberto, a cada
  `print_minutes_in_game` (ou `print_minutes` se ausente). Print por achado grave e por pedido da staff
  (`command:"print"`) acontecem sempre. Ao detectar que o jogo abriu, um print na hora.
- `heartbeat_seconds` padrão agora 10 (o "Print agora" da staff chega mais rápido).
- **Vários monitores**: o print junta TODOS os monitores no mesmo instante numa imagem só, lado a lado
  conforme o desktop virtual, cada um até 1600 px de largura, imagem final até 3840 px; JPEG até **3 MB**.
  Cabeçalho `X-AC-Monitors: <n>` no upload e campo `monitors` (inteiro) no sinal.
- `X-AC-Note: tela-preta` quando a captura saiu preta mesmo depois de tentar DXGI e GDI.
- Marca d'água no canto: "Hidra AC · jogador · dd/MM HH:mm:ss · jogo".

- `scan_seconds_in_game` (número): com jogo da política aberto, varredura completa nesse intervalo; ausente = `scan_seconds`. Na transição jogo fechado→aberto, varredura completa na hora. A conferência é sempre automática; o comando `rescan` da staff só antecipa.

## Serviços ligados automaticamente (2026-12-02)

- `auto_fix_services` (bool; ausente = false): com admin, o app religa sozinho todo serviço de `required_services` parado/desativado, na abertura e a cada varredura. Continua mandando `SERVICE_STOPPED`/`SERVICE_DISABLED` (evidência) e em seguida `SERVICE_RESTORED` (`info`; `medium` se não conseguiu religar).
- `SERVICE_TURNED_OFF_DURING_RUN` (`high`): serviço que estava ligado nesta execução foi desligado de novo (o app religa e relata, com o jogo aberto ou não no detail).
- `watch_services` não são religados, só relatados. Sem admin, nada é religado (fica o botão).

## Relatório de telagem (v1.2, 2026-12-02)

Relatório forense do PC, no estilo das ferramentas de telagem das ligas (JournalTrace, Prefetch, BAM…).
Só NOMES, caminhos, datas e tamanhos de arquivos de interesse — nunca o conteúdo de arquivos.

- Quando: na abertura do app (depois do pareamento), quando um jogo da política abre, e quando o
  sinal devolve `command:"report"` (pedido da staff). No máximo 1 a cada 2 min (exceto pedido).
- `POST /api/ac/relatorio` com `Content-Type: application/json` e `Content-Encoding: gzip` (corpo
  JSON comprimido). Até 4 MB comprimido / 40 MB descomprimido. Resposta `{"ok":true,"id":N}`.
- Formato (todas as listas opcionais; datas ISO UTC; `max` = teto de itens por seção):

```json
{ "boot_id":"…", "reason":"inicio|jogo|pedido", "generated_at":"2026-12-02T03:00:00Z",
  "window_hours":48, "game":"valorant|null",
  "sections":{
    "usn":[{"t":"…","name":"x.exe","path":"C:\Users\…\x.exe","reason":"FILE_DELETE|FILE_CREATE|RENAME_OLD_NAME|RENAME_NEW_NAME|DATA_OVERWRITE|CLOSE","vol":"C:"}],
    "prefetch":[{"name":"CHEATENGINE.EXE-1A2B3C4D.pf","exe":"CHEATENGINE.EXE","last_run":"…","runs":3}],
    "bam":[{"path":"\Device\HarddiskVolume3\…\x.exe","last_run":"…"}],
    "pca":[{"path":"C:\…\x.exe","t":"…"}],
    "recycle":[{"name":"x.exe","original":"C:\…\x.exe","deleted_at":"…","size":12345}],
    "downloads":[{"name":"x.zip","path":"…","t":"…","size":1}],
    "recent":[{"name":"x.lnk","target":"C:\…\x.exe","t":"…"}],
    "game_logs":[{"game":"fivem","name":"CitizenFX_log_….log","path":"…","t":"…","size":1}]
  },
  "truncated":{"usn":false} }
```

- `usn` (max 5000): todos os volumes NTFS fixos, janela `window_hours`, só extensões de interesse:
  exe, dll, sys, pf, bat, cmd, ps1, vbs, ahk, lua, py, jar, msi, scr, zip, rar, 7z; razões de criar,
  apagar, renomear e sobrescrever. Agrupar por (arquivo, razão) no mesmo minuto.
- `prefetch` (max 1024): todos os .pf (nome, executável, última execução pelo arquivo; `runs` se der
  para ler o .pf, senão omita).
- `bam` (max 2000), `pca` (max 2000, `C:\Windows\appcompat\pca\PcaAppLaunchDic.txt` e `PcaGeneralDb*.txt`),
  `recycle` (max 500, `$Recycle.Bin` de cada volume: arquivos `$I` dão nome original e data),
  `downloads` (max 500, pasta Downloads do usuário, só extensões de interesse, últimos 7 dias),
  `recent` (max 500, `%APPDATA%\Microsoft\Windows\Recent\*.lnk` com alvo de interesse, 7 dias),
  `game_logs` (max 200; pastas de log da política `game_log_dirs`, ex.: FiveM).
- Política nova: `report_window_hours` (48), `game_log_dirs`: `[{"game":"fivem","dir":"%LOCALAPPDATA%\FiveM\FiveM Application Data\logs"}]`.

## Assinaturas aprendidas: impressões digitais e strings (v1.3, 2026-12-02)

A staff marca um arquivo como cheat no painel → a assinatura entra na política → todos os apps
baixam (o `policy_version` do sinal muda) e passam a acusar o mesmo arquivo em qualquer PC,
mesmo renomeado. O servidor também confere sozinho cada impressão digital que chega.

- Política nova (além das listas da v1): `signatures.hashes:[{"sha256":"<hex>","label":"Mod menu X","severity":"high"}]`
  e `signatures.strings:[{"match":"aimbot_fov","label":"Mod menu X","severity":"high"}]`.
  As listas `processes/windows/drivers/modules/devices` também podem crescer pelo painel.
- O app calcula SHA-256 (com cache por caminho+tamanho+data, nunca o mesmo arquivo duas vezes por
  execução) de executáveis (exe, dll, sys, scr) de: processos abertos (o .exe de cada processo fora de
  `C:\Windows\`), drivers carregados (fora de `C:\Windows\System32\drivers` com assinatura Microsoft),
  DLLs do processo do jogo, e arquivos em Downloads, Área de Trabalho e `%TEMP%` (até 2 níveis, últimos
  7 dias). Teto: arquivos até 64 MB; no máximo 300 hashes novos por varredura; prioridade baixa.
- Assinatura digital: informe `signer` = nome do assinante (Authenticode, WinVerifyTrust +
  certificado) ou `""` se não assinado/inválido.
- `POST /api/ac/arquivos` `{"files":[{"sha256":"<hex>","name":"x.exe","path":"C:\…\x.exe","size":123,"signer":"","source":"process|driver|module|downloads|desktop|temp"}]}`
  (até 500 por envio; só hashes ainda não enviados nesta execução) → `{"ok":true,"accepted":N,"known":K}`.
- `HASH_MATCH` (severidade da assinatura): impressão digital igual a `signatures.hashes`. detail = caminho.
- `STRING_MATCH` (severidade da assinatura): texto de `signatures.strings` encontrado DENTRO de um
  executável do conjunto acima que NÃO tem assinatura digital (ou está em Downloads/Desktop/Temp).
  Busca ASCII e UTF-16LE, sem diferenciar maiúsculas, até 64 MB por arquivo, nunca em documentos,
  nunca na memória do jogo. detail = caminho + texto encontrado.

## v1.4 (2026-12-02): PC, parar análise, detecções por comportamento, dados estruturados e fontes

### Informações do PC
No 1º sinal de cada abertura, campo `pc`: `{"os":"Windows 11 Pro","build":"26100","cpu":"…","gpu":"…",
"ram_gb":32,"board":"fabricante modelo","bios":"…","resolution":"1920x1080 + 2560x1440","monitors":2,
"disk_gb":1000,"windows_user_is_admin":true}` (WMI/registro; omita o que não conseguir).

### Parar análise
A resposta do sinal traz `paused` (bool). Com `true`: pare varreduras, prints, telagens, envio de
arquivos e religamento de serviços; mantenha só o sinal. Volte ao normal quando vier `false`. Para o
jogador continua aparecendo "Protegido". (O servidor também descarta o que chegar enquanto parado.)

### Dados estruturados nos achados
Todo achado pode ter `data` (objeto plano, valores texto/número/bool, até 20 chaves, texto até 300):
nomes de campo em português minúsculo: `processo`, `pid`, `caminho`, `sha256`, `assinatura`
(`valida|invalida|nenhuma`), `assinante`, `elevado`, `acesso`, `alvo`, `captura`, `classe`, `titulo`,
`apis`, `motivo`. O servidor guarda e usa nas regras.

### Detecções novas
| code | etiqueta | quando |
|---|---|---|
| `INJECTOR_IMPORTS` | IMP | executável SEM assinatura válida cujas importações (tabela de import do PE, lida do arquivo) incluem o conjunto de injeção: OpenProcess + (VirtualAllocEx ou NtAllocateVirtualMemory) + (WriteProcessMemory ou NtWriteVirtualMemory) + (CreateRemoteThread ou NtCreateThreadEx ou RtlCreateUserThread ou QueueUserAPC ou SetThreadContext). `high` se em Downloads/Desktop/Temp ou rodando, senão `medium`. data: caminho, sha256, apis, assinatura |
| `MASQUERADE` | MSQ | processo/arquivo com nome de software conhecido (política `masquerade`) fora dos caminhos esperados OU sem a assinatura do fabricante esperado. `high`. data: processo, caminho, assinatura, assinante |
| `ELEVATED_PROCESS` | ELV | processo rodando elevado (integridade High/System) que normalmente não roda (política `elevated_watch`), ou qualquer processo elevado sem assinatura válida fora de `C:\Windows\` e `Program Files` (exceto Hidra, jogo e anti-cheats). `medium`; `high` se sem assinatura. data: processo, caminho, assinatura |
| `WINDOW_HIDDEN_FROM_CAPTURE` | — | janela visível com `GetWindowDisplayAffinity` = `WDA_EXCLUDEFROMCAPTURE` ou `WDA_MONITOR` (some de print/live). `medium`. data: processo, titulo, classe, captura=`escondida` |
| `OVERLAY_WINDOW` | — | janela topmost + layered/transparente (WS_EX_LAYERED e/ou WS_EX_TRANSPARENT) cobrindo ≥ 50% do monitor do jogo, de processo que não é o jogo nem overlay conhecido (`module_allowlist`/`overlay_allowlist`). `low`. data: processo, titulo, classe, captura |
| `GAME_HANDLE_ACCESS` | — | outro processo com handle aberto para o processo do jogo com direitos `PROCESS_VM_WRITE`, `PROCESS_VM_OPERATION`, `PROCESS_CREATE_THREAD` ou `PROCESS_ALL_ACCESS` (NtQuerySystemInformation SystemExtendedHandleInformation + comparar o objeto do processo; precisa de admin). Ignore csrss, lsass, svchost, o próprio Hidra, anti-cheats e allowlist da política. `medium`; `high` se sem assinatura válida. data: processo, caminho, acesso (`VM_WRITE|VM_OPERATION|…`), assinatura, alvo |
Política nova: `masquerade:[{"name":"winrar.exe","signer":"win.rar GmbH","paths":["\Program Files\WinRAR\\"]}]`,
`elevated_watch:["spotify.exe","discord.exe",…]`, `overlay_allowlist:["discord","steam","obs","nvidia",…]`,
`handle_allowlist:["steam","discord","obs","msiafterburner","rtss",…]`.

### Fontes novas no relatório de telagem (seções extras; mesmas regras de tetos)
`processos` [{processo,pid,caminho,sha256,assinatura,assinante,elevado,pai,inicio}] (max 600) ·
`janelas` [{processo,pid,titulo,classe,visivel,topmost,transparente,captura}] (max 800) ·
`acessos` [{processo,pid,caminho,alvo,acesso,assinatura}] (max 300) ·
`drivers` [{nome,caminho,assinatura,assinante,sha256}] (max 600) ·
`servicos` [{nome,exibicao,estado,inicio,caminho,assinatura}] (max 800) ·
`tarefas` [{nome,acao,gatilho,autor,escondida}] (max 500) ·
`autoruns` [{local,nome,comando}] (max 300) · `ifeo` [{programa,debugger}] (max 100) ·
`wmi` [{filtro,consumidor,comando}] (max 50) · `defender` [{tipo,valor,quando}] (max 300) ·
`eventos` [{log,id,quando,mensagem}] (max 500; ids 104,1102,7036,7045,4616,3079,1116,5001,5007) ·
`hosts` [{ip,host}] (max 300) · `programas` [{nome,versao,editora,instalado_em}] (max 800) ·
`certificados` [{loja,assunto,emissor,sha1}] (max 200, só raízes adicionadas fora das da Microsoft) ·
`userassist` [{programa,vezes,ultima}] (max 500) ·
`crashes` [{programa,quando,modulo}] (max 200) · `conexoes` [{processo,remoto,porta,estado}] (max 500) ·
`rede` [{adaptador,descricao,vpn}] (max 50) · `usb` [{id,nome}] · `pci` [{id,nome}] (max 300 cada) ·
`injecao` [{caminho,sha256,motivo,apis,assinatura}] (max 300).
Sem conteúdo de arquivos, sem linhas de comando completas (corte em 200 caracteres e tire o que parecer
token/senha: parâmetros com `token`, `password`, `key=`).
A seção `amcache` estava prevista mas **não é enviada** pelo app (a hive fica em uso pelo Windows e ler uma
cópia offline é caro); o servidor deve tratá-la como ausente.

**Listas de permissão exigem assinatura válida (app 1.6.0):** `overlay_allowlist`, `handle_allowlist` e
`module_allowlist` (nas janelas) só valem quando o exe do processo tem assinatura **válida**. Nome na lista sem
assinatura válida segue o fluxo normal do código e o achado leva `data.lista = "nome na lista, sem assinatura"`.
A assinatura só é conferida quando o nome bate com a lista (com cache). Os processos do sistema (csrss, lsass,
svchost…) e os anti-cheats continuam ignorados como antes. Em `masquerade`, `signer` vazio = não confere o
assinante e `paths` vazio = não confere a pasta (ex.: `svchost.exe` em `:\Windows\System32\` sem assinante = sem
achado). Assinaturas de texto (`signatures.*.match`) com menos de 4 caracteres são descartadas ao carregar a
política.

## v1.5 (2026-12-02): informações completas do PC

O campo `pc` do sinal vai no 1º sinal de cada abertura E de novo a cada 10 minutos (os horários de
início dos serviços mudam). Campos (omita o que não conseguir; textos curtos):
- `os` ("Windows 11 Pro"), `edition`, `build` ("26100.2605"), `install_date` (ISO, Win32_OperatingSystem.InstallDate),
  `last_boot` (ISO), `timezone`, `windows_user` (só o nome da conta local, sem domínio)
- `system_model` ("Dell Inc. Inspiron 15 3520", Win32_ComputerSystem Manufacturer + Model), `board`
  (Win32_BaseBoard Manufacturer + Product), `bios` (fabricante + versão + data), `system_uuid` (Win32_ComputerSystemProduct.UUID, texto)
- `cpu`, `cpu_cores`, `cpu_threads`, `ram_gb`
- `gpus`: [{`name` ("NVIDIA GeForce RTX 3070"), `vendor` ("NVIDIA"/"AMD"/"Intel"), `vram_gb` (use DXGI DedicatedVideoMemory
  ou o registro HardwareInformation.qwMemorySize — o AdapterRAM do WMI erra acima de 4 GB), `driver` (versão), `driver_date`}]
- `disks`: [{`model`, `size_gb`, `type` ("SSD"/"HDD"/"NVMe" via MSFT_PhysicalDisk MediaType/BusType)}]
- `screens`: [{`name` (nome do monitor via WmiMonitorID ou EDID), `resolution` ("2560x1440"), `hz`, `primary`}]; `resolution` (texto resumido) e `monitors` (contagem)
- `adapters`: [{`name`, `vpn` (true se TAP/Wintun/WireGuard/OpenVPN/NordLynx/ProtonVPN/Radmin/Hamachi/ZeroTier/Tailscale/
  Cloudflare WARP), `up`}]; `vpn` (true se algum adaptador VPN está ativo)
- `steam`: [{`id` (SteamID64), `name` (PersonaName), `last_login` (ISO)}] lidos de `Steam\config\loginusers.vdf`
  (caminho pelo registro HKCU\Software\Valve\Steam\SteamPath)
- `services_start`: [{`name`, `started` (ISO), `state`}] para System, Explorer, DPS, PcaSvc, SysMain, EventLog,
  DiagTrack, CDPSvc, DusmSvc, bam, Schedule (serviço → PID → hora de início do processo; com svchost compartilhado
  use a do processo que hospeda; Explorer = explorer.exe da sessão)
- `scan_ms`: duração da última varredura completa

## v1.6 (2026-12-02): menu escondido (app 1.4.0)

### Comando `teste-menu`
O sinal pode devolver `command:"teste-menu"` (só quando a staff pede no painel; o app nunca faz sozinho;
ignorado com `paused:true`; um por vez). Com o jogo da política aberto, o app:
1. mostra na bandeja "A organização fez um teste de menu";
2. traz a janela do jogo para a frente, lista as janelas de topo e manda um print com
   `X-AC-Reason: pedido` e `X-AC-Note: teste-menu: antes`;
3. para cada tecla de `policy.menu_probe_keys`: aperta a tecla (KEYDOWN+KEYUP na mesma chamada; a soltura
   é garantida mesmo em erro), espera 700 ms, lista as janelas, tira o print, aperta a mesma tecla de novo
   para fechar, envia o print com `X-AC-Reason: pedido` e `X-AC-Note: teste-menu: <tecla>`, espera 400 ms e
   tira uma miniatura de conferência (não enviada);
4. compara cada tecla com o "antes" e manda o achado `MENU_PROBE`.

Prints por teste: 1 + nº de teclas (7 com o padrão). Com o jogo fechado, só vem `MENU_PROBE` `info`
"jogo fechado: teste não feito". As teclas do próprio Hidra não contam como `INPUT_INJECTED`.
Limite conhecido: não dá para saber se o jogador está digitando no chat do jogo naquele instante.

| code | quando |
|---|---|
| `MENU_PROBE` | `high` se, depois de alguma tecla, surgiu janela visível nova (ou mudou visível/afinidade/layered/tamanho > 10 px) de **outro** processo (não o jogo, nem o pai confiável dele, nem exe da pasta do jogo — app 1.6.0) sem assinatura válida ou escondida da captura. `medium` (app 1.6.0; antes `high`) se só a área do monitor do jogo (miniatura de 160 px, pixel muda quando um canal varia > 32) mudou > 3% e voltou (< 1,5%) quando a tecla foi apertada de novo. Senão `info` (detail "nada apareceu (N tecla(s))"). Tecla com `sem_foco:true` (o jogo não estava em primeiro plano; a tecla não foi apertada) não conta. |

`data` do `MENU_PROBE` (exceção ao "objeto plano" da v1.4: tem lista):
```json
{"keys":[{"key":"Insert","diff_pct":8.4,"closed_diff_pct":0.3,
  "new_windows":[{"pid":4321,"exe":"x.exe","titulo":"…","classe":"ImGui Platform","assinatura":"nenhuma",
                  "captura":"escondida","retangulo":"0,0,1920x1080"}],
  "changed_windows":[…]}]}
```
No máximo 10 janelas por lista e 10 teclas. Desde o app 1.6.0 cada item de `keys` pode trazer `sem_foco:true`
e cada janela traz `caminho` (exe do dono).

### Política
`menu_probe_keys`: lista de teclas. Desde o app 1.6.0 só valem teclas que não escrevem no chat:
`Insert`, `Home`, `End`, `Delete`, `PageUp`, `PageDown`, `F1`…`F12`, `RightShift`, `RightCtrl`, `RightAlt`,
`Pause`, `ScrollLock`. Letras, dígitos, `Tab`, `CapsLock`, `Numpad*`, Shift/Ctrl esquerdos, `F13`…`F24` e
desconhecidas são descartadas; ausente/vazia = `["Insert","Home","End","Delete","F8","RightShift"]`;
no máximo 10.

### Reforços em códigos existentes (sem códigos novos; mesma `overlay_allowlist`)
- `OVERLAY_WINDOW` `high`: janela visível de classe ImGui/GLFW (`ImGui Platform`, `Dear ImGui`, `GLFW30`)
  de processo sem assinatura válida, ou `CEF-OSC-WIDGET`, fora de `module_allowlist`/`overlay_allowlist`
  (label "Janela de menu (ImGui/GLFW/CEF)"). A regra antiga (topmost + layered cobrindo ≥ 50%) segue `low`.
- `WINDOW_HIDDEN_FROM_CAPTURE`: `high` se o processo não tem assinatura válida ou está em `\Temp\` ou
  `\Downloads\`; senão `medium`. data ganhou `caminho`, `assinatura`, `assinante`, `retangulo`, `afinidade`.
- Os dois: no máximo um aviso por processo+classe a cada 30 min (enquanto a janela continua aberta o app
  repete o mesmo achado, que não é reenviado).

### Prints
- `X-AC-Hidden-Windows: <n>` quando há janela visível escondida da captura no momento do print.
- `X-AC-Note`: `tela-preta` ou `teste-menu: <tecla>` (até 40 caracteres de `[A-Za-z0-9_ :.-]`).

## v1.7 (2026-12-02): congelamento, queda de conexão e limites (app 1.5.0)

### Códigos novos
| code | quando |
|---|---|
| `APP_SUSPENDED` | `high`. Um vigia bate a cada 1 s numa thread própria. Entre duas batidas passaram > 20 s em `GetTickCount64` (conta o sono) E em `QueryUnbiasedInterruptTime` (não conta o sono) = o PC estava acordado e o processo do Hidra foi congelado (Suspend no Process Hacker/pssuspend). Se só o primeiro saltou, o PC dormiu/hibernou: nada é enviado. label "Processo do Hidra AC ficou congelado N s"; data `{gap_s, game_open, sleep:false}`. Enviado quando o processo volta. |
| `HEARTBEAT_GAP` | `info`. Os envios falharam (rede, 429 ou 5xx) por > 45 s (tempo acordado) sem congelamento no meio. Enviado quando a conexão volta. label "Sem conexão por N s"; data `{gap_s, failures, last_error}`. |

### Fila em disco
Achados que não conseguiram ser enviados (rede/429/5xx, ou enquanto o app espera para tentar de novo) vão
para `%ProgramData%\HidraAC\pendentes.json` (pasta só de Administradores/SYSTEM; no máximo 1000, descarta os
mais antigos) e são reenviados em lotes de 50 quando um envio dá certo, inclusive na próxima abertura (com o
`boot_id` novo; `observed_at` continua o original). Erros 4xx que não sejam 429 não vão para a fila.
Desde o app 1.6.0: um lote da fila recusado com 4xx (não 429) 3 vezes seguidas sai da fila e é guardado em
`%ProgramData%\HidraAC\rejeitados.json` (para a fila não travar); a contagem de recusas fica no disco.

### Espera entre tentativas e limites
- Depois de rede/429/5xx: espera 5, 10, 20, 40, 60, 60… s (teto 60). Nessa espera só o sinal sai (no ritmo
  `max(heartbeat_seconds, espera)`); prints e telagens são pulados, achados vão para a fila e arquivos ficam
  pendentes.
- Tetos do app por hora (abaixo dos do servidor: 120 prints, 400 achados novos, 12 telagens, 20.000 arquivos
  distintos por PC): 100 prints somando todos os motivos (os automáticos — periódico e achado — no máximo 70,
  sobrando espaço para os pedidos da staff e o teste de menu), 300 achados, 10 telagens, 15.000 arquivos
  distintos por execução. Conta de uma hora pesada: 30 periódicos (1 a cada 2 min em jogo) + 4 testes de menu
  (7 prints cada) + 10 de achado + 10 pedidos = 78.

### Prints
`X-AC-Note`: até 40 caracteres de `[A-Za-z0-9_ :.-]` (o app troca o resto por `-` e corta).

## v1.8 (2026-12-02): menos alarme falso e app mais duro (app 1.6.0)

Sem códigos nem rotas novos. O que muda para o servidor:

### Sinal (`POST /api/ac/sinal`)
- `scan_errors` (int): verificações que falharam + erros por arquivo na última varredura (PE truncado, arquivo
  em uso…). Não é achado; serve para a staff ver um PC que "não consegue" varrer.
- `counters` (opcional): enviados/aceitos desde a abertura do app, por tipo:
  ```json
  {"counters":{"achados":{"sent":12,"acked":12},"prints":{"sent":30,"acked":29},
               "arquivos":{"sent":400,"acked":400},"relatorios":{"sent":1,"acked":1}}}
  ```
  `sent` conta cada tentativa (itens), `acked` só o que o servidor aceitou. Diferença grande = perda no caminho.
- `hwid` vai junto com `pc` (ver "Identificação da máquina").

### Respostas
- 401/403/426 só valem com `error` `revoked`/`banned`/`outdated` no JSON (ver "Autenticação", item 7).
- Timeout por chamada: 10 s nas rotas JSON, 120 s em `/print` e `/telagem`. Timeout de upload não conta como
  falha do sinal.
- Desatualizado (426) confere `GET /api/ac/politica` a cada 60 s e volta sozinho quando o servidor baixar
  `min_app_version`.

### Mudanças em códigos existentes
| code | o que mudou |
|---|---|
| `APP_SUSPENDED` | `high` só se o jogo estava aberto no intervalo; sem jogo = `info` (Modern Standby) |
| `SERVICE_TURNED_OFF_DURING_RUN` | só com 2 amostras seguidas desligado; lista do Windows indisponível = nenhum achado de serviço naquela varredura |
| `MENU_PROBE` | só janela de outro processo é `high`; imagem que mudou e voltou = `medium`; `keys[].sem_foco`, janelas com `caminho` (ver v1.6) |
| `OVERLAY_WINDOW` | overlays conhecidos embutidos (NVIDIA, Discord, Steam, Game Bar, OBS `obs64/obs32`, RTSS/Afterburner, Medal, Overwolf, AMD) somados à `overlay_allowlist`, valendo só com assinatura válida. `CEF-OSC-WIDGET` assinado = `low`, sem assinatura = `high`. ImGui/GLFW sem assinatura = `high` sobre o monitor do jogo, `medium` fora dele |
| `GAME_HANDLE_ACCESS` | ignora o pai/launcher confiável do jogo (assinado ou na pasta do jogo, iniciado antes do jogo) e exes da pasta do jogo; `handle_allowlist` só com assinatura válida; data ganhou `assinante` e, quando o nome estava na lista sem assinatura, `lista` |
| `MODULE_SUSPICIOUS_DIR` | ignora DLL da pasta do exe do jogo e DLL com assinatura válida; data ganhou `assinatura`, `assinante` |
| `WINDOW_MATCH` | dono navegador (Chrome, Edge, Firefox, Opera, Brave) ou Discord com assinatura válida = `low` (título de aba/canal) |
| `DRIVER_SERVICE_INSTALLED` | assinado = `medium`, sem assinatura válida = `high`; data `servico`, `caminho`, `assinatura`, `assinante` |
| `TIME_CHANGED` | ignora salto < 2 s e origem vazia/kernel |
| `MASQUERADE` | `signer` vazio = não confere assinatura (só a pasta) |
| `SELF_TAMPER` | também DLL estranha no processo do Hidra; `%TEMP%\.net` não é mais isento (o app não extrai nada) |

`data.lista = "nome na lista, sem assinatura"`: aparece em `OVERLAY_WINDOW` e `GAME_HANDLE_ACCESS` quando o nome
estava numa lista (embutida, `overlay_allowlist`, `module_allowlist` ou `handle_allowlist`) mas o exe não tem
assinatura válida.

### Política
- Assinaturas de texto (`signatures.*.match`) com menos de 4 caracteres são descartadas.
- `menu_probe_keys` só aceita as teclas listadas na v1.6.
- `auto_fix_services` (e o botão "Ativar") só mexe nos 8 serviços obrigatórios embutidos no app.

### Instalação e pasta de dados
- Na primeira execução elevada fora de `%ProgramFiles%\HidraAC\`, o app copia o próprio exe para
  `%ProgramFiles%\HidraAC\HidraAC.exe` e relança de lá com os mesmos argumentos (nunca rebaixa uma versão
  instalada mais nova). A tarefa de iniciar com o Windows aponta para lá, com o caminho entre aspas.
- `%ProgramData%\HidraAC` só é criada elevada, dono Administradores, ACL protegida (só Administradores/SYSTEM);
  pasta ou subpasta que seja reparse point (junction/symlink) é recusada. Fila: `pendentes.json` e
  `rejeitados.json` (ver v1.7).
- O exe publicado não extrai DLL nenhuma para `%TEMP%`; DLLs do sistema só são carregadas de `System32`.

## v1.9 (2026-12-02): teste de menu coberto e sem aviso (app 1.7.0)

Sem códigos nem rotas novos. Só o comando `teste-menu` muda (o resto da v1.6 continua valendo).

### O que o jogador vê
- **Nenhum aviso.** O balão "A organização fez um teste de menu" da v1.6 (passo 1) saiu.
- Durante as teclas, o monitor onde está o jogo fica coberto por uma tela do Hidra (preta/vermelha, logo da
  Hidra, "Conectando o computador ao sistema..." e um anel girando). É a única coisa que ele vê.

### Cobertura
- Janela de tela cheia do monitor do jogo, `WS_EX_NOACTIVATE | WS_EX_TOPMOST | WS_EX_TOOLWINDOW`, mostrada com
  `SW_SHOWNOACTIVATE` e `SetWindowPos(HWND_TOPMOST, SWP_NOACTIVATE)`: **não tira o foco do jogo**; as teclas do
  teste continuam chegando ao jogo e a qualquer menu de cheat. Clique nela também não ativa (`MA_NOACTIVATE`).
- **Fica fora dos prints e da comparação**: `SetWindowDisplayAffinity(WDA_EXCLUDEFROMCAPTURE = 0x11)` é aplicada
  antes de a janela aparecer e conferida com `GetWindowDisplayAffinity`. Os prints mostram o que está embaixo
  (o jogo e o menu, se abrir). Windows sem esse recurso (antes do Windows 10 2004, build 19041), chamada que
  falhou ou afinidade lida diferente de 0x11 = **a cobertura não aparece** e o teste segue normal.
- Janelas do próprio Hidra (a cobertura incluída) nunca contam como "janela nova/mudada", nem em
  `X-AC-Hidden-Windows`.
- Se o jogo perder o primeiro plano ou minimizar com a cobertura na tela (ex.: tela cheia exclusiva), o app tira a
  cobertura, devolve o jogo para a frente e continua o teste sem ela (fica no log do PC).

### Bloqueio de mouse/teclado
- Durante o teste o app chama `BlockInput(TRUE)` (precisa de administrador) numa thread própria; as teclas do teste
  (SendInput) e o `BlockInput(FALSE)` saem dessa mesma thread (com o bloqueio ligado só ela consegue mandar tecla).
- **Teto de 30 s**: passou disso, mouse/teclado e a cobertura são liberados mesmo que o resto do teste esteja
  preso; o teste continua sem bloqueio. Também libera no fim normal, em erro, quando o app fecha e quando a
  thread morre. Se a thread do bloqueio travar e ele continuar ligado 3 s depois do teto, o processo do Hidra é
  encerrado (a tarefa "Hidra AC Guarda" reabre). Ctrl+Alt+Del continua funcionando (é do Windows).
- `BlockInput` falhou (sem administrador): o teste segue sem bloqueio.

### Prints
- Continua **1 print por tecla** de `menu_probe_keys` com `X-AC-Reason: pedido` e `X-AC-Note: teste-menu: <tecla>`,
  mais o `teste-menu: antes`. Desde o app 1.7.0 a tecla com `sem_foco:true` também tem print (mostra o que estava
  na frente). Os prints são tirados na hora e **enviados depois** que o jogador volta a ter o controle (o
  bloqueio dura só o tempo das teclas); a ordem de chegada é a mesma.

### `data` do `MENU_PROBE` (campos novos)
| campo | valores |
|---|---|
| `cobertura` | `"mostrada"` (o teste todo), `"desligada"` (apareceu e saiu no meio: o jogo perdeu o foco/minimizou, ou bateu o teto de 30 s), `"sem_cobertura"` (não apareceu: Windows sem `WDA_EXCLUDEFROMCAPTURE`, monitor do jogo desconhecido ou erro) |
| `bloqueio` | `"ativo"` (mouse/teclado bloqueados até o fim), `"teto_30s"` (o teto soltou antes do fim), `"sem_bloqueio"` (`BlockInput` falhou) |

```json
{"keys":[{"key":"Insert","sem_foco":false,"diff_pct":8.4,"closed_diff_pct":0.3,"new_windows":[],"changed_windows":[]}],
 "cobertura":"mostrada","bloqueio":"ativo"}
```
O "jogo fechado: teste não feito" (`info`) continua sem `data`.

## v1.10 (2026-12-02): aviso de banimento para os outros PCs (app 1.8.0)

Por 10 min depois de um banimento de conta (e enquanto ele não for tirado), a resposta do `POST /api/ac/sinal`
de **todo PC conectado, menos os da conta banida**, ganha `ban_notice` (só o banimento mais recente):

```json
{"next_seconds":10,"policy_version":"…","command":null,"paused":false,
 "ban_notice":{"id":42,"name":"Caio","reason":"Aimbot na semifinal","at":"2026-12-02T13:00:00.000Z",
   "message":"Todos os jogadores: voltem ao Discord para a análise."}}
```

O app mostra **uma vez por `id`** (por abertura do app) um aviso pequeno no canto inferior direito do monitor
principal: vermelho, por cima do jogo **sem tirar o foco**, com som curto, nome, motivo e `message`. Fecha sozinho
em 10 s (ou no clique). Fica fora dos prints (afinidade de captura, como a cobertura do teste de menu). Não aparece
se o próprio PC estiver na tela de banido. App antigo ignora o campo. Jogo em tela cheia exclusiva pode esconder o aviso.

## v1.11 (2026-12-02): análise da staff, queda do Hidra, cabo de pânico e limpeza em rajada (app 1.9.0)

Contra o "bypass" de um clique / cabo USB / tomada puxada. Princípio: a prova não fica no PC do jogador (prints a
cada minuto e achados vão na hora para o servidor); quando o Hidra cai, o **jeito** como caiu vira sinal para a staff.
Nada bane sozinho.

**Modo análise.** No perfil do jogador (`/admin/hidra`, aba Ações) a staff liga "Iniciar análise" (30 min; pedir
print/telagem/varredura estende 20 min; banir alguém estende 15 min para os outros PCs online). Enquanto durar, a
resposta do `POST /api/ac/sinal` traz `"review":true` e o app: varre a cada **10 s**, tira print **a cada 1 min mesmo
sem jogo** (e um na hora em que a análise começa), manda sinal a cada **15 s** no máximo. O jogador não vê nada diferente.
Servidor: Hidra que fecha pelo menu durante a análise → `APP_CLOSED_IN_REVIEW` (grave); que some sem fechar →
`APP_SILENT_IN_REVIEW` (grave).

**Diário da sessão** (`%ProgramData%\HidraAC\sessao.dat`, DPAPI, gravação atômica). Gravado ao abrir, a cada 10 s
("vivo", com jogo/análise), quando um aparelho USB sai, quando o Windows encerra a sessão e ao fechar pelo menu.
Na abertura seguinte o app lê os eventos do Windows desde o último "vivo" (System 41/6008/1074/6005/6006/12/13,
Application 1000/1026 do próprio HidraAC.exe) e manda no 1º sinal (até um sinal desta abertura ser aceito):

```json
"prev_run":{"boot_id":"…sessão anterior…","ended":"killed","last_beat_at":"2026-12-02T14:00:00Z",
  "game":true,"review":true,"by":"C:\\Windows\\system32\\shutdown.exe (PC)","kind":"desligar",
  "usb":[{"at":"2026-12-02T13:59:58Z","name":"HID 046D:C52B","id":"HID\\VID_046D&PID_C52B\\…"}],"missing":false}
```

`ended`: `clean` (menu, `reason` "sair"; Windows desligou, `reason` "windows"; saiu da conta, "sessao"; trava do
próprio Hidra, "hidra") · `killed` (Windows seguiu ligado e o processo sumiu) · `crash` (erro do próprio app) ·
`power` (evento 41/6008: tomada, botão, queda de energia) · `shutdown` (evento 1074 até 2 min depois do último vivo;
`by` = quem pediu, `kind` reiniciar|desligar) · `unknown` (eventos ilegíveis / diário corrompido). Com a Inicialização
Rápida o contador de tempo ligado não zera; por isso os eventos de parada/partida também contam. `missing:true` = PC
pareado e o diário sumiu. Sessão que nunca chegou ao servidor (sem internet) repassa o relato de antes.

Servidor (só se a sessão anterior era app ≥ 1.9.0 e não chegou `sair`): `APP_KILLED`, `PC_POWER_CUT`, `PC_SHUTDOWN`
(script/linha de comando sobe um nível), `APP_CRASHED` (info), `APP_TRACE_MISSING` (diário sumiu/trocado) e
`USB_PANIC` (aparelho USB removido até 60 s do último vivo antes da queda). Mais graves durante a análise ou com jogo.

**USB ao vivo.** O app recebe `WM_DEVICECHANGE` (remoção de USB/HID/pendrive) na hora; grava no diário antes de
qualquer coisa. Durante a análise manda `USB_REMOVED_IN_REVIEW` (médio) e tira print.

**Cabo de pânico configurado** (`DEADMAN_TRIGGER`, a cada 10 min): tarefa agendada (fora de `\Microsoft\`) ou
assinatura WMI permanente disparada por aparelho entrando/saindo (Kernel-PnP, DriverFrameworks, Win32_USBHub…) que
roda comando destrutivo (shutdown, taskkill, wevtutil, fsutil, cipher, sdelete, del…) → grave; que roda script → médio;
ferramenta conhecida (BusKill, usbkill, usbdeath) → grave. Gatilho de aparelho que só abre programa não conta.

**Limpeza em rajada** (`CLEANUP_BURST`): duas ou mais limpezas diferentes em 10 min (registros apagados, USN recriado,
Prefetch zerado/desligado, serviço de registros reiniciado, hora mudada, serviço obrigatório desligado/congelado,
programa de limpeza aberto) viram um achado só (grave na análise ou com jogo; médio fora). A 1ª varredura é a linha
de base. No servidor, qualquer limpeza com hora dentro da janela de análise vira grave com "Durante a análise:".

## v1.12 (2026-12-04): painel de cheat e hardware externo que controla o jogo (app 1.10.0)

Duas famílias de cheat eram indistinguíveis: **menu de software emulado** (janela ImGui/GLFW/CEF, tool window,
some do print) e **ESP de hardware externo** (janela transparente ao clique cobrindo o monitor inteiro).
Além disso, o hook global de teclado/mouse só enxerga injeção de software: Arduino, KMBox, Cronus/XIM, Titan Two
e DMA nem aparecem na máquina (teclado de conversor às vezes não é nem enumerado como teclado).

### `CHEAT_PANEL` (código novo) — nota por janela, não por classe

`WindowCaptureCheck` monta a evidência de cada janela visível de fora do Hidra e do jogo (`PanelEvidence`):
processo, caminho do exe, status de assinatura, se o nome está em `overlay_allowlist`/`module_allowlist` **com
assinatura válida**, se o exe está fora das pastas de confiança (`suspicious_dirs`; ilegível conta como fora),
quanto do monitor do jogo a janela cobre, se o dono é da família do jogo, e o estilo extra (`WindowStyles`:
`Topmost`, `ToolWindow`, `NoActivate`, `Transparent`, `Layered`, alpha, `DWMWA_CLOAKED`).

Pontos (`PanelRules.Score`, teto 10):

| Pista | Pontos |
|---|---|
| classe de menu (ImGui/GLFW/CEF/SDL_app) | +3 |
| assinatura `invalida`/`nenhuma` | +2 |
| exe fora das pastas do sistema/jogo (ou ilegível) | +2 |
| janela flutuante fora da barra de tarefas (topmost + toolwindow/noactivate) | +2 |
| o clique atravessa a janela (`WS_EX_TRANSPARENT`, ou `WindowFromPoint` devolvendo outra janela no centro) — ESP | +1 |
| cobre ≥ 50% do monitor do jogo | +1 |
| semitransparente (layered com alpha ≤ 200) | +1 |
| abriu e fechou durante a partida | +1 |
| nome na allowlist **com** assinatura válida | −4 |
| processo da família do jogo (launcher, DLL de overlay) | −3 |

Cortes: `HighAt = 6` → `high`, `MediumAt = 4` → `medium`, `LowAt = 2` → `low`, abaixo disso **não sai nada**
(`Severity` devolve `null`). O Discord/Steam/NVIDIA assinado fecha em 2 pontos e some do alerta.

Identidade do painel = **pid + classe de janela** (`PanelTracker`): o título muda demais (aba, pontuação) e
identificava errado. Quem some numa varredura e volta conta uma nova aparição = `reabriu:true` (+1 ponto);
esta rodada `data.varreduras` diz em quantas varreduras a janela já apareceu.

`data` do achado: `nota` (`"9/10"`), `cobertura_janela` (`"72%"` ou `fora_do_monitor`), `motivos` (os motivos em
português, separados por `; `), `classe`, `titulo`, `processo`, `pid`, `caminho`, `assinatura`, `assinante`,
`captura`, `transparencia` (`"70%"`, `chave_de_cor`), `click_through`, `reabriu`, `varreduras`, `retangulo`.
detail: `"Menu VIP" (cheat.exe): nota 9/10, cobre 100%`.

Quando a nota acusa sai `CHEAT_PANEL` e os caminhos antigos de `OVERLAY_WINDOW` (classe ImGui/CEF/genérico) ficam
para o resto do que o painel não cobre (janela escondida da captura continua `WINDOW_HIDDEN_FROM_CAPTURE`).

#### `CHEAT_PANEL` — aprimoramentos (aditivos)

Nenhum código, campo ou severidade existente mudou de nome ou de tipo; o servidor que não conhece o que segue
simplesmente ignora.

- **Escondida da captura sai junto do painel.** Janela com `WDA_EXCLUDEFROMCAPTURE`/`WDA_MONITOR` volta a gerar
  `WINDOW_HIDDEN_FROM_CAPTURE` (mesma severidade e mesmos campos de antes) **também** quando a mesma janela vira
  `CHEAT_PANEL` — como este documento já dizia. O `CHEAT_PANEL` continua tirando só o `OVERLAY_WINDOW` (classe e
  genérico) da mesma janela. Regra única em `PanelRules.Decide`.
- **Piso de classe.** `CHEAT_PANEL` nunca sai abaixo do `OVERLAY_WINDOW` por classe que a mesma janela daria
  (`FalseAlarmRules.ClassSeverity`: ImGui/GLFW sem assinatura sobre o monitor do jogo = `high`, CEF sem assinatura
  = `high`, CEF assinado = `low`). Ex.: ImGui sem assinatura em `D:\Ferramentas` tem nota 5 (`medium`) e sai `high`.
  O piso só vale quando a nota já acusou; a nota e o detail não mudam. Quando o piso subiu a severidade:
  `data.painel.piso = "classe"`. Overlay da lista com assinatura conferida não tem piso.
- **Componente do Windows.** Janela *cloaked* (`DWMWA_CLOAKED`, o DWM não pinta) não vira `CHEAT_PANEL` (segue o
  caminho antigo, igual). Exe dentro da pasta do Windows, assinatura válida e assinante com "Microsoft" desconta
  **−3** (`componente_windows`, motivo "componente do Windows assinado pela Microsoft") **só** quando a janela não
  tem cara de overlay: sem clique atravessando (estilo ou inferido), sem semitransparência, sem `WS_EX_LAYERED` e
  sem classe de menu. A barra de tarefas (`Shell_TrayWnd`, nota 2 → `low` em todo PC) cai para 0; overlay
  sequestrado dentro do explorer continua com a nota inteira.
- **Ordem das janelas (z-order).** A cobertura (+1, "cobre X%") e o clique atravessando **inferido**
  (`WindowFromPoint`) só contam com a janela **acima do jogo** (topmost, ou índice menor que o do jogo na ordem do
  `EnumWindows`; ordem desconhecida = regra antiga). O inferido também exige a janela habilitada e a janela
  atingida **abaixo** dela. `WS_EX_TRANSPARENT` do estilo original vale sempre. Um Chrome maximizado atrás do jogo
  deixa de dar `low`. `data.click_through` mantém o sentido de antes; em `data.painel`: `acima_do_jogo` (bool) e
  `click_through_fonte` (`estilo` | `inferido` | `nao`).
- **Assinante conferido.** O desconto de lista (−4) do painel, para nome que bate na lista **embutida**, exige o
  assinante esperado: `discord` → Discord; `steam`/`gameoverlayui` → Valve; `nvcontainer`, `nvidia share`,
  `nvidia overlay`, `nvoawrappercache`, `nvsphelper`, `geforce` → NVIDIA; `gamebar`, `xboxgamebar`,
  `gamebarftserver`, `xboxpcappft` → Microsoft; `amdrsserv`, `amdow`, `radeonsoftware`, `amddvr`, `atieclxx` →
  Advanced Micro Devices; `overwolf` → Overwolf. Assinante `Microsoft Windows (catálogo)` sempre confere. OBS, RTSS,
  Afterburner, `encoderserver` e Medal ficam sem mapeamento (regra de antes). `overlay_allowlist`/`module_allowlist`
  da política seguem a regra de antes, e o caminho antigo de `OVERLAY_WINDOW` não mudou. Só tira desconto, nunca
  soma ponto: `discord-helper.exe` assinado por outra empresa com janela ImGui flutuante = nota 5 (`medium`) em vez
  de 1. Em `data.painel`: `assinante` e `assinante_confere` (bool, só quando o nome bateu no mapeamento).
- **Anti-spam por severidade.** A chave do anti-spam do painel inclui a severidade final (`panel:low|medium|high`):
  uma subida de `medium` para `high` chega ao site na hora, em vez de esperar 30 min. Máximo de 3 `CHEAT_PANEL`
  por janela a cada 30 min; a janela de 30 min e as outras chaves não mudaram.
- **Identidade com o início do processo.** `PanelTracker` usa `pid + início do processo + classe`: pid reaproveitado
  não herda o `reabriu`. Memória limitada: entrada ausente há mais de 6 h sai; acima de 2000 entradas saem as
  ausentes mais antigas (presente nunca sai).
- **`data.painel`** (uma chave nova; com as 4 da fase da partida o achado fecha nas 20 do protocolo). Objeto plano,
  só chaves com valor:

  | chave | o que é |
  |---|---|
  | `pontos` | texto `chave:+N` separado por vírgula, a soma (teto 0..10) é a nota. Chaves: `classe_menu`, `sem_assinatura`, `fora_pastas`, `flutuante`, `clique_atravessa`, `cobre_monitor`, `semitransparente`, `reabriu`, `lista_assinada`, `familia_jogo`, `componente_windows` |
  | `assinante` | nome do assinante do exe |
  | `lista` | `nome na lista, sem assinatura` quando o nome está na lista sem assinatura válida |
  | `transparencia_tipo` | `nenhuma` (sem `WS_EX_LAYERED`), `por_pixel` (layered sem atributo legível, típico de overlay desenhado), `alpha`, `chave_de_cor`, `sem_atributo` (layered lida sem alpha nem chave) |
  | `piso` | `classe` quando o piso subiu a severidade |
  | `acima_do_jogo` | bool |
  | `click_through_fonte` | `estilo`, `inferido` ou `nao` |
  | `assinante_confere` | bool, só para nome mapeado acima |

  `data.cobertura_janela` e o "cobre X%" dos motivos saem sempre como `72%` (sem espaço), em qualquer cultura do PC.

### `INPUT_SECOND_DEVICE` (código novo) — Raw Input

O Hidra registra `WM_INPUT` (`RIDEV_INPUTSINK`, `RIM_TYPEMOUSE`/`RIM_TYPEKEYBOARD`) na thread de entrada e resolve
`hDevice` → caminho do dispositivo → chave `VID_xxxx&PID_yyyy` (`DeviceClasses.PhysicalKey`; cai para `VEN_` quando
é PCI). `InputActivityLog.Drain()` zera a cada varredura: **cada varredura só fala do trecho novo**.
Com o jogo em foco, `HardwareInputRules`: só aparelhos que **mexeram o ponteiro** contam; se algum bate com
`signatures.devices` a severidade vem da política; sem assinatura, 2 aparelhos = `low`, 3 = `medium`
(touchpad + mouse fica em `low`, não vira alarme falso).

Assinaturas de aparelho embutidas subiram de 6 para **13**: `VEN_10EE&DEV_0666` (pcileech) e `VEN_10EE`,
`VID_2508` (Cronus/Titan) + `VID_2508&PID_0032` (Titan Two, trecho mais longo vence), `VID_2341` (Arduino),
Teensy `VID_16C0&PID_047E/0482/0487/0478`, `VID_1209` (pid.codes/KMBox), `VID_1A86` (CH340/CH9102),
`VID_239A` (Adafruit, `low`) e `VID_2E8A` (RP2040/RP2350). O servidor manda as suas em `policy.signatures.devices`
e substituem a lista embutida.

`data`: `quantidade`, `aparelhos` (`"VID_258A&PID_002A, VID_2508&PID_0032 (Titan Two…)"`), `chaves`. Em `counters`
do sinal: `input_raw` (monitor ligado), `aparelhos_entrada`, `cadencia_amostras`, `input_hook`.

#### Raw Input — aprimoramentos (aditivos, ramo aprimora-drael)

Nenhum campo ou código existente mudou de nome, tipo ou severidade; só entram campos e counters novos.

- **O `WM_INPUT` agora é lido de verdade.** O laço da thread de entrada passa a chamar `DispatchMessageW` (antes a
  janela nunca recebia o `WM_INPUT`) e o evento é lido com `GetRawInputData(RID_INPUT)` — o `lParam` é um handle
  `HRAWINPUT`, não um ponteiro. O parser puro (`RawInputParser.Parse`) usa o cabeçalho de `8 + 2×ponteiro` bytes
  (24 no x64): `hDevice` em +8, `RAWMOUSE.usFlags` em +0, `usButtonFlags` em +4, `lLastX` em +12, `lLastY` em +16
  depois do cabeçalho. Buffer curto/tipo desconhecido = nada anotado; nenhuma exceção sai do callback; o `WM_INPUT`
  sempre termina em `DefWindowProcW`. A regex do `VID/PID` roda uma vez por `hDevice` (cache de até 64).
- **`input_raw` agora exige registro aceito e laço vivo**: `true` só com a janela de mensagem criada **e**
  `RegisterRawInputDevices` devolvendo sucesso **e** o laço de mensagens rodando. Mesmo nome e tipo (bool); antes
  olhava só a janela e dizia "ligado" sem ler nada.
- **Teclado não é aparelho de ponteiro.** Evento de teclado conta como teclado (`KeyboardEvents`) e nunca entra
  em `INPUT_SECOND_DEVICE` nem na cadência. Evento de mouse sem movimento e sem botão (coleção de mouse vazia de
  teclado gamer) não conta. Clique sozinho de um segundo aparelho **continua contando** como ponteiro (triggerbot
  por hardware); internamente esses eventos ficam em `ButtonEvents` (só usado em `data.eventos`).
- **Janelas de 250 ms** (`InputActivityLog.WindowMs`): cada evento de ponteiro (depois do filtro de foco; teclado
  nunca) cai numa janela de 250 ms; a janela fecha quando chega um evento ≥ 250 ms depois do início dela, e a aberta
  é fechada no fim de cada varredura. Até 8 chaves por janela.
- **`data` novos no `INPUT_SECOND_DEVICE`** (os 3 de antes e a severidade ficam iguais):

  | chave | o que é |
  |---|---|
  | `janelas_com_movimento` | janelas de 250 ms com algum ponteiro se mexendo nesta varredura |
  | `janelas_simultaneas` | janelas de 250 ms com ≥ 2 aparelhos (chaves) mexendo o ponteiro — o "ao mesmo tempo" medido. Trocar de mouse no meio do intervalo dá 0 |
  | `eventos` | `"VID_258A&PID_002A:812 mov/3 cliques; VID_2508&PID_0032:44 mov"` — só quem mexeu o ponteiro, do maior total para o menor; `mov` = eventos de movimento, `cliques` omitido quando 0; até 300 caracteres |
  | `tipos` | lista separada por vírgula, na mesma ordem de `chaves`: `usb`, `bluetooth` (GUID de HID Bluetooth no caminho ou `BTH…`), `touchpad` (palavra de touchpad no caminho ou HID sem `VID_`, I2C/ACPI) ou `desconhecido` |

- **Saúde do Raw Input — counters novos** em `counters` do sinal (nenhum achado sai deles; `input_raw`,
  `aparelhos_entrada`, `cadencia_amostras` e `input_hook` não mudaram). Zeram a cada varredura:

  | counter | o que é |
  |---|---|
  | `raw_eventos` | `WM_INPUT` lidos com sucesso (antes do filtro do jogo) |
  | `raw_eventos_jogo` | eventos com a janela do jogo em primeiro plano |
  | `raw_sem_aparelho` | eventos com `hDevice = 0` com o jogo em foco (o Windows não disse de qual aparelho veio); nunca entram em tráfego nem cadência |
  | `raw_registrado` | bool: `RegisterRawInputDevices` aceitou o registro |
  | `raw_descartados_fila` | eventos jogados fora porque a fila (20 000) estava cheia |

  O painel pode cruzar `raw_sem_aparelho > 0` com `INPUT_INJECTED = 0` na mesma varredura (entrada sintética que
  não passou pelo hook) — **só dado**, o app não acusa nada com isso.

### `INPUT_REGULARITY` (código novo) — cadência do ponteiro

Instantes dos movimentos guardados num ring buffer de 1024 com relógio **monótono** (`Stopwatch.GetTimestamp`;
`GetTickCount64` tem granularidade de ~15,6 ms e daria intervalo de lixo). Regras puras (`CadenceRules`):
≥ 150 movimentos (`MinSamples`), média entre 1,5 e 200 ms (`MinMeanMs`/`MaxMeanMs`); Cv ≤ 3% (`MetronomeCvPercent`)
= `high`, Cv ≤ 8% (`RegularCvPercent`) = `medium`, acima disso nada.

`data`: `amostras`, `intervalo_medio_ms`, `desvio_ms`, `cv_pct`, `maior_pausa_ms`. detail: `intervalo 6,3 ms,
desvio 0,1 ms (1,7% em 900 movimentos; maior pausa 40 ms)`.

#### `INPUT_REGULARITY` — aprimoramentos (aditivos, ramo aprimora-drael)

Limiares (`MinSamples`, `MinMeanMs`, `MaxMeanMs`, `MetronomeCvPercent`, `RegularCvPercent`), detail e os 5 campos
de antes **não mudaram**.

- **Anel em ordem e sem corrida.** Gravar e drenar usam o mesmo lock, e o anel de 1024 é copiado em ordem
  cronológica depois de dar a volta (antes o intervalo da emenda virava negativo e o real se perdia).
- **Só movimento relativo de ponteiro** entra na cadência: teclado, clique sem movimento e movimento absoluto
  (touchpad/tablet) ficam de fora.
- **Cadência por aparelho, além da misturada.** A cadência de todos os aparelhos juntos (a de sempre) continua sendo
  avaliada igual; além dela cada aparelho (chave `VID/PID`, até 4 por varredura; no máximo 5 anéis de 8 KB) tem a
  sua. Um conversor a 4 ms intercalado com o mouse real não dilui mais o Cv. Sai **um** `INPUT_REGULARITY` só: o
  relatório de maior severidade; no empate, o de menor Cv; no empate total, o misturado.
- **`data` novos** (todos informativos — **nenhum muda a severidade**; deltas brutos nunca saem do PC):

  | chave | o que é |
  |---|---|
  | `dispositivo` | chave `VID/PID` do aparelho cujo relatório venceu, ou `misturado` quando venceu a cadência de todos juntos |
  | `aparelhos_analisados` | quantos aparelhos tiveram cadência própria nesta varredura (0..4) |
  | `polling_hz_estimado` | `round(1000 / mediana dos intervalos ≥ 0)`; 0 quando a mediana é 0 |
  | `bate_com_polling_usb` | bool: a mediana está a ±5% de 1, 2, 4, 8 ou 10 ms (intervalo de polling de mouse USB em movimento contínuo) |
  | `delta_repetido_pct` | % dos movimentos com o mesmo `(dx, dy)` do anterior, sobre os movimentos ≠ (0,0); 1 casa |
  | `delta_vertical_fixo_pct` | % com `dx = 0` nos dois e o mesmo `dy ≠ 0` (puxada de recoil fixa), mesmo denominador; 1 casa |
  | `maior_trecho_continuo_ms` | maior soma de intervalos seguidos em que cada um é ≤ max(3 × mediana, 20 ms) |

- **Counter novo** `cadencia_aparelhos_excedentes`: aparelhos distintos que passaram do teto de 4 e ficaram sem
  cadência própria nesta varredura (eles continuam na misturada). `cadencia_amostras` continua sendo a contagem da
  cadência misturada, como antes.

### `INPUT_DEVICE_CLONE` (código novo, aditivo) — mesmo VID/PID em duas unidades físicas

Um Arduino/Pico com o `VID/PID` clonado do mouse do jogador, ligado ao lado do mouse real, tem a mesma chave e o
`INPUT_SECOND_DEVICE` vê **1** aparelho (a chave de agrupamento dele não mudou). O app resolve a **unidade física**
de cada `hDevice` uma vez (fora do `WM_INPUT`, com cache de 64) pelo `cfgmgr32`, sem admin: instance id da
interface → `ContainerId` do nó; sem container (ou com o container "da própria máquina"
`{00000000-0000-0000-FFFF-FFFFFFFFFFFF}`), o id do primeiro nó pai `USB\VID_…` sem `&MI_`. Só para chave
`VID_xxxx&PID_yyyy` (Bluetooth/RDP/sem VID ficam de fora). As coleções `COL01/COL02` do mesmo mouse são a mesma
unidade. Aparelho que sai (`RIDEV_DEVNOTIFY`, `WM_INPUT_DEVICE_CHANGE`) é esquecido, porque o Windows reaproveita o
handle.

- Sai quando a mesma chave mexeu o ponteiro vinda de **≥ 2 unidades** na varredura (teto de 4 unidades por chave).
- Severidade: `low`; `medium` só se duas unidades da mesma chave mexeram o ponteiro na mesma janela de 250 ms.
  **Nunca `high`.** Unidade desconhecida (qualquer falha no `cfgmgr32`) **nunca acusa**.
- detail: `VID_046D&PID_C08B: 2 unidades físicas moveram o ponteiro com SuperHero em foco`.
- `data`: `chave` (`VID_xxxx&PID_yyyy`), `unidades` (int), `janelas_simultaneas` (int, janelas de 250 ms com duas
  unidades da chave juntas).

### Política

Nenhuma chave nova obrigatória: `signatures.devices` aceita as chaves acima e `menu_probe_keys`/allowlists
continuam iguais. Um servidor antigo (que só conhece 6 dispositivos) continua funcionando — as chaves novas
simplesmente não casam.

## v1.13 (2026-12-04): o cheat que ja foi apagado, o mouse falso e a trava de 2 min (app 1.11.0)

Tres frentes. Duas trazem codigo novo para o servidor (`PCA_*`, `AMCACHE_MATCH`, `EMULATOR_REG_CHANGED`) e a
terceira muda so o comportamento da tela de banimento — nenhuma chamada nova.

### Botao de banir = PC inteiro parado (sem chamada nova)

- `BanArt.LockSeconds` 40 -> **120** s; rede de seguranca `BanArt.SafetySeconds` 45 -> **130** s.
- Trava em **todos** os monitores (uma janela topmost por tela, como antes) e agora com hook `WH_MOUSE_LL` junto
  do `WH_KEYBOARD_LL`: era o ponteiro que escapava.
- `BlockInput` e estado **global**: outro programa pode soltalo no meio dos 2 min. `BanLockRules.ReassertEvery`
  = 1 s religa `BlockInput(true)` + esconde o cursor (contador `reblocks`).
- Se o Hidra travar, o vigia encerra o processo 2 s depois do fim — `BlockInput` cai junto e o Windows devolve
  teclado/mouse sozinho (por isso a trava nunca e permanente). Ctrl+Alt+Del continua sendo do Windows.
- `--ban-preview` segue igual: 8 s, nada bloqueado, Esc fecha.

### Rastro do que foi apagado: PCA e Amcache

Prefetch e BAM só conhecem o arquivo que ainda existe. Quem apaga o cheat depois de jogar deixa rastro em dois
lugares que o app agora le:

- **PCA** (`C:\Windows\appcompat\pca\PcaAppLaunchDic.txt` e `PcaGeneralDb*.txt`): o `PcaAppLaunchDic` é texto
  `caminho|AAAA-mm-dd HH:mm:ss.fff` em CP-1252; o `PcaGeneralDb*` é UTF-16LE com BOM e 8 campos separados por
  `|` (`data UTC|status|caminho|produto|assinante|versao|mrida-hash|mensagem`). Status ja vistos: `0`
  "Installer failed", `2` "Abnormal process exit with code 0x…", `3` "PCA resolve is called, resolver name:
  DetectorShim_KernelDriver, result: 0".
- **Amcache** (`%WINDIR%\AppCompat\Programs\Amcache.hve`, ~6 MB): lido **sem VSS**, com
  `FileShare.ReadWrite | FileShare.Delete`, varredura de strings UTF-16LE nos **dois alinhamentos** (offset 0 e 1)
  e cache estatico pela chave (tamanho + hora de escrita). Na maquina real saem ~3900 executaveis do hive. O nome
  de la vem de caminho de dispositivo (`\Device\HarddiskVolume3\...`), por isso `AMCACHE_MATCH` casa por **nome**
  do arquivo e nao por caminho.

| Codigo | Quando | data |
|---|---|---|
| `PCA_MATCH` | assinaturas casam com o registro do PCA e o `.exe` sumiu do disco (ou Prefetch desligado/stale/fora da janela) | `caminho`, `data_utc`, `fonte`, `apagado`, `assinante`, `status` |
| `PCA_DRIVER_BLOCKED` | `status=1` ou mensagem com block+driver (`medium`; o shim KernelDriver fica só em contador) | `caminho`, `status`, `fonte` |
| `PCA_DISABLED` | `DisablePCA=1` em `SOFTWARE\Policies\Microsoft\Windows\AppCompat` (HKLM/HKCU) | `onde` |
| `AMCACHE_MATCH` | executavel de assinatura esta no `Amcache.hve` | `nome`, `caminho_amcache`, `ocorrencias`, `fonte`, `apagado` |

Anti-duplicacao do PCA (`PcaRules.ShouldReport`): reporta se o arquivo **nao existe mais no disco**, OU se o
Prefetch está desligado, OU se a entrada tem mais de 24 h, OU se a data esta no futuro. Nos outros casos quem
conta é `PREFETCH_MATCH`/`BAM_MATCH` — o mesmo lancamento nao aparece tres vezes. Tetos: 15 achados e 4000
entradas lidas no PCA, 12 achados e 40.000 nomes no Amcache.

Politica nova (opcional): **`pca_window_hours`** (padrao 48, aceito de 1 a 720). Sem essa chave no servidor nada
muda.

Em `counters` do sinal, junto dos ja existentes:

```json
{"counters":{"extras":{"pca_entries":131,"pca_driver_shims":3,"pca_disable_policy":0,
  "amcache_files":3912,"mouse_reg_values":42,"mouse_reg_changes":0}}}
```

### O "mouse falso": `EMULATOR_REG_CHANGED`

`MouseRegCheck` tira duas fotos do registro entre varreduras e compara:

- `HKCU\Control Panel\Mouse` (todos os valores: MouseSpeed, MouseThreshold1/2, MouseTrails, SmoothMouseXCurve…);
- chaves sob `HKCU\Software` cujo nome diga emulador de Android, com profundidade <= 2 e teto de 2000 valores
  (`BlueStacks`, `LDPlayer`, `Nox`, `MEmu`/Microvirt, `MSI App Player`, `Gameloop`/TiMi, `Droid4X`, `YouWave`, `Android`).

A **primeira** varredura é só linha de base (nao vira alarme). Cada valor serializado como `"{prefixo}!{valor}"`.
Achado `medium`, detalhe com as primeiras 6 mudancas e o total em `valores_mudados`. Se algum `.pf` do Prefetch
comeca com `REGEDIT`/`REG.` nas ultimas 2 h, `regedit_recente: "sim"` no `data` (senao `"nao"`; texto, nao booleano) — separa "o proprio Windows mexeu"
de "alguem entrou no regedit durante a partida".

### Politica

Nenhuma chave obrigatoria nova. A unica aditiva e `pca_window_hours` (48). Um servidor antigo continua
funcionando: sem ela o app usa 48 h e os codigos novos chegam com os mesmos campos.

### Aprimoramentos da v1.13 (aditivos, ramo aprimora-drael)

Nada foi tirado: os mesmos codigos, os mesmos campos com o mesmo significado, a mesma severidade (sempre a da
assinatura ou `medium`). So campos novos em `data`, stats novos e mais casos cobertos. Um servidor antigo ignora
as chaves que nao conhece.

#### Trava de 2 min (sem chamada nova, mesma duracao e mesmo desenho)

- O cursor era escondido a cada reforco de 1 s e mostrado uma vez so no fim: o contador do Windows (por thread)
  ficava negativo e o cursor sumia de vez das janelas do Hidra. Agora cada `ShowCursor(FALSE)` passa por um
  `BanLockRules.CursorLedger`: o que so empilharia (ja escondido) e desfeito na hora, e a liberacao devolve
  exatamente os que valeram (teto 1000).
- `BlockInput(TRUE)` devolve 0 quando a entrada **ja** esta bloqueada. O reforco agora usa
  `BanLockRules.Classify`: so conta `reblocks` quando religou de verdade e conta `falhas` quando o bloqueio inicial
  tambem tinha falhado (sem admin).
- Hooks `WH_KEYBOARD_LL`/`WH_MOUSE_LL` reinstalados logo depois da primeira pintura (feita na hora, com o bloqueio
  ja ligado) e a cada `RehookEveryMs` = 5 s — o novo entra antes de o velho sair; o Windows remove hook LL em
  silencio quando a thread demora (LowLevelHooksTimeout). `LockSeconds` 120, `SafetySeconds` 130, `KillAfter` 2 s
  e `MinGap` 10 min continuam iguais.
- O log local da liberacao diz `reblocks=X falhas=Y hides=Z rehooks=N`.

#### `PCA_MATCH` / `PCA_DRIVER_BLOCKED` / `PCA_DISABLED`

| Codigo | Campo novo | Quando aparece | Valor |
|---|---|---|---|
| `PCA_MATCH` | `prefetch_cobre` | sempre | `"sim"` \| `"nao"` — se o Prefetch estava cobrindo as ultimas 24 h nesta varredura |
| `PCA_MATCH` | `caminho_resolvido` | o arquivo foi achado | caminho onde ele esta (ex.: `D:\Riot Games\x.exe`) |
| `PCA_MATCH` | `caminho_sem_letra` | o PCA gravou o caminho sem letra de unidade (`\drives\AnyDesk.exe`) | `"sim"` |
| `PCA_MATCH` | `unidades_conferidas` | junto de `caminho_sem_letra` | quantas unidades (Fixas/Removiveis prontas, ate 26) foram testadas |
| `PCA_MATCH` | `ocorrencias_pca` | sempre | linhas na janela com o mesmo caminho (sem diferenciar maiusculas) |
| `PCA_MATCH`, `PCA_DRIVER_BLOCKED` | `produto`, `versao`, `mensagem` | quando o `PcaGeneralDb` tem (campos 4, 6 e 8) | texto |
| `PCA_DRIVER_BLOCKED` | `data_utc` | sempre (ja mandado desde a 1.11.0, agora documentado) | ISO 8601 UTC |
| `PCA_DISABLED` | `onde`, `hklm`, `hkcu` | sempre | `onde` = `hklm` \| `hkcu` \| `hklm+hkcu`; `hklm`/`hkcu` = valor lido (`1`, `0` ou `?`) |

- **`apagado` agora considera as outras unidades.** O `PcaGeneralDb` grava arquivo de outro disco sem a letra
  (`\drives\AnyDesk.exe`); antes isso era testado so no disco atual e virava "JA APAGADO" falso. A regra de
  QUANDO reportar (`PcaRules.ShouldReport`) e a mesma; so para quem vira `PCA_MATCH` (no maximo 15 por varredura,
  uma vez por caminho) o app procura o arquivo nas outras unidades e em caminho longo (> 260). Achou: `apagado`
  = `"nao"` e o detail diz `arquivo ainda existe em <caminho>` no lugar de `JA APAGADO do disco`.
- O `PcaAppLaunchDic.txt` (ANSI) e lido pela code page ANSI do Windows (1252 no Brasil) em vez de Latin1: `’` e
  `“”` deixam de virar caracteres de controle. UTF-16 igual a antes.
- **Prefetch so "cobre" de verdade** quando `EnablePrefetcher != 0` **e** o servico SysMain esta rodando **e** o
  app tem admin (sem admin a pasta Prefetch nao e legivel, entao `PREFETCH_MATCH` nao existe). Fora disso o PCA
  reporta ele mesmo o lancamento fresco de arquivo que existe — so aumenta cobertura, nunca esconde achado.
- **Dois orcamentos de 15**: antes drivers barrados e `PCA_MATCH` dividiam um teto so de 15 por varredura. Agora
  cada tipo tem os seus 15 (`MaxDriverFindings` = `MaxFindings`): nenhum dos dois sai com menos que antes, e o
  maximo somado e 30. Driver barrado e deduplicado por `caminho|status|mensagem` (antes so `status|mensagem`
  escondia o segundo driver com a mesma mensagem). Se os `PCA_MATCH` passarem de 15, cada caminho distinto ganha
  vaga antes das repeticoes do mesmo caminho (ordem original mantida); ate 15, sai exatamente como antes.

Em `counters.extras`, novo: `"pca_prefetch_cobre": "sim"|"nao"`.

#### `AMCACHE_MATCH`

| Campo novo | Quando aparece | Valor |
|---|---|---|
| `ultima_gravacao_utc` | a chave `InventoryApplicationFile` do nome foi achada no hive | ISO 8601 UTC |
| `idade_dias` | junto do anterior | dias inteiros (para baixo) desde essa gravacao |
| `fonte_log` | o nome so apareceu em `Amcache.hve.LOG1`/`.LOG2` | `"sim"` |

- `ultima_gravacao_utc` e o **LastWriteTime da chave** `Root\InventoryApplicationFile\<arquivo>.exe|<hash>` do
  Amcache, **nao** a hora em que o programa rodou: o Windows (Compatibility Appraiser) pode regravar a chave. Serve
  para o juiz separar historico antigo (anos atras) de coisa recente; **nunca** sobe severidade. Leitura por um
  parser minimo de hive (`RegfMini`) no mesmo buffer ja lido, com teto de passos e sem lancar.
- Os logs de transacao `Amcache.hve.LOG1`/`.LOG2` (mesma pasta, ate 16 MB cada, cache proprio por tamanho+hora)
  sao varridos so por nome: gravacao recente que ainda nao foi consolidada no hive passa a contar.
- Nomes com acento e cirilico passam a ser lidos (`CheatEngineç.exe`, `AimbotGrátis.exe`); se nenhuma assinatura
  casar, o nome sem acento (`Trapaça.exe` -> `Trapaca.exe`) tem uma segunda chance. O nome reportado e o original.
- Estouro de tempo do regex nao joga fora o que ja foi lido (e a leitura parcial fica no cache, sem refazer a cada
  passada).

Em `counters.extras`, novos: `"amcache_erro"` = `ok` \| `sem_acesso` \| `ausente` \| `timeout` \| `erro` e
`"amcache_ms"` (milissegundos da ultima leitura real; 0 quando veio do cache). `amcache_files` e a regra do
`EVIDENCE_COVERAGE` nao mudaram.

#### `EMULATOR_REG_CHANGED`

| Campo novo | Quando aparece | Valor |
|---|---|---|
| `dicas_emulador` | alguma chave mudada e de emulador | ate 6 itens `Dica@chave` separados por `; ` (ex.: `TiMi@HKCU\Software\XOptimizer` — o juiz ve na hora que foi alarme falso) |
| `software_mouse` | software de mouse/teclado de fabricante aberto | ate 6 processos (`lghub`, `RazerCentralService`, `iCUE`, `SteelSeriesGG`, `Bloody`...) separados por `; ` |
| `so_ponteiro` | nenhuma chave mudada e de emulador nem de filtro | `"sim"` |
| `filtros_entrada` | alguma chave de filtro mudou | filtros fora o `mouclass`/`kbdclass` do Windows (ex.: `mouse` do Interception), ou `nenhum` |

- Dicas novas: `XuanZhi`, `MuMu`, `MobileGamePC`. `Netease` **nao** e dica de raiz (pegaria jogos da NetEase).
- Pares fabricante -> filho: a raiz `HKCU\Software\Tencent` so entra pelos filhos `MobileGamePC*`/`GameLoop*`, e
  `HKCU\Software\Netease` so pelos `MuMu*` (filho + um nivel abaixo, mesmo teto de 2000 valores).
- A foto inclui `UpperFilters` e `LowerFilters` das classes de mouse `{4d36e96f-e325-11ce-bfc1-08002be10318}` e
  teclado `{4d36e96b-e325-11ce-bfc1-08002be10318}` em `HKLM\SYSTEM\CurrentControlSet\Control\Class` (so leitura,
  funciona sem admin), chave `HKLM\SYSTEM\CurrentControlSet\Control\Class\{guid}!UpperFilters`. Filtro de entrada
  novo (Interception e parecidos) muda isso. Chave de filtro nao conta em `chaves_emulador`; quando SO filtro
  mudou, label = `Filtro de entrada de mouse/teclado mudou` (os outros textos ficaram iguais). Continua `medium`
  e a primeira varredura continua so referencia.
## v1.14 (2026-12-04): em que fase do campeonato o PC estava, e o cheat que foi recompilado (app 1.12.0)

Duas frentes que **não** criam rota nova: a primeira acrescenta campos aos achados e ao sinal, a segunda um código
de achado novo (`FINGERPRINT_NEAR`) e um campo opcional no POST de arquivos (`pe_id`).

### Todo achado diz em que fase o PC estava

Antes o servidor só inferia "durante a analise" pela hora. Agora cada achado vem com a fase medida no PC:

```json
{"code":"AMCACHE_MATCH","severity":"high","label":"x64dbg","detail":"...",
 "observed_at":"2026-12-04T15:48:07Z",
 "data":{"nome":"x64dbg-unsigned.exe","fonte":"amcache","fase":"em_partida","em_jogo":true,
         "jogo_segundos":754,"alt_tabs":2}}
```

| Chave | Quando aparece | Valores |
|---|---|---|
| `fase` | sempre | `sem_jogo` \| `aberto` \| `em_partida` |
| `em_jogo` | sempre | `true` = o jogo esta na janela da frente nesta leitura |
| `jogo_segundos` | só em `em_partida` | segundos com o jogo em frente **nesta execução do app** |
| `alt_tabs` | só em `em_partida`, quando > 0 | saidas e voltas de verdade durante a partida |

Regras da medicao (`GamePhases` + `GameTracker`, alimentados pelo `GameWatcher`):

- leitura a cada ~1 s antes de cada varredura e a cada sinal; se a leitura falhar vale a ultima foto (nunca lanca);
- lacuna entre duas leituras acima de `MaxTickGap` (**20 s**) não entra como tempo de jogo (PC dormiu, app
  suspendido): nao infla o numero; relogio voltando no tempo tambem nao subtrai;
- trocar o processo do jogo (reabriu, ou e outro jogo do campeonato) zera foco e `desde_a_abertura`, mas os
  **totais da execução** continuam valendo;
- quem fecha o jogo fica em `sem_jogo` e o contador para — nada de tempo fantasma;
- alt-tab só conta quando o jogo ficou fora da frente por pelo menos `RealSeparation` (**5 s**) e **volta**: sair e
  nao voltar (jogo fechou) nao gera alt-tab;
- `DedupeKey` não muda: `fase` é dado, não identidade do achado (o mesmo codigo continua caindo uma vez só).

No `POST /api/ac/sinal` o bloco `game` passa a levar os mesmos quatro campos:

```json
{"game":{"id":"superhero","running":true,"fase":"em_partida","em_foco":true,
         "segundos_em_partida":754,"alt_tabs":2}}
```

Sem leitura ainda (primeiro sinal, ou `--selftest` sem jogo aberto) chegam `fase:"sem_jogo"` com os outros zeros —
campo presente, nunca inventado. O relatório do `--selftest` também passa a trazer em
`stats.fingerprints.near_candidates` quantos arquivos entraram na comparação e `near_pairs` quantos pares saíram.

### O cheat recompilado ou renomeado: `FINGERPRINT_NEAR`

SHA-256 é tudo-ou-nada: o jogador recompila o cheat, renomeia para `aimbot_final.exe` e o hash bate zero. Entao a
impressão digital passou a guardar também um **perfil estrutural do PE** — que já era lido de graça, porque a tabela
de importação é parseada para o `INJECTOR_IMPORTS`:

```
PeProfile(bytes, is64, DLLs[], funcoes[])  ->  Id = SHA-256("bits|dlls|funcoes|bytes")[..16]
```

Comparação (`PeProfileRules.FindPairs`) sobre todos os arquivos sem assinatura ja lidos (o cache guarda varreduras
anteriores desta mesma execução):

1. **Balde barato** por `GroupKey` = bits do PE + nº de DLLs + faixa de funções (na casa das 8): tabelas diferentes
   nunca se comparam. Teto de 60 arquivos por balde e **4000 comparações** por varredura.
2. `Similarity = 0,55 · Jaccard(funções) + 0,30 · Jaccard(DLLs) + 0,15 · (1 - diferença de tamanho / maior)`.
3. Quase igual exige ≥ 12 funções de cada lado, ≥ **8** funções em comum, diferença de tamanho ≤ **25%** e
   `Similarity ≥ 0,70`. Pares com hash igual são pulados (quem cuida deles é `HASH_MATCH`).
4. No máximo **6** achados por varredura, do melhor para o pior. A ordem dos arquivos entregues é a prioridade
   (`process` → `module` → `driver` → downloads → área de trabalho → temp), então o que está vivo no jogo fica à
   esquerda do par.

| Campo | Valor |
|---|---|
| `severity` | `medium` se algum dos lados veio de `process`/`module`/`driver`; senão `low` |
| `data.caminho` / `parecido_com` | os dois caminhos |
| `data.similaridade` | 0..100 (pontuação da comparação) |
| `data.apis_comuns`, `apis_a`, `apis_b` | funções importadas em comum e o total de cada arquivo |
| `data.bytes_a`, `bytes_b`, `sha_a`, `sha_b`, `origem_a`, `origem_b` | tamanho, hash e de onde cada um veio |
| `data.perfil` | o `pe_id` do arquivo da esquerda |
| `data.motivo` | `mesmo nome, conteudo trocado` ou `nome e/ou tamanho mudaram` + quantos bytes o maior tem a mais |

Na máquina real dos testes (`--selftest`, 94 arquivos impressos) só **6** entraram na comparação (balde comum de
funções em 8 bits, ≥ 12 funções dos dois lados) e saiu **1** par: `blender-mcp.exe` e `python.exe` da mesma
`.venv\Scripts` — as duas com exatamente as mesmas 51 importações (similaridade 100, `medium` por serem processo).
Barulho aceitável diante do caso que interessa (o mesmo cheat com outro nome e outro build).

### `pe_id` no POST /api/ac/arquivos

Cada arquivo do lote pode levar a assinatura estrutural (16 hex minúsculos), para o servidor reconhecer o mesmo
perfil em PCs diferentes e montar a historia do "cheat que virou tres builds":

```json
{"files":[{"sha256":"…","name":"aimbot_v2.exe","path":"C:\\Users\\x\\Downloads\\aimbot_v2.exe",
           "size":1000000,"signer":"","source":"downloads","pe_id":"3f9c1a0d84be77aa"}]}
```

Campo opcional e ignorado quando vazio (arquivo sem PE legível, `.txt`, truncado): um servidor antigo continua
funcionando sem nada — só deixa de enxergar o perfil, nada quebra.

### Política

Nenhuma chave obrigatoria nova, nenhum valor default novo. Quem nao quiser `FINGERPRINT_NEAR` ignora o código;
tudo o resto é dado a mais em campos que ja existiam.

## v1.15 (2026-12-04): o Hidra diz que estava olhando (app 1.13.0)

Até aqui cada verificação falava quando achava alguma coisa. Quando o PC estava limpo, o servidor só via
silêncio — e silêncio é igual a "olhou e não tinha nada" ou "a verificação morreu". Esta versão dá um número
para o que o Hidra conseguiu ler nesta máquina, sem syscall nova: tudo já era escrito em `ctx.Stats` pelos
checks, agora os nomes dessas leituras são declarados num lugar só (`Core/EvidenceCoverage.cs`).

### `EVIDENCE_COVERAGE` — uma vez por abertura, nunca por varredura

Cabeçalho da execução: quantas das fontes de evidencia estavam lendo e quais ficaram mudas.

```json
{"code":"EVIDENCE_COVERAGE","severity":"info",
 "label":"Cobertura das fontes de evidencia",
 "detail":"13 de 14 fontes de evidencia lendo nesta execucao; sem leitura nesta varredura: amcache",
 "data":{"vivas":13,"total":14,
         "fontes":{"amcache":null,"pca":103,"prefetch":288,"bam":114,"drivers":230,
                   "modulos_do_hidra":82,"janelas":159,"threads_dos_servicos":11,"eventos_24h":4,
                   "journal_usn":1,"aparelhos_pnp":180,"registro_do_mouse":22,
                   "impressoes_digitais":89,"processos_elevados":167},
         "mortas":"amcache (Amcache.hve ilegivel ou sem execucao registrada)",
         "fase":"sem_jogo","em_jogo":false}}
```

- **Chave ausente = verificação nem foi consultada.** Sai da conta inteira (`total`) e do histórico. É por isso
  que `drivers` some quando a política não traz assinaturas e `modulos_do_jogo` sai com o jogo fechado: fechar o
  jogo todo dia não é fonte morta.
- **Fonte morta leva o motivo**, quando existe explicação conhecida: `pca_disable_policy` com `1` →
  "DisablePCA=1: o Windows parou de anotar aplicativo e driver"; `enable_prefetcher=0` → "EnablePrefetcher=0 e
  nenhum .pf na pasta"; sem regra → "a verificacao nao leu nada nesta varredura".
- `fontes` é objeto aninhado (nome → valor lido, `null` quando morta); `mortas` é uma string única para caber no
  teto de chaves de `data`. Severidade `info`: cobertura não é alerta.
- Sai **uma vez** por execução do app (na primeira varredura que tem leitura), do `Agent`, do `--selftest` e de
  qualquer caminho que passe pelo `Scanner` — é o `Scanner` que emite, não o `Agent`.

### `EVIDENCE_GAP` — a fonte que deu evidencia e parou

O outro lado do silêncio: algo que estava funcionando e deixou de responder.

- Só por **mudança**: a fonte precisa ter dado evidencia nesta execução e ficar zero em
  `EvidenceRules.GapVarreduras` (= 2) varreduras **seguidas**. Quem nunca ligou (ex.: `eventos_24h` zerado o dia
  inteiro, `processos_elevados` = 0 num PC sem elevação) nunca é acusado.
- No máximo **1 aviso por fonte por execução**; voltou a ler, o contador zera e a fonte pode avisar de novo depois.
- Fonte que só existe com o jogo aberto é ignorada quando `fase == sem_jogo` — fechar o jogo não vira gap.
- `medium` durante a partida, `low` fora dela.

```json
{"code":"EVIDENCE_GAP","severity":"low",
 "label":"amcache parou de responder",
 "detail":"amcache: 3911 na ultima leitura com dado (2026-12-04T15:58:12Z) e zero em 2 varreduras seguidas. Amcache.hve ilegivel ou sem execucao registrada.",
 "data":{"fonte":"amcache","stat":"amcache_files","ultima_leitura":3911,"varreduras_sem_dado":2,
         "motivo":"Amcache.hve ilegivel ou sem execucao registrada"}}
```

`data.stat` é a chave de `ctx.Stats` que a fonte lê — dá para ligar cada acusação ao check que a escreve.

### Política

Nenhuma chave obrigatoria nova e nenhum default novo. Quem não quiser ignora os dois códigos; o resto do
protocolo continua igual. Zero syscall: as duas coisas saem de números que os checks já gravavam.

## v1.16 · parte 1 (app 1.14.0): aprimoramentos da 1.12.0 — fase em todo achado e cheat recompilado

Tudo aditivo: campos novos em `data`, um código novo (`PE_PROFILE_MATCH`), um campo opcional novo no POST de
arquivos (`pe_imp_id`) e uma lista opcional nova na política (`signatures.pe_profiles`). Nenhum campo ou código
existente mudou de nome, tipo ou significado; `DedupeKey` não muda.

### Medição da fase

- **Leitura a cada ~1 s num laço próprio, inclusive durante a varredura** (antes: "a cada ~1 s antes de cada
  varredura e a cada sinal" — durante uma varredura longa, até 15 s só no `FingerprintCheck`, a fase ficava parada
  e um alt-tab inteiro podia passar sem ser visto). O laço de varredura e o sinal continuam lendo também; leitura
  extra não duplica tempo, porque cada leitura soma só a lacuna desde a anterior.
- Tempo somado em **milissegundos** (antes cada leitura truncava para segundos inteiros, e leituras a menos de 1 s
  de distância somavam 0). `jogo_segundos`, `segundos_em_partida` e o foco contínuo continuam em segundos inteiros.
  `MaxTickGap` 20 s, `RealSeparation` 5 s, relógio para trás = 0 e troca de processo zerando o foco: iguais.
- A leitura é protegida por uma trava (o laço, a varredura e o sinal leem de threads diferentes): o mesmo alt-tab
  nunca conta duas vezes.
- `em_partida` vale também quando a janela da frente é **outro executável listado para o MESMO jogo** em
  `games[].exe` (ex.: o lançador foi achado primeiro e o cliente é quem está na frente).
- O PID memorizado do jogo é conferido pelo nome a cada leitura: PID reaproveitado por outro programa não vira
  `em_partida` (o jogo é procurado de novo).
- Sem jogo aberto, a lista completa de processos só é lida a cada **5 s** (antes: a cada leitura); o laço de
  prints passa a dica do PID. Um jogo recém-aberto aparece na fase em até 5 s.

### Achados que agora também levam a fase

Antes só os achados do `Scanner` (e o `CLEANUP_BURST`) eram carimbados. Agora também:

- `SERVICE_RESTORED` / `SERVICE_TURNED_OFF_DURING_RUN` (religamento automático, somados depois da varredura);
- `APP_SUSPENDED` (o Hidra ficou congelado), `MENU_PROBE` (inclusive "jogo fechado: teste não feito"), `USB_REMOVED_IN_REVIEW` e qualquer
  outro achado avulso que sai pelo envio fora da varredura;
- `HEARTBEAT_GAP` (a lacuna de conexão, quando a conexão volta).

Se o achado já tem `fase` (o check escreveu a sua), nada é sobrescrito e nenhum extra entra.

### Chaves novas do carimbo (aditivas; `fase`/`em_jogo`/`jogo_segundos`/`alt_tabs` continuam iguais)

| Chave | Quando aparece | Valor |
|---|---|---|
| `fase_idade_s` | sempre que o PC já leu a fase pelo menos uma vez | idade, em segundos, da foto da fase no momento do carimbo (mínimo 0) |
| `desde_a_abertura` | só em `em_partida` | segundos desde que este processo do jogo foi visto aberto |

- **A fase é a do momento da leitura, não a do evento.** Isto vale sobretudo para evidência histórica
  (`AMCACHE_MATCH`, `PREFETCH_MATCH`, `PCA_MATCH`, `BAM_MATCH`...): o arquivo pode ter rodado ontem; `fase` diz
  em que fase o PC estava quando o Hidra **achou** o rastro. A presença de `fase_idade_s` mostra que a fase veio do
  carimbo (e não do próprio check).
- `data` continua com teto de **20 chaves**. As chaves da fase entram primeiro; os extras (`fase_idade_s`,
  `desde_a_abertura`) entram por último e **podem faltar** quando o achado já está perto do teto.

### `pe_imp_id` no POST /api/ac/arquivos e correção do `pe_id`

```json
{"files":[{"sha256":"…","name":"aimbot_v3.exe","path":"C:\\Users\\x\\Downloads\\aimbot_v3.exe",
           "size":1030000,"signer":"","source":"downloads",
           "pe_id":"3f9c1a0d84be77aa","pe_imp_id":"9b1e0c44d2a7f310"}]}
```

- `pe_id` = SHA-256(`"bits|dlls|nº de funções|bytes"`)[..16], 16 hex minúsculos (mesma fórmula da v1.14, texto
  corrigido: entra a **quantidade** de funções, não os nomes). **Correção**: até aqui o perfil do PE era lido
  depois de o arquivo entrar na fila de envio, então o `pe_id` saía sempre vazio. Agora o perfil completa o arquivo
  que ainda está na fila.
- `pe_imp_id` (novo, opcional) = SHA-256(`"bits|dlls|funções"`)[..16], com `bits` = 32/64, `dlls` = DLLs
  distintas, minúsculas, ordenadas, unidas por `,` e `funções` = nomes das funções importadas em minúsculas,
  distintos, ordenados (ordinal), unidos por `,`. **Não leva o tamanho**: o mesmo cheat recompilado muda de
  tamanho e de SHA-256, mas costuma manter exatamente a mesma tabela de importação. Ausente quando o PE não foi
  lido (arquivo com assinatura válida, ilegível, sem importações).

### `signatures.pe_profiles` na política e `PE_PROFILE_MATCH` (código novo)

```json
{"signatures":{"pe_profiles":[{"imp_id":"9b1e0c44d2a7f310","label":"Aimbot X (builds 1-3)","severity":"high"}]}}
```

- Entram só `imp_id` com exatamente 16 hex (normalizado para minúsculas) e `label` não vazio; o resto é ignorado.
  Ausente = lista vazia, nada muda.
- Arquivo **sem assinatura válida**, com ≥ 12 funções importadas, cujo `pe_imp_id` está na lista →

```json
{"code":"PE_PROFILE_MATCH","severity":"medium","label":"Aimbot X (builds 1-3)",
 "detail":"C:\\Users\\x\\Downloads\\aimbot_v4.exe",
 "data":{"caminho":"C:\\Users\\x\\Downloads\\aimbot_v4.exe","sha256":"…","pe_imp_id":"9b1e0c44d2a7f310",
         "apis":41,"origem":"downloads","assinatura":"nenhuma","fase":"sem_jogo","em_jogo":false,"fase_idade_s":0}}
```

- **Teto `medium`**: a severidade é a MENOR entre a cadastrada e `medium`. Importação igual é prova mais fraca que
  hash (`HASH_MATCH`) e sozinha nunca chega a `high`.
- **Aviso para o site**: antes de deixar a staff cadastrar um `pe_imp_id`, mostrar em quantos PCs ele aparece
  (o `/api/ac/arquivos` já recebe o campo). Empacotadores genéricos (PyInstaller, Go, Electron, instaladores)
  repetem a mesma tabela de importação em programas que não têm nada a ver — um `pe_imp_id` presente em muitos PCs
  limpos não deve virar perfil.

### `FINGERPRINT_NEAR`: segunda passada, ordem dos baldes e `data.contexto`

Limiares, pontuação, teto de 60 por balde, **4000 comparações no total** (as duas passadas somadas), 6 achados por
varredura, severidade e "esquerda = quem veio antes" não mudam.

- **Ordem dos baldes**: primeiro o balde que tem o melhor arquivo (`process` → `module` → `driver` → downloads →
  área de trabalho → temp), depois a chave. Antes era só a ordem alfabética da chave, e um balde do jogo podia ficar
  sem comparação quando o teto acabava em baldes de Downloads.
- **Segunda passada** (só com o orçamento que sobrou): agrupa por bits + faixa de 8 funções e compara dentro da
  faixa (nº de DLLs diferente) e a faixa `f` contra `f+1`. Pega o rebuild que ganhou uma DLL ou que passou de 63
  para 65 funções. Pares do mesmo balde e de hash igual são pulados.
- Os pares são os mesmos de antes quando o conjunto de arquivos não muda: o app guarda o resultado e não refaz as
  comparações (os achados continuam saindo a cada varredura). `--selftest`: `stats.fingerprints.near_compared`
  (comparações feitas; 0 quando reaproveitou) e `near_memo` (`true` = reaproveitou).

`data.contexto` (objeto, chave nova; as 14 chaves de antes não mudam — o achado tem 14 chaves + a fase, e o teto
é 20, por isso tudo o que é novo vai numa chave só):

| Campo | Valor |
|---|---|
| `mesmo_caminho` | `true` = os dois lados são o mesmo caminho (exe sem assinatura que se atualizou no lugar) |
| `mesma_pasta` | `true` = mesma pasta (irmãos do mesmo pacote, ex.: `python.exe` e outro exe da mesma `.venv`) |
| `existe_a` / `existe_b` | o arquivo da esquerda/direita ainda existe no disco agora |
| `outra_evidencia` | códigos de prova forte que a mesma leitura gerou para qualquer um dos dois caminhos (`HASH_MATCH`, `STRING_MATCH`, `INJECTOR_IMPORTS`, unidos por `,`) ou `nenhuma` |
| `apis_distintas_comuns` | funções em comum fora da lista fixa de rotinas de runtime/CRT (abaixo) |
| `passada` | `1` = mesmo balde (como sempre), `2` = achado só na segunda passada |
| `perfil_imp` | o `pe_imp_id` do arquivo da esquerda |

Lista de runtime/CRT que não conta em `apis_distintas_comuns` (`PeProfileRules.RuntimeApis`): erro/heap
(`GetLastError`, `SetLastError`, `HeapAlloc/Free/ReAlloc/Size/Create/Destroy`, `GetProcessHeap`), seção crítica
(`Enter/LeaveCriticalSection`, `InitializeCriticalSection[AndSpinCount|Ex]`, `DeleteCriticalSection`,
`InitializeSListHead`), carga de módulo (`GetProcAddress`, `LoadLibraryA/W`, `LoadLibraryExA/W`, `FreeLibrary`,
`GetModuleHandle[Ex]A/W`, `GetModuleFileNameA/W`), relógio/ids (`QueryPerformanceCounter/Frequency`,
`GetCurrentProcess[Id]`, `GetCurrentThread[Id]`, `GetSystemTimeAsFileTime`, `GetTickCount[64]`,
`IsDebuggerPresent`, `IsProcessorFeaturePresent`), TLS/FLS (`TlsAlloc/GetValue/SetValue/Free`,
`FlsAlloc/GetValue/SetValue/Free`), saída/exceções (`Sleep`, `ExitProcess`, `TerminateProcess`,
`[Set]UnhandledExceptionFilter`, `RtlCaptureContext`, `RtlLookupFunctionEntry`, `RtlVirtualUnwind`, `RtlUnwind[Ex]`,
`RaiseException`, `Encode/DecodePointer`), inicialização/console/texto (`GetStartupInfoW`, `GetCommandLineA/W`,
`Get/FreeEnvironmentStringsW`, `Get/SetStdHandle`, `GetFileType`, `WriteFile`, `CloseHandle`, `FlushFileBuffers`,
`GetConsoleMode`, `GetConsoleOutputCP`, `WriteConsoleW`, `MultiByteToWideChar`, `WideCharToMultiByte`, `GetACP`,
`GetOEMCP`, `GetCPInfo`, `IsValidCodePage`, `GetStringTypeW`, `LCMapStringW`, `CompareStringW`, `GetLocaleInfoW`) e
o CRT (`malloc`, `free`, `calloc`, `realloc`, `memcpy`, `memmove`, `memset`, `memcmp`, `strlen`, `wcslen`,
`_initterm[_e]`, `_cexit`, `_c_exit`, `_exit`, `exit`, `abort`, `terminate`, `_crt_atexit`, `_register_onexit_function`,
`_initialize_onexit_table`, `_seh_filter_exe/dll`, `_set_app_type`, `__p___argc`, `__p___argv`, `__p__commode`,
`_set_fmode`, `_configure_narrow/wide_argv`, `_initialize_narrow/wide_environment`,
`_get_initial_narrow/wide_environment`, `__setusermatherr`, `_configthreadlocale`, `_set_new_mode`,
`__std_type_info_destroy_list`, `__C_specific_handler`, `__CxxFrameHandler3/4`, `_CxxThrowException`,
`__current_exception[_context]`, `_invalid_parameter_noinfo[_noreturn]`, `_purecall`, `__acrt_iob_func`,
`__stdio_common_vfprintf/vsprintf/vswprintf`).

O contexto é **só informativo**, para a staff separar update no lugar, irmãos na mesma pasta ou par que só
divide rotina de runtime de uma cópia renomeada com outra prova. O app não rebaixa nem suprime nenhum par por
causa dele.

### Política

Uma lista opcional nova (`signatures.pe_profiles`); nenhuma chave obrigatória nova, nenhum default novo. Servidor
antigo continua funcionando: ignora `pe_imp_id`, `PE_PROFILE_MATCH`, `data.contexto`, `fase_idade_s` e
`desde_a_abertura`.

## v1.16 · parte 2 (app 1.14.0): aprimoramentos da 1.13.0 — cobertura de evidência

Tudo aditivo: campos novos em `data` do `EVIDENCE_COVERAGE` e do `EVIDENCE_GAP`, nenhum código novo. Nenhum campo
existente mudou de nome, tipo ou significado: `vivas`, `total`, `fontes`, `mortas`, `erros_de_verificacao`,
`fonte`, `stat`, `ultima_leitura`, `varreduras_sem_dado` e `motivo` continuam iguais, e o `detail` de um gap comum
(causa zero) é byte a byte o mesmo da v1.15. A seção v1.15 fica como registro histórico; onde esta seção diz
"substitui", vale esta a partir desta versão.

### A cobertura nunca derruba a varredura

A avaliação das fontes roda isolada no `Scanner`: se ela lançar, a varredura sai inteira (achados dos checks
inclusos) com um item a mais em `scan_errors`, prefixado `evidence:`. Um motivo/detalhe de fonte que lança cai no
motivo padrão; número que estoura (`decimal` gigante, `NaN`) vira zero.

### Verificação que lança exceção = "falhou" (antes: sumia da conta)

Até a v1.15, se o check que grava a chave de uma fonte lançava exceção antes de gravar, a chave ficava ausente e a
fonte era tratada como "não consultada": saía do histórico e nunca virava `EVIDENCE_GAP` (ex.: `PrefetchCheck`
com admin e erro de disco). Agora cada fonte declara a verificação que a grava (`EvidenceSource.Verificacao` = `Name`
do check: `amcache`, `pca`, `prefetch`, `bam`, `drivers`, `self`, `windows_capture`, `service_threads`,
`event_integrity`, `usn`, `devices`, `mouse_reg`, `fingerprints`, `elevated`, `game`), e o `Scanner` passa ao
tracker quais checks lançaram nesta varredura.

- Chave ausente **e** a verificação dela lançou → a fonte conta como leitura sem dado para o gap (mesmas regras:
  2 varreduras seguidas, precisa ter dado evidência antes, fonte do jogo ignorada em `sem_jogo`, `low` fora da
  partida e `medium` em partida). Chave ausente sem exceção (check pulado de propósito) continua fora da conta,
  como antes.
- **`EVIDENCE_COVERAGE.data.falharam`** (novo, só quando houver): objeto fonte → tipo da exceção, ex.:
  `{"amcache":"IOException"}`. Essas fontes ficam **fora** de `vivas`, `total`, `fontes` e `mortas` (que não mudam
  de significado), e o `detail` da cobertura não muda.
- **`EVIDENCE_GAP.data.causa`** (novo, sempre): `"zero"` (leu e veio zero, o caso da v1.15) ou `"falha"` (a
  verificação lançou exceção). Com `"falha"`: **`data.erro`** = tipo da exceção (ex.: `"UnauthorizedAccessException"`)
  e o `detail` troca "e zero em N varreduras seguidas" por "e a verificacao falhou em N varreduras seguidas".

```json
{"code":"EVIDENCE_GAP","severity":"low","label":"amcache parou de responder",
 "detail":"amcache: 3911 na ultima leitura com dado (2026-12-04T15:58:12Z) e a verificacao falhou em 2 varreduras seguidas. a verificacao amcache falhou: UnauthorizedAccessException.",
 "data":{"fonte":"amcache","stat":"amcache_files","ultima_leitura":3911,"varreduras_sem_dado":2,
         "motivo":"a verificacao amcache falhou: UnauthorizedAccessException",
         "causa":"falha","erro":"UnauthorizedAccessException","aviso":1}}
```

### Re-armação, teto de 3 e escalada única (substitui o "1 aviso por fonte por execução")

Com 1 aviso por execução dava para "gastar" o aviso fora da partida e desligar a fonte de novo durante a partida
sem nenhum aviso. A partir desta versão:

- Depois de um aviso, a fonte só **re-arma** com `EvidenceRules.GapVarreduras` (= 2) **leituras boas seguidas**
  (uma varredura em que a fonte não foi consultada quebra a sequência). Voltou por 1 varredura e caiu de novo: sem
  aviso novo.
- **Teto de `EvidenceRules.MaxGapsPorFonte` (= 3) avisos por fonte por execução.** Passou disso, a fonte fica calada
  até o app reabrir.
- **`data.aviso`** (novo, em todo gap): número do aviso desta fonte nesta execução (1..3).
- **Escalada única**: um aviso que saiu `low` (fora da partida) e continua aberto (a fonte não re-armou) sobe **uma
  vez** para `medium` se a fonte ainda estiver muda quando a partida começa. Sai um `EVIDENCE_GAP` com
  **`data.escalado`** = `true`, **`data.continua_desde`** (hora UTC do aviso `low`) e o mesmo `data.aviso` (não
  conta como aviso novo). `detail`: `"{fonte}: continua sem dado desde {continua_desde}. Agora durante a partida."`.
  A severidade é a regra que já existia (medium em partida); nenhum outro caminho sobe severidade, e um aviso que
  já saiu `medium` nunca escala.

```json
{"code":"EVIDENCE_GAP","severity":"medium","label":"amcache parou de responder",
 "detail":"amcache: continua sem dado desde 2026-12-04T15:58:12Z. Agora durante a partida.",
 "data":{"fonte":"amcache","stat":"amcache_files","ultima_leitura":3911,"varreduras_sem_dado":3,
         "motivo":"Amcache.hve ilegivel ou sem execucao registrada","causa":"zero","aviso":1,
         "escalado":true,"continua_desde":"2026-12-04T15:58:12Z","fase":"em_partida","em_jogo":true}}
```

### `EVIDENCE_COVERAGE.data.motivos`

Objeto fonte → motivo, só quando houver fonte morta, logo depois de `data.mortas`. É o mesmo "por quê" de
`mortas`, estruturado e **inteiro**: `data.mortas` é uma string cortada em 300 caracteres (com muitas fontes mortas
ela perde o fim), `data.motivos` é objeto e não é cortado. `data.mortas` continua exatamente igual. Fontes que
falharam vão em `data.falharam`, não em `motivos`.

```json
"motivos":{"amcache":"Amcache.hve ilegivel ou sem execucao registrada",
           "pca":"DisablePCA=1: o Windows parou de anotar aplicativo e driver",
           "prefetch":"EnablePrefetcher=0 e nenhum .pf na pasta"}
```

### `EVIDENCE_GAP.data.detalhe_fonte`

Opcional e só informativo: texto bruto dos stats que o próprio check já gravou, para a staff separar causas que
o `motivo` (fixo) junta. Zero syscall nova. Só no gap (não vai na cobertura); cortado em 300 como todo texto.

| fonte | `detalhe_fonte` |
| --- | --- |
| `journal_usn` | itens de `usn_volumes` com "; ", ex.: `"C: ok; D: sem journal"` ou `"C: E-ACESSE"` (journal desligado × sem acesso) |
| `registro_do_mouse` | `mouse_reg_error`, quando o check gravou (ex.: `"sem acesso"`) |
| `pca` | `"pca_disable_policy=<valor bruto>"` |
| `prefetch` | `"EnablePrefetcher=<valor>"` |

As outras fontes não levam `detalhe_fonte`. Os textos de `motivo` não mudaram.

### Política

Nenhuma chave nova na política, nenhum default novo. Servidor antigo continua funcionando: ignora `falharam`,
`motivos`, `causa`, `erro`, `aviso`, `escalado`, `continua_desde` e `detalhe_fonte`.

## v1.16 · parte 3 (app 1.14.0): vigia de ban depois de "Desconectar este PC" (correção pedida pelo dono)

Bug: o jogador clicava em **Desconectar este PC**, era banido **depois** e a tela de ban não aparecia no PC dele. O
app só apagava o token local e ia para a tela de código, sem falar mais com o site — mas no site o token continua
válido (desconectar não revoga) e qualquer rota autenticada responde `403 {"error":"banned","ban":{…}}` quando a
conta **ou** a máquina está banida.

Nenhuma rota nova, nenhum código novo, nenhum campo existente mudou. Só um campo opcional novo no `sair` (`motivo`)
e um uso novo de `GET /api/ac/politica`.

### Ao desconectar

1. **Antes** de apagar o `device.dat`, o token atual vai para a **lista de vigia** em `%ProgramData%\HidraAC\vigia.dat`,
   com a mesma proteção do token (DPAPI da máquina com entropia própria, pasta só de Administradores/SYSTEM, gravação
   atômica). No máximo **3** tokens; o mais novo fica (o mais antigo sai). O mesmo token de novo não duplica.
2. `POST /api/ac/sair` com o token que está saindo e `{"boot_id":"…","motivo":"desconectado"}`. Espera no máximo
   ~3 s (como o sair de sempre); falha de rede não impede desconectar.
3. Depois disso, igual a antes: apaga o token, volta para a tela de código.

### O vigia

- Enquanto houver token de vigia (deste servidor), a cada **30 s** o app faz `GET /api/ac/politica` com **cada**
  token de vigia (no máximo 3 GETs pequenos por rodada), num cabeçalho `Authorization` só daquela chamada — o token
  principal (se o jogador parear de novo) não muda. Roda também logo ao abrir o app (o app reabre sem token
  principal, mas com vigia) e logo depois de desconectar. Não consulta enquanto o app já está na tela de banido (o
  vigia de liberação de sempre já consulta a cada 20 s).
- Resposta, com as regras de sempre (vale o `error` do JSON, não só o status):

| resposta | o que o app faz |
| --- | --- |
| `200` (JSON) | nada: token válido e sem ban. Continua vigiando. |
| `403 {"error":"banned"}` | igual ao 403 de sempre: tela de banido com o motivo, trava pelo mesmo `MaybeLock` (uma vez por `ban.id`, no máximo uma a cada 10 min) e o vigia de liberação de sempre (20 s), consultando com esse token de vigia. |
| `401 {"error":"revoked"}` | tira aquele token da lista (único jeito de sair da lista). |
| rede, 5xx, 408/429, 426, 401/403 sem o JSON do servidor (proxy, Cloudflare, portal de Wi-Fi) | nada: tenta de novo na próxima rodada. |

- **Liberação**: no vigia de liberação, `200` com o token de vigia = ban retirado → volta ao normal (com token
  principal) ou para a tela de código (sem token principal); `401 revoked` = o token sai da lista e libera do mesmo
  jeito; `403 banned` continua banido.
- **Parear de novo não apaga a lista**: o jogador banido não escapa pareando outra conta no mesmo PC. Só o `401
  revoked` tira um token. Para o servidor, revogar o token antigo (ou o parear da mesma conta substituí-lo) encerra
  o vigia dele.
- A trava continua **nunca** vindo do pareamento: só do vigia ou do 403 de qualquer rota com o token principal.

### "Abrir junto com o Windows"

Antes: desconectar apagava as tarefas "Hidra AC" e "Hidra AC Guarda". Agora: **sem** token de vigia, igual (apaga).
**Com** token de vigia e o interruptor ligado, as duas tarefas ficam (a "Guarda" com `--guard` também), para o vigia
rodar depois de reiniciar. Se o jogador tinha desligado o interruptor, continua desligado. Quando o último token de
vigia sai (401) e não há token principal, as tarefas são apagadas.

### Para o servidor

- Opcional: guardar `motivo` do `sair` (`desconectado`) para o painel mostrar "desconectou o PC" em vez de "fechou o
  app". Servidor antigo funciona igual.
- O servidor **não precisa mudar nada** para o ban aparecer: basta continuar respondendo `403 banned` para o token
  antigo (conta ou máquina banida) e `401 revoked` quando o token for revogado/substituído.

## v1.16 · parte 4 (app 1.14.0): fechamento do ramo — correções dos revisores

Tudo aditivo: nenhuma rota, código ou campo antigo mudou de nome ou de sentido. Um código novo (`WATCH_TOKEN_BANNED`,
sempre `info`) e campos opcionais em `data`. Nada bane sozinho e nenhuma severidade sobe sem prova nova.

### Vigia de ban (complementa a parte 3)

- **Validade de 30 dias.** Token de vigia guardado há mais de 30 dias (`SavedAt` do `vigia.dat`) sai da lista sem
  consultar o site; data ilegível conta como vencida; data no futuro não vence. A limpeza roda ao abrir o vigia e a
  cada rodada; quando a lista esvazia e não há token principal, as tarefas "Hidra AC"/"Hidra AC Guarda" são
  apagadas (como no `401 revoked`).
- **PC compartilhado.** `403 banned` num token de vigia **com** um token principal pareado (outra conta jogando
  agora neste PC) não abre a tela de banido nem trava: vira só o achado `WATCH_TOKEN_BANNED` (abaixo), uma vez por
  token + `ban.id`, e o vigia passa para o próximo token. Sem token principal, ou com `ban.escopo = "maquina"`, vale
  a regra da parte 3 (tela de banido + `MaybeLock`).
- **`ban.escopo`** (opcional, aditivo no objeto `ban` do `403`): `"conta"` ou `"maquina"`. Ausente = desconhecido,
  tratado como conta. O servidor que quiser travar o PC compartilhado quando a **máquina** está banida manda
  `"escopo":"maquina"`.

| código | sev | quando | data |
|---|---|---|---|
| `WATCH_TOKEN_BANNED` | `info` | token antigo deste PC (guardado no "Desconectar este PC") está banido, mas outra conta está pareada agora | `ban_id`, `motivo`, `desde`, `escopo`, `token_guardado_em`, `efeito` (`so_aviso`). O token nunca vai no achado. |

### Fase e foco

- **`HEARTBEAT_GAP`**: a fase carimbada (`fase`, `fase_idade_s`, …) passa a ser a do **início** da queda de conexão
  (antes era a da hora do envio — quem caiu em partida e voltou com o jogo fechado saía `sem_jogo`). Campo novo
  `fase_no_envio` = a fase na hora do envio.
- **`foco_por`** (extra da fase, só em `em_partida`): de quem é a janela em primeiro plano — `jogo` (o PID do jogo ou
  outro exe da mesma instalação) ou `outro_exe` (mesmo nome de exe em outra pasta, ex. lançador instalado à parte;
  não conta como foco do jogo). Ausente = não deu para dizer.
- Sem jogo aberto, o laço de 1 s avisa o leitor de processos (`HintNoGame`) e a lista completa continua a cada 5 s
  em vez de ser relida pelo outro laço.

### Raw Input

- **`INPUT_REGULARITY`**: quando o passo repetido é explicado pelo polling USB (`bate_com_polling_usb = true` e passo
  fixo/vertical < 25%), a severidade tem teto `low`. A severidade que sairia sem o teto vai em
  `data.severidade_sem_teto` (só quando difere). A nota/detail não mudam.
- **`INPUT_SECOND_DEVICE`**: só conta como segundo ponteiro o aparelho com movimento **relativo** (ou que bate numa
  assinatura de hardware). Quem só clicou ou só mandou posição absoluta (mesa digitalizadora, toque) vai em
  `data.fora_da_conta` (texto) e não sobe a contagem.
- **`INPUT_DEVICE_CLONE`**: só sai quando as duas unidades se moveram na mesma janela de 250 ms
  (`janelas_simultaneas > 0`). Clone sem simultaneidade vira só dado: stat `clone_sem_simultaneidade`.

### Painel (`CHEAT_PANEL`) — volta à nota do main, com dados a mais

Substitui as regras "Componente do Windows" e "Ordem das janelas" de v1.12 › aprimoramentos:

- Janela *cloaked* volta a ser avaliada pela nota (como antes do ramo); o fato vai em `data.painel.cloaked = true`.
- Cobertura (+1) e clique atravessando inferido voltam a contar como no main (sem exigir a janela acima do jogo).
  `data.painel.acima_do_jogo` continua indo, só como dado; a ordem do jogo usa a janela visível mais alta do PID do
  jogo.
- `data.painel.click_through_fonte` ganha valores: `estilo`, `inferido` (atingida abaixo dela), `desabilitada`
  (janela desabilitada) e `tapada` (outra janela por cima no ponto), além de `nao`. Todos os inferidos contam como
  clique atravessando (regra do main); o tipo é só para a staff.
- O desconto `componente_windows` (−3) passa a valer só para uma lista fechada de hosts do shell no lugar certo:
  `explorer.exe` direto na pasta do Windows; `ShellExperienceHost`, `StartMenuExperienceHost`, `SearchHost`,
  `SearchApp`, `TextInputHost` em `System32` ou `SystemApps`. Hosts de script (`rundll32`, `mshta`, `wscript`,
  `cscript`, `powershell`, …) nunca descontam.

### Cobertura de evidência (`EVIDENCE_GAP`, complementa a parte 2)

- `causa = falha` (exceção do próprio check) precisa de **3** varreduras seguidas (zero continua com 2) e sai
  sempre `low`, mesmo em partida; nunca escala.
- A "escalada" ao entrar na partida (`data.escalado`, `data.continua_desde`) sai como **`info`** (só dado), e só para
  `causa = zero`. Nenhum `medium` novo sem prova nova.
- Fontes que oscilam por natureza — `processos_elevados`, `eventos_24h`, `threads_dos_servicos` — avisam no máximo
  **1** vez por execução (sem re-armar); as outras mantêm o teto de 3.

### Artefatos

- **Amcache**: o `.LOG1/.LOG2` é relido no máximo a cada 10 min; leitura incompleta (timeout) é refeita depois de
  5 min e o resultado parcial é somado ao anterior em vez de substituí-lo. Nome com lixo não-ASCII no começo
  (ex. byte de tamanho do hive) é limpo antes de comparar.
- **PCA**: o texto ANSI é lido com a code page do sistema (`GetACP`), não a da cultura do usuário; `PCA_MATCH`
  confere a existência do arquivo no disco uma vez por caminho por varredura.

## v1.17 (app 1.15.0): cofre de cheats — o próprio arquivo do cheat

Pedido do dono (2026-12-05): além da impressão digital, guardar o PRÓPRIO arquivo do cheat no site, para a staff ter a prova antes e depois de marcar "Hacker confirmado". Site: `src/hidra-cofre.js`, aba **Cofre** do painel.

### Quando o site pede
- A staff marcou o arquivo ("Marcar como cheat" ou "Hacker confirmado") ou clicou em "Pedir o arquivo" (página do jogador → PC → Arquivos vistos).
- Um alerta médio/grave aponta para um executável já visto neste PC, sem assinatura digital (o detalhe do alerta é o caminho).
- O arquivo de uma impressão digital conhecida ou disfarçado (`MASQUERADE`) chegou em `/api/ac/arquivos`.

### No sinal
`POST /api/ac/sinal` → resposta com `amostras: ["<sha256>", ...]` (até 2, só de arquivos que ESTE PC já listou, cada um no máximo a cada 10 min por PC). Hidra System desligado: nunca vem.

O app (`SampleRules`, `Agent.SendSamplesAsync`):
1. Procura a impressão digital na lista desta execução (`FingerprintCache.FindBySha`). Não achou: não responde (o site pede de novo depois). **O site nunca manda caminho**: documento, foto ou qualquer arquivo que o Hidra não listou como executável nunca sai.
2. Arquivo sumiu / maior que 16 MB / não deu para ler / impressão digital mudou: `POST /api/ac/amostra` em JSON `{"sha256":"…","falta":"sumiu|grande|erro|mudou"}`. O site anota e não pede mais a ESTE PC.
3. Senão: `POST /api/ac/amostra` com o arquivo em gzip — `Content-Type: application/octet-stream`, `Content-Encoding: gzip`, `X-AC-Sha256: <sha256>`, `X-AC-Name: <nome escapado com %>`. Até 18 MB comprimido, 16 MB original.

### Respostas de `/api/ac/amostra`
- `{"ok":true,"stored":true}` guardado; `{"ok":true,"stored":true,"already":true}` já estava; `{"ok":true,"stored":false,"full":true}` cofre cheio (só entra o que está marcado como cheat).
- `{"ok":true,"noted":true}` aviso de falta anotado.
- `400 sample_mismatch` o conteúdo não bate com a impressão digital; `409 not_wanted` o site não pediu esse arquivo a este PC; `413 too_large`; `415` sem gzip.
- Hidra System desligado: `{"ok":true,"paused":true,...}` (nada guardado).

### No site
Cifrado com `HIDRA_DATA_KEY` (AES-256-GCM, igual aos prints). Guardado no Blob storage da Square (privado) quando a variável `HIDRA_BLOB_KEY` existe; senão no disco do site (`data/hidra/cofre`) e sobe para o Blob sozinho quando a chave aparecer. Baixar: só o dono (`HIDRA_OWNER_IDS`), num .zip com a senha `infected`, arquivo dentro terminando em `.amostra`. Não marcado sai em 30 dias; marcado fica.

## v1.18 (app 1.16.0): atualização automática

Pedido do dono (Fase 3, 2026-12-05): o PC do jogador passa para a versão oficial nova sozinho, sem ninguém baixar nada. Site: `src/hidra-atualizacao.js`. App: `Core/UpdateRules.cs`, `Platform/Updater.cs`.

### Quando o site oferece
No `POST /api/ac/sinal`, a resposta traz `atualizacao: {"version":"1.17.0","sha256":"…","size":71555580}` só quando TUDO vale:
- o app que mandou o sinal é 1.16.0 ou mais novo (as versões antigas não sabem se atualizar) e mais velho que a versão publicada em `data/hidra/HidraAC.json`;
- nenhum jogo aberto, nada pedido ao PC neste sinal (análise, teste de menu) e o jogador não está na janela de uma partida do campeonato;
- a variável `HIDRA_AUTO_UPDATE` não é `off` (desliga tudo na hora, sem publicar nada).

### Download
`GET /api/ac/atualizacao` com o token do PC (`Authorization: Bearer …`). Resposta `200 application/octet-stream` com o exe inteiro (as partes juntadas), `Content-Length`, `X-AC-Version` e `X-AC-Sha256`. No máximo 1 download a cada 10 min por PC (`429`); sem versão publicada `404 no_update`; sem token `401`; outro método `405`. Fica no registro do site como `hidra.update.download`.

### No app
1. Confere a oferta: impressão digital válida, tamanho entre 1 MB e 200 MB, versão maior que a dele. A mesma versão é tentada no máximo a cada 30 min.
2. Só segue com o Hidra instalado em Arquivos de Programas (exe solto e build de teste nunca se atualizam), sem jogo aberto, sem análise, sem teste de menu e sem ban. Confere isso antes e depois de baixar.
3. Baixa para `%ProgramFiles%\HidraAC\atualizacao\HidraAC-<versão>.exe` (pasta que só administrador altera; link na pasta = recusa). Confere tamanho, impressão digital e a versão gravada no próprio exe; qualquer diferença apaga o arquivo.
4. Abre o exe novo com `--esperar=<pid>` (impressão digital conferida de novo logo antes). **Só se abriu**, fecha pelo caminho do "Sair": avisa o site e marca a sessão como fechada pelo app (não vira queda nem `APP_KILLED`). Se não abriu, o Hidra antigo segue ligado.
5. O exe novo espera o antigo fechar (até 2 min), se instala em Arquivos de Programas e abre de lá. 30 s depois a pasta `atualizacao` é limpa.

### Publicar uma versão nova
Igual a antes: partes `data/hidra/HidraAC.exe.NNN` e por último o índice `data/hidra/HidraAC.json`. Os PCs com 1.16.0+ passam para ela no próximo sinal parado.

### Assinatura da oferta (correção de segurança, 2026-12-06)
Antes o app só conferia o arquivo contra o `sha256` que o **mesmo** site mandava: quem invadisse o site (conta da Square, deploy, falha de escrita) trocava o exe e o índice e rodava código como administrador em todos os PCs. Agora:
- O índice `data/hidra/HidraAC.json` leva também `"sig"`: assinatura **ECDSA P-256 / SHA-256**, formato **IEEE P1363** (r‖s, 64 bytes), em **base64**, sobre o texto exato (UTF-8):
  `hidra-update|v1|{version}|{sha256}|{size}` — `version` com 3 partes (`1.17.0`; `1.17.0.0` vira `1.17.0`), `sha256` em hex minúsculo, `size` em decimal.
- A chave **pública** fica embutida no app (`UpdateRules.UpdatePublicKey`, SubjectPublicKeyInfo DER em base64). A chave **privada** fica só com o dono, fora da Square Cloud, do GitHub e do chat (padrão: `Backups\HIDRA_UPDATE_KEY-GUARDAR-FORA-DO-SERVIDOR.pem`).
- O site **nunca assina**: só repassa o `sig` do índice na oferta do sinal: `atualizacao: {"version","sha256","size","sig"}`.
- O app recusa a oferta **antes de baixar** se `sig` faltar, não for base64, for de outra chave ou não bater com versão/sha/tamanho. O resto da conferência (tamanho, impressão digital e versão do exe baixado, e de novo antes de abrir) continua igual.
- Assinar (no PC do dono, depois de gerar as partes e o índice, antes de subir o índice):
  `node tools/assinar-atualizacao.js <caminho>\HidraAC.json [chave.pem]` — confere a chave contra a pública do app, confere as partes `HidraAC.exe.NNN` ao lado do índice (sha256 e tamanho) quando estão lá, e grava `"sig"` no índice junto com `version` (3 partes), `sha256` (minúsculo) e `size` (número) já normalizados — o site confere a assinatura com o que está no índice, então `1.17.0.0` no índice nunca fica com assinatura de `1.17.0`. Nunca imprime a chave. `node tools/assinar-atualizacao.js --conferir-chave [chave.pem]` só diz se a chave é a certa.
- Transição: os PCs com 1.16.x ainda não conferem a assinatura; a primeira versão com a conferência chega a eles pelo caminho antigo (índice com ou sem `sig`, o 1.16.x ignora o campo). Dali em diante, oferta sem `sig` válido não instala.

## v1.19 (app 1.17.0): as 4 fontes da telagem — Uso de dados, data de compilação, diário USN no log Ntfs e nome aleatório

Pedido do dono (2026-12-06): as quatro fontes que a telagem concorrente usa. **Tudo é aditivo e tudo é pista**: nenhum código novo entra no banimento automático, nem no app nem no site (o auto-ban continua só para arquivo marcado "Hacker confirmado"). Gravidade no máximo `medium`; a única exceção é o `NTFS_USN_DELETED` por `fsutil` nas últimas 24 h, que pode ser `high` (prova do comando de apagar o diário; a staff decide). As quatro funcionam **sem administrador**, rodam com prioridade mínima e têm teto de itens e de tempo.

**Ordem de publicação: o site primeiro.** O site joga fora código que não está no `FINDING_CODES`; se o app 1.17.0 sair antes, os achados novos se perdem sem aviso.

### 1) `POST /api/ac/arquivos` — campos novos e opcionais em `files[]`
- `pe_ts`: inteiro, segundos Unix UTC do TimeDateStamp do cabeçalho COFF. Só quando a data é aproveitável: `1104537600 ≤ ts ≤ agora+2 d`, fora da lista de bloqueio, sem entrada REPRO no diretório de debug e não é assembly .NET (diretório CLR).
- `pe_maq`: inteiro, o Machine do COFF (`332` x86, `34404` x64, `43620` arm64). Vai sempre que o cabeçalho foi lido.
- `pe_repro`: `true` só quando o PE tem entrada REPRO (o "TimeDateStamp" é um hash). Nesse caso `pe_ts` **não** vai.
- `source` ganha `"rastro"` (exe que ainda existe, visto rodar pelo BAM nos últimos 7 dias ou pelo Amcache) e `"uso_dados"` (visto no Uso de dados). Até 150 por varredura, pastas de usuário primeiro, fora de `C:\Windows` e das pastas de programas conhecidos, dentro do teto de sempre (300 hashes / ~15 s). O cofre pode pedir esses arquivos pelos mesmos pedidos de sempre.
- Lista de bloqueio (igual no app, `PeStampRules.Denylist`, e no site, `src/hidra-pe.js` `DENY`): `0`, `0xFFFFFFFF`, `0x2A425E19` (Delphi) e o `apphost.exe`/`singlefilehost.exe` do .NET 8.0.33 x64/x86/arm64 (`0x6ADA71A9`, `0x6ADA6F8E`, `0x6ADA712A`, `0x6ADA6EFF`, `0x6ADA6FF1`, `0x6ADA6D34`). `tools/datas-apphost.ps1` regera a lista a partir dos packs do SDK instalados (só lê arquivos).

Exemplo: `{"sha256":"…","name":"aD2T54IRZJ0nDjkP.exe","path":"C:\\Users\\x\\Downloads\\aD2T54IRZJ0nDjkP.exe","size":812032,"signer":"","source":"downloads","pe_id":"…","pe_imp_id":"…","pe_ts":1733412345,"pe_maq":34404}`

Site antigo ignora os campos (fonte desconhecida vira `process`).

### 2) Política (`GET /api/ac/politica`), campos novos
- `data_usage_days`: inteiro de 1 a 60, padrão 30 (maior janela consultada no Uso de dados).
- `signatures.pe_timestamps`: `[{"ts":1733412345,"maq":34404,"label":"Família Vbr","severity":"medium"}]`. `maq` 0 ou ausente = qualquer Machine. O app descarta data inválida ou da lista de bloqueio, repete `(ts,maq)` uma vez só, limita a severidade a `medium` (`high` vira `medium`, `info` vira `low`) e corta em 500.
- `random_name_allow`: `["trecho", …]`, opcional; trechos (3+ letras) que nunca contam como nome aleatório.
- App antigo ignora propriedades desconhecidas. App novo com site antigo: sem famílias, `PE_STAMP_MATCH` nunca dispara; as outras 3 fontes funcionam sozinhas.

### 3) Achados (`POST /api/ac/achados`)
O `detail` de `DATA_USAGE_*`, `PE_STAMP_MATCH` e `RANDOM_NAME_EXE` é **exatamente o caminho DOS** do arquivo (dedupe por arquivo; o cofre pede o arquivo sozinho). `data` com no máximo 20 chaves; o carimbo de fase continua.

| Código | Gravidade | Quando |
|---|---|---|
| `DATA_USAGE_MATCH` | low/medium (a da assinatura, teto medium) | nome do exe bate com `signatures.processes`/`file_names` e o programa usou 1 MB+ de rede |
| `DATA_USAGE_GONE` | low; medium com nome aleatório ou 50 MB+ em 24 h | exe que usou 1 MB+ em 7 d, **não existe mais**, está em pasta de usuário (`X:\Users\…`, outra unidade, `ProgramData` fora de Microsoft), fora das pastas de ruído e sem outro exe do MESMO nome ainda no disco (atualização automática) |
| `PE_STAMP_MATCH` | low; medium sem assinatura válida + (Downloads/Desktop/Temp/rastro, rodando, usou rede ou nome aleatório) | data de compilação aproveitável igual à de uma família de `signatures.pe_timestamps` (Machine casando), arquivo sem assinatura válida, SHA fora de `signatures.hashes` (senão já é `HASH_MATCH`) e data que não é comum neste PC (3+ arquivos diferentes ou algum assinado). Teto 6 |
| `NTFS_USN_DELETED` | low/medium/high | evento 501 do `Microsoft-Windows-Ntfs/Operational` (7 d) **efetivo**: o diário daquele volume hoje é outro, ou não existe. `fsutil` até 24 h = high; de 24 h a 7 d = medium; processo fora do sistema = medium; do sistema = low. Volume não conferido (sem admin, sem letra): no máximo medium, e processo do sistema não vira achado. 501 com o MESMO id do diário atual (SearchIndexer faz isso todo dia) não vira achado. Teto 10 |
| `NTFS_USN_CREATED` | low | evento 500 sozinho, por `fsutil` ou processo fora do sistema (500 até 10 min depois de um 501 no mesmo volume entra no achado do 501) |
| `RANDOM_NAME_EXE` | low/medium (nunca high) | nome aleatório (nota 5+) **e** assinatura que não é válida **e** outra pista; 2+ pistas, rede de 10 MB+, data de família ou injetor = medium. Teto 8 |

Rótulos e dados:
- `DATA_USAGE_MATCH`: label = label da assinatura. `data`: `caminho`, `caminho_dispositivo`, `mb`, `mb_enviados`, `mb_recebidos`, `janela` (`"2h"|"24h"|"7d"|"30d"`, ou `"<N>d"` quando `data_usage_days` muda), `existe`, `assinatura` (só se existe), `perfis`.
- `DATA_USAGE_GONE`: label `"Pista: programa apagado que usou a internet"`; as mesmas chaves + `nome_aleatorio`.
- `PE_STAMP_MATCH`: label `"Pista: data de compilação igual a <família>"`. `data`: `caminho`, `sha256`, `compilado_utc` (ISO), `ts`, `maq`, `familia`, `assinatura`, `origem`, `motivos` (`"pasta_usuario,rodando,usou_rede,nome_aleatorio"`, só as verdadeiras).
- `NTFS_USN_DELETED`: label `"Diário USN apagado (evento 501)"`; detail `"<vol> por <processo> em AAAA-MM-DD HH:MMZ (diário 0x… → 0x…|sem diário|não conferido)"`. `data`: `volume`, `processo`, `quando_utc`, `diario_evento`, `diario_atual`, `efetivo` (`"sim"|"nao_conferido"`), `usn_atual`, `recriado_por`, `recriado_utc`, `horas`.
- `NTFS_USN_CREATED`: label `"Diário USN criado por programa (evento 500)"`; detail `"<vol> por <processo> em AAAA-MM-DD HH:MMZ"`. `data`: `volume`, `processo`, `quando_utc`, `diario_evento`, `tamanho_max`.
- `RANDOM_NAME_EXE`: label `"Pista: executável com nome sem sentido"`; detail = caminho (ou só o nome, quando veio só do Prefetch). `data`: `nome`, `caminho`, `nota`, `motivos_nome`, `pistas` (`"sem_assinatura,pasta_usuario,rodou_48h,usou_rede,apagado,data_de_familia,injetor,texto"`, só as verdadeiras), `assinatura` (`valida|invalida|nenhuma|desconhecida`), `existe`, `mb_rede`.
- Rajada de limpeza (`CleanupBurst`): `NTFS_USN_DELETED` conta como o mesmo ato do `USN_JOURNAL_RESET` ("diário USN recriado"), para o mesmo apagamento não virar duas limpezas.

### 4) Relatório de telagem (`POST /api/ac/relatorio`)
- `sections.uso_dados`: `[{"caminho":"C:\\…\\glyqsikhawxoyzqr.exe","nome":"glyqsikhawxoyzqr.exe","enviados":1234,"recebidos":282066944,"janela":"7d","existe":false,"nome_aleatorio":true,"compilado":"2026-11-30T21:14:05Z"}]`. Até 1000 linhas, por bytes. Id de app da loja vai cru em `caminho` (sem `existe`). `compilado` só quando a data é aproveitável e o arquivo já foi lido pelas impressões digitais (zero leitura nova). `truncated.uso_dados = true` quando a API falhou, o DusmSvc está parado ou não há histórico. A seção entra no corte de tamanho como as outras.
- `sections.eventos`: linhas novas com `log` `"Microsoft-Windows-Ntfs/Operational"`, `id` 500/501 e `mensagem` `"Processo=fsutil.exe; Volume=D:; Diario=0x…; Usn=0x…"` (500 acrescenta `; Maximo=0x…`).
- `processos[]`, `drivers[]` e `injecao[]`: campo opcional `compilado` (ISO UTC), tirado do cache das impressões digitais.

### 5) Cobertura (`EVIDENCE_COVERAGE.data.fontes`)
- `uso_de_dados` (chave `data_usage_apps`, verificação `data_usage`; morto = "servico Uso de dados (DusmSvc) parado ou sem historico", detalhe = erro da leitura).
- `eventos_ntfs` (chave `ntfs_log_ok`, verificação `usn`; morto = "log Microsoft-Windows-Ntfs/Operational desligado ou ilegivel", detalhe = `log desligado`/`log inexistente`/`ilegivel: …`). Desligar esse log pela linha de comando aparece como `EVIDENCE_GAP`, sem código novo.
- Stats novos no sinal: `data_usage_apps`, `data_usage_ms`, `data_usage_erro`, `pe_stamps_lidos`, `pe_stamp_matches`, `ntfs_log_ok`, `ntfs_log`, `ntfs_usn_eventos`, `ntfs_ignorados`, `random_names_lidos`, `random_names_aleatorios`.

### 6) Como o app evita falso positivo
- **Uso de dados**: ignora `\Windows\`, Program Files, WindowsApps, `AppData\Local\Microsoft\`, Package Cache, `.nuget`/npm/node_modules, Steam/Riot/Epic, pastas `app-N.` (Squirrel) e `Temp\{GUID}\`/`Temp\is-XXXXX.tmp\` (instaladores). `Rar$EX` e Temp genérico **não** são ruído. Na dúvida sobre existência, considera que existe. Cada caminho uma vez por execução; teto 10.
- **Data de compilação**: lista de bloqueio, sem REPRO, sem .NET, data comum no próprio PC descartada, assinatura válida nunca acusa; sem família na política nunca dispara.
- **Ntfs**: só 501 efetivo; processos do sistema (`System`, `svchost`, `SearchIndexer`, `TiWorker`, `TrustedInstaller`, `defrag`, `chkdsk`, `autochk`, `MsMpEng`, `VSSVC`, `smss`, `wininit`, `SetupHost`, `SetupPlatform`; nome cortado em 14 caracteres comparado pelo começo) viram low ou nada.
- **Nome aleatório**: só exe/dll/scr/sys de 10 a 40 caracteres alfanuméricos; exceções (GUID, hex 12+, só dígitos, `is-`, `setup`, `unins`, `nsis`, `tmp`, `~`, `_`, `dotnet`, `vc_redist`) e dicionário de ~300 palavras; caixa não decide sozinha (SRUM vem em minúsculas, Prefetch em maiúsculas). Testado: 0 de ~320 nomes reais (em 3 formas de caixa) e 95%+ de 500 nomes sorteados.

### 7) Nada muda em
`/api/ac/sinal`, `/api/ac/amostra`, `/api/ac/print` e no hwid.
