using System.Diagnostics;
using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using System.Xml.Linq;

namespace HidraAC.Core;

/// <summary>v1.1: gravidade dos servicos (desativado = severity; parado = um nivel abaixo).</summary>
public static class ServiceRules
{
    private static readonly string[] Critical = { "EventLog", "SysMain", "PcaSvc", "DPS" };

    /// <summary>high -> medium -> low -> info (info fica info).</summary>
    public static string OneBelow(string? severity) => Severity.Normalize(severity) switch
    {
        Severity.High => Severity.Medium,
        Severity.Medium => Severity.Low,
        _ => Severity.Info,
    };

    /// <summary>Sem severity na politica = regra da v1 (desativado high).</summary>
    public static string ForDisabled(RequiredService s) => s.Severity is null ? Severity.High : Severity.Normalize(s.Severity);

    /// <summary>Sem severity na politica = regra da v1 (parado medium).</summary>
    public static string ForStopped(RequiredService s) => s.Severity is null ? Severity.Medium : OneBelow(s.Severity);

    /// <summary>Servicos cuja suspensao/parada pesa mais (EventLog, SysMain, PcaSvc, DPS).</summary>
    public static bool IsCritical(string name) => Critical.Contains(name, StringComparer.OrdinalIgnoreCase);

    /// <summary>Nome da politica com "*" no fim casa por prefixo (ex.: CDPUserSvc_* -> CDPUserSvc_3a1b2).</summary>
    public static bool NameMatches(string pattern, string serviceName)
        => pattern.EndsWith('*')
            ? serviceName.StartsWith(pattern[..^1], StringComparison.OrdinalIgnoreCase) && serviceName.Length > pattern.Length - 1
            : string.Equals(pattern, serviceName, StringComparison.OrdinalIgnoreCase);

    /// <summary>A menor das duas severidades.</summary>
    public static string Min(string a, string b) => Severity.Rank(a) <= Severity.Rank(b) ? Severity.Normalize(a) : Severity.Normalize(b);
}

/// <summary>Contagem de threads suspensas (ThreadState Wait + WaitReason Suspended).</summary>
public static class ThreadRules
{
    public static (int Suspended, int Total) Count(IEnumerable<(System.Diagnostics.ThreadState State, ThreadWaitReason? Reason)> threads)
    {
        int s = 0, t = 0;
        foreach (var (state, reason) in threads)
        {
            t++;
            if (state == System.Diagnostics.ThreadState.Wait && reason == ThreadWaitReason.Suspended) s++;
        }
        return (s, t);
    }
}

/// <summary>Contadores de entrada injetada, por minuto. Thread-safe; o hook so chama Record.</summary>
public sealed class InjectionStats
{
    public const int HighPerMinute = 300;
    private readonly object _lock = new();
    private readonly Dictionary<long, int> _perMinute = new();
    private long _mouse, _keyboard;

    public void Record(bool mouse, long minuteIndex)
    {
        lock (_lock)
        {
            if (mouse) _mouse++; else _keyboard++;
            _perMinute[minuteIndex] = _perMinute.TryGetValue(minuteIndex, out var c) ? c + 1 : 1;
        }
    }

    /// <summary>Devolve o que juntou desde a ultima chamada e zera.</summary>
    public InjectionReport Drain()
    {
        lock (_lock)
        {
            var keys = _perMinute.Keys.OrderBy(k => k).ToList();
            int run = 0, best = 0;
            long prev = long.MinValue;
            foreach (var k in keys)
            {
                if (_perMinute[k] > HighPerMinute)
                {
                    run = prev != long.MinValue && k == prev + 1 && run > 0 ? run + 1 : 1;
                    best = Math.Max(best, run);
                }
                else
                {
                    run = 0;
                }
                prev = k;
            }
            var report = new InjectionReport(_mouse, _keyboard, _perMinute.Count == 0 ? 0 : _perMinute.Values.Max(), best);
            _perMinute.Clear();
            _mouse = _keyboard = 0;
            return report;
        }
    }
}

public sealed record InjectionReport(long Mouse, long Keyboard, int PeakPerMinute, int HighMinutesInARow)
{
    public long Total => Mouse + Keyboard;

    /// <summary>medium com 2+ minutos seguidos acima de 300/min; senao low.</summary>
    public string Severity => HighMinutesInARow >= 2 ? Core.Severity.Medium : Core.Severity.Low;
}

