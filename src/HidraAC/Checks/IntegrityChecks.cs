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

        // App 1.17.0 (v1.19): Ntfs/Operational 500 (diario criado) e 501 (diario apagado), 7 dias. Le sem admin.
        // O 501 so vale se o diario daquele volume hoje e outro: os ids vem da leitura acima (volumes sem erro).
        var ids = new Dictionary<string, ulong?>(StringComparer.OrdinalIgnoreCase);
        foreach (var v in vols.Where(v => v.Error is null)) ids[v.Volume] = v.JournalId;
        list.AddRange(NtfsEvents(ctx, ids));
        return list;
    }

    /// <summary>Le o log Ntfs/Operational (500/501) e aplica <see cref="EventRules.NtfsJournal"/>. Grava os stats ntfs_*.</summary>
    internal static List<Finding> NtfsEvents(ScanContext ctx, IReadOnlyDictionary<string, ulong?> ids)
    {
        try
        {
            using var cfg = new EventLogConfiguration(EventRules.NtfsLog);
            if (!cfg.IsEnabled)
            {
                ctx.Stats["ntfs_log_ok"] = 0;
                ctx.Stats["ntfs_log"] = "log desligado";
                return new List<Finding>();
            }
        }
        catch (EventLogNotFoundException)
        {
            ctx.Stats["ntfs_log_ok"] = 0;
            ctx.Stats["ntfs_log"] = "log inexistente";
            return new List<Finding>();
        }
        catch (Exception ex) when (ex is UnauthorizedAccessException or EventLogException)
        {
            // sem acesso a configuracao: tenta ler mesmo assim
        }

        try
        {
            var events = EventReader.Read(EventRules.NtfsLog,
                EventReader.XPath(new[] { EventRules.NtfsJournalCreated, EventRules.NtfsJournalDeleted }, NtfsHours), NtfsMaxEvents);
            var found = EventRules.NtfsJournal(events, ids, ctx.NowUtc, out var ignored);
            ctx.Stats["ntfs_log_ok"] = 1;
            ctx.Stats["ntfs_usn_eventos"] = events.Count;
            ctx.Stats["ntfs_ignorados"] = ignored;
            return found;
        }
        catch (Exception ex) when (ex is UnauthorizedAccessException or EventLogException)
        {
            ctx.Stats["ntfs_log_ok"] = 0;
            ctx.Stats["ntfs_log"] = ex is EventLogNotFoundException ? "log inexistente" : "ilegivel: " + ex.GetType().Name;
            return new List<Finding>();
        }
    }

    internal const int NtfsHours = 168;
    internal const int NtfsMaxEvents = 200;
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
        var (janelasMov, janelasSim) = _monitor.Activity.DrainWindows();
        ctx.Stats["aparelhos_entrada"] = traffic.Count;
        ctx.Stats["input_raw"] = _monitor.RawInputActive;
        // Saude do Raw Input (aditivo, so counters: nenhum achado sai daqui).
        var h = _monitor.DrainHealth();
        ctx.Stats["raw_eventos"] = h.Eventos;
        ctx.Stats["raw_eventos_jogo"] = h.EventosJogo;
        ctx.Stats["raw_sem_aparelho"] = h.SemAparelho;
        ctx.Stats["raw_registrado"] = h.Registrado;
        ctx.Stats["raw_descartados_fila"] = h.DescartadosFila;
        Signature? Match(string key) => SignatureMatcher.BestMatch(new[] { key }, ctx.Policy.Signatures.Devices);
        var moving = HardwareInputRules.MovingOnly(traffic);
        if (HardwareInputRules.Severity(traffic, Match) is { } sev)
        {
            var quem = HardwareInputRules.Describe(moving, Match);
            list.Add(Finding.Create(FindingCodes.InputSecondDevice, sev, "Segundo aparelho de entrada",
                $"{moving.Count} aparelhos moveram o ponteiro com {gameName} em foco: {Text.Truncate(quem, 180)}", ctx.NowUtc)
                .With(("quantidade", moving.Count))
                .With(("aparelhos", quem))
                .With(("chaves", string.Join(",", moving.Select(t => t.Key))))
                // aditivo: o "ao mesmo tempo" medido em janelas de 250 ms e o detalhe por aparelho (severidade igual)
                .With(("janelas_com_movimento", janelasMov))
                .With(("janelas_simultaneas", janelasSim))
                .With(("eventos", HardwareInputRules.DescribeEvents(moving)))
                .With(("tipos", string.Join(",", moving.Select(t => HardwareInputRules.DeviceType(t.DevPath)))))
                // fechamento do ramo (aditivo): quem mexeu mas ficou fora da conta (so clique ou movimento absoluto)
                .With(("fora_da_conta", HardwareInputRules.OutOfCount(traffic, Match))));
        }

        // 2b) Mesmo VID/PID vindo de duas unidades fisicas (clone do mouse do jogador). Nunca high.
        // Fechamento do ramo: achado so com simultaneidade; sem ela (troca de porta USB, chip igual) vai so como dado.
        list.AddRange(CloneFindings(ctx, traffic, gameName));
        ctx.Stats["clone_sem_simultaneidade"] = HardwareInputRules.ClonesAsData(traffic);

        // 3) Cadencia: ponteiro que anda em intervalos quase identicos nao tem mao humana.
        var cad = _monitor.DrainCadence();
        ctx.Stats["cadencia_amostras"] = cad.Samples;
        var per = _monitor.DrainCadencePerDevice();
        ctx.Stats["cadencia_aparelhos_excedentes"] = _monitor.LastCadenceOverflow;
        if (RegularityFinding(ctx, cad, per) is { } reg) list.Add(reg);

        return list;
    }

    /// <summary>
    /// INPUT_DEVICE_CLONE para cada chave VID/PID com ≥ 2 unidades fisicas que moveram o ponteiro AO MESMO TEMPO
    /// (fechamento do ramo: <see cref="HardwareInputRules.ClonesToReport"/>; por isso sai sempre medium).
    /// </summary>
    internal static IEnumerable<Finding> CloneFindings(ScanContext ctx, IReadOnlyList<DeviceTraffic> traffic, string gameName)
        => HardwareInputRules.ClonesToReport(traffic).Select(c =>
            Finding.Create(FindingCodes.InputDeviceClone, HardwareInputRules.CloneSeverity(c.JanelasSimultaneas),
                    "Mesmo aparelho em duas unidades",
                    $"{c.Key}: {c.Units} unidades físicas moveram o ponteiro com {gameName} em foco", ctx.NowUtc)
                .With(("chave", c.Key))
                .With(("unidades", c.Units))
                .With(("janelas_simultaneas", c.JanelasSimultaneas)));

    /// <summary>
    /// INPUT_REGULARITY: a cadencia misturada (a de sempre) e a de cada aparelho concorrem; sai UM achado com o
    /// relatorio de maior severidade (empate: menor Cv; empate total: o misturado). Limiares iguais.
    /// </summary>
    internal static Finding? RegularityFinding(ScanContext ctx, CadenceReport global, IReadOnlyList<(string Key, CadenceReport Report)> per)
    {
        var candidates = new List<(string, CadenceReport)> { (CadenceRules.Mixed, global) };
        candidates.AddRange(per.Select(p => (p.Key, p.Report)));
        var (device, cad, csev) = CadenceRules.Pick(candidates);
        if (csev is null) return null;
        var f = Finding.Create(FindingCodes.InputRegularity, csev, "Movimento de ponteiro regular demais",
                CadenceRules.Detail(cad), ctx.NowUtc)
            .With(("amostras", cad.Samples))
            .With(("intervalo_medio_ms", Math.Round(cad.MeanMs, 1)))
            .With(("desvio_ms", Math.Round(cad.StdevMs, 1)))
            .With(("cv_pct", Math.Round(cad.CvPercent, 1)))
            .With(("maior_pausa_ms", Math.Round(cad.MaxGapMs, 0)))
            .With(("dispositivo", device))
            .With(("aparelhos_analisados", per.Count));
        if (cad.Context is { } c)
            f.With(("polling_hz_estimado", c.PollingHzEstimado))
                .With(("bate_com_polling_usb", c.BateComPollingUsb))
                .With(("delta_repetido_pct", c.DeltaRepetidoPct))
                .With(("delta_vertical_fixo_pct", c.DeltaVerticalFixoPct))
                .With(("maior_trecho_continuo_ms", Math.Round(c.MaiorTrechoContinuoMs, 0)));
        // Fechamento do ramo (aditivo): a nota foi limitada a low pelo polling USB; aqui a que os limiares davam.
        if (CadenceRules.RawSeverity(cad) is { } raw && raw != csev) f.With(("severidade_sem_teto", raw));
        return f;
    }
}
