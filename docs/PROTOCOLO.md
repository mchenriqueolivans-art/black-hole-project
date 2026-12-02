# Hidra AC — protocolo app ↔ servidor (v1.1)

Hidra AC (Hidra Ant Cheater) é o anti-cheat de campeonato do BLACK HOLE. Ele roda no PC do
jogador durante a partida e conversa com o site (`WinnersCup-Avancado`, módulo `src/hidra-ac.js`).

Regra de ouro: **o app só observa e relata**. Ninguém é banido automaticamente; o servidor
transforma achados em alertas que a staff revisa no painel `/admin/hidra`.

## Endereço

- Produção: `https://blackholecup.com.br`
- Testes: o app aceita `--server http://127.0.0.1:<porta>` (HTTP só é aceito para `127.0.0.1`/`localhost`).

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

## Identificação da máquina (hwid)

O app nunca manda o valor bruto: manda **SHA-256 hex (minúsculo)** de cada componente, com o prefixo
`hidra:` antes de hashear (ex.: `sha256("hidra:" + MachineGuid)`):

| campo     | origem                                                                 |
|-----------|------------------------------------------------------------------------|
| `machine` | `HKLM\SOFTWARE\Microsoft\Cryptography\MachineGuid`                     |
| `board`   | WMI `Win32_ComputerSystemProduct.UUID` (vazio se genérico: só `0`/`F`/`FFFFFFFF-…`/`03000200-0400-0500-0006-000700080009`) |
| `disk`    | WMI `Win32_DiskDrive.SerialNumber` do disco do sistema (aparado)       |

Campo ausente/ilegível = `""`. Banimento por máquina vale quando **2 ou mais** componentes batem.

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
| `SERVICE_DISABLED`       | serviço obrigatório desativado                                         |
| `PREFETCH_MATCH`         | arquivo .pf recente (24 h) com nome que bate com `signatures.processes`|
| `PREFETCH_EMPTY`         | pasta Prefetch com menos de `prefetch_min_files` arquivos (limpeza)    |
| `BAM_MATCH`              | registro BAM mostra execução recente (24 h) de programa da lista       |
| `EVENTLOG_CLEARED`       | evento 1102 (Security) ou 104 (System) nos últimos 7 dias              |
| `DEBUGGER`               | depurador ligado ao próprio Hidra AC                                   |
| `SELF_TAMPER`            | hash do próprio .exe mudou durante a execução                          |
| `NOT_ADMIN`              | app sem privilégio de administrador (varredura incompleta) — `medium`  |
| `DEVICE_MATCH`           | aparelho USB/PCI/HID presente bate com `signatures.devices` (DMA, Cronus, KMBox, Arduino…) |
| `DEVICE_CONNECTED`       | aparelho USB/HID/PCI novo plugado durante a execução — `low`           |
| `DEVICE_REMOVED`         | aparelho USB/HID/PCI removido durante a execução — `info`              |
| `DEVICE_MULTIPLE_MICE`   | mais de 2 mouses FÍSICOS externos (sem touchpad) — `low`              |
| `SERVICE_THREADS_SUSPENDED` | serviço obrigatório "rodando" com threads suspensas (finge que roda). `high` em EventLog/SysMain/PcaSvc/DPS, `medium` nos demais. detail: serviço, suspensas/total |
| `PREFETCH_DISABLED`      | `...PrefetchParametersEnablePrefetcher` = 0 — `medium`             |
| `USN_JOURNAL_RESET`      | `UsnJournalID` de um volume mudou durante a execução, ou evento Application 3079 nas últimas 24 h — `high` |
| `EVENTLOG_SERVICE_RESTART` | System 7036 com EventLog/serviço obrigatório parando (24 h) — `high` p/ EventLog, `medium` demais |
| `TIME_CHANGED`           | Security 4616 (24 h) feito por processo que não é svchost — `high`     |
| `DRIVER_SERVICE_INSTALLED` | System 7045 tipo kernel driver (24 h) — `medium`; `high` se caminho em Temp/Downloads/Desktop |
| `SECURITY_POSTURE`       | 1× por execução, `info`: VBS/HVCI/proteção DMA/Secure Boot (detail curto, ex. `vbs=on hvci=off dma=on secureboot=on`) |
| `INPUT_INJECTED`         | eventos de mouse/teclado com `LLMHF_INJECTED` enquanto o jogo está em foco; só contagem/taxa — `low`/`medium` |

Severidades: `info`, `low`, `medium`, `high`. A severidade de assinatura vem da política.

### `POST /api/ac/print`
Corpo = JPEG cru (`Content-Type: image/jpeg`), até 2 MB, largura máxima 1600 px.
Cabeçalhos: `X-AC-Boot: <boot_id>`, `X-AC-Reason: periodico|achado|pedido`.
→ `200 {"ok":true,"id":123}`

### `POST /api/ac/sair`
`{"boot_id":"…"}` quando o jogador fecha o app normalmente → o painel mostra "fechou o app".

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
`amcache` [{caminho,sha1,quando,editora}] (max 2000) · `userassist` [{programa,vezes,ultima}] (max 500) ·
`crashes` [{programa,quando,modulo}] (max 200) · `conexoes` [{processo,remoto,porta,estado}] (max 500) ·
`rede` [{adaptador,descricao,vpn}] (max 50) · `usb` [{id,nome}] · `pci` [{id,nome}] (max 300 cada) ·
`injecao` [{caminho,sha256,motivo,apis,assinatura}] (max 300).
Sem conteúdo de arquivos, sem linhas de comando completas (corte em 200 caracteres e tire o que parecer
token/senha: parâmetros com `token`, `password`, `key=`).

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
| `MENU_PROBE` | `high` se, depois de alguma tecla, surgiu janela visível nova (ou mudou visível/afinidade/layered/tamanho > 10 px) de processo sem assinatura válida ou escondida da captura, OU a área do monitor do jogo (miniatura de 160 px, pixel muda quando um canal varia > 32) mudou > 3% e voltou (< 1,5%) quando a tecla foi apertada de novo. Senão `info` (detail "nada apareceu (N tecla(s))"). |

`data` do `MENU_PROBE` (exceção ao "objeto plano" da v1.4: tem lista):
```json
{"keys":[{"key":"Insert","diff_pct":8.4,"closed_diff_pct":0.3,
  "new_windows":[{"pid":4321,"exe":"x.exe","titulo":"…","classe":"ImGui Platform","assinatura":"nenhuma",
                  "captura":"escondida","retangulo":"0,0,1920x1080"}],
  "changed_windows":[…]}]}
```
No máximo 10 janelas por lista e 10 teclas.

### Política
`menu_probe_keys`: lista de teclas (`Insert`, `Home`, `End`, `Delete`, `PageUp`, `PageDown`, `F1`…`F24`,
`RightShift`, `LeftShift`, `RightCtrl`, `LeftCtrl`, `RightAlt`, `Tab`, `CapsLock`, `Numpad0`, uma letra ou
dígito). Desconhecidas são ignoradas; ausente/vazia = `["Insert","Home","End","Delete","F8","RightShift"]`;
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