/// <summary>Guarda o UsnJournalID de cada volume e acusa quando muda (journal apagado/recriado).</summary>
public sealed class UsnTracker
{
    private readonly Dictionary<string, ulong?> _ids = new(StringComparer.OrdinalIgnoreCase);
    private readonly object _lock = new();

    /// <summary>null = sem mudanca. journalId null = journal desligado/inexistente.</summary>
    public string? Update(string volume, ulong? journalId)
    {
        lock (_lock)
        {
            if (!_ids.TryGetValue(volume, out var prev))
            {
                _ids[volume] = journalId;
                return null;
            }
            _ids[volume] = journalId;
            if (prev is null || prev == journalId) return null;
            return journalId is null
                ? $"{volume}: journal USN sumiu (id {prev:X16})"
                : $"{volume}: journal USN recriado (id {prev:X16} -> {journalId:X16})";
        }
    }
}

/// <summary>Evento do Windows ja lido (so o que as regras usam).</summary>
public sealed record EventInfo(DateTime Utc, string Provider, int Id, IReadOnlyDictionary<string, string> Data,
    IReadOnlyList<string> Unnamed, string? BinaryHex)
{
    private static readonly XNamespace Ns = "http://schemas.microsoft.com/win/2004/08/events/event";

    /// <summary>Le o XML de um EventRecord (EventData/Data com ou sem Name, e Binary).</summary>
    public static EventInfo Parse(string xml)
    {
        var doc = XDocument.Parse(xml);
        var sys = doc.Root?.Element(Ns + "System");
        var provider = sys?.Element(Ns + "Provider")?.Attribute("Name")?.Value ?? "";
        _ = int.TryParse(sys?.Element(Ns + "EventID")?.Value, NumberStyles.Integer, CultureInfo.InvariantCulture, out var id);
        var timeAttr = sys?.Element(Ns + "TimeCreated")?.Attribute("SystemTime")?.Value;
        var utc = DateTime.TryParse(timeAttr, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out var t)
            ? t : DateTime.MinValue;

        var data = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        var unnamed = new List<string>();
        string? binary = null;
        var container = doc.Root?.Element(Ns + "EventData") ?? doc.Root?.Element(Ns + "UserData")?.Elements().FirstOrDefault();
        if (container is not null)
        {
            foreach (var el in container.Elements())
            {
                if (el.Name.LocalName == "Binary") { binary = el.Value.Trim(); continue; }
                var name = el.Attribute("Name")?.Value;
                if (el.Name.LocalName == "Data" && name is null) unnamed.Add(el.Value);
                else data[name ?? el.Name.LocalName] = el.Value;
            }
        }
        return new EventInfo(utc, provider, id, data, unnamed, binary);
    }

    public string Get(string name) => Data.TryGetValue(name, out var v) ? v : "";
}

/// <summary>Regras dos eventos de burla (24 h), agrupadas para nao gerar um achado por evento.</summary>
public static class EventRules
{
    public const string ScmProvider = "Service Control Manager";
    public const int ScmStopped = 1;

    /// <summary>Binary do evento 7036 = UTF-16LE "NomeDoServico/estado" (1 parado, 4 rodando).</summary>
    public static (string Service, int State)? ParseServiceStateBinary(string? hex)
    {
        if (string.IsNullOrWhiteSpace(hex) || hex.Length % 4 != 0) return null;
        try
        {
            var text = Encoding.Unicode.GetString(Convert.FromHexString(hex)).TrimEnd('\0').Trim();
            var i = text.LastIndexOf('/');
            if (i <= 0) return null;
            return int.TryParse(text[(i + 1)..], NumberStyles.Integer, CultureInfo.InvariantCulture, out var st)
                ? (text[..i], st) : null;
        }
        catch (FormatException)
        {
            return null;
        }
    }

