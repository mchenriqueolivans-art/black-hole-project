using System.Management;
using HidraAC.Core;
using HidraAC.Platform;

namespace HidraAC.Checks;

/// <summary>
/// v1.11: cabo de panico configurado no PC (tarefa agendada ou assinatura WMI disparada por aparelho USB que roda
/// comando destrutivo/script). Le de verdade a cada 10 min (a varredura de 10 s da analise nao repete o trabalho);
/// entre uma leitura e outra devolve o ultimo resultado, para o estado do app nao piscar.
/// </summary>
public sealed class DeadmanCheck : ICheck
{
    private static readonly TimeSpan Every = TimeSpan.FromMinutes(10);
    private const int MaxTaskFiles = 3000;
    private const long MaxTaskBytes = 256 * 1024;
    private DateTime? _lastRun;
    private List<Finding> _last = new();

    public string Name => "deadman";

    public IEnumerable<Finding> Run(ScanContext ctx)
    {
        var now = MonoClock.Now;
        if (_lastRun is { } at && now - at < Every) return _last;
        _lastRun = now;
        var list = new List<Finding>();
        var tasks = ReadTasks(ctx, list);
        var wmi = ReadWmi(ctx, list);
        ctx.Stats["deadman"] = $"{tasks} tarefa(s), {wmi} assinatura(s) WMI";
        _last = list;
        return list;
    }

    private static int ReadTasks(ScanContext ctx, List<Finding> list)
    {
        var root = Path.Combine(Environment.SystemDirectory, "Tasks");
        var count = 0;
        try
        {
            if (!Directory.Exists(root)) return 0;
            var opts = new System.IO.EnumerationOptions { RecurseSubdirectories = true, IgnoreInaccessible = true, AttributesToSkip = FileAttributes.ReparsePoint };
            foreach (var file in Directory.EnumerateFiles(root, "*", opts))
            {
                if (count >= MaxTaskFiles) break;
                var rel = "\\" + Path.GetRelativePath(root, file);
                if (rel.StartsWith(@"\Microsoft\", StringComparison.OrdinalIgnoreCase)) continue;
                count++;
                try
                {
                    var fi = new FileInfo(file);
                    if (fi.Length == 0 || fi.Length > MaxTaskBytes) continue;
                    var f = DeadmanRules.FromTaskXml(rel, File.ReadAllText(file), ctx.NowUtc);
                    if (f is not null) list.Add(f);
                }
                catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
                {
                    // sem permissao (sem admin): segue
                }
            }
        }
        catch (Exception ex)
        {
            Log.Warn("ler tarefas agendadas falhou", ex);
        }
        return count;
    }

    private static int ReadWmi(ScanContext ctx, List<Finding> list)
    {
        var count = 0;
        try
        {
            var scope = Wmi.Scope(@"root\subscription");
            var filters = Query(scope, "SELECT Name, Query FROM __EventFilter")
                .ToDictionary(o => S(o, "Name"), o => S(o, "Query"), StringComparer.OrdinalIgnoreCase);
            var consumers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            foreach (var o in Query(scope, "SELECT Name, CommandLineTemplate, ExecutablePath FROM CommandLineEventConsumer"))
                consumers["CommandLineEventConsumer:" + S(o, "Name")] = (S(o, "ExecutablePath") + " " + S(o, "CommandLineTemplate")).Trim();
            foreach (var o in Query(scope, "SELECT Name, ScriptText, ScriptFileName FROM ActiveScriptEventConsumer"))
                consumers["ActiveScriptEventConsumer:" + S(o, "Name")] = Text.Truncate((S(o, "ScriptFileName") + " " + S(o, "ScriptText")).Trim(), 300);
            foreach (var o in Query(scope, "SELECT Filter, Consumer FROM __FilterToConsumerBinding"))
            {
                count++;
                var filter = RefName(S(o, "Filter"));
                var consumerRef = S(o, "Consumer");
                var cls = consumerRef.Split('.')[0].Split(':').Last();
                var key = cls + ":" + RefName(consumerRef);
                if (!filters.TryGetValue(filter, out var query) || !consumers.TryGetValue(key, out var cmd)) continue;
                var f = DeadmanRules.FromWmi(filter, query, RefName(consumerRef), cmd, ctx.NowUtc);
                if (f is not null) list.Add(f);
            }
        }
        catch (Exception ex) when (ex is ManagementException or UnauthorizedAccessException or System.Runtime.InteropServices.COMException)
        {
            Log.Warn("ler assinaturas WMI falhou", ex);
        }
        return count;
    }

    private static List<ManagementBaseObject> Query(ManagementScope scope, string wql)
    {
        using var s = Wmi.Searcher(scope, new ObjectQuery(wql));
        return s.Get().Cast<ManagementBaseObject>().ToList();
    }

    private static string S(ManagementBaseObject o, string prop)
    {
        try { return o[prop]?.ToString() ?? ""; }
        catch (ManagementException) { return ""; }
    }

    /// <summary>__EventFilter.Name="X" -> X</summary>
    public static string RefName(string path)
    {
        var i = path.IndexOf("Name=\"", StringComparison.OrdinalIgnoreCase);
        if (i < 0) return path;
        var rest = path[(i + 6)..];
        var end = rest.IndexOf('"');
        return (end < 0 ? rest : rest[..end]).Replace("\\\\", "\\");
    }
}
