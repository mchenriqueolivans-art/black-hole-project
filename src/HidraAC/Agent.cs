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
    bool IsAdmin);

/// <summary>
/// Coracao do app: batimento, varredura, prints e envio de achados. Roda em segundo plano e nunca derruba o app.
/// </summary>
public sealed class Agent : IDisposable
{
    private const int FailuresForOffline = 3;

    private readonly ApiClient _api;
    private readonly TokenStore _store;
    private readonly Scanner _scanner = new();
    private readonly FindingDeduper _dedupe = new();
    private readonly SemaphoreSlim _scanWake = new(0);
    private readonly SemaphoreSlim _scanLock = new(1, 1);
    private readonly SemaphoreSlim _printLock = new(1, 1);
    private readonly object _lock = new();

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
    public Hwid Hwid { get; }

    public event Action<AgentStatus>? StatusChanged;

    public Agent(ApiClient api, TokenStore store)
    {
        _api = api;
        _store = store;
        BuildHash = SystemProbe.Sha256File(SystemProbe.OwnExePath);
        Hwid = HwidCollector.Collect();

        var rec = _store.Load();
        if (rec is not null && SameServer(rec.Server))
        {
            _device = rec;
            _api.Token = rec.Token;
            _phase = AgentPhase.Running;
        }
        else
        {
            _phase = AgentPhase.NeedCode;
        }
        _services = SafeInspect(_policy);
        Log.Info($"Hidra AC {AppVersion} boot {BootId} admin={IsAdmin} servidor={_api.BaseUri}");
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
                _everConnected, state, _gameName, _services, _message, IsAdmin);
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
            Hwid = Hwid,
            DeviceName = Environment.MachineName,
            AppVersion = AppVersion,
            BuildHash = BuildHash,
        };
        var r = await _api.PostJsonAsync<PairResponse>("api/ac/parear", req, auth: false, CancellationToken.None).ConfigureAwait(false);
        if (!r.Ok || string.IsNullOrWhiteSpace(r.Data!.Token))
        {
            Log.Warn($"parear falhou: status {r.Status} {r.Error}");
            return ErrorText.For(r);
        }

        var rec = new DeviceRecord
        {
            Server = _api.BaseUri.ToString(),
            Token = r.Data.Token!,
            PlayerName = r.Data.Player?.Name,
            DiscordId = r.Data.Player?.DiscordId,
            SavedAt = Finding.FormatUtc(DateTime.UtcNow),
        };
        try { _store.Save(rec); }
        catch (Exception ex) { Log.Error("nao deu para salvar device.dat", ex); }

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
        lock (_lock)
        {
            if (_cts is not null) return;
            _cts = new CancellationTokenSource();
            _phase = AgentPhase.Running;
        }
        var ct = _cts.Token;
        _ = Task.Run(() => HeartbeatLoop(ct));
        _ = Task.Run(() => ScanLoop(ct));
        _ = Task.Run(() => PrintLoop(ct));
        Publish();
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

    /// <summary>Botao "Desconectar este PC": esquece o token localmente.</summary>
    public void ForgetDevice(string? message = null)
    {
        Stop();
        _store.Delete();
        lock (_lock)
        {
            _device = null;
            _api.Token = null;
            _phase = AgentPhase.NeedCode;
            _message = message;
            _scanned = false;
            _lastScan = new();
        }
        Log.Info("aparelho desconectado localmente");
        Publish();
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
            Log.Warn("banido (403)");
            Stop();
            SetPhase(AgentPhase.Banned, ErrorText.For(r));
            return true;
        }
        if (r.Outdated)
        {
            Log.Warn("desatualizado (426)");
            Stop();
            SetPhase(AgentPhase.Outdated, ErrorText.For(r));
            return true;
        }
        return false;
    }

    private void NoteResult<T>(ApiResult<T> r)
    {
        var changed = false;
        lock (_lock)
        {
            if (r.NetworkError || r.Status >= 500)
            {
                _failures++;
                changed = _failures == FailuresForOffline;
            }
            else
            {
                changed = _failures >= FailuresForOffline || !_everConnected;
                _failures = 0;
                _everConnected = true;
            }
        }
        if (changed) Publish();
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
        Log.Info($"politica {p.Version}: {p.Games.Count} jogo(s), {p.RequiredServices.Count} servicos, batimento {p.HeartbeatSeconds}s, varredura {p.ScanSeconds}s, print {p.PrintMinutes}min");
        if (VersionUtil.IsOutdated(AppVersion, p.MinAppVersion))
        {
            Stop();
            SetPhase(AgentPhase.Outdated, "Seu Hidra AC está desatualizado. Baixe a versão nova no site.");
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

    private async Task<int> HeartbeatOnce(CancellationToken ct)
    {
        if (!_policyFromServer) await RefreshPolicyAsync(ct).ConfigureAwait(false);
        if (ct.IsCancellationRequested) return 1;

        var policy = CurrentPolicy;
        var services = SafeInspect(policy);
        var game = GameDetector.Current(policy);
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
        };
        var r = await _api.PostJsonAsync<HeartbeatResponse>("api/ac/sinal", req, true, ct).ConfigureAwait(false);
        NoteResult(r);
        Publish();
        if (HandleFatal(r)) return policy.HeartbeatSeconds;
        if (r.Stale)
        {
            Log.Warn($"sinal seq {req.Seq} recusado (409 stale)");
            return policy.HeartbeatSeconds;
        }
        if (!r.Ok) return policy.HeartbeatSeconds;

        var resp = r.Data!;
        if (!string.IsNullOrEmpty(resp.PolicyVersion) && resp.PolicyVersion != policy.Version)
            await RefreshPolicyAsync(ct).ConfigureAwait(false);

        switch (resp.Command)
        {
            case "print":
                Log.Info("comando: print");
                _ = Task.Run(() => CaptureAndUploadAsync(PrintReasons.Requested, ct));
                break;
            case "rescan":
                Log.Info("comando: rescan");
                TriggerScan();
                break;
        }

        var next = resp.NextSeconds is > 0 ? resp.NextSeconds.Value : CurrentPolicy.HeartbeatSeconds;
        _nextSeconds = Math.Clamp(next, 5, 600);
        return _nextSeconds;
    }

    private static IReadOnlyList<ServiceState> SafeInspect(Policy p)
    {
        try { return ServiceInspector.Inspect(p.RequiredServices); }
        catch (Exception ex)
        {
            Log.Warn("inspecionar servicos falhou", ex);
            return Array.Empty<ServiceState>();
        }
    }

    // ------------------------------------------------------------------ varredura

    public void TriggerScan()
    {
        try { _scanWake.Release(); } catch (SemaphoreFullException) { /* ja tem um pedido */ }
    }

    private async Task ScanLoop(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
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
            try { await _scanWake.WaitAsync(TimeSpan.FromSeconds(CurrentPolicy.ScanSeconds), ct).ConfigureAwait(false); }
            catch (OperationCanceledException) { return; }
        }
    }

    public async Task ScanOnce(CancellationToken ct)
    {
        await _scanLock.WaitAsync(ct).ConfigureAwait(false);
        try
        {
            ScanResult result;
            using (var ctx = new ScanContext { Policy = CurrentPolicy, IsAdmin = IsAdmin, StartupBuildHash = BuildHash })
            {
                result = _scanner.Run(ctx);
            }
            lock (_lock)
            {
                _lastScan = result.Findings;
                _scanned = true;
            }
            Publish();
            Log.Info($"varredura: {result.Findings.Count} achado(s), {result.Errors.Count} erro(s), {result.Duration.TotalMilliseconds:0} ms");

            var newHigh = _dedupe.FirstSeen(result.Findings).Any(f => f.Severity == Severity.High);
            var unsent = _dedupe.Unsent(result.Findings);
            foreach (var chunk in unsent.Chunk(50))
            {
                var body = new FindingsRequest { BootId = BootId, Findings = chunk.ToList() };
                var r = await _api.PostJsonAsync<FindingsResponse>("api/ac/achados", body, true, ct).ConfigureAwait(false);
                NoteResult(r);
                if (HandleFatal(r)) return;
                if (!r.Ok) break; // tenta de novo na proxima varredura
                _dedupe.MarkSent(chunk);
            }
            if (newHigh) await CaptureAndUploadAsync(PrintReasons.Finding, ct).ConfigureAwait(false);
        }
        finally
        {
            _scanLock.Release();
        }
    }

    // ------------------------------------------------------------------ prints

    private async Task PrintLoop(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            try { await Task.Delay(TimeSpan.FromMinutes(CurrentPolicy.PrintMinutes), ct).ConfigureAwait(false); }
            catch (OperationCanceledException) { return; }
            await CaptureAndUploadAsync(PrintReasons.Periodic, ct).ConfigureAwait(false);
        }
    }

    private async Task CaptureAndUploadAsync(string reason, CancellationToken ct)
    {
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
            byte[] jpeg;
            try { jpeg = ScreenCapture.CapturePrimaryJpeg(); }
            catch (Exception ex)
            {
                Log.Warn("print falhou", ex);
                return;
            }
            var headers = new[]
            {
                new KeyValuePair<string, string>("X-AC-Boot", BootId),
                new KeyValuePair<string, string>("X-AC-Reason", reason),
            };
            var r = await _api.PostBytesAsync<PrintResponse>("api/ac/print", jpeg, "image/jpeg", headers, ct).ConfigureAwait(false);
            NoteResult(r);
            if (HandleFatal(r)) return;
            Log.Info($"print {reason}: {jpeg.Length / 1024} KB -> status {r.Status}");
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

    // ------------------------------------------------------------------ servicos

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

    public void Dispose()
    {
        Stop();
        _api.Dispose();
    }
}