    /// <summary>System 7036: servico obrigatorio/vigiado parando. EventLog high; demais medium (ou menos, se a politica pede menos).</summary>
    public static List<Finding> ServiceStops(IEnumerable<EventInfo> events, IReadOnlyCollection<RequiredService> watched, DateTime nowUtc)
    {
        var groups = new Dictionary<string, (RequiredService Svc, int Count, DateTime Last)>(StringComparer.OrdinalIgnoreCase);
        foreach (var e in events)
        {
            if (e.Id != 7036 || !string.Equals(e.Provider, ScmProvider, StringComparison.OrdinalIgnoreCase)) continue;
            var parsed = ParseServiceStateBinary(e.BinaryHex);
            if (parsed is null || parsed.Value.State != ScmStopped) continue;
            var svc = watched.FirstOrDefault(w => ServiceRules.NameMatches(w.Name, parsed.Value.Service));
            if (svc is null) continue;
            var key = parsed.Value.Service;
            groups[key] = groups.TryGetValue(key, out var g)
                ? (g.Svc, g.Count + 1, e.Utc > g.Last ? e.Utc : g.Last)
                : (svc, 1, e.Utc);
        }
        return groups.Select(kv =>
        {
            var sev = string.Equals(kv.Value.Svc.Name, "EventLog", StringComparison.OrdinalIgnoreCase)
                ? Severity.High
                : ServiceRules.Min(Severity.Medium, kv.Value.Svc.Severity ?? Severity.Medium);
            return Finding.Create(FindingCodes.EventLogServiceRestart, sev, kv.Value.Svc.Label,
                $"{kv.Key} parou {kv.Value.Count}x nas últimas 24 h (última {Text.ShortUtc(kv.Value.Last)})", nowUtc);
        }).ToList();
    }

    /// <summary>Ajuste de hora menor que isto e correcao normal do relogio (TIME_CHANGED ignora).</summary>
    public static readonly TimeSpan MinTimeJump = TimeSpan.FromSeconds(2);

    /// <summary>
    /// Security 4616: hora alterada por processo que nao e svchost. Agrupa por processo. Ignora (rodada 12): salto
    /// menor que 2 s (sincronia) e origem vazia/kernel (ProcessName vazio ou "-", ProcessId 0/4, "System").
    /// </summary>
    public static List<Finding> TimeChanges(IEnumerable<EventInfo> events, DateTime nowUtc)
    {
        var groups = new Dictionary<string, (int Count, DateTime Last, string From, string To)>(StringComparer.OrdinalIgnoreCase);
        foreach (var e in events)
        {
            if (e.Id != 4616) continue;
            var proc = e.Get("ProcessName").Trim();
            var file = SignatureMatcher.FileName(proc);
            if (string.Equals(file, "svchost.exe", StringComparison.OrdinalIgnoreCase)) continue;
            if (IsKernelOrigin(proc, e.Get("ProcessId"))) continue;
            if (TimeJump(e.Get("PreviousTime"), e.Get("NewTime")) is { } jump && jump < MinTimeJump) continue;
            var (count, last, from, to) = groups.TryGetValue(proc, out var g) ? g : (0, DateTime.MinValue, "", "");
            if (e.Utc >= last) (last, from, to) = (e.Utc, e.Get("PreviousTime"), e.Get("NewTime"));
            groups[proc] = (count + 1, last, from, to);
        }
        return groups.Select(kv => Finding.Create(FindingCodes.TimeChanged, Severity.High, "Hora do Windows alterada",
            $"{kv.Value.Count}x por {kv.Key} (última {Text.ShortUtc(kv.Value.Last)}: {ShortIso(kv.Value.From)} -> {ShortIso(kv.Value.To)})", nowUtc)).ToList();
    }

    /// <summary>Origem vazia ou do kernel (ProcessName vazio/"-"/System, ProcessId 0 ou 4).</summary>
    public static bool IsKernelOrigin(string processName, string processId)
    {
        var p = processName.Trim();
        if (p.Length == 0 || p == "-" || p.Equals("System", StringComparison.OrdinalIgnoreCase) || p.Equals("Registry", StringComparison.OrdinalIgnoreCase)) return true;
        var id = processId.Trim();
        return id is "0" or "4" or "0x0" or "0x4";
    }

    /// <summary>|NewTime - PreviousTime| do 4616; null = ilegivel (nao ignora).</summary>
    public static TimeSpan? TimeJump(string previous, string next)
    {
        const System.Globalization.DateTimeStyles st = System.Globalization.DateTimeStyles.AdjustToUniversal | System.Globalization.DateTimeStyles.AssumeUniversal;
        if (!DateTime.TryParse(previous, System.Globalization.CultureInfo.InvariantCulture, st, out var a)) return null;
        if (!DateTime.TryParse(next, System.Globalization.CultureInfo.InvariantCulture, st, out var b)) return null;
        return (b - a).Duration();
    }

