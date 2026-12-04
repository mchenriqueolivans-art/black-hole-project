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
        try { Native.SetProcessDpiAwarenessContext(Native.DpiPerMonitorV2); } catch { /* Windows antigo */ }
        var sw = Stopwatch.StartNew();
        var policy = Policy.BuiltIn();
        var isAdmin = SystemProbe.IsAdmin();
        var buildHash = SystemProbe.Sha256File(SystemProbe.OwnExePath);
        var hwid = HwidCollector.Collect();
        using var input = new InputMonitor();
        input.Start();

        ScanResult result;
        Dictionary<string, object> stats;
        GameState game;
        var watcher = new GameWatcher();
        using (var ctx = new ScanContext { Policy = policy, IsAdmin = isAdmin, StartupBuildHash = buildHash, Game = watcher.Tick(policy, DateTime.UtcNow) })
        {
            result = new Scanner(input: input).Run(ctx);
            stats = ctx.Stats;
            var hit = GameDetector.Find(policy, ctx.Processes);
            game = hit is null ? new GameState() : new GameState { Id = hit.Value.Game.Id, Running = true };
            Agent.FillGamePhase(game, ctx.Game); // fase tambem sai no --selftest
        }

        object print;
        try
        {
            var shot = ScreenCapture.CaptureAll("selftest", game.Id is null ? null : policy.Games.First(g => g.Id == game.Id).Name);
            var file = Path.Combine(Path.GetTempPath(), "hidra-selftest-print.jpg");
            File.WriteAllBytes(file, shot.Jpeg);
            print = new { shot.Monitors, shot.Width, shot.Height, shot.Methods, shot.Black, Kb = shot.Jpeg.Length / 1024, File = file };
        }
        catch (Exception ex)
        {
            print = new { Error = ex.GetType().Name + ": " + ex.Message };
        }

        object reportSummary;
        try
        {
            var rep = ReportBuilder.Build(policy, "selftest", ReportReasons.Start, game.Id, isAdmin);
            reportSummary = ReportBuilder.Summary(rep);
        }
        catch (Exception ex)
        {
            reportSummary = new { Error = ex.GetType().Name + ": " + ex.Message };
        }

        // Teste de menu "a seco": nenhuma tecla e apertada; so duas fotos de janelas e de tela para comparar.
        object menuProbe;
        try
        {
            var own = Environment.ProcessId;
            var probeWatch = Stopwatch.StartNew();
            var before = MenuProber.Snapshot(own);
            var shotA = ScreenCapture.CaptureAll("selftest", null);
            Thread.Sleep(300);
            var after = MenuProber.Snapshot(own);
            var shotB = ScreenCapture.CaptureAll("selftest", null);
            var thumbA = MenuProber.Thumbnail(shotA.Jpeg);
            var thumbB = MenuProber.Thumbnail(shotB.Jpeg);
            var (added, changed) = MenuProbeRules.Compare(before, after);
            menuProbe = new
            {
                Keys = policy.MenuProbeKeys,
                Windows = after.Count,
                HiddenFromCapture = WindowCaptureCheck.HiddenNow(own),
                NewWindows = added.Count,
                ChangedWindows = changed.Count,
                ThumbBytes = thumbA.Length,
                DiffPct = MenuProbeRules.DiffPercent(thumbA, thumbB),
                ForegroundPid = MenuProber.ForegroundPid(),
                OwnParentPid = ProcessTree.ParentPid(own),
                Ms = (long)probeWatch.Elapsed.TotalMilliseconds,
            };
        }
        catch (Exception ex)
        {
            menuProbe = new { Error = ex.GetType().Name + ": " + ex.Message };
        }

        var pcWatch = Stopwatch.StartNew();
        var pc = PcInfoCollector.Collect(isAdmin);
        pc.ScanMs = (long)result.Duration.TotalMilliseconds;
        var pcMs = (long)pcWatch.Elapsed.TotalMilliseconds;

        List<ServiceState> services;
        try { services = stats.TryGetValue("services", out var s) ? (List<ServiceState>)s : ServiceInspector.Inspect(policy.RequiredServices); }
        catch (ServiceListUnavailableException) { services = new(); }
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
            Print = print,
            MenuProbe = menuProbe,
            // vigia de congelamento: o unbiased fica atras do comum pelo tempo que o PC dormiu desde o boot
            Clocks = new { BiasedMs = Clocks.BiasedMs, UnbiasedMs = Clocks.UnbiasedMs },
            Report = reportSummary,
            Pc = pc,
            PcMs = pcMs,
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
