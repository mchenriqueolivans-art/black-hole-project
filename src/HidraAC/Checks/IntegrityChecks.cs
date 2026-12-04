using System.Diagnostics.Eventing.Reader;
using HidraAC.Core;
using HidraAC.Platform;

namespace HidraAC.Checks;

/// <summary>
/// Servico "rodando" mas com threads suspensas no processo dele (finge que roda).
/// High em EventLog/SysMain/PcaSvc/DPS; medium nos demais. svchost compartilhado: reporta suspensas/total.
/// </summary>
public sealed class ServiceThreadsCheck : ICheck
{
    public string Name => "service_threads";

    public IEnumerable<Finding> Run(ScanContext ctx)
    {
        var list = new List<Finding>();
        var states = ctx.ServiceStates
            ?? ServiceInspector.Inspect(ctx.Policy.RequiredServices.Concat(ctx.Policy.WatchServices));
        var cache = new Dictionary<int, (int Suspended, int Total)>();
        foreach (var s in states.Where(s => s.Running && s.Pid > 4 && !s.IsDriver))
        {
            if (!cache.TryGetValue(s.Pid, out var c))
            {
                try
                {
                    c = ThreadReader.Count(s.Pid);
                    if (c.Suspended > 0)
                    {
                        // Thread recem-criada pode nascer suspensa por um instante: confere de novo.
                        Thread.Sleep(250);
                        var again = ThreadReader.Count(s.Pid);
                        c = (Math.Min(c.Suspended, again.Suspended), again.Total);
                    }
                }
                catch (Exception ex) when (ex is ArgumentException or InvalidOperationException)
                {
                    continue; // processo acabou
                }
                cache[s.Pid] = c;
            }
            if (c.Suspended <= 0) continue;
            var name = string.IsNullOrEmpty(s.ActualName) ? s.Name : s.ActualName;
            var sev = ServiceRules.IsCritical(name) ? Severity.High : Severity.Medium;
            list.Add(Finding.Create(FindingCodes.ServiceThreadsSuspended, sev, s.Label,
                $"{name} (pid {s.Pid}): {c.Suspended}/{c.Total} threads suspensas", ctx.NowUtc)
                .With(("pid", s.Pid), ("motivo", $"{c.Suspended}/{c.Total} threads suspensas")));
        }
        ctx.Stats["service_processes_checked"] = cache.Count;
        return list;
    }
}

/// <summary>
/// Journal USN: guarda o UsnJournalID de cada volume na 1a varredura e acusa se mudar;
/// e evento Application 3079 (journal apagado) nas ultimas 24 h.
/// </summary>
public sealed class UsnCheck : ICheck
{
    private readonly UsnTracker _tracker = new();
    public string Name => "usn";

    public IEnumerable<Finding> Run(ScanContext ctx)
    {
        var list = new List<Finding>();
        var vols = UsnReader.Query();
        ctx.Stats["usn_volumes"] = vols.Select(v => v.Error is null ? $"{v.Volume}:{(v.JournalId is null ? "sem journal" : "ok")}" : $"{v.Volume}:{v.Error}").ToList();
        foreach (var v in vols.Where(v => v.Error is null))
        {
            var change = _tracker.Update(v.Volume, v.JournalId);
            if (change is not null)
                list.Add(Finding.Create(FindingCodes.UsnJournalReset, Severity.High, "Journal USN recriado", change, ctx.NowUtc));
        }

        try
        {
            var events = EventReader.Read("Application", EventReader.XPath(new[] { 3079 }, 24), 200);
            list.AddRange(EventRules.UsnDeleted(events, ctx.NowUtc));
        }
        catch (Exception ex) when (ex is UnauthorizedAccessException or EventLogException)
        {
            if (ctx.IsAdmin) Log.Warn("Application 3079 sem acesso", ex);
        }
        return list;
    }
}

/// <summary>
/// Eventos de burla nas ultimas 24 h: System 7036 (servico vigiado parando), Security 4616 (hora alterada
/// fora do svchost) e System 7045 (driver de kernel instalado). Agrupados.
/// </summary>
public sealed class EventIntegrityCheck : ICheck
{
    public string Name => "event_integrity";

    public IEnumerable<Finding> Run(ScanContext ctx)
    {
        var list = new List<Finding>();
        var watched = ctx.Policy.RequiredServices.Concat(ctx.Policy.WatchServices).ToList();

        var system = TryRead(ctx, "System", EventReader.XPath(new[] { 7036, 7045 }, 24, EventRules.ScmProvider), 3000);
        list.AddRange(EventRules.ServiceStops(system, watched, ctx.NowUtc));
        list.AddRange(EventRules.DriverInstalls(system, DriverSignature, ctx.NowUtc));

        var security = TryRead(ctx, "Security", EventReader.XPath(new[] { 4616 }, 24), 500);
        list.AddRange(EventRules.TimeChanges(security, ctx.NowUtc));

        ctx.Stats["events_24h"] = $"system={system.Count} security4616={security.Count}";
        return list;
    }