    /// <summary>
    /// System 7045 tipo driver de kernel. Rodada 12: com assinatura valida = medium (+ assinante); sem assinatura
    /// valida (ou arquivo que ja sumiu) = high. 'signature' recebe o ImagePath do evento.
    /// </summary>
    public static List<Finding> DriverInstalls(IEnumerable<EventInfo> events, Func<string, (string Status, string Name)> signature, DateTime nowUtc)
    {
        var groups = new Dictionary<string, (string Name, string Path, DateTime Last)>(StringComparer.OrdinalIgnoreCase);
        foreach (var e in events)
        {
            if (e.Id != 7045 || !string.Equals(e.Provider, ScmProvider, StringComparison.OrdinalIgnoreCase)) continue;
            var name = e.Get("ServiceName");
            var path = e.Get("ImagePath");
            if (!IsKernelDriver(e.Get("ServiceType"), path)) continue;
            var key = name + "|" + path;
            if (!groups.TryGetValue(key, out var g) || e.Utc > g.Last) groups[key] = (name, path, e.Utc);
        }
        return groups.Values.Select(g =>
        {
            var (status, signer) = signature(g.Path);
            var sev = status == "valida" ? Severity.Medium : Severity.High;
            return Finding.Create(FindingCodes.DriverServiceInstalled, sev, "Driver instalado",
                    $"{g.Name}: {g.Path} (instalado {Text.ShortUtc(g.Last)})", nowUtc)
                .With(("servico", g.Name), ("caminho", g.Path), ("assinatura", status), ("assinante", signer));
        }).ToList();
    }

    /// <summary>ServiceType vem traduzido ("kernel mode driver", "driver de modo kernel"); .sys tambem conta.</summary>
    public static bool IsKernelDriver(string? serviceType, string? imagePath)
    {
        var t = serviceType ?? "";
        return t.Contains("kernel", StringComparison.OrdinalIgnoreCase)
               || t.Contains("núcleo", StringComparison.OrdinalIgnoreCase)
               || (imagePath ?? "").TrimEnd('"', ' ').EndsWith(".sys", StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>Application 3079 (Ntfs): journal USN apagado. Agrupa por minuto.</summary>
    public static List<Finding> UsnDeleted(IEnumerable<EventInfo> events, DateTime nowUtc)
        => events
            .Where(e => e.Id == 3079 && e.Provider.Contains("ntfs", StringComparison.OrdinalIgnoreCase))
            .GroupBy(e => Text.ShortUtc(e.Utc))
            .OrderByDescending(g => g.Key, StringComparer.Ordinal)
            .Take(10)
            .Select(g =>
            {
                var vols = g.SelectMany(e => e.Data.Values.Concat(e.Unnamed))
                    .Where(v => Regex.IsMatch(v, @"^[A-Za-z]:\\?$|^\\\\\?\\Volume", RegexOptions.CultureInvariant))
                    .Distinct(StringComparer.OrdinalIgnoreCase).ToList();
                var where = vols.Count > 0 ? " (" + string.Join(", ", vols) + ")" : "";
                return Finding.Create(FindingCodes.UsnJournalReset, Severity.High, "Journal USN apagado",
                    $"evento 3079 em Application, {g.Key}: journal USN apagado{where}", nowUtc);
            })
            .ToList();

    private static string ShortIso(string s)
        => DateTime.TryParse(s, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out var t)
            ? Text.ShortUtc(t) : (s.Length > 0 ? s : "?");
}

/// <summary>Postura de seguranca do Windows (so informativo).</summary>
public static class SecurityPosture
{
    public static string Format(bool? vbs, bool? hvci, bool? dma, bool? secureBoot)
        => $"vbs={F(vbs)} hvci={F(hvci)} dma={F(dma)} secureboot={F(secureBoot)}";

    private static string F(bool? b) => b is null ? "?" : b.Value ? "on" : "off";

    /// <summary>Win32_DeviceGuard: VBS rodando = status 2; HVCI = SecurityServicesRunning tem 2; DMA = AvailableSecurityProperties tem 3.</summary>
    public static (bool? Vbs, bool? Hvci, bool? Dma) FromDeviceGuard(uint? vbsStatus, IEnumerable<uint>? running, IEnumerable<uint>? available)
        => (vbsStatus is null ? null : vbsStatus == 2,
            running is null ? null : running.Contains(2u),
            available is null ? null : available.Contains(3u));
}
