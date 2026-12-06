using System.Text.RegularExpressions;
using System.Xml.Linq;

namespace HidraAC.Core;

/// <summary>
/// v1.11: "cabo de panico" / interruptor de homem-morto. Ferramentas que, ao tirar um cabo USB (ou um clique),
/// matam programas, desligam o PC ou apagam rastros. Aqui so a configuracao que fica no PC: tarefa agendada ou
/// assinatura WMI disparada por aparelho entrando/saindo, que roda comando destrutivo ou script.
/// Evidencia fraca: so a staff decide. Nunca acusa tarefa da Microsoft nem gatilho de aparelho que so abre programa.
/// </summary>
public static class DeadmanRules
{
    private static readonly Regex DeviceEvent = new(
        @"Kernel-PnP|DriverFrameworks-UserMode|DeviceSetupManager|Partition/Diagnostic|Storage-ClassPnP|UserPnp|USBHUB|Win32_DeviceChangeEvent|Win32_VolumeChangeEvent|Win32_PnPEntity|Win32_USB(Hub|ControllerDevice)|Win32_LogicalDisk|Win32_DiskDrive",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    private static readonly Regex Destructive = new(
        @"\b(shutdown|taskkill|tskill|stop-process|wevtutil|clear-eventlog|remove-eventlog|fsutil|cipher|sdelete\d*|vssadmin|wbadmin|bcdedit|del|erase|rd|rmdir|remove-item|logoff|restart-computer|stop-computer)\b|\bformat(\.com)?\s+[a-z]:|\bwmic\b.*\bdelete\b|ExitWindowsEx|InitiateSystemShutdown",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    private static readonly Regex Script = new(
        @"\b(cmd|powershell|pwsh|wscript|cscript|mshta|python[w]?|autohotkey\w*|rundll32)(\.exe)?\b|\.(bat|cmd|ps1|vbs|js|ahk|py)\b",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    private static readonly Regex PanicTool = new(@"buskill|usbkill|usbdeath|usb-?raptor|silk-?guardian",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    /// <summary>Tarefa agendada (XML de C:\Windows\System32\Tasks). name = caminho relativo, ex.: \Pasta\Tarefa.</summary>
    public static Finding? FromTaskXml(string name, string xml, DateTime nowUtc)
    {
        if (name.TrimStart('\\').StartsWith(@"Microsoft\", StringComparison.OrdinalIgnoreCase)) return null;
        XDocument doc;
        try { doc = XDocument.Parse(xml); }
        catch { return null; }
        var all = doc.Descendants().ToList();
        var subs = string.Join(" ", all.Where(e => e.Name.LocalName == "Subscription").Select(e => e.Value));
        var cmds = all.Where(e => e.Name.LocalName == "Exec")
            .Select(e => string.Join(" ", e.Elements().Where(c => c.Name.LocalName is "Command" or "Arguments").Select(c => c.Value.Trim())))
            .Where(s => s.Length > 0)
            .ToList();
        if (cmds.Count == 0) return null;
        var command = string.Join(" | ", cmds);
        return Judge("tarefa agendada", name, subs, command, nowUtc);
    }

    /// <summary>Assinatura WMI permanente (__EventFilter ligado a CommandLine/ActiveScript EventConsumer).</summary>
    public static Finding? FromWmi(string filterName, string query, string consumerName, string command, DateTime nowUtc)
        => Judge("assinatura WMI", $"{filterName} -> {consumerName}", query, command, nowUtc);

    private static Finding? Judge(string kind, string name, string trigger, string command, DateTime nowUtc)
    {
        var tool = PanicTool.IsMatch(command) || PanicTool.IsMatch(name);
        var device = DeviceEvent.IsMatch(trigger);
        if (!tool && !device) return null;
        var destructive = Destructive.IsMatch(command);
        var script = Script.IsMatch(command);
        if (!tool && !destructive && !script) return null; // so abre um programa quando o aparelho conecta: normal
        var severity = tool || destructive ? Severity.High : Severity.Medium;
        var what = tool ? "ferramenta de cabo de pânico" : destructive ? "comando que desliga/mata/apaga" : "script";
        return Finding.Create(FindingCodes.DeadmanTrigger, severity, "Cabo de pânico configurado (" + kind + ")",
                $"{name}: {(device ? "dispara quando um aparelho entra/sai" : "gatilho próprio")} e roda {what}: {command}", nowUtc)
            .With(("alvo", name), ("motivo", what), ("comando", command));
    }
}

/// <summary>
/// v1.11: varias limpezas de rastro diferentes em pouco tempo (registro apagado + USN recriado + Prefetch zerado...)
/// viram um achado so, mais forte que cada um. A primeira varredura da abertura e a linha de base (estado antigo
/// nao conta como rajada).
/// </summary>
public sealed class CleanupBurst
{
    public static readonly TimeSpan Window = TimeSpan.FromMinutes(10);
    private readonly List<(DateTime At, string Kind)> _seen = new();
    private DateTime? _fired;
    private bool _baseline = true;

    private static readonly Regex Cleaner = new(@"ccleaner|bleachbit|sdelete|privazer|wevtutil|fsutil|cabo de p[aâ]nico|buskill|usbkill|usbdeath",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    /// <summary>Nome curto do tipo de limpeza, ou null se o achado nao e limpeza.</summary>
    public static string? KindOf(Finding f) => f.Code switch
    {
        FindingCodes.EventLogCleared => "registros do Windows apagados",
        // App 1.17.0: o evento 501 e o MESMO ato do USN_JOURNAL_RESET: mesmo texto, para nao contar duas limpezas.
        FindingCodes.UsnJournalReset or FindingCodes.NtfsUsnDeleted => "diário USN recriado",
        FindingCodes.PrefetchEmpty => "Prefetch esvaziado",
        FindingCodes.PrefetchDisabled => "Prefetch desligado",
        FindingCodes.EventLogServiceRestart => "serviço de registros reiniciado",
        FindingCodes.TimeChanged => "hora do PC mudada",
        FindingCodes.ServiceTurnedOffDuringRun => "serviço obrigatório desligado",
        FindingCodes.ServiceThreadsSuspended => "serviço congelado",
        FindingCodes.ProcessMatch or FindingCodes.PrefetchMatch or FindingCodes.BamMatch or FindingCodes.WindowMatch
            when Cleaner.IsMatch(f.Label + " " + f.Detail) => "programa de limpeza",
        _ => null,
    };

    /// <param name="firstSeen">Achados que apareceram pela 1a vez nesta varredura.</param>
    public Finding? Observe(IEnumerable<Finding> firstSeen, DateTime nowUtc, bool review, bool game)
    {
        var kinds = firstSeen.Select(KindOf).Where(k => k is not null).Distinct().ToList();
        if (_baseline)
        {
            _baseline = false;
            return null;
        }
        foreach (var k in kinds) _seen.Add((nowUtc, k!));
        _seen.RemoveAll(s => nowUtc - s.At > Window);
        var distinct = _seen.Select(s => s.Kind).Distinct().ToList();
        if (distinct.Count < 2 || kinds.Count == 0) return null;
        if (_fired is { } f && nowUtc - f < Window) return null;
        _fired = nowUtc;
        var minutes = Math.Max(1, (int)Math.Ceiling((nowUtc - _seen.Min(s => s.At)).TotalMinutes));
        var where = review ? "durante a análise da staff" : game ? "com o jogo aberto" : "";
        return Finding.Create(FindingCodes.CleanupBurst, review || game ? Severity.High : Severity.Medium,
                "Limpeza de rastros em sequência",
                $"{distinct.Count} limpezas em {minutes} min: {string.Join("; ", distinct)}{(where.Length > 0 ? " · " + where : "")} · {Text.ShortUtc(nowUtc)}",
                nowUtc)
            .With(("motivo", string.Join("; ", distinct)), ("analise", review), ("jogo", game));
    }
}
