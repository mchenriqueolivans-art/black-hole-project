using System.Diagnostics;
using System.Text.Json;
using HidraAC.Checks;
using HidraAC.Core;
using HidraAC.Platform;

namespace HidraAC;

/// <summary>--selftest: roda todas as verificacoes uma vez com a politica embutida (sem rede) e imprime JSON.</summary>
public static class SelfTest
{
    public static int Run()
    {
        EnsureConsole();
        var sw = Stopwatch.StartNew();
        var policy = Policy.BuiltIn();
        var isAdmin = SystemProbe.IsAdmin();
        var buildHash = SystemProbe.Sha256File(SystemProbe.OwnExePath);
        var hwid = HwidCollector.Collect();

        ScanResult result;
        Dictionary<string, object> stats;
        GameState game;
        using (var ctx = new ScanContext { Policy = policy, IsAdmin = isAdmin, StartupBuildHash = buildHash })
        {
            result = new Scanner().Run(ctx);
            stats = ctx.Stats;
            var hit = GameDetector.Find(policy, ctx.Processes);
            game = hit is null ? new GameState() : new GameState { Id = hit.Value.Game.Id, Running = true };
        }

        var services = stats.TryGetValue("services", out var s) ? (List<ServiceState>)s : ServiceInspector.Inspect(policy.RequiredServices);
        stats.Remove("services");

        var report = new
        {
            Mode = "selftest",
            AppVersion = SystemProbe.AppVersion,
            BuildHash = buildHash,
            ExePath = SystemProbe.OwnExePath,
            Admin = isAdmin,
            Debugger = SystemProbe.DebuggerAttached(),
            Hwid = hwid,
            PolicyVersion = policy.Version,
            Game = game,
            State = AgentStates.From(result.Findings),
            FindingsOpen = AgentStates.OpenCount(result.Findings),
            Services = services.Select(x => new { x.Name, x.Exists, x.Running, x.Start, x.Ok }),
            Stats = stats,
            Findings = result.Findings,
            CheckErrors = result.Errors,
            DurationMs = (long)sw.Elapsed.TotalMilliseconds,
        };
        // UTF-8 direto no stdout (o Console usaria a pagina de codigo antiga e estragaria os acentos).
        var bytes = System.Text.Encoding.UTF8.GetBytes(JsonSerializer.Serialize(report, Json.Indented) + Environment.NewLine);
        using (var stdout = Console.OpenStandardOutput()) stdout.Write(bytes, 0, bytes.Length);
        Log.Info($"selftest: {result.Findings.Count} achado(s), {result.Errors.Count} erro(s)");
        return 0;
    }

    /// <summary>App de janela nao tem console: se a saida nao foi redirecionada, liga no console de quem chamou.</summary>
    private static void EnsureConsole()
    {
        try
        {
            var h = Native.GetStdHandle(-11);
            if (h == IntPtr.Zero || h == Native.InvalidHandle) Native.AttachConsole(-1);
        }
        catch
        {
            // sem console: tudo bem
        }
    }
}
