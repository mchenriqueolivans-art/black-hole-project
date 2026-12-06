using System.Diagnostics;
using HidraAC.Core;
using HidraAC.Platform;

namespace HidraAC.Checks;

/// <summary>Uma verificacao. Cada uma devolve achados; erro em uma nunca para as outras.</summary>
public interface ICheck
{
    string Name { get; }
    IEnumerable<Finding> Run(ScanContext ctx);
}

/// <summary>Dados de uma varredura. Os processos sao lidos uma vez e compartilhados.</summary>
public sealed class ScanContext : IDisposable
{
    public required Policy Policy { get; init; }
    public bool IsAdmin { get; init; }
    public int OwnPid { get; init; } = Environment.ProcessId;
    public string? OwnExePath { get; init; } = SystemProbe.OwnExePath;
    /// <summary>build_hash calculado na abertura do app.</summary>
    public string StartupBuildHash { get; init; } = "";
    public DateTime NowUtc { get; init; } = DateTime.UtcNow;

    /// <summary>
    /// v1.14: fase do campeonato nesta leitura (sem_jogo | aberto | em_partida). O Scanner carimba todo achado
    /// com isto, entao a staff ve se o achado aconteceu durante a partida ou nos intervalos.
    /// </summary>
    public GameSnapshot Game { get; init; } = GameSnapshot.None;

    private Process[]? _processes;
    public Process[] Processes => _processes ??= SafeProcesses();

    /// <summary>Estados dos servicos lidos pelo ServicesCheck (reusados pelo ServiceThreadsCheck).</summary>
    public List<ServiceState>? ServiceStates { get; set; }

    /// <summary>Numeros extras para o --selftest (ex.: pnp_devices).</summary>
    public Dictionary<string, object> Stats { get; } = new();

    /// <summary>Erros por arquivo/item que nao derrubam a verificacao (vao no sinal em scan_errors).</summary>
    public int SoftErrors { get; set; }

    // App 1.17.0 (v1.19): o que uma verificacao leu e a seguinte reaproveita (null = a verificacao nao rodou).
    /// <summary>BAM (7 d) e Amcache: executaveis que rodaram aqui, caminho DOS.</summary>
    public List<RecentExec>? RecentExecs { get; set; }
    /// <summary>Prefetch: nomes de exe (maiusculas) executados nas ultimas 48 h.</summary>
    public HashSet<string>? PrefetchRecent { get; set; }
    /// <summary>Uso de dados do Windows (leitura guardada por 10 min).</summary>
    public IReadOnlyList<NetUsageApp>? DataUsage { get; set; }
    /// <summary>Caminhos com data de compilacao igual a de uma familia salva (PE_STAMP_MATCH).</summary>
    public HashSet<string>? StampHits { get; set; }

    private static Process[] SafeProcesses()
    {
        try { return Process.GetProcesses(); }
        catch (Exception ex)
        {
            Log.Warn("GetProcesses falhou", ex);
            return Array.Empty<Process>();
        }
    }

    public void Dispose()
    {
        if (_processes is null) return;
        foreach (var p in _processes) p.Dispose();
        _processes = null;
    }
}

public sealed class ScanResult
{
    public List<Finding> Findings { get; } = new();
    public List<string> Errors { get; } = new();
    public TimeSpan Duration { get; set; }
    /// <summary>Verificacoes que falharam + erros por arquivo (scan_errors do sinal).</summary>
    public int ErrorCount { get; set; }
}

public sealed class Scanner
{
    private readonly ICheck[] _checks;

    /// <summary>v1.15: memoria das fontes de evidencia entre varreduras (cobertura 1x + fonte muda).</summary>
    private readonly EvidenceTracker _evidence;

    public Scanner(IEnumerable<ICheck>? checks = null, InputMonitor? input = null, FingerprintCache? fingerprints = null)
    {
        _checks = (checks ?? DefaultChecks(input, fingerprints)).ToArray();
        _evidence = new EvidenceTracker();
    }

    /// <summary>Aprimoramento da 1.13.0: Scanner com o tracker de evidencia injetado (testes).</summary>
    internal Scanner(IEnumerable<ICheck> checks, EvidenceTracker evidence)
    {
        _checks = checks.ToArray();
        _evidence = evidence ?? new EvidenceTracker();
    }

    public static IEnumerable<ICheck> DefaultChecks(InputMonitor? input = null, FingerprintCache? fingerprints = null)
    {
        var fp = fingerprints ?? new FingerprintCache();
        return DefaultChecksWith(input, fp);
    }

