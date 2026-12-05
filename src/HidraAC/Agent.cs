using HidraAC.Checks;
using HidraAC.Core;
using HidraAC.Net;
using HidraAC.Platform;

namespace HidraAC;

public enum AgentPhase
{
    /// <summary>Sem token: mostrar a tela de codigo.</summary>
    NeedCode,
    Running,
    Banned,
    Outdated,
}

/// <summary>Foto do estado para a tela (imutavel).</summary>
public sealed record AgentStatus(
    AgentPhase Phase,
    string? PlayerName,
    bool Connected,
    bool EverConnected,
    string State,
    string? GameName,
    IReadOnlyList<ServiceState> Services,
    string? Message,
    bool IsAdmin,
    /// <summary>auto_fix_services ligado, com admin, e o ultimo religamento deu certo: o botao some.</summary>
    bool AutoFixActive = false,
    /// <summary>"Abrir junto com o Windows" ligado.</summary>
    bool StartWithWindows = true,
    /// <summary>Quando terminou a ultima varredura completa.</summary>
    DateTime? LastScanUtc = null);

/// <summary>
/// Coracao do app: batimento, varredura, prints e envio de achados. Roda em segundo plano e nunca derruba o app.
/// </summary>
public sealed class Agent : IDisposable
{
    private const int FailuresForOffline = 3;

    private readonly ApiClient _api;
    private readonly TokenStore _store;
    private readonly InputMonitor _input = new();
    private readonly FingerprintCache _fingerprints = new();
    private volatile bool _paused;
    private volatile PcInfo? _pc;
    private DateTime? _pcSentAt;
    private int _pcCollecting;
    private long _lastScanMs;
    private volatile int _lastScanErrors;
    private static readonly TimeSpan PcEvery = TimeSpan.FromMinutes(10);
    private readonly Scanner _scanner;
    private readonly PrintScheduler _printScheduler = new();
    private readonly ScanScheduler _scanScheduler = new();
    private volatile bool _gameOpen;
    private volatile string? _gameId;
    /// <summary>v1.14: fase da partida (jogo aberto / em primeiro plano) - carimba todo achado e vai no sinal.</summary>
    private readonly GameWatcher _gameWatcher = new();
    private DateTime? _lastReportUtc;
    private int _reportBusy;
    private readonly ServiceWatch _serviceWatch = new();
    private volatile bool _autoFixFailed;
    private readonly bool _manageAutostart;
    private DateTime? _lastScanUtc;
    private readonly FindingDeduper _dedupe = new();
    private readonly SemaphoreSlim _scanWake = new(0);
    private readonly SemaphoreSlim _scanLock = new(1, 1);
    private readonly SemaphoreSlim _printLock = new(1, 1);
    private readonly object _lock = new();

    // v1.7: congelamento, queda de conexao, fila em disco, limites por hora e espera entre tentativas
    private readonly ConnectionGap _gap = new();
    private readonly PendingFindings _queue;
    private readonly HourlyBudget _printBudget = new();
    private readonly HourlyBudget _autoPrintBudget = new();
    private readonly HourlyBudget _findingBudget = new();
    private readonly HourlyBudget _reportBudget = new();
    private long _backoffUntilMs;
    private int _flushBusy;

    // v1.11 (app 1.9.0): diario da sessao, analise da staff, limpeza em rajada
    private readonly SessionStore _journal;
    private bool _pairedAtLaunch;
    private Task<PrevRun?>? _prevRun;
    private volatile bool _prevRunDelivered;
    private volatile bool _review;
    private readonly CleanupBurst _burst = new();

    private CancellationTokenSource? _cts;
    private Policy _policy = Policy.BuiltIn();
    private bool _policyFromServer;
    private long _seq;
    private int _failures;
    private bool _everConnected;
    private int _nextSeconds;
    private List<Finding> _lastScan = new();
    private bool _scanned;
    private string? _gameName;
    private IReadOnlyList<ServiceState> _services = Array.Empty<ServiceState>();
    private AgentPhase _phase;
    private string? _message;
    private DeviceRecord? _device;

    public string BootId { get; } = Guid.NewGuid().ToString();
    public string AppVersion { get; } = SystemProbe.AppVersion;
    public string BuildHash { get; }
    public bool IsAdmin { get; } = SystemProbe.IsAdmin();

    public event Action<AgentStatus>? StatusChanged;

    /// <summary>Banimento novo (id ainda nao mostrado neste PC): a tela pede a trava de 40 s.</summary>
    public event Action<BanInfo>? BanLockRequested;

    /// <summary>v1.10: outro jogador foi banido — aviso pequeno no canto com som (uma vez por id).</summary>
    public event Action<BanNotice>? BanNoticeReceived;

    /// <summary>v1.18 (app 1.16.0): versao nova baixada e conferida (caminho, SHA-256). A tela abre o exe novo e fecha pelo caminho normal.</summary>
    public event Action<string, string>? UpdateReady;
    private readonly HashSet<long> _noticesShown = new();

    /// <param name="manageAutostart">false nos testes: nunca mexe na tarefa agendada de verdade.</param>
    /// <param name="watchStore">Tokens de vigia (null = %ProgramData%\HidraAC\vigia.dat; nos testes, um arquivo temporario).</param>
    public Agent(ApiClient api, TokenStore store, bool manageAutostart = true, WatchTokenStore? watchStore = null)
    {
        _manageAutostart = manageAutostart;
        _watchStore = watchStore ?? new WatchTokenStore(manageAutostart ? null : Path.Combine(Path.GetTempPath(), $"hidra-vigia-{Guid.NewGuid():N}.dat"));
        _watchTokens = _watchStore.Load();
        // Testes (manageAutostart=false) nunca tocam o %ProgramData% de verdade.
        _queue = new PendingFindings(manageAutostart
            ? Path.Combine(Log.DataDir, "pendentes.json")
            : Path.Combine(Path.GetTempPath(), $"hidra-pendentes-{Guid.NewGuid():N}.json"));
        _journal = new SessionStore(manageAutostart ? null : Path.Combine(Path.GetTempPath(), $"hidra-sessao-{Guid.NewGuid():N}.dat"));
        _api = api;
        _store = store;
        _scanner = new Scanner(input: _input, fingerprints: _fingerprints);
        BuildHash = SystemProbe.Sha256File(SystemProbe.OwnExePath);

        var rec = _store.Load();
        if (rec is not null && SameServer(rec.Server))
        {
            _device = rec;
            _api.Token = rec.Token;
            _phase = AgentPhase.Running;
            _pairedAtLaunch = true; // diario sumido com o PC pareado = rastro apagado (pareado agora nao tem diario antigo)
        }
        else
        {
            _phase = AgentPhase.NeedCode;
        }
        // Nada de WMI/servicos na thread da tela: repositorio WMI travado nao pode impedir o app de abrir.
        var saved = rec?.Hwid;
        _hwid = Task.Run(() =>
        {
            try
            {
                var (now, diskFallback) = HwidCollector.CollectReading();
                return HwidMerge.With(now, saved, diskFallback);
            }
            catch (Exception ex)
            {
                Log.Warn("hwid falhou; usando o do pareamento", ex);
                return saved ?? new Hwid();
            }
        });
        _ = Task.Run(() =>
        {
            var s = SafeInspect(CurrentPolicy);
            lock (_lock) _services = s;
            Publish();
        });
        Log.Info($"Hidra AC {AppVersion} boot {BootId} admin={IsAdmin} servidor={_api.BaseUri}");
    }

    private readonly Task<Hwid> _hwid;

    /// <summary>Hwid desta abertura (coletado em segundo plano; espera no maximo ~25 s).</summary>
    private async Task<Hwid> HwidAsync()
    {
        var done = await Task.WhenAny(_hwid, Task.Delay(TimeSpan.FromSeconds(25))).ConfigureAwait(false);
        return done == _hwid ? await _hwid.ConfigureAwait(false) : _device?.Hwid ?? new Hwid();
    }

    public bool HasToken => _device is not null;
    public Policy CurrentPolicy { get { lock (_lock) return _policy; } }

    private bool SameServer(string server)
        => Uri.TryCreate(server, UriKind.Absolute, out var u) && Uri.Compare(u, _api.BaseUri, UriComponents.SchemeAndServer, UriFormat.Unescaped, StringComparison.OrdinalIgnoreCase) == 0;

    // ------------------------------------------------------------------ estado

    public AgentStatus Snapshot()
    {
        lock (_lock)
        {
            var state = !_scanned ? AgentStates.Stopped : AgentStates.From(_lastScan);
            return new AgentStatus(_phase, _device?.PlayerName, _failures < FailuresForOffline && _everConnected,
                _everConnected, state, _gameName, _services, _message, IsAdmin,
                _policy.AutoFixServices && IsAdmin && !_autoFixFailed,
                _device?.StartWithWindows ?? true,
                _lastScanUtc);
        }
    }

    private void Publish()
    {
        try { StatusChanged?.Invoke(Snapshot()); }
        catch (Exception ex) { Log.Warn("StatusChanged falhou", ex); }
    }

    // ------------------------------------------------------------------ pareamento

    /// <summary>Envia o codigo. Devolve null se deu certo, ou a mensagem de erro em portugues.</summary>
    public async Task<string?> PairAsync(string normalizedCode)
    {
        var req = new PairRequest
        {
            Code = normalizedCode,
            Hwid = await HwidAsync().ConfigureAwait(false),
            DeviceName = Environment.MachineName,
            AppVersion = AppVersion,
            BuildHash = BuildHash,
        };
        var r = await _api.PostJsonAsync<PairResponse>("api/ac/parear", req, auth: false, CancellationToken.None).ConfigureAwait(false);
        if (!r.Ok || string.IsNullOrWhiteSpace(r.Data!.Token))
        {
            Log.Warn($"parear falhou: status {r.Status} {r.Error}");
            // Sem token ainda: nunca abre a trava de banimento a partir do pareamento (so mostra o texto).
            return r.Banned ? BanText(r) : ErrorText.For(r);
        }

        var rec = new DeviceRecord
        {
            Server = _api.BaseUri.ToString(),
            Token = r.Data.Token!,
            PlayerName = r.Data.Player?.Name,
            DiscordId = r.Data.Player?.DiscordId,
            Hwid = req.Hwid, // reusado quando a leitura de uma abertura falhar
            SavedAt = Finding.FormatUtc(DateTime.UtcNow),
        };
        try { _store.Save(rec); }
        catch (Exception ex) { Log.Error("nao deu para salvar device.dat", ex); }
        if (rec.StartWithWindows) ApplyAutostart(true);

        lock (_lock)
        {
            _device = rec;
            _api.Token = rec.Token;
            _everConnected = true;
            _failures = 0;
            _message = null;
        }
        if (r.Data.Policy is not null) SetPolicy(r.Data.Policy);
        Log.Info($"pareado como {rec.PlayerName}");
        return null;
    }

    // ------------------------------------------------------------------ ciclo de vida

