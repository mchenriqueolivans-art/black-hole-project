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
  - **varredura completa** a cada `scan_seconds`, envia achados novos em `/api/ac/achados`
    (até 50 por envio, sem repetir na mesma execução); achado `high` gera print na hora;
  - **print da tela** a cada `print_minutes` (JPEG, largura máx. 1600) em `/api/ac/print`.

### Verificações (`src/HidraAC/Checks`)

| Verificação | O que olha | Códigos |
|---|---|---|
| `ServicesCheck` | 8 serviços obrigatórios (estado + `Start` no registro) | `SERVICE_STOPPED`, `SERVICE_DISABLED` |
| `ProcessCheck` | nomes dos processos e títulos das janelas visíveis | `PROCESS_MATCH`, `WINDOW_MATCH` |
| `DriverCheck` | drivers carregados (psapi; sem admin usa WMI) | `DRIVER_MATCH` |
| `GameCheck` | DLLs no processo do jogo (32 ou 64 bits) | `MODULE_MATCH`, `MODULE_SUSPICIOUS_DIR`, `GAME_MODULES_UNREADABLE` |
| `PrefetchCheck` | `C:\Windows\Prefetch` (24 h) | `PREFETCH_MATCH`, `PREFETCH_EMPTY` |
| `BamCheck` | registro BAM (execuções nas últimas 24 h) | `BAM_MATCH` |
| `EventLogCheck` | logs limpos nos últimos 7 dias (Security 1102 / System 104) | `EVENTLOG_CLEARED` |
| `DeviceCheck` | aparelhos PnP (cabo: DMA, Cronus, KMBox, Arduino...) | `DEVICE_MATCH`, `DEVICE_CONNECTED`, `DEVICE_REMOVED`, `DEVICE_MULTIPLE_MICE` |
| `SelfCheck` | depurador no Hidra AC e .exe alterado | `DEBUGGER`, `SELF_TAMPER` |
| `AdminCheck` | aberto sem administrador | `NOT_ADMIN` |

Cada verificação roda isolada: se uma falhar, as outras continuam.

### Onde ficam os arquivos no PC

- Token do aparelho: `%ProgramData%\HidraAC\device.dat` (protegido com DPAPI da máquina).
- Logs: `%ProgramData%\HidraAC\logs\hidra-AAAAMMDD.log` (guarda 7 dias; o token nunca vai para o log).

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
```

Autoteste no PC (sem rede, usa a política de exemplo embutida e imprime JSON):

```bash
dotnet build src/HidraAC -p:HidraTestManifest=true
src/HidraAC/bin/Debug/net8.0-windows/HidraAC.exe --selftest
```

## Como publicar (um único HidraAC.exe)

```bash
dotnet publish src/HidraAC/HidraAC.csproj -c Release -r win-x64 \
  -p:PublishSingleFile=true -p:SelfContained=true -p:PublishTrimmed=false -o dist
```

Sai `dist/HidraAC.exe` (~70 MB, não precisa instalar .NET). Ele pede administrador ao abrir.
Para um .exe de teste que não pede administrador, some `-p:HidraTestManifest=true` e use outra pasta em `-o`.

## Como rodar contra um servidor local

```bash
HidraAC.exe --server http://127.0.0.1:8911
```

HTTP só é aceito para `127.0.0.1` e `localhost`; qualquer outro endereço precisa ser `https://`.
Sem `--server`, usa `https://blackholecup.com.br`. O token salvo vale só para o servidor em que foi
pareado.