    private static IEnumerable<ICheck> DefaultChecksWith(InputMonitor? input, FingerprintCache fingerprints) => new ICheck[]
    {
        new AdminCheck(),
        new SelfCheck(),
        new ServicesCheck(),
        new ServiceThreadsCheck(),
        new ProcessCheck(),
        new DriverCheck(),
        new GameCheck(),
        new PrefetchCheck(),
        new BamCheck(),
        new PcaCheck(),
        new AmcacheCheck(),
        new MouseRegCheck(),
        new EventLogCheck(),
        new DeviceCheck(),
        new UsnCheck(),
        new EventIntegrityCheck(),
        new DeadmanCheck(),
        new PostureCheck(),
        new InputCheck(input),
        // App 1.17.0: Uso de dados antes das impressoes digitais (programa que usou rede vira candidato "uso_dados")
        // e nome aleatorio depois (usa o que as duas leram).
        new DataUsageCheck(),
        new FingerprintCheck(fingerprints),
        new RandomNameCheck(fingerprints),
        new MasqueradeCheck(),
        new FileNameCheck(),
        new ElevatedProcessCheck(),
        new WindowCaptureCheck(),
        new GameHandleCheck(),
    };

    public ScanResult Run(ScanContext ctx)
    {
        var sw = Stopwatch.StartNew();
        var result = new ScanResult();
        // Aprimoramento da 1.13.0: verificacoes que lancaram excecao (Name -> tipo), para a cobertura de evidencia
        // contar a fonte como "falhou" em vez de "nao consultada".
        var falhas = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var check in _checks)
        {
            try
            {
                // ToList dentro do try: erros na enumeracao preguicosa tambem ficam presos aqui.
                foreach (var finding in check.Run(ctx).ToList())
                {
                    StampGamePhase(finding, ctx.Game);
                    result.Findings.Add(finding);
                }
            }
            catch (Exception ex)
            {
                var msg = $"{check.Name}: {ex.GetType().Name}: {ex.Message}";
                result.Errors.Add(msg);
                Log.Warn("verificacao falhou: " + msg);
                falhas[check.Name ?? ""] = ex.GetType().Name;
            }
        }
        result.Duration = sw.Elapsed;
        result.ErrorCount = result.Errors.Count + ctx.SoftErrors;

        // v1.15: por ultimo, o que as verificacoes conseguiram ver nesta leitura (tambem sai no --selftest).
        // Aprimoramento da 1.13.0: isolado. Uma falha aqui vira erro de verificacao, nunca derruba a varredura
        // (os achados dos checks ja estao em result.Findings).
        try
        {
            foreach (var finding in _evidence.Avaliar(ctx.Game, ctx.Stats, ctx.NowUtc, result.ErrorCount, falhas))
            {
                StampGamePhase(finding, ctx.Game);
                result.Findings.Add(finding);
            }
        }
        catch (Exception ex)
        {
            var msg = $"evidence: {ex.GetType().Name}: {ex.Message}";
            result.Errors.Add(msg);
            result.ErrorCount++;
            Log.Warn("cobertura de evidencia falhou: " + msg);
        }

        return result;
    }

    /// <summary>
    /// Todo achado leva a fase da partida (v1.14). Se o proprio check ja escreveu "fase", ganha o check.
    /// </summary>
    internal static void StampGamePhase(Finding f, GameSnapshot game) => StampGamePhase(f, game, MonoClock.Now);

    /// <summary>
    /// Aprimoramento: mesmo carimbo, com o relogio explicito. As chaves de <see cref="GameSnapshot.Data"/> entram
    /// primeiro e so depois os extras (<c>fase_idade_s</c>, <c>desde_a_abertura</c>): o teto de 20 chaves do
    /// <see cref="Finding.With"/> corta os extras, nunca a fase.
    /// </summary>
    internal static void StampGamePhase(Finding f, GameSnapshot game, DateTime nowMono)
    {
        if (f is null || game is null || f.Data?.ContainsKey("fase") == true) return;
        f.With(game.Data().Concat(game.ExtraData(nowMono)).ToArray());
    }
}

/// <summary>Acha o jogo do campeonato aberto (nome do processo == games[].exe).</summary>
public static class GameDetector
{
    public static (GameDef Game, Process Process)? Find(Policy policy, IEnumerable<Process> processes)
    {
        foreach (var p in processes)
        {
            string name;
            try { name = p.ProcessName; }
            catch { continue; }
            foreach (var g in policy.Games)
            {
                if (SignatureMatcher.IsGameExe(name, g)) return (g, p);
            }
        }
        return null;
    }

    public static IEnumerable<(GameDef Game, Process Process)> FindAll(Policy policy, IEnumerable<Process> processes)
    {
        foreach (var p in processes)
        {
            string name;
            try { name = p.ProcessName; }
            catch { continue; }
            var g = policy.Games.FirstOrDefault(x => SignatureMatcher.IsGameExe(name, x));
            if (g is not null) yield return (g, p);
        }
    }

    /// <summary>Estado do jogo para o batimento (le os processos na hora).</summary>
    public static GameState Current(Policy policy) => CurrentWithPid(policy).State;

    /// <summary>Estado do jogo + PID do processo (0 se fechado).</summary>
    public static (GameState State, int Pid) CurrentWithPid(Policy policy)
    {
        Process[] all;
        try { all = Process.GetProcesses(); }
        catch { return (new GameState(), 0); }
        try
        {
            var hit = Find(policy, all);
            return hit is null ? (new GameState(), 0) : (new GameState { Id = hit.Value.Game.Id, Running = true }, hit.Value.Process.Id);
        }
        finally
        {
            foreach (var p in all) p.Dispose();
        }
    }
}