    public void Start()
    {
        if (_device is null) return;
        CancellationToken ct;
        lock (_lock)
        {
            if (_cts is not null) return;
            _cts = new CancellationTokenSource();
            _phase = AgentPhase.Running;
            ct = _cts.Token; // lido dentro do lock: um Stop() ao mesmo tempo nao deixa _cts nulo aqui
            // Diario: uma vez por abertura (Start de novo depois de tirar o ban nao recomeca). Le eventos do Windows:
            // fora da thread da tela; o 1o sinal espera ficar pronto.
            var paired = _pairedAtLaunch;
            _prevRun ??= Task.Run(() =>
            {
                try { return _journal.Begin(BootId, paired); }
                catch (Exception ex) { Log.Warn("diario da sessao falhou", ex); return null; }
            });
        }
        _ = Task.Run(async () =>
        {
            // relatorio de abertura depois que a politica (janela, pastas de log) chegou
            try { await Task.Delay(TimeSpan.FromSeconds(20), ct).ConfigureAwait(false); }
            catch (OperationCanceledException) { return; }
            RequestReport(ReportReasons.Start);
        });
        if (_pc is null) RefreshPcInBackground();
        try { _input.Start(); }
        catch (Exception ex) { Log.Warn("monitor de entrada falhou; seguindo sem ele", ex); }
        if (_device?.StartWithWindows == true) _ = Task.Run(() => ApplyAutostart(true)); // exe mudou de lugar? atualiza
        _ = Task.Run(() => HeartbeatLoop(ct));
        _ = Task.Run(() => ScanLoop(ct));
        _ = Task.Run(() => GameAndPrintLoop(ct));
        _ = Task.Run(() => GamePhaseLoop(ct)); // aprimoramento: fase lida a cada 1 s mesmo durante a varredura
        StartFreezeWatch(ct);
        Publish();
    }

    // ------------------------------------------------------------------ congelamento e conexao (v1.7)

    /// <summary>Vigia de 1 s numa thread propria: se o processo for congelado (Suspend), conta ao voltar.</summary>
    private void StartFreezeWatch(CancellationToken ct)
    {
        // Detector novo a cada Start: o intervalo parado entre Stop e Start (ban tirado, re-pareamento) nao conta.
        var detector = new FreezeDetector();
        var t = new Thread(() =>
        {
            var gameBefore = false;
            var tick = 0;
            while (!ct.IsCancellationRequested)
            {
                try
                {
                    var e = detector.Tick(Clocks.BiasedMs, Clocks.UnbiasedMs);
                    var gameNow = _gameOpen;
                    if (e is not null) OnFreeze(e, gameBefore || gameNow, ct);
                    // v1.11: "vivo" no diario a cada 10 s (e na hora em que o jogo abre/fecha).
                    if (++tick >= 10 || gameNow != gameBefore)
                    {
                        tick = 0;
                        _journal.Alive(gameNow, _review);
                    }
                    gameBefore = gameNow;
                }
                catch (Exception ex)
                {
                    Log.Warn("vigia de congelamento falhou", ex);
                }
                ct.WaitHandle.WaitOne(1000);
            }
        })
        {
            IsBackground = true,
            Name = "HidraAC-vigia",
            Priority = ThreadPriority.AboveNormal,
        };
        t.Start();
    }

    private void OnFreeze(FreezeEvent e, bool gameOpen, CancellationToken ct)
    {
        if (e.Sleep)
        {
            Log.Info($"PC dormiu/hibernou por ~{e.GapSeconds} s (nao e congelamento)");
            return;
        }
        Log.Warn($"processo do Hidra ficou congelado {e.GapSeconds} s (jogo aberto: {gameOpen})");
        lock (_lock) _gap.MarkFrozen();
        if (_paused) return;
        var f = FreezeDetector.Finding(e, gameOpen, DateTime.UtcNow);
        _ = Task.Run(() => SendFindingsAsync(new List<Finding> { f }, ct));
    }

    /// <summary>Em espera depois de 429/5xx/rede: nada alem do sinal sai ate passar.</summary>
    private bool InBackoff => Clocks.UnbiasedMs < Interlocked.Read(ref _backoffUntilMs);

    /// <summary>Reenvia a fila em disco (ate 50 por vez, respeitando o limite por hora).</summary>
    private async Task FlushQueueAsync(CancellationToken ct)
    {
        if (Interlocked.Exchange(ref _flushBusy, 1) == 1) return;
        try
        {
            while (!ct.IsCancellationRequested && !InBackoff && !_paused)
            {
                var batch = _queue.Peek(50);
                if (batch.Count == 0) return;
                if (!_findingBudget.TryTake(MonoClock.Now, RateLimits.FindingsPerHour, batch.Count))
                {
                    Log.Info($"fila de achados: limite por hora; {batch.Count} esperam");
                    return;
                }
                var r = await _api.PostJsonAsync<FindingsResponse>("api/ac/achados", new FindingsRequest { BootId = BootId, Findings = batch }, true, ct).ConfigureAwait(false);
                NoteResult(r);
                _sendCounters.Note(SendCounters.Findings, batch.Count, r.Ok);
                if (HandleFatal(r)) return;
                if (!r.Ok)
                {
                    _findingBudget.Refund(batch.Count); // nao foi aceito: nao gasta o limite por hora
                    if (r.Transient) return;            // rede/servidor: tenta quando a conexao voltar
                    var moved = _queue.Rejected(batch, r.Status);
                    Log.Warn($"fila de achados: servidor recusou o lote (status {r.Status}); {moved} foram para rejeitados.json");
                    return;                              // nada de laco quente: tenta no proximo envio que der certo
                }
                _queue.Remove(batch);
                Log.Info($"fila de achados: {batch.Count} reenviado(s), {_queue.Count} na fila");
            }
        }
        catch (OperationCanceledException)
        {
            // parando
        }
        catch (Exception ex)
        {
            Log.Warn("reenviar a fila de achados falhou", ex);
        }
        finally
        {
            Interlocked.Exchange(ref _flushBusy, 0);
        }
    }

    public void Stop()
    {
        CancellationTokenSource? cts;
        lock (_lock)
        {
            cts = _cts;
            _cts = null;
        }
        if (cts is null) return;
        // Sem Dispose: os loops ainda podem olhar o token depois do Cancel.
        try { cts.Cancel(); } catch { /* ignora */ }
    }