    /// <summary>Assinatura do arquivo do driver do 7045 ("\SystemRoot\...", "\??\C:\...", "system32\..."). Sumiu = nenhuma.</summary>
    private static (string Status, string Name) DriverSignature(string imagePath)
    {
        try
        {
            var p = FileCandidates.Win32Path(imagePath.Trim().Trim('"'));
            if (!File.Exists(p)) return ("nenhuma", "");
            var si = Signer.Inspect(p);
            return (si.Status, si.Name);
        }
        catch
        {
            return ("nenhuma", "");
        }
    }

    private static List<EventInfo> TryRead(ScanContext ctx, string log, string xpath, int max)
    {
        try
        {
            return EventReader.Read(log, xpath, max);
        }
        catch (Exception ex) when (ex is UnauthorizedAccessException or EventLogException)
        {
            if (ctx.IsAdmin) Log.Warn($"eventos {log} sem acesso", ex);
            return new List<EventInfo>();
        }
    }
}

/// <summary>SECURITY_POSTURE (info): VBS/HVCI/DMA/Secure Boot. Le uma vez por execucao e repete o mesmo texto (o dedupe envia 1x).</summary>
public sealed class PostureCheck : ICheck
{
    private string? _cached;
    public string Name => "posture";

    public IEnumerable<Finding> Run(ScanContext ctx)
    {
        _cached ??= PostureReader.Read();
        ctx.Stats["posture"] = _cached;
        return new[] { Finding.Create(FindingCodes.SecurityPosture, Severity.Info, "Segurança do Windows", _cached, ctx.NowUtc) };
    }
}

/// <summary>Entrada em tres leituras independentes, cada uma com seu codigo:
/// INPUT_INJECTED (hook viu LLMHF_INJECTED), INPUT_SECOND_DEVICE (Raw Input atribuiu movimento a um aparelho
/// fisico que nao e o do jogador) e INPUT_REGULARITY (o ponteiro se move em metrônomo).</summary>
public sealed class InputCheck : ICheck
{
    private readonly InputMonitor? _monitor;
    public string Name => "input";

    public InputCheck(InputMonitor? monitor) => _monitor = monitor;

    public IEnumerable<Finding> Run(ScanContext ctx)
    {
        ctx.Stats["input_hook"] = _monitor?.Active ?? false;
        if (_monitor is null || !_monitor.Active) return Array.Empty<Finding>();

        var game = GameDetector.Find(ctx.Policy, ctx.Processes);
        _monitor.GamePid = game?.Process.Id ?? 0;
        var gameName = game?.Game.Name ?? "jogo";
        var list = new List<Finding>();

        // 1) Hook global: o Windows diz que o evento foi injetado por outro processo.
        var r = _monitor.Stats.Drain();
        if (r.Total > 0)
            list.Add(Finding.Create(FindingCodes.InputInjected, r.Severity, "Entrada injetada",
                $"{r.Total} eventos injetados (mouse {r.Mouse}, teclado {r.Keyboard}) com {gameName} em foco; pico {r.PeakPerMinute}/min",
                ctx.NowUtc));

        // 2) Raw Input: dois aparelhos se mexendo ao mesmo tempo = mao no mouse e hardware externo no cabo.
        var traffic = _monitor.Activity.Drain();
        ctx.Stats["aparelhos_entrada"] = traffic.Count;
        ctx.Stats["input_raw"] = _monitor.RawInputActive;
        Signature? Match(string key) => SignatureMatcher.BestMatch(new[] { key }, ctx.Policy.Signatures.Devices);
        var moving = HardwareInputRules.MovingOnly(traffic);
        if (HardwareInputRules.Severity(traffic, Match) is { } sev)
        {
            var quem = HardwareInputRules.Describe(moving, Match);
            list.Add(Finding.Create(FindingCodes.InputSecondDevice, sev, "Segundo aparelho de entrada",
                $"{moving.Count} aparelhos moveram o ponteiro com {gameName} em foco: {Text.Truncate(quem, 180)}", ctx.NowUtc)
                .With(("quantidade", moving.Count))
                .With(("aparelhos", quem))
                .With(("chaves", string.Join(",", moving.Select(t => t.Key)))));
        }

        // 3) Cadencia: ponteiro que anda em intervalos quase identicos nao tem mao humana.
        var cad = _monitor.DrainCadence();
        ctx.Stats["cadencia_amostras"] = cad.Samples;
        if (CadenceRules.Severity(cad) is { } csev)
            list.Add(Finding.Create(FindingCodes.InputRegularity, csev, "Movimento de ponteiro regular demais",
                CadenceRules.Detail(cad), ctx.NowUtc)
                .With(("amostras", cad.Samples))
                .With(("intervalo_medio_ms", Math.Round(cad.MeanMs, 1)))
                .With(("desvio_ms", Math.Round(cad.StdevMs, 1)))
                .With(("cv_pct", Math.Round(cad.CvPercent, 1)))
                .With(("maior_pausa_ms", Math.Round(cad.MaxGapMs, 0))));

        return list;
    }
}
