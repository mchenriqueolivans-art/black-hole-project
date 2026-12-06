using HidraAC.Core;
using HidraAC.Platform;

namespace HidraAC.Checks;

/// <summary>
/// App 1.17.0 (protocolo v1.19): "Uso de dados" do Windows (SRUM via API do Windows, sem admin). Mostra programa que
/// usou a internet mesmo depois de apagado. So pistas (DATA_USAGE_MATCH / DATA_USAGE_GONE), nunca bane.
/// Leitura guardada por 10 min e feita numa thread de prioridade minima (NetUsageReader).
/// </summary>
public sealed class DataUsageCheck : ICheck
{
    private readonly Func<int, NetUsageReader.Snapshot> _read;
    private readonly Func<string, bool?> _probe;
    // Cada caminho vale uma vez por execucao do app.
    private readonly HashSet<string> _reported = new(StringComparer.OrdinalIgnoreCase);
    // Existencia conferida uma vez por leitura do Uso de dados (refaz quando a leitura muda).
    private readonly Dictionary<string, bool> _exists = new(StringComparer.OrdinalIgnoreCase);
    private DateTime _existsFor;

    public string Name => "data_usage";

    public DataUsageCheck() : this(days => NetUsageReader.Get(days)) { }

    internal DataUsageCheck(Func<int, NetUsageReader.Snapshot> read, Func<string, bool?>? probe = null)
    {
        _read = read;
        _probe = probe ?? FileProbe.Exists;
    }

    public IEnumerable<Finding> Run(ScanContext ctx)
    {
        var thread = Thread.CurrentThread;
        var old = thread.Priority;
        try
        {
            thread.Priority = ThreadPriority.Lowest;
            return RunInner(ctx);
        }
        finally
        {
            thread.Priority = old;
        }
    }

    private List<Finding> RunInner(ScanContext ctx)
    {
        var snap = _read(ctx.Policy.DataUsageDays);
        ctx.DataUsage = snap.Apps;
        ctx.Stats["data_usage_ms"] = snap.Ms;
        if (snap.Error is not null) ctx.Stats["data_usage_erro"] = snap.Error;
        // Falha PASSAGEIRA (tempo esgotado, consulta demorou: PC carregado, DusmSvc lento) nao e "zero programas": sem
        // data_usage_apps a cobertura nao acusa a fonte como parada no meio da partida. Falha dura (consulta recusada,
        // api ausente, servico desligado) continua gravando 0: isso e a fonte parada de verdade.
        if (!NetUsageReader.IsTransientFailure(snap)) ctx.Stats["data_usage_apps"] = snap.Apps.Count;
        if (snap.Apps.Count == 0) return new List<Finding>();

        if (_existsFor != snap.ReadAtUtc)
        {
            _exists.Clear();
            _existsFor = snap.ReadAtUtc;
        }
        var allow = ctx.Policy.RandomNameAllow;
        return DataUsageRules.Evaluate(snap.Apps, ctx.Policy, ctx.NowUtc, Exists,
            path => Signer.Inspect(path).Status,
            name => RandomNameRules.Evaluate(name, allow).Random,
            _reported);
    }

    /// <summary>
    /// Na duvida, considera que existe: so e false quando o Windows confirma que o arquivo nao esta la (sem acesso,
    /// perfil de outra conta sem admin ou unidade que pode ter mudado de letra = existe/desconhecido). Ver FileProbe.
    /// </summary>
    private bool Exists(string path)
    {
        if (_exists.TryGetValue(path, out var e)) return e;
        e = _probe(path) ?? true;
        _exists[path] = e;
        return e;
    }
}