    /// <summary>POST /api/ac/sair (fechou o app normalmente). Espera no maximo ~3 s.</summary>
    public async Task SendExitAsync()
    {
        _journal.MarkClosed("sair"); // antes da rede: sem internet na hora, a proxima abertura ainda sabe que foi pelo menu
        if (_device is null || _phase != AgentPhase.Running) return;
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(3));
            await _api.PostJsonAsync<OkResponse>("api/ac/sair", new ExitRequest { BootId = BootId }, true, cts.Token).ConfigureAwait(false);
        }
        catch (Exception ex)
        {
            Log.Warn("sair falhou", ex);
        }
    }

    /// <summary>
    /// Esquece o token localmente (botao "Desconectar este PC" via <see cref="ForgetDeviceAsync"/>, ou 401 revoked).
    /// Aprimoramento: a tarefa "abrir com o Windows" so e apagada quando nao ha token de vigia (com vigia ela fica,
    /// para o vigia de ban rodar depois de reiniciar). O vigia e acordado no fim.
    /// </summary>
    public void ForgetDevice(string? message = null)
    {
        Stop();
        StopBanWatch();
        _watchBanned = null; // o vigia confere de novo logo abaixo (ban por token de vigia volta na hora)
        _store.Delete();
        _journal.Delete();
        ApplyAutostart(DisconnectWatchRules.KeepAutostart(WatchCount, _device?.StartWithWindows ?? true));
        lock (_lock)
        {
            // Pareado de novo nesta abertura: diario novo, sem relato antigo (o PC nao tinha diario para perder).
            _prevRun = null;
            _prevRunDelivered = false;
            _pairedAtLaunch = false;
            _device = null;
            _api.Token = null;
            _phase = AgentPhase.NeedCode;
            _message = message;
            _scanned = false;
            _lastScan = new();
        }
        Log.Info("aparelho desconectado localmente");
        Publish();
        StartWatch();
    }

    private void SetPhase(AgentPhase phase, string? message)
    {
        lock (_lock)
        {
            _phase = phase;
            _message = message;
        }
        Publish();
    }

    /// <summary>Trata 401/403/426 de qualquer rota. Devolve true se o app deve parar de enviar.</summary>
    private bool HandleFatal<T>(ApiResult<T> r)
    {
        if (r.Revoked)
        {
            Log.Warn("token revogado (401)");
            ForgetDevice(ErrorText.For(r));
            return true;
        }
        if (r.Banned)
        {
            Log.Warn($"banido (403) ban={r.Ban?.Id} motivo={r.Ban?.Reason}");
            Stop();
            SetPhase(AgentPhase.Banned, BanText(r));
            MaybeLock(r.Ban);
            StartBanWatch();
            return true;
        }
        if (r.Outdated)
        {
            Log.Warn("desatualizado (426)");
            Stop();
            SetPhase(AgentPhase.Outdated, ErrorText.For(r));
            StartBanWatch(); // confere a cada 60 s e volta sozinho quando liberar
            return true;
        }
        return false;
    }

    /// <summary>Fase do jogo na primeira falha da queda atual (null = sem queda aberta).</summary>
    private (GameSnapshot Snap, DateTime Mono)? _gapStart;

    /// <summary>
    /// Carimbo do HEARTBEAT_GAP (fechamento do ramo): <c>fase</c> e companhia = a fase no INICIO da queda (uma queda
    /// em partida que volta com o jogo fechado nao sai "sem_jogo"); <c>fase_no_envio</c> (aditivo) = a fase de agora.
    /// Sem foto do inicio, igual a antes (fase de agora).
    /// </summary>
    internal static void StampGap(Finding gap, GameSnapshot? atStart, DateTime startMono, GameSnapshot nowSnap, DateTime nowMono)
    {
        if (gap is null) return;
        if (atStart is not null) Checks.Scanner.StampGamePhase(gap, atStart, startMono);
        else Checks.Scanner.StampGamePhase(gap, nowSnap ?? GameSnapshot.None, nowMono);
        gap.With(("fase_no_envio", (nowSnap ?? GameSnapshot.None).Fase));
    }

    /// <param name="upload">print/telagem: estourar os 120 s (internet lenta) nao conta como falha do batimento.</param>
    private void NoteResult<T>(ApiResult<T> r, bool upload = false)
    {
        if (upload && r.TimedOut) return; // nao diz nada sobre a conexao do sinal
        var changed = false;
        Finding? gap = null;
        var now = Clocks.UnbiasedMs;
        (GameSnapshot Snap, DateTime Mono)? gapStart = null;
        lock (_lock)
        {
            if (r.Transient)
            {
                // Fechamento do ramo: a fase do INICIO da queda (a lacuna sai depois, quando a conexao volta).
                if (_gap.Failures == 0) _gapStart = (SafeGameSnapshot(), MonoClock.Now);
                _failures++;
                changed = _failures == FailuresForOffline;
                _gap.Fail(now, r.NetworkError ? r.Error ?? "rede" : $"status {r.Status}");
                // espera crescente (5..60 s) para ninguem mandar em rajada
                Interlocked.Exchange(ref _backoffUntilMs, now + Backoff.Seconds(_failures) * 1000L);
            }
            else
            {
                changed = _failures >= FailuresForOffline || !_everConnected;
                _failures = 0;
                _everConnected = true;
                Interlocked.Exchange(ref _backoffUntilMs, 0);
                gap = _gap.Success(now, DateTime.UtcNow);
                gapStart = _gapStart;
                _gapStart = null;
            }
        }
        if (changed) Publish();
        if (gap is not null && !_paused)
        {
            Log.Warn("conexao voltou: " + gap);
            // aprimoramento: a lacuna tambem leva a fase — a do inicio da queda (fechamento do ramo) + fase_no_envio
            StampGap(gap, gapStart?.Snap, gapStart?.Mono ?? MonoClock.Now, SafeGameSnapshot(), MonoClock.Now);
            _queue.Add(new[] { gap });
        }
        if ((gap is not null || r.Ok) && _queue.Count > 0 && _cts is { } cts) _ = Task.Run(() => FlushQueueAsync(cts.Token));
    }

    // ------------------------------------------------------------------ politica

    private void SetPolicy(Policy p)
    {
        p.Normalize();
        lock (_lock)
        {
            _policy = p;
            _policyFromServer = true;
        }
        if (_manageAutostart) PolicyStore.Save(p); // o --guard usa a lista de jogos daqui
        Log.Info($"politica {p.Version}: {p.Games.Count} jogo(s), {p.RequiredServices.Count} servicos, batimento {p.HeartbeatSeconds}s, varredura {p.ScanSeconds}s, print {p.PrintMinutes}min");
        if (VersionUtil.IsOutdated(AppVersion, p.MinAppVersion))
        {
            Stop();
            SetPhase(AgentPhase.Outdated, "Seu Hidra AC está desatualizado. Baixe a versão nova no site.");
            StartBanWatch();
        }
    }

    private async Task<bool> RefreshPolicyAsync(CancellationToken ct)
    {
        var r = await _api.GetJsonAsync<PolicyResponse>("api/ac/politica", ct).ConfigureAwait(false);
        NoteResult(r);
        if (HandleFatal(r)) return false;
        if (r.Ok && r.Data!.Policy is not null)
        {
            SetPolicy(r.Data.Policy);
            return true;
        }
        return false;
    }

    // ------------------------------------------------------------------ batimento

    private async Task HeartbeatLoop(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            int delay;
            try
            {
                delay = await HeartbeatOnce(ct).ConfigureAwait(false);
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                return;
            }
            catch (Exception ex)
            {
                Log.Error("batimento falhou", ex);
                delay = CurrentPolicy.HeartbeatSeconds;
            }
            try { await Task.Delay(TimeSpan.FromSeconds(delay), ct).ConfigureAwait(false); }
            catch (OperationCanceledException) { return; }
        }
    }

    /// <summary>v1.14: fase da partida desta leitura (nunca lanca: sem leitura ainda = sem_jogo).</summary>
    private GameSnapshot SafeGameTick()
    {
        try { return _gameWatcher.Tick(CurrentPolicy, MonoClock.Now); }
        catch (Exception ex) { Log.Warn("fase do jogo falhou", ex); return _gameWatcher.Snapshot; }
    }

    private GameSnapshot SafeGameSnapshot() => _gameWatcher.Snapshot;

    /// <summary>
    /// Aprimoramento (ramo aprimora-drael): le a fase num laco proprio de 1 s, separado da varredura. O ScanLoop e o
    /// batimento continuam lendo tambem; como o tracker so soma a lacuna desde a leitura anterior, leitura extra nao
    /// duplica tempo. Nao depende de "Parar analise" (a fase ja era lida com a analise parada).
    /// </summary>
    private async Task GamePhaseLoop(CancellationToken ct)
    {
        try
        {
            using var timer = new PeriodicTimer(GamePhases.TickInterval);
            while (true)
            {
                try
                {
                    if (!await timer.WaitForNextTickAsync(ct).ConfigureAwait(false)) return;
                    SafeGameTick();
                }
                catch (OperationCanceledException) { return; }
                catch (Exception ex) { Log.Warn("laco da fase do jogo", ex); }
            }
        }
        catch (OperationCanceledException) { }
        catch (Exception ex) { Log.Warn("laco da fase do jogo parou", ex); }
    }

    /// <summary>
    /// Aprimoramento: carimba a fase (com <c>fase_idade_s</c>/<c>desde_a_abertura</c>) nos achados que saem fora do
    /// Scanner. Quem ja tem "fase" fica como esta (o check ganha); nunca sobrescreve.
    /// </summary>
    internal static void StampAll(IEnumerable<Finding> findings, GameSnapshot game, DateTime nowMono)
    {
        foreach (var f in findings)
        {
            if (f is not null) Checks.Scanner.StampGamePhase(f, game, nowMono);
        }
    }

    /// <summary>Coloca a fase no estado do jogo que vai no sinal.</summary>
    internal static void FillGamePhase(GameState state, GameSnapshot snapshot)
    {
        state.Fase = snapshot.Fase;
        state.EmFoco = snapshot.InFocus;
        state.SegundosEmPartida = snapshot.InMatchSeconds;
        state.AltTabs = snapshot.AltTabs;
    }

    private async Task<int> HeartbeatOnce(CancellationToken ct)
    {
        if (!_policyFromServer) await RefreshPolicyAsync(ct).ConfigureAwait(false);
        if (ct.IsCancellationRequested) return 1;

        var policy = CurrentPolicy;
        var services = SafeInspect(policy);
        var game = GameDetector.Current(policy);
        FillGamePhase(game, SafeGameTick());
        List<Finding> last;
        bool scanned;
        lock (_lock)
        {
            _services = services;
            _gameName = game.Id is null ? null : policy.Games.FirstOrDefault(g => g.Id == game.Id)?.Name ?? game.Id;
            last = _lastScan;
            scanned = _scanned;
        }

        var req = new HeartbeatRequest
        {
            Seq = Interlocked.Increment(ref _seq),
            BootId = BootId,
            State = scanned ? AgentStates.From(last) : AgentStates.Stopped,
            Game = game,
            Services = services.Select(s => s.ToReport()).ToList(),
            FindingsOpen = AgentStates.OpenCount(last),
            AppVersion = AppVersion,
            BuildHash = BuildHash,
            Debugger = SystemProbe.DebuggerAttached(),
            Admin = IsAdmin,
            Monitors = SafeMonitorCount(),
            Pc = PcForThisSignal(),
            ScanErrors = _lastScanErrors,
            Counters = _sendCounters.Snapshot(),
            PrevRun = await PrevRunForSignalAsync().ConfigureAwait(false),
        };
        if (req.Pc is not null) req.Hwid = await HwidAsync().ConfigureAwait(false); // v1.3.0 do app: o servidor confere com o PC pareado (DEVICE_MISMATCH)
        var r = await _api.PostJsonAsync<HeartbeatResponse>("api/ac/sinal", req, true, ct).ConfigureAwait(false);
        NoteResult(r);
        Publish();
        if (HandleFatal(r)) return policy.HeartbeatSeconds;
        if (r.Ok && !_prevRunDelivered)
        {
            // O servidor ja conhece esta abertura: o relato da anterior foi entregue (nao repete na proxima).
            _prevRunDelivered = true;
            _journal.Acked();
        }
        if (r.Stale)
        {
            Log.Warn($"sinal seq {req.Seq} recusado (409 stale)");
            return policy.HeartbeatSeconds;
        }
        if (!r.Ok) return Math.Max(policy.HeartbeatSeconds, Backoff.Seconds(_failures));

        var resp = r.Data!;
        if (req.Pc is not null)
        {
            lock (_lock) _pcSentAt = MonoClock.Now;
            RefreshPcInBackground(); // a proxima (daqui a 10 min) ja sai com horarios de servico novos
        }
        SetPaused(resp.Paused == true);
        SetReview(resp.Review == true);
        bool notify;
        lock (_lock)
        {
            notify = BanNoticeRules.ShouldShow(resp.BanNotice, _noticesShown);
            if (notify) _noticesShown.Add(resp.BanNotice!.Id);
        }
        if (notify)
        {
            Log.Info($"aviso de banimento #{resp.BanNotice!.Id} recebido");
            try { BanNoticeReceived?.Invoke(resp.BanNotice); } catch (Exception ex) { Log.Warn("aviso de banimento", ex); }
        }
        if (!string.IsNullOrEmpty(resp.PolicyVersion) && resp.PolicyVersion != policy.Version)
            await RefreshPolicyAsync(ct).ConfigureAwait(false);

        switch (_paused ? null : resp.Command)
        {
            case "print":
                Log.Info("comando: print");
                _ = Task.Run(() => CaptureAndUploadAsync(PrintReasons.Requested, ct));
                break;
            case "report":
                Log.Info("comando: report");
                RequestReport(ReportReasons.Requested);
                break;
            case "rescan":
                Log.Info("comando: rescan");
                TriggerScan();
                break;
            case "teste-menu":
                Log.Info("comando: teste-menu");
                _ = Task.Run(() => RunMenuProbeAsync(ct));
                break;
        }

        // v1.17: cofre de cheats - o site pediu o proprio arquivo de executaveis que este PC ja listou.
        var amostras = _paused ? new List<string>() : SampleRules.Clean(resp.Amostras);
        if (amostras.Count > 0) _ = Task.Run(() => SendSamplesAsync(amostras, ct));

        // v1.18: atualizacao automatica (o servidor so oferece com o jogo fechado, sem analise e fora da partida).
        if (resp.Atualizacao is { } oferta) _ = Task.Run(() => UpdateAsync(oferta, ct));

        var next = resp.NextSeconds is > 0 ? resp.NextSeconds.Value : CurrentPolicy.HeartbeatSeconds;
        if (_review) next = Math.Min(next, ReviewHeartbeatSeconds); // analise: queda aparece em segundos no painel
        _nextSeconds = Math.Clamp(next, 5, 600);
        return _nextSeconds;
    }

    /// <summary>Le os servicos obrigatorios; se a lista do Windows nao vier, fica com a ultima leitura.</summary>
    private IReadOnlyList<ServiceState> SafeInspect(Policy p)
    {
        try { return ServiceInspector.Inspect(p.RequiredServices); }
        catch (Exception ex)
        {
            Log.Warn("inspecionar servicos falhou", ex);
            lock (_lock) return _services;
        }
    }

    // ------------------------------------------------------------------ varredura

    public void TriggerScan()
    {
        try { _scanWake.Release(); } catch (SemaphoreFullException) { /* ja tem um pedido */ }
    }

    private async Task ScanLoop(CancellationToken ct)
    {
        // Confere a cada 1 s se e hora (ScanScheduler); "rescan" da staff acorda na hora.
        while (!ct.IsCancellationRequested)
        {
            bool woke;
            try { woke = await _scanWake.WaitAsync(TimeSpan.FromSeconds(1), ct).ConfigureAwait(false); }
            catch (OperationCanceledException) { return; }

            // Le a fase da partida a cada 1 s: e o que separa "achado durante a partida" de "achado com o jogo fechado".
            var snapshot = SafeGameTick();

            var due = _scanScheduler.Due(MonoClock.Now, _gameOpen, CurrentPolicy, out var why, _review && !_paused);
            if (_paused) continue; // "Parar analise": sem varredura (o agendador continua contando)
            if (!woke && !due) continue;
            if (why == "jogo abriu") Log.Info("jogo abriu: varredura na hora");
            try
            {
                await ScanOnce(ct).ConfigureAwait(false);
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                return;
            }
            catch (Exception ex)
            {
                Log.Error("varredura falhou", ex);
            }
            _scanScheduler.Done(MonoClock.Now);
        }
    }

    public async Task ScanOnce(CancellationToken ct)
    {
        await _scanLock.WaitAsync(ct).ConfigureAwait(false);
        try
        {
            ScanResult result;
            List<ServiceState>? serviceStates;
            var policy = CurrentPolicy;
            using (var ctx = new ScanContext { Policy = policy, IsAdmin = IsAdmin, StartupBuildHash = BuildHash, Game = SafeGameSnapshot() })
            {
                result = _scanner.Run(ctx);
                serviceStates = ctx.ServiceStates;
            }
            // Depois dos SERVICE_STOPPED/DISABLED (evidencia): desligado no meio da execucao e religamento automatico.
            if (serviceStates is not null)
            {
                var fixes = AutoFixServices(policy, serviceStates);
                StampAll(fixes, SafeGameSnapshot(), MonoClock.Now); // aprimoramento: fora do Scanner tambem leva a fase
                result.Findings.AddRange(fixes);
            }
            lock (_lock)
            {
                _lastScan = result.Findings;
                _scanned = true;
                _lastScanUtc = DateTime.UtcNow;
                _lastScanMs = (long)result.Duration.TotalMilliseconds;
                _lastScanErrors = result.ErrorCount;
            }
            Publish();
            Log.Info($"varredura: {result.Findings.Count} achado(s), {result.Errors.Count} erro(s), {result.Duration.TotalMilliseconds:0} ms");

            var firstSeen = _dedupe.FirstSeen(result.Findings);
            // v1.11: varias limpezas diferentes em 10 min viram um achado so (mais forte); vai junto com os outros.
            if (_burst.Observe(firstSeen, DateTime.UtcNow, _review, _gameOpen) is { } burst)
            {
                Log.Warn("limpeza em rajada: " + burst.Detail);
                result.Findings.Add(burst);
                Checks.Scanner.StampGamePhase(burst, SafeGameSnapshot());
                firstSeen = firstSeen.Append(burst).ToList();
                _dedupe.FirstSeen(new[] { burst });
            }
            var newHigh = firstSeen.Any(f => f.Severity == Severity.High);
            var unsent = _dedupe.Unsent(result.Findings);
            foreach (var chunk in unsent.Chunk(50))
            {
                if (InBackoff)
                {
                    // sem rede/servidor ocupado: guarda em disco e reenvia quando voltar
                    _queue.Add(chunk);
                    _dedupe.MarkSent(chunk);
                    continue;
                }
                if (!_findingBudget.TryTake(MonoClock.Now, RateLimits.FindingsPerHour, chunk.Length))
                {
                    Log.Warn("limite de achados por hora: o resto fica para a proxima varredura");
                    break;
                }
                var body = new FindingsRequest { BootId = BootId, Findings = chunk.ToList() };
                var r = await _api.PostJsonAsync<FindingsResponse>("api/ac/achados", body, true, ct).ConfigureAwait(false);
                NoteResult(r);
                _sendCounters.Note(SendCounters.Findings, body.Findings.Count, r.Ok);
                if (HandleFatal(r)) return;
                if (!r.Ok) QueueFailed(chunk, r); // fila em disco: reenvia quando a conexao voltar (4xx: ate 3 vezes)
                _dedupe.MarkSent(chunk);
            }
            if (!await UploadFingerprintsAsync(ct).ConfigureAwait(false)) return;
            if (newHigh) await CaptureAndUploadAsync(PrintReasons.Finding, ct).ConfigureAwait(false);
        }
        finally
        {
            _scanLock.Release();
        }
    }

    // ------------------------------------------------------------------ prints

    /// <summary>
    /// A cada 5 s: ve se o jogo esta aberto (atualiza tela e monitor de entrada) e pergunta ao PrintScheduler se
    /// e hora do print periodico (so com jogo, se a politica pedir; na hora em que o jogo abre).
    /// </summary>
    private async Task GameAndPrintLoop(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            try
            {
                var policy = CurrentPolicy;
                var (state, pid) = GameDetector.CurrentWithPid(policy);
                _gameWatcher.Hint(pid, state.Id); // aprimoramento: a fase nao precisa enumerar tudo de novo
                if (pid <= 0) _gameWatcher.HintNoGame(MonoClock.Now); // fechamento: "sem jogo" tambem e dica
                _input.GamePid = pid;
                var opened = state.Running && !_gameOpen;
                _gameOpen = state.Running;
                _gameId = state.Id;
                if (opened) RequestReport(ReportReasons.Game);
                var name = state.Id is null ? null : policy.Games.FirstOrDefault(g => g.Id == state.Id)?.Name ?? state.Id;
                bool changed;
                lock (_lock)
                {
                    changed = _gameName != name;
                    _gameName = name;
                }
                if (changed) Publish();

                if (_printScheduler.Tick(MonoClock.Now, state.Running, policy, out var why, _review && !_paused) && !_paused)
                {
                    Log.Info("print periodico: " + why);
                    await CaptureAndUploadAsync(PrintReasons.Periodic, ct).ConfigureAwait(false);
                }
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                return;
            }
            catch (Exception ex)
            {
                Log.Warn("laco de jogo/print falhou", ex);
            }
            try { await Task.Delay(TimeSpan.FromSeconds(5), ct).ConfigureAwait(false); }
            catch (OperationCanceledException) { return; }
        }
    }

    private async Task CaptureAndUploadAsync(string reason, CancellationToken ct)
    {
        if (_paused || InBackoff) return; // "Parar analise" / servidor fora: sem rajada
        // Prints automaticos tem teto proprio; sobra espaco no limite total para os pedidos da staff.
        if (reason != PrintReasons.Requested && !_autoPrintBudget.TryTake(MonoClock.Now, RateLimits.AutoPrintsPerHour))
        {
            Log.Warn($"print {reason} pulado: limite de prints automaticos por hora");
            return;
        }
        try
        {
            await _printLock.WaitAsync(ct).ConfigureAwait(false);
        }
        catch (OperationCanceledException)
        {
            return;
        }
        try
        {
            CaptureResult shot;
            try
            {
                shot = await Task.Run(Shoot, ct).ConfigureAwait(false);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                Log.Warn("print falhou", ex);
                return;
            }
            await UploadShotAsync(shot, reason, null, ct).ConfigureAwait(false);
        }
        catch (OperationCanceledException)
        {
            // parando
        }
        catch (Exception ex)
        {
            Log.Warn("envio de print falhou", ex);
        }
        finally
        {
            _printLock.Release();
        }
    }

    /// <summary>Print de todos os monitores com a marca dagua (sem enviar).</summary>
    private CaptureResult Shoot()
    {
        string? player, game;
        lock (_lock)
        {
            player = _device?.PlayerName;
            game = _gameName;
        }
        return ScreenCapture.CaptureAll(player, game);
    }

    /// <summary>POST /api/ac/print. note = X-AC-Note (senao "tela-preta" quando saiu preta). false = parar (401/403/426).</summary>
    private async Task<bool> UploadShotAsync(CaptureResult shot, string reason, string? note, CancellationToken ct)
    {
        if (InBackoff || !_printBudget.TryTake(MonoClock.Now, RateLimits.PrintsPerHour))
        {
            Log.Warn($"print {reason} nao enviado: {(InBackoff ? "esperando o servidor" : "limite de prints por hora")}");
            return true;
        }
        var headers = new List<KeyValuePair<string, string>>
        {
            new("X-AC-Boot", BootId),
            new("X-AC-Reason", reason),
            new("X-AC-Monitors", shot.Monitors.ToString(System.Globalization.CultureInfo.InvariantCulture)),
        };
        note ??= shot.Black ? "tela-preta" : null;
        if (!string.IsNullOrEmpty(note)) headers.Add(new("X-AC-Note", PrintNote.Clean(note)));
        var hidden = 0;
        try { hidden = WindowCaptureCheck.HiddenNow(Environment.ProcessId); }
        catch (Exception ex) { Log.Warn("contar janelas escondidas falhou", ex); }
        if (hidden > 0) headers.Add(new("X-AC-Hidden-Windows", hidden.ToString(System.Globalization.CultureInfo.InvariantCulture)));
        var r = await _api.PostBytesAsync<PrintResponse>("api/ac/print", shot.Jpeg, "image/jpeg", headers, ct).ConfigureAwait(false);
        NoteResult(r, upload: true);
        _sendCounters.Note(SendCounters.Prints, 1, r.Ok);
        if (HandleFatal(r)) return false;
        Log.Info($"print {reason}{(note is null ? "" : " (" + note + ")")}: {shot.Monitors} monitor(es) {shot.Width}x{shot.Height} [{shot.Methods}]{(shot.Black ? " PRETO" : "")}{(hidden > 0 ? $" {hidden} escondida(s)" : "")} {shot.Jpeg.Length / 1024} KB -> status {r.Status}");
        return true;
    }

    // ------------------------------------------------------------------ teste de menu (v1.6)

    private int _probeBusy;

    /// <summary>sent/acked por tipo no heartbeat (rodada 12).</summary>
    private readonly SendCounters _sendCounters = new();

    /// <summary>Bloqueio de mouse/teclado do teste em andamento (para soltar se o app fechar no meio).</summary>
    private volatile InputLock? _probeLock;

    /// <summary>Cobertura do teste em andamento (para tirar se o app fechar no meio).</summary>
    private volatile UI.ProbeCover? _probeCover;

    /// <summary>
    /// Comando "teste-menu" (so quando a staff manda; nunca automatico): com o jogo aberto, aperta cada tecla da
    /// politica (desce+sobe; nunca segura), fotografa janelas e tela, aperta de novo para fechar e compara.
    /// v1.9 (app 1.7.0): o jogador NAO e avisado; durante o teste o monitor do jogo fica coberto pela tela
    /// "Conectando o computador ao sistema..." (fora dos prints) e mouse/teclado ficam bloqueados (teto de 30 s).
    /// Sai 1 print por tecla da lista (inclusive sem mudanca e "sem foco"), enviados depois que o jogador volta a
    /// ter o controle (o bloqueio dura so o tempo das teclas).
    /// Limite: nao da para saber se o jogador esta digitando no chat do jogo naquele instante.
    /// </summary>
    private async Task RunMenuProbeAsync(CancellationToken ct)
    {
        if (Interlocked.Exchange(ref _probeBusy, 1) == 1) return;
        var keys = new List<KeyProbe>();
        var shots = new List<(CaptureResult Shot, string Note)>();
        var coverShown = false;
        var coverDropped = false;
        var blocked = false;
        var capped = false;
        try
        {
            var policy = CurrentPolicy;
            var gamePid = _input.GamePid;
            string? game;
            lock (_lock) game = _gameName;
            if (gamePid == 0)
            {
                Log.Info("teste-menu: jogo fechado, nada feito");
                await SendFindingsAsync(new List<Finding> { Finding.Create(FindingCodes.MenuProbe, Severity.Info, "Teste de menu", "jogo fechado: teste não feito") }, ct).ConfigureAwait(false);
                return;
            }

            await _printLock.WaitAsync(ct).ConfigureAwait(false);
            _input.Suspended = true; // as teclas do proprio Hidra nao contam como INPUT_INJECTED
            ushort? openVk = null;
            InputLock? inputLock = null;
            UI.ProbeCover? cover = null;
            try
            {
                var own = Environment.ProcessId;
                var sigCache = new Dictionary<int, (string Path, string Sig)>();
                // Jogo, pai confiavel (launcher) e pasta do jogo: as janelas deles nao contam na comparacao.
                var family = await Task.Run(() => ProcessTree.FamilyOf(gamePid), ct).ConfigureAwait(false);
                await MenuProber.EnsureGameFocusAsync(gamePid, ct).ConfigureAwait(false);
                var area = MenuProber.GameArea(gamePid);

                // Jogador sem controle: BlockInput numa thread propria (as teclas do teste saem dessa mesma thread).
                inputLock = await Task.Run(() => InputLock.Start(), ct).ConfigureAwait(false);
                _probeLock = inputLock;
                blocked = inputLock.EverBlocked;
                if (!blocked) Log.Warn("teste-menu: BlockInput falhou (sem administrador?), segue sem bloqueio");

                // Cobertura no monitor do jogo (fora dos prints). Se o jogo perder o foco/minimizar com ela, sai.
                if (MenuProber.GameMonitor(gamePid) is { } monitor)
                {
                    cover = await Task.Run(() => UI.ProbeCover.TryShow(monitor, out var why) ?? NoCover(why), ct).ConfigureAwait(false);
                    _probeCover = cover;
                    coverShown = cover is not null;
                    if (cover is not null)
                    {
                        await Task.Delay(300, ct).ConfigureAwait(false);
                        if (!ProbeShield.KeepCover(MenuProber.ForegroundPid(), gamePid, MenuProber.IsGameMinimized(gamePid)))
                        {
                            coverDropped = true;
                            await DropCoverAsync(cover, gamePid, "o jogo perdeu o foco quando a cobertura apareceu", ct).ConfigureAwait(false);
                        }
                    }
                }
                else
                {
                    Log.Info("teste-menu: monitor do jogo desconhecido, segue sem cobertura");
                }

                await MenuProber.EnsureGameFocusAsync(gamePid, ct).ConfigureAwait(false);
                await Task.Delay(150, ct).ConfigureAwait(false);
                shots.Add((await Task.Run(Shoot, ct).ConfigureAwait(false), MenuProbeRules.Note("antes")));

                foreach (var key in policy.MenuProbeKeys)
                {
                    if (ct.IsCancellationRequested || _paused) break;
                    if (MenuProbeRules.VirtualKey(key) is not { } vk) continue;
                    if (cover is { Visible: true } && !ProbeShield.KeepCover(MenuProber.ForegroundPid(), gamePid, MenuProber.IsGameMinimized(gamePid)))
                    {
                        coverDropped = true;
                        await DropCoverAsync(cover, gamePid, $"o jogo perdeu o foco antes de {key}", ct).ConfigureAwait(false);
                    }
                    // Antes de CADA tecla: o jogo tem que estar em primeiro plano; senao a tecla iria para o chat do
                    // Discord/navegador. Nao aperta e registra "sem foco" (o print da tecla sai mesmo assim).
                    if (!await MenuProber.EnsureGameFocusAsync(gamePid, ct).ConfigureAwait(false))
                    {
                        keys.Add(KeyProbe.Skipped(key));
                        shots.Add((await Task.Run(Shoot, ct).ConfigureAwait(false), MenuProbeRules.Note(key)));
                        Log.Info($"teste-menu {key}: jogo sem foco, tecla nao apertada");
                        continue;
                    }
                    // "Antes" imediatamente antes da tecla (janelas e imagem), para nao comparar com o mundo de 10 s atras.
                    var before = await Task.Run(() => MenuProber.Snapshot(own, sigCache), ct).ConfigureAwait(false);
                    var thumb0 = MenuProber.Thumbnail((await Task.Run(Shoot, ct).ConfigureAwait(false)).Jpeg, area);
                    if (MenuProber.ForegroundPid() != gamePid)
                    {
                        keys.Add(KeyProbe.Skipped(key));
                        shots.Add((await Task.Run(Shoot, ct).ConfigureAwait(false), MenuProbeRules.Note(key)));
                        Log.Info($"teste-menu {key}: o jogo perdeu o foco antes da tecla, nao apertada");
                        continue;
                    }
                    inputLock.Tap(vk);
                    openVk = vk;
                    await Task.Delay(700, ct).ConfigureAwait(false);
                    var after = await Task.Run(() => MenuProber.Snapshot(own, sigCache), ct).ConfigureAwait(false);
                    var shot = await Task.Run(Shoot, ct).ConfigureAwait(false);
                    shots.Add((shot, MenuProbeRules.Note(key)));
                    // Fecha o que abriu, mas so se o foco ainda e do jogo (senao a tecla iria para outro programa).
                    if (await MenuProber.EnsureGameFocusAsync(gamePid, ct).ConfigureAwait(false)) inputLock.Tap(vk);
                    else Log.Info($"teste-menu {key}: sem foco para fechar; tecla de fechar nao apertada");
                    openVk = null;
                    var thumb = MenuProber.Thumbnail(shot.Jpeg, area);
                    await Task.Delay(400, ct).ConfigureAwait(false);
                    var closed = await Task.Run(Shoot, ct).ConfigureAwait(false);
                    var thumbClosed = MenuProber.Thumbnail(closed.Jpeg, area);
                    var (added, changed) = MenuProbeRules.Compare(MenuProbeRules.Foreign(before, family), MenuProbeRules.Foreign(after, family));
                    var probe = new KeyProbe(key, added, changed, MenuProbeRules.DiffPercent(thumb0, thumb), MenuProbeRules.DiffPercent(thumb0, thumbClosed));
                    keys.Add(probe);
                    Log.Info($"teste-menu {key}: {added.Count} nova(s), {changed.Count} mudada(s) de outro processo, diff {probe.DiffPct}% fechado {probe.ClosedDiffPct}%");
                }
            }
            finally
            {
                // Erro/parada com o menu aberto: aperta de novo para fechar (a tecla nunca fica presa: Tap ja solta),
                // e so com o jogo em primeiro plano.
                if (openVk is { } pending && MenuProber.ForegroundPid() == gamePid)
                {
                    try
                    {
                        if (inputLock is not null) inputLock.Tap(pending);
                        else MenuProber.Tap(pending);
                    }
                    catch (Exception ex) { Log.Warn("fechar no teste de menu falhou", ex); }
                }
                if (cover is not null)
                {
                    if (cover.TimedOut) coverDropped = true;
                    try { cover.Close(); } catch (Exception ex) { Log.Warn("tirar a cobertura falhou", ex); }
                    _probeCover = null;
                }
                if (inputLock is not null)
                {
                    capped = inputLock.Capped;
                    try { inputLock.Dispose(); } catch (Exception ex) { Log.Warn("soltar o bloqueio falhou", ex); }
                    _probeLock = null;
                }
                // Os eventos do SendInput chegam aos hooks um pouco depois: so volta a contar em seguida.
                await Task.Delay(500, CancellationToken.None).ConfigureAwait(false);
                _input.Suspended = false;
                _printLock.Release();
            }

            var coverStatus = ProbeShield.CoverStatus(coverShown, coverDropped);
            var blockStatus = ProbeShield.BlockStatus(blocked, capped);
            Log.Info($"teste-menu: cobertura {coverStatus}, bloqueio {blockStatus}, {shots.Count} print(s)");

            // Prints depois do teste (o jogador ja tem o controle de volta): 1 "antes" + 1 por tecla.
            foreach (var (shot, note) in shots)
                if (!await UploadShotAsync(shot, PrintReasons.Requested, note, ct).ConfigureAwait(false)) return;

            if (keys.Count > 0)
            {
                var f = MenuProbeRules.BuildFinding(keys, game, DateTime.UtcNow, coverStatus, blockStatus);
                Log.Info("teste-menu: " + f);
                await SendFindingsAsync(new List<Finding> { f }, ct).ConfigureAwait(false);
            }
        }
        catch (OperationCanceledException)
        {
            // parando
        }
        catch (Exception ex)
        {
            Log.Warn("teste de menu falhou", ex);
        }
        finally
        {
            Interlocked.Exchange(ref _probeBusy, 0);
        }
    }

    private static UI.ProbeCover? NoCover(string why)
    {
        Log.Info("teste-menu: sem cobertura - " + why);
        return null;
    }

    /// <summary>Tira a cobertura no meio do teste (o jogo perdeu o foco/minimizou) e devolve o jogo para a frente.</summary>
    private static async Task DropCoverAsync(UI.ProbeCover cover, int gamePid, string why, CancellationToken ct)
    {
        Log.Warn("teste-menu: cobertura desligada - " + why);
        await Task.Run(cover.Close, ct).ConfigureAwait(false);
        MenuProber.RestoreGame(gamePid);
        await Task.Delay(250, ct).ConfigureAwait(false);
    }

    /// <summary>Envia achados avulsos (fora da varredura); sem conexao, vao para a fila em disco. false = parar.</summary>
    private async Task<bool> SendFindingsAsync(List<Finding> findings, CancellationToken ct)
    {
        // Aprimoramento: APP_SUSPENDED, MENU_PROBE, USB_REMOVED_IN_REVIEW... tambem levam a fase da partida.
        StampAll(findings, SafeGameSnapshot(), MonoClock.Now);
        if (InBackoff || !_findingBudget.TryTake(MonoClock.Now, RateLimits.FindingsPerHour, findings.Count))
        {
            _queue.Add(findings);
            return true;
        }
        ApiResult<FindingsResponse> r;
        try
        {
            r = await _api.PostJsonAsync<FindingsResponse>("api/ac/achados", new FindingsRequest { BootId = BootId, Findings = findings }, true, ct).ConfigureAwait(false);
        }
        catch (OperationCanceledException)
        {
            _queue.Add(findings); // fechando: manda na proxima abertura
            return false;
        }
        NoteResult(r);
        _sendCounters.Note(SendCounters.Findings, findings.Count, r.Ok);
        if (HandleFatal(r)) return false;
        if (!r.Ok) QueueFailed(findings, r);
        return true;
    }

    /// <summary>Envio de achados que nao foi aceito: devolve o limite por hora e guarda na fila (4xx conta como recusa).</summary>
    private void QueueFailed<T>(IReadOnlyCollection<Finding> findings, ApiResult<T> r)
    {
        _findingBudget.Refund(findings.Count);
        _queue.Add(findings);
        if (!r.Transient) _queue.Rejected(findings, r.Status);
    }

    // ------------------------------------------------------------------ servicos

    /// <summary>
    /// auto_fix_services: religa os obrigatorios parados/desativados (so com admin; nunca os vigiados nem os que
    /// nao existem) e acusa os que foram desligados durante a execucao. Devolve os achados novos.
    /// </summary>
    private List<Finding> AutoFixServices(Policy policy, List<ServiceState> states)
    {
        var findings = new List<Finding>();
        try
        {
            var required = states.Take(policy.RequiredServices.Count).ToList();
            string? game;
            lock (_lock) game = _gameName;
            var now = DateTime.UtcNow;
            var plan = _serviceWatch.Evaluate(
                required.Select(s => new ServiceSnapshot(s.Name, s.Label, s.Exists, s.Ok, s.Severity)),
                policy.AutoFixServices, IsAdmin, game, now);
            foreach (var f in plan.TurnedOff) Log.Warn("servico desligado durante a execucao: " + f.Detail);
            findings.AddRange(plan.TurnedOff);
            if (plan.ToFix.Count == 0)
            {
                if (policy.AutoFixServices && IsAdmin && required.All(s => s.Ok || !s.Exists)) _autoFixFailed = false;
                return findings;
            }

            var failed = false;
            foreach (var s in plan.ToFix)
            {
                var st = required.First(r => r.Name == s.Name);
                if (!ServiceDefaults.CanAutoFix(st.ActualName))
                {
                    Log.Info($"auto_fix_services: {st.ActualName} fora da lista dos 8 servicos; nao mexe");
                    continue;
                }
                Log.Info($"religando {st.ActualName} automaticamente");
                var r = ServiceFixer.FixOne(st, TimeSpan.FromSeconds(10));
                if (r.Ok) _serviceWatch.MarkOn(s.Name);
                else failed = true;
                Log.Info($"religar {st.ActualName}: {(r.Ok ? "ok" : "falhou: " + r.Message)}");
                findings.Add(ServiceWatch.Restored(s.Name, s.Label, r.Ok, r.Message, DateTime.UtcNow));
            }
            _autoFixFailed = failed;
            var fresh = SafeInspect(policy);
            lock (_lock) _services = fresh;
            Publish();
        }
        catch (Exception ex)
        {
            Log.Error("religamento automatico falhou", ex);
        }
        return findings;
    }

    // ------------------------------------------------------------------ informacoes do PC (v1.5)

    /// <summary>pc vai no 1o sinal aceito e depois a cada 10 min; nunca espera a coleta (usa a ultima pronta).</summary>
    private PcInfo? PcForThisSignal()
    {
        var pc = _pc;
        if (pc is null) return null;
        lock (_lock)
        {
            if (!PcInfoSchedule.Due(_pcSentAt, MonoClock.Now, PcEvery)) return null;
        }
        var copy = pc.Clone();
        copy.ScanMs = _lastScanMs > 0 ? _lastScanMs : null;
        return copy;
    }

    /// <summary>Coleta em segundo plano (teto ~3 s), uma por vez.</summary>
    private void RefreshPcInBackground()
    {
        if (Interlocked.Exchange(ref _pcCollecting, 1) == 1) return;
        _ = Task.Run(() =>
        {
            try { _pc = PcInfoCollector.Collect(IsAdmin); }
            catch (Exception ex) { Log.Warn("info do PC falhou", ex); }
            finally { Interlocked.Exchange(ref _pcCollecting, 0); }
        });
    }

    // ------------------------------------------------------------------ parar analise (v1.4)

    /// <summary>true enquanto a organizacao pausou a analise (so o sinal continua; o jogador segue vendo "Protegido").</summary>
    public bool Paused => _paused;

    private void SetPaused(bool paused)
    {
        if (_paused == paused) return;
        _paused = paused;
        Log.Info(paused ? "analise PARADA pela organizacao (so o sinal continua)" : "analise retomada pela organizacao");
        if (!paused) TriggerScan();
    }

    // ------------------------------------------------------------------ analise da staff e diario (v1.11)

    /// <summary>Sinal durante a analise: no maximo a cada 15 s.</summary>
    public const int ReviewHeartbeatSeconds = 15;

    /// <summary>true enquanto a staff analisa este jogador (o jogador nao ve nada diferente).</summary>
    public bool InReview => _review;

    private void SetReview(bool review)
    {
        if (_review == review) return;
        _review = review;
        Log.Info(review ? "staff comecou a analise: varredura 10 s, print por minuto" : "analise da staff encerrada");
        _journal.Alive(_gameOpen, review);
        if (review) TriggerScan();
    }

    /// <summary>prev_run ate o servidor aceitar um sinal desta abertura (espera o diario no maximo 10 s).</summary>
    private async Task<PrevRun?> PrevRunForSignalAsync()
    {
        if (_prevRunDelivered || _prevRun is not { } task) return null;
        var done = await Task.WhenAny(task, Task.Delay(TimeSpan.FromSeconds(10))).ConfigureAwait(false);
        return done == task ? await task.ConfigureAwait(false) : null;
    }

    /// <summary>
    /// Aparelho USB/HID saiu (aviso do Windows, na thread da tela). Grava no diario na hora: se for um cabo de panico
    /// e o Hidra morrer em seguida, a proxima abertura conta. Durante a analise tambem avisa a staff e tira print.
    /// </summary>
    public void OnUsbRemoved(string id, string name)
    {
        var now = DateTime.UtcNow;
        _journal.AddUsb(new UsbRemoval { At = Finding.FormatUtc(now), Name = name, Id = id });
        Log.Info($"USB removido: {name} ({id})");
        if (!_review || _paused || _cts is not { } cts) return;
        var f = Finding.Create(FindingCodes.UsbRemovedInReview, Severity.Medium, "Aparelho USB removido durante a análise",
                $"{name} · {Text.ShortUtc(now)}", now)
            .With(("aparelho", name), ("alvo", id));
        var ct = cts.Token;
        _ = Task.Run(async () =>
        {
            await SendFindingsAsync(new List<Finding> { f }, ct).ConfigureAwait(false);
            await CaptureAndUploadAsync(PrintReasons.Finding, ct).ConfigureAwait(false);
        });
    }

    /// <summary>Windows encerrando a sessao (desligar, reiniciar ou sair da conta).</summary>
    public void MarkWindowsClosing() => _journal.MarkClosed("windows");

    // ------------------------------------------------------------------ impressoes digitais (v1.3)

    /// <summary>Manda os hashes novos desta execucao (ate 500 por envio). false = parar (401/403/426).</summary>
    private async Task<bool> UploadFingerprintsAsync(CancellationToken ct)
    {
        while (true)
        {
            if (InBackoff) return true; // os pendentes ficam para depois
            var batch = _fingerprints.TakePending(FingerprintRules.MaxPerUpload);
            if (batch.Count == 0) return true;
            var r = await _api.PostJsonAsync<FilesResponse>("api/ac/arquivos", new FilesRequest { Files = batch }, true, ct).ConfigureAwait(false);
            NoteResult(r);
            _sendCounters.Note(SendCounters.Files, batch.Count, r.Ok);
            if (HandleFatal(r)) return false;
            if (!r.Ok)
            {
                _fingerprints.Requeue(batch); // tenta na proxima varredura
                return true;
            }
            Log.Info($"impressoes digitais: {batch.Count} enviadas, {r.Data!.Accepted} aceitas, {r.Data.Known} ja conhecidas");
        }
    }

    // ------------------------------------------------------------------ atualizacao automatica (v1.18)

    private int _updateBusy;
    private readonly Dictionary<string, DateTime> _updateTried = new(StringComparer.Ordinal);
    /// <summary>Nos testes: troca o download de verdade (e libera rodar fora de Arquivos de Programas).</summary>
    internal Func<UpdateOffer, CancellationToken, Task<string?>>? TestUpdateDownload { get; set; }

    /// <summary>
    /// Baixa a versao oferecida, confere tamanho, impressao digital e versao do exe e avisa a tela (UpdateReady).
    /// Uma por vez; a mesma versao no maximo a cada 30 min. Confere de novo o jogo, a analise e o teste de menu
    /// antes e depois do download.
    /// </summary>
    private async Task UpdateAsync(UpdateOffer raw, CancellationToken ct)
    {
        if (Interlocked.Exchange(ref _updateBusy, 1) == 1) return;
        try
        {
            if (!UpdateRules.TryVersion(AppVersion, out var current)) return;
            var offer = UpdateRules.Clean(raw, current);
            if (offer is null) return;
            var fake = TestUpdateDownload;
            bool Ready() => UpdateRules.CanStart(new UpdateRules.Context(
                RunningInstalled: fake is not null || Updater.RunningInstalled(),
                TestBuild: fake is null && BuildInfo.TestManifest,
                GameOpen: _gameOpen, Review: _review, Probing: Volatile.Read(ref _probeBusy) == 1,
                Banned: CurrentPhase == AgentPhase.Banned));
            if (!Ready()) return;
            if (!UpdateRules.ShouldTry(_updateTried, offer.Version, DateTime.UtcNow)) return;
            Log.Info("atualizacao: baixando " + offer.Version);
            var staged = fake is not null ? await fake(offer, ct).ConfigureAwait(false)
                : await Updater.DownloadAsync(_api, offer, ct).ConfigureAwait(false);
            if (staged is null) return;
            if (!Ready())
            {
                Log.Info("atualizacao: jogo ou analise comecou durante o download; fica para a proxima");
                return;
            }
            Log.Info("atualizacao: " + offer.Version + " conferida; reiniciando o Hidra");
            UpdateReady?.Invoke(staged, offer.Sha256);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            // fechando
        }
        catch (Exception ex)
        {
            Log.Warn("atualizacao falhou", ex);
        }
        finally
        {
            Volatile.Write(ref _updateBusy, 0);
        }
    }

    // ------------------------------------------------------------------ cofre de cheats (v1.17)

    private int _sampleBusy;
    private readonly Dictionary<string, DateTime> _sampleTried = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>
    /// O site pediu o proprio arquivo (cofre de cheats). So sai arquivo que o Hidra ja listou nesta execucao (a
    /// impressao digital veio da varredura dele, nunca um caminho do site), com a impressao digital conferida de novo
    /// na hora de ler. Um envio por vez; cada pedido no maximo a cada 10 min.
    /// </summary>
    private async Task SendSamplesAsync(IReadOnlyList<string> shas, CancellationToken ct)
    {
        if (Interlocked.Exchange(ref _sampleBusy, 1) == 1) return;
        try
        {
            foreach (var sha in shas)
            {
                if (ct.IsCancellationRequested || _paused || InBackoff) return;
                lock (_lock)
                {
                    if (!SampleRules.ShouldTry(_sampleTried, sha, DateTime.UtcNow)) continue;
                }
                var entry = _fingerprints.FindBySha(sha);
                var path = entry?.File.Path ?? "";
                FileInfo? info = null;
                try { if (entry is not null) info = new FileInfo(path); }
                catch (Exception ex) when (ex is ArgumentException or NotSupportedException or IOException or UnauthorizedAccessException) { info = null; }
                var exists = info?.Exists == true;
                switch (SampleRules.Decide(entry is not null, exists, exists ? info!.Length : 0))
                {
                    case SampleRules.Decision.NotListed:
                        Log.Info($"cofre: {sha[..12]} ainda nao listado nesta execucao (o site pede de novo depois)");
                        continue;
                    case SampleRules.Decision.Missing:
                        await SendSampleMissAsync(sha, SampleRules.Falta.Sumiu, ct).ConfigureAwait(false);
                        continue;
                    case SampleRules.Decision.TooBig:
                        await SendSampleMissAsync(sha, SampleRules.Falta.Grande, ct).ConfigureAwait(false);
                        continue;
                }
                byte[]? bytes;
                try { bytes = await ReadSampleAsync(path, ct).ConfigureAwait(false); }
                catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
                {
                    Log.Warn($"cofre: {sha[..12]} nao deu para ler: {ex.GetType().Name}");
                    await SendSampleMissAsync(sha, SampleRules.Falta.Erro, ct).ConfigureAwait(false);
                    continue;
                }
                if (bytes is null)
                {
                    await SendSampleMissAsync(sha, SampleRules.Falta.Grande, ct).ConfigureAwait(false);
                    continue;
                }
                if (SampleRules.Sha256Hex(bytes) != sha)
                {
                    await SendSampleMissAsync(sha, SampleRules.Falta.Mudou, ct).ConfigureAwait(false);
                    continue;
                }
                var headers = new[]
                {
                    new KeyValuePair<string, string>("X-AC-Sha256", sha),
                    new KeyValuePair<string, string>("X-AC-Name", SampleRules.HeaderName(path)),
                };
                var r = await _api.PostBytesAsync<SampleResponse>("api/ac/amostra", SampleRules.Gzip(bytes), "application/octet-stream",
                    headers, ct, "gzip").ConfigureAwait(false);
                NoteResult(r, upload: true);
                if (HandleFatal(r)) return;
                if (r.Ok) Log.Info($"cofre: {sha[..12]} enviado ({bytes.Length} bytes){(r.Data?.Full == true ? " - cofre cheio, nao guardado" : "")}");
                else Log.Warn($"cofre: {sha[..12]} nao foi ({r.Status} {r.Error})");
            }
        }
        catch (OperationCanceledException) { /* fechando */ }
        catch (Exception ex) { Log.Warn("cofre", ex); }
        finally { Volatile.Write(ref _sampleBusy, 0); }
    }

    /// <summary>Le o arquivo sem travar quem esta usando (programa aberto continua aberto). null = maior que 16 MB.</summary>
    private static async Task<byte[]?> ReadSampleAsync(string path, CancellationToken ct)
    {
        await using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 81920, useAsync: true);
        if (fs.Length > SampleRules.MaxBytes) return null;
        using var ms = new MemoryStream((int)fs.Length);
        await fs.CopyToAsync(ms, ct).ConfigureAwait(false);
        return ms.Length > SampleRules.MaxBytes ? null : ms.ToArray();
    }

    private async Task SendSampleMissAsync(string sha, string falta, CancellationToken ct)
    {
        Log.Info($"cofre: {sha[..12]} nao enviado ({falta})");
        var r = await _api.PostJsonAsync<SampleResponse>("api/ac/amostra", new SampleMissRequest { Sha256 = sha, Falta = falta }, true, ct).ConfigureAwait(false);
        NoteResult(r, upload: true);
        HandleFatal(r);
    }

    // ------------------------------------------------------------------ relatorio de telagem (v1.2)

    /// <summary>Gera e envia o relatorio (inicio/jogo/pedido). No maximo 1 a cada 2 min, exceto pedido da staff.</summary>
    public void RequestReport(string reason)
    {
        if (_device is null || _phase != AgentPhase.Running || _paused) return;
        lock (_lock)
        {
            if (!ReportRules.CanGenerate(reason, _lastReportUtc, MonoClock.Now)) return;
        }
        if (InBackoff) return;
        if (Volatile.Read(ref _reportBusy) == 1) return;
        if (!_reportBudget.TryTake(MonoClock.Now, RateLimits.ReportsPerHour))
        {
            Log.Warn($"telagem {reason} pulada: limite de telagens por hora");
            return;
        }
        if (Interlocked.Exchange(ref _reportBusy, 1) == 1) return;
        _ = Task.Run(async () =>
        {
            try
            {
                lock (_lock) _lastReportUtc = MonoClock.Now;
                var report = await ReportBuilder.BuildAsync(CurrentPolicy, BootId, reason, _gameId, IsAdmin, _fingerprints, _input.GamePid).ConfigureAwait(false);
                var body = ReportBuilder.GzipUnderLimit(report);
                var r = await _api.PostBytesAsync<PrintResponse>("api/ac/relatorio", body, "application/json",
                    Array.Empty<KeyValuePair<string, string>>(), CancellationToken.None, contentEncoding: "gzip").ConfigureAwait(false);
                NoteResult(r, upload: true);
                _sendCounters.Note(SendCounters.Reports, 1, r.Ok);
                if (HandleFatal(r)) return;
                Log.Info($"relatorio {reason}: {body.Length / 1024} KB gzip -> status {r.Status}");
            }
            catch (Exception ex)
            {
                Log.Warn("relatorio falhou", ex);
            }
            finally
            {
                Interlocked.Exchange(ref _reportBusy, 0);
            }
        });
    }

    // ------------------------------------------------------------------ banimento

    private CancellationTokenSource? _banWatch;

    private static string BanText<T>(ApiResult<T> r)
        => !string.IsNullOrWhiteSpace(r.Ban?.Reason)
            ? $"Motivo: {r.Ban!.Reason!.Trim()}. Para contestar, fale com a organização."
            : ErrorText.For(r);

    private DateTime? _lastLockMono;

    /// <summary>
    /// Pede a trava de 40 s se este id de banimento ainda nao foi mostrado (bans.json). No maximo uma trava a cada
    /// 10 min (relogio monotonico), mesmo com ids diferentes.
    /// </summary>
    private void MaybeLock(BanInfo? ban)
    {
        try
        {
            lock (_lock)
            {
                if (!BanLockRules.CanLock(_lastLockMono, MonoClock.Now)) return;
            }
            if (!BanStore.TryMarkShown(ban)) return;
            lock (_lock) _lastLockMono = MonoClock.Now;
            Log.Warn($"trava de banimento: id {ban!.Id} motivo {ban.Reason}");
            BanLockRequested?.Invoke(ban);
        }
        catch (Exception ex)
        {
            Log.Error("trava de banimento falhou", ex);
        }
    }

    /// <summary>
    /// Banido ou desatualizado: para sinal e prints e so consulta /api/ac/politica (banido a cada 20 s — o dono quer
    /// que o "Tirar banimento" valha quase na hora; desatualizado a cada 60 s). Volta sozinho quando liberar. Uma
    /// resposta estranha nunca mata o vigia.
    /// </summary>
    /// <param name="watchToken">
    /// Aprimoramento: ban achado pelo vigia (token guardado no "Desconectar este PC"). A consulta usa esse token so
    /// na chamada (o token principal nao muda); 200 libera (volta ao normal, ou a tela de codigo sem token principal),
    /// 401 tira o token da lista e libera, 403 continua banido. null = o vigia de liberacao de sempre.
    /// </param>
    private void StartBanWatch(string? watchToken = null)
    {
        CancellationToken ct;
        lock (_lock)
        {
            if (_banWatch is not null || (_device is null && watchToken is null)) return;
            _banWatch = new CancellationTokenSource();
            ct = _banWatch.Token;
        }
        _ = Task.Run(async () =>
        {
            while (!ct.IsCancellationRequested)
            {
                AgentPhase phase;
                lock (_lock) phase = _phase;
                try { await Task.Delay(TestWatchEvery ?? BanLockRules.WatchEvery(phase == AgentPhase.Banned), ct).ConfigureAwait(false); }
                catch (OperationCanceledException) { return; }
                try
                {
                    if (watchToken is not null)
                    {
                        if (await WatchBanStillOnAsync(watchToken, phase, ct).ConfigureAwait(false)) continue;
                        return;
                    }
                    var r = await _api.GetJsonAsync<PolicyResponse>("api/ac/politica", ct).ConfigureAwait(false);
                    if (r.Revoked)
                    {
                        StopBanWatch();
                        ForgetDevice(ErrorText.For(r));
                        return;
                    }
                    if (r.Banned)
                    {
                        if (phase != AgentPhase.Banned) SetPhase(AgentPhase.Banned, BanText(r));
                        continue;
                    }
                    if (r.Outdated)
                    {
                        if (phase != AgentPhase.Outdated) SetPhase(AgentPhase.Outdated, ErrorText.For(r));
                        continue;
                    }
                    if (r.Ok && r.Data!.Policy is { } p && !VersionUtil.IsOutdated(AppVersion, p.MinAppVersion))
                    {
                        Log.Info(phase == AgentPhase.Banned ? "banimento retirado: voltando ao normal" : "versao liberada: voltando ao normal");
                        StopBanWatch();
                        SetPolicy(p);
                        SetPhase(AgentPhase.Running, null);
                        Start();
                        return;
                    }
                }
                catch (OperationCanceledException) when (ct.IsCancellationRequested)
                {
                    return;
                }
                catch (Exception ex)
                {
                    Log.Warn("vigia de liberacao falhou; tenta de novo", ex);
                }
            }
        });
    }

    private void StopBanWatch()
    {
        CancellationTokenSource? cts;
        lock (_lock)
        {
            cts = _banWatch;
            _banWatch = null;
        }
        try { cts?.Cancel(); } catch { /* ignora */ }
    }

    // ------------------------------------------------------------------ vigia depois de desconectar (aprimora-drael)
    //
    // Bug do dono: o jogador clicava em "Desconectar este PC", era banido depois e a tela de ban NAO aparecia (o app
    // ficava na tela de codigo sem falar com o site). O site nao revoga o token no desconectar e responde 403 banned
    // (conta OU maquina) em qualquer rota autenticada. Entao o token vai para a lista de vigia (vigia.dat, no maximo 3)
    // e a cada 30 s um GET /api/ac/politica com ele diz se houve ban. So o 401 revoked tira um token da lista; parear
    // de novo NAO apaga (o banido nao escapa pareando outra conta no mesmo PC). A trava nunca vem do pareamento:
    // so do vigia ou do HandleFatal, pelo mesmo MaybeLock (1 por ban.id, 1 a cada 10 min).
    //
    // Fechamento do ramo (1.14.0): (1) com OUTRA conta pareada e valida, o ban de um token antigo nao para nem trava
    // o jogador atual (PC compartilhado: lan house, familia) — vira so WATCH_TOKEN_BANNED informativo, salvo se o site
    // mandar ban.escopo = "maquina"; se o ban fosse da maquina o token principal ja receberia 403 pelo HandleFatal.
    // (2) Token de vigia vale 30 dias (SavedAt); vencido sai sem GET e, sem nada mais, a tarefa do Windows sai junto.

    private readonly WatchTokenStore _watchStore;
    private readonly object _watchLock = new();
    private List<WatchToken> _watchTokens;
    private bool _watchRunning;
    private readonly SemaphoreSlim _watchWake = new(0, 1);
    private readonly CancellationTokenSource _watchLife = new();
    /// <summary>Token de vigia que causou o ban mostrado agora (null = ban pelo token principal, ou sem ban).</summary>
    private volatile string? _watchBanned;

    /// <summary>So nos testes: intervalo curto do vigia e do vigia de liberacao (null = 30 s / 20 s / 60 s de sempre).</summary>
    internal TimeSpan? TestWatchEvery { get; set; }

    /// <summary>Tokens de vigia deste servidor.</summary>
    internal int WatchCount
    {
        get { lock (_watchLock) return ActiveWatchTokens().Count; }
    }

    /// <summary>O ban mostrado agora veio de um token de vigia.</summary>
    internal bool BannedByWatch => _watchBanned is not null;

    /// <summary>Relogio da validade dos tokens de vigia (testes trocam; o app usa a hora UTC).</summary>
    internal Func<DateTime> WatchClock { get; set; } = () => DateTime.UtcNow;

    /// <summary>Avisos WATCH_TOKEN_BANNED ja enviados nesta execucao (token + ban.id).</summary>
    private readonly HashSet<string> _watchNoticed = new(StringComparer.Ordinal);

    /// <summary>Quantos WATCH_TOKEN_BANNED ja foram para a fila (so testes/diagnostico).</summary>
    internal int WatchNotices
    {
        get { lock (_watchLock) return _watchNoticed.Count; }
    }

    /// <summary>Tokens de vigia deste servidor ainda dentro da validade (<see cref="DisconnectWatchRules.ValidFor"/>).</summary>
    private List<WatchToken> ActiveWatchTokens()
    {
        var now = WatchClock();
        return _watchTokens.Where(t => SameServer(t.Server) && !DisconnectWatchRules.Expired(t, now)).ToList();
    }

    /// <summary>
    /// Fechamento do ramo (1.14.0): tira da lista (e do vigia.dat) os tokens vencidos. Sem token principal e sem
    /// nenhum vigia valido, a tarefa "abrir com o Windows" sai tambem (o mesmo caminho do 401 revoked).
    /// </summary>
    private void PruneExpiredWatch()
    {
        bool removed, empty;
        lock (_watchLock)
        {
            var kept = DisconnectWatchRules.Prune(_watchTokens, WatchClock());
            removed = kept.Count != DisconnectWatchRules.Normalize(_watchTokens).Count;
            if (removed)
            {
                _watchTokens = kept;
                _watchStore.Save(_watchTokens);
            }
            empty = ActiveWatchTokens().Count == 0;
        }
        if (!removed) return;
        Log.Info($"vigia: token(s) com mais de {DisconnectWatchRules.ValidFor.TotalDays:0} dias sairam da lista");
        if (empty && _device is null) ApplyAutostart(false);
    }

    /// <summary>
    /// Liga o vigia (se houver token de vigia) ou acorda o que ja roda para conferir agora. Chamado pela tela logo
    /// depois de assinar os eventos (o app reabre sem token principal mas com vigia) e no fim do desconectar.
    /// </summary>
    public void StartWatch()
    {
        try { PruneExpiredWatch(); }
        catch (Exception ex) { Log.Warn("vigia: limpar tokens vencidos falhou", ex); }
        lock (_watchLock)
        {
            if (_watchLife.IsCancellationRequested || ActiveWatchTokens().Count == 0) return;
            if (_watchRunning)
            {
                if (_watchWake.CurrentCount == 0)
                {
                    try { _watchWake.Release(); } catch (SemaphoreFullException) { /* ja acordado */ }
                }
                return;
            }
            _watchRunning = true;
        }
        var life = _watchLife.Token;
        _ = Task.Run(() => WatchLoop(life));
    }

    private async Task WatchLoop(CancellationToken life)
    {
        var first = true;
        var released = false; // ja soltou o _watchRunning dentro do lock (lista vazia)
        try
        {
            while (!life.IsCancellationRequested)
            {
                if (!first)
                {
                    try { await _watchWake.WaitAsync(TestWatchEvery ?? DisconnectWatchRules.Every, life).ConfigureAwait(false); }
                    catch (OperationCanceledException) { return; }
                }
                first = false;
                try { PruneExpiredWatch(); } // fechamento do ramo: token vencido sai sem GET
                catch (Exception ex) { Log.Warn("vigia: limpar tokens vencidos falhou", ex); }
                List<WatchToken> tokens;
                lock (_watchLock)
                {
                    tokens = ActiveWatchTokens();
                    if (tokens.Count == 0)
                    {
                        _watchRunning = false; // dentro do lock: um StartWatch ao mesmo tempo liga outro laco
                        released = true;
                        return;
                    }
                }
                try { await WatchTickAsync(tokens, life).ConfigureAwait(false); }
                catch (OperationCanceledException) when (life.IsCancellationRequested) { return; }
                catch (Exception ex) { Log.Warn("vigia de ban falhou; tenta de novo", ex); }
            }
        }
        finally
        {
            if (!released) lock (_watchLock) _watchRunning = false;
        }
    }

    /// <summary>Uma rodada: um GET /api/ac/politica por token de vigia (no maximo 3). Para no primeiro ban.</summary>
    private async Task WatchTickAsync(List<WatchToken> tokens, CancellationToken life)
    {
        foreach (var w in tokens)
        {
            if (!DisconnectWatchRules.ShouldCheck(CurrentPhase == AgentPhase.Banned)) return;
            if (w.Token == _api.Token) continue; // o principal ja e conferido pelo sinal de sempre
            var r = await _api.GetJsonWithTokenAsync<PolicyResponse>("api/ac/politica", w.Token, life).ConfigureAwait(false);
            switch (DisconnectWatchRules.React(r.Status, r.Error, r.Data is not null))
            {
                case WatchReaction.Ban:
                    if (OnWatchBanned(w, r)) return;
                    break; // so aviso (outra conta pareada): segue conferindo os outros tokens
                case WatchReaction.Drop:
                    DropWatchToken(w.Token);
                    break;
                // Clear: token valido e sem ban (continua vigiando). Retry: rede/5xx/proxy, tenta na proxima rodada.
            }
        }
    }

    private AgentPhase CurrentPhase
    {
        get { lock (_lock) return _phase; }
    }

    /// <summary>
    /// 403 banned num token de vigia. Sem token principal (ou com <c>ban.escopo = "maquina"</c>): mesma reacao do
    /// HandleFatal banido (devolve true). Com outra conta pareada e valida (fechamento do ramo, 1.14.0): o jogador
    /// atual NAO e parado, a fase nao muda e nao ha trava — so log e um WATCH_TOKEN_BANNED informativo (devolve false).
    /// </summary>
    private bool OnWatchBanned(WatchToken w, ApiResult<PolicyResponse> r)
    {
        var token = w.Token;
        bool hasMain;
        lock (_lock)
        {
            if (_phase == AgentPhase.Banned) return true; // ja banido (pelo principal ou por outro vigia)
            hasMain = _device is not null && !string.IsNullOrEmpty(_api.Token);
        }
        if (DisconnectWatchRules.OnBan(hasMain, r.Ban?.Escopo) == WatchBanEffect.NoticeOnly)
        {
            NoteWatchBanNotice(w, r.Ban);
            return false;
        }
        Log.Warn($"vigia: banido (403) por um token guardado no desconectar ban={r.Ban?.Id} motivo={r.Ban?.Reason}");
        Stop();
        StopBanWatch(); // desatualizado (vigia de 60 s com o principal): o ban manda
        _watchBanned = token;
        SetPhase(AgentPhase.Banned, BanText(r));
        MaybeLock(r.Ban);
        StartBanWatch(token);
        return true;
    }

    /// <summary>
    /// Token antigo banido com outra conta pareada: um WATCH_TOKEN_BANNED (info) por token + ban.id por execucao, na
    /// fila de sempre (sai com o token principal). Nada de Stop, fase ou trava.
    /// </summary>
    private void NoteWatchBanNotice(WatchToken w, BanInfo? ban)
    {
        var key = w.Token + "|" + (ban?.Id?.ToString(System.Globalization.CultureInfo.InvariantCulture) ?? "?");
        lock (_watchLock)
        {
            if (!_watchNoticed.Add(key)) return;
        }
        Log.Warn($"vigia: token antigo deste PC banido (403) ban={ban?.Id} escopo={ban?.Escopo ?? "?"}; outra conta pareada segue normal (so aviso)");
        try
        {
            var f = DisconnectWatchRules.NoticeFinding(ban, w, DateTime.UtcNow);
            Checks.Scanner.StampGamePhase(f, SafeGameSnapshot());
            _queue.Add(new[] { f });
            if (_cts is { } cts) _ = Task.Run(() => FlushQueueAsync(cts.Token));
        }
        catch (Exception ex)
        {
            Log.Warn("vigia: aviso do token antigo banido falhou", ex);
        }
    }

    /// <summary>
    /// Vigia de liberacao com o token de vigia. true = continua banido (ou so deu erro: tenta de novo); false = liberou
    /// e o laco acaba.
    /// </summary>
    private async Task<bool> WatchBanStillOnAsync(string token, AgentPhase phase, CancellationToken ct)
    {
        var r = await _api.GetJsonWithTokenAsync<PolicyResponse>("api/ac/politica", token, ct).ConfigureAwait(false);
        switch (DisconnectWatchRules.React(r.Status, r.Error, r.Data is not null))
        {
            case WatchReaction.Ban:
                if (phase != AgentPhase.Banned) SetPhase(AgentPhase.Banned, BanText(r));
                return true;
            case WatchReaction.Drop:
                DropWatchToken(token);
                ReleaseWatchBan("token de vigia revogado (401)");
                return false;
            case WatchReaction.Clear:
                ReleaseWatchBan("banimento retirado");
                return false;
            default:
                return true;
        }
    }

    /// <summary>Tiraram o ban (ou o token): volta ao normal com o token principal, ou para a tela de codigo sem ele.</summary>
    private void ReleaseWatchBan(string why)
    {
        Log.Info($"vigia: {why}: voltando ao normal");
        StopBanWatch();
        _watchBanned = null;
        if (_device is not null)
        {
            SetPhase(AgentPhase.Running, null);
            Start(); // o sinal confere o token principal na hora (banido de novo = HandleFatal de sempre)
        }
        else
        {
            SetPhase(AgentPhase.NeedCode, null);
        }
        StartWatch();
    }

    /// <summary>Guarda o token principal na lista de vigia (antes de apagar o device.dat).</summary>
    private void RememberForWatch(DeviceRecord rec)
    {
        lock (_watchLock)
        {
            _watchTokens = DisconnectWatchRules.Add(_watchTokens, new WatchToken
            {
                Server = rec.Server,
                Token = rec.Token,
                PlayerName = rec.PlayerName,
                SavedAt = Finding.FormatUtc(DateTime.UtcNow),
            });
            _watchStore.Save(_watchTokens);
        }
        Log.Info("vigia: token do PC desconectado guardado para conferir banimento depois");
    }

    /// <summary>401 revoked: o token sai da lista. Lista vazia sem token principal = a tarefa do Windows sai tambem.</summary>
    private void DropWatchToken(string token)
    {
        bool empty;
        lock (_watchLock)
        {
            _watchTokens = DisconnectWatchRules.Remove(_watchTokens, token);
            _watchStore.Save(_watchTokens);
            empty = ActiveWatchTokens().Count == 0;
        }
        Log.Info("vigia: token revogado (401) saiu da lista");
        if (empty && _device is null) ApplyAutostart(false);
    }

    /// <summary>
    /// "Desconectar este PC" (parte de rede, antes de apagar): guarda o token na lista de vigia e avisa o site com
    /// POST /api/ac/sair + "motivo":"desconectado". Espera no maximo ~3 s; falha nao impede desconectar.
    /// </summary>
    private async Task BeforeUserDisconnectAsync()
    {
        var rec = _device;
        if (rec is null || string.IsNullOrWhiteSpace(rec.Token)) return;
        try { RememberForWatch(rec); }
        catch (Exception ex) { Log.Warn("vigia: guardar o token falhou", ex); }
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(3));
            await _api.PostJsonAsync<OkResponse>("api/ac/sair",
                new ExitRequest { BootId = BootId, Motivo = DisconnectWatchRules.ExitReason }, true, cts.Token).ConfigureAwait(false);
        }
        catch (Exception ex)
        {
            Log.Warn("sair (desconectado) falhou", ex);
        }
    }

    /// <summary>Minimiza a janela do jogo aberto (so ShowWindow; nao toca no processo do jogo).</summary>
    public void MinimizeGame()
    {
        try
        {
            var pid = _input.GamePid;
            if (pid == 0) return;
            using var p = System.Diagnostics.Process.GetProcessById(pid);
            var h = p.MainWindowHandle;
            if (h != IntPtr.Zero) Native.ShowWindow(h, 6 /* SW_MINIMIZE */);
        }
        catch (Exception ex)
        {
            Log.Warn("minimizar o jogo falhou", ex);
        }
    }

    /// <summary>Cria/atualiza (on) ou apaga (off) a tarefa "Hidra AC". So com admin e fora dos testes.</summary>
    private string? ApplyAutostart(bool on)
    {
        if (!_manageAutostart || !IsAdmin) return on ? "precisa de administrador" : null;
        try
        {
            if (!on)
            {
                Autostart.Remove();
                return null;
            }
            var err = Autostart.Ensure(_api.BaseUri);
            if (err is not null) Log.Warn("abrir com o Windows: " + err);
            return err;
        }
        catch (Exception ex)
        {
            Log.Warn("tarefa agendada falhou", ex);
            return ex.Message;
        }
    }

    /// <summary>Interruptor "Abrir junto com o Windows". Devolve null se deu certo, ou o motivo.</summary>
    public Task<string?> SetStartWithWindowsAsync(bool on)
        => Task.Run(() =>
        {
            var rec = _device;
            if (rec is null) return "PC não pareado";
            var err = ApplyAutostart(on);
            if (err is null)
            {
                rec.StartWithWindows = on;
                try { _store.Save(rec); }
                catch (Exception ex) { Log.Warn("nao deu para salvar a preferencia", ex); }
            }
            Publish();
            return err;
        });

    public Task<List<string>> FixServicesAsync()
        => Task.Run(() =>
        {
            var lines = ServiceFixer.FixAll(CurrentPolicy.RequiredServices);
            var states = SafeInspect(CurrentPolicy);
            lock (_lock) _services = states;
            Publish();
            TriggerScan();
            return lines;
        });

    public void RefreshServices()
    {
        var states = SafeInspect(CurrentPolicy);
        lock (_lock) _services = states;
        Publish();
    }

    /// <summary>Para a tela: le os servicos fora da thread da janela (WMI/SCM podem demorar segundos).</summary>
    public Task RefreshServicesAsync() => Task.Run(() =>
    {
        try { RefreshServices(); }
        catch (Exception ex) { Log.Warn("atualizar servicos falhou", ex); }
    });

    /// <summary>
    /// Para a tela (botao "Desconectar este PC"): desconectar fora da thread da janela (para o agente e chama o
    /// schtasks). Aprimoramento: antes de apagar, guarda o token na lista de vigia e avisa o site (sair com
    /// "motivo":"desconectado", ate ~3 s); depois o vigia de ban confere esse token a cada 30 s.
    /// </summary>
    public Task ForgetDeviceAsync(string? message = null) => Task.Run(async () =>
    {
        try { await BeforeUserDisconnectAsync().ConfigureAwait(false); }
        catch (Exception ex) { Log.Warn("vigia: preparar o desconectar falhou", ex); }
        try { ForgetDevice(message); }
        catch (Exception ex) { Log.Warn("desconectar falhou", ex); }
    });

    private static int SafeMonitorCount()
    {
        try { return Screen.AllScreens.Length; }
        catch { return 0; }
    }

    public void Dispose()
    {
        Stop();
        try { _watchLife.Cancel(); } catch { /* ignora */ }
        StopBanWatch();
        // App fechando no meio do teste de menu: tira a cobertura e devolve mouse/teclado na hora.
        try { _probeCover?.Close(); } catch { /* ignora */ }
        try { _probeLock?.Dispose(); } catch { /* ignora */ }
        _input.Dispose();
        _api.Dispose();
    }
}
