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

    // ------------------------------------------------------------------ app 1.17.0 (v1.19): Ntfs/Operational 500/501

    public const string NtfsLog = "Microsoft-Windows-Ntfs/Operational";
    public const int NtfsJournalCreated = 500;
    public const int NtfsJournalDeleted = 501;
    public const int NtfsMaxFindings = 10;

    /// <summary>
    /// Processos do Windows que criam/apagam o diario USN sozinhos. O evento corta o nome em 14 caracteres
    /// ("SearchIndexer."), entao a comparacao aceita o comeco do nome quando o nome veio cortado.
    /// </summary>
    public static readonly string[] NtfsSystemProcs =
    {
        "System", "svchost.exe", "SearchIndexer.exe", "TiWorker.exe", "TrustedInstaller.exe", "defrag.exe", "chkdsk.exe",
        "autochk.exe", "MsMpEng.exe", "VSSVC.exe", "smss.exe", "wininit.exe", "SetupHost.exe", "SetupPlatform.exe",
    };

    /// <summary>Tamanho a partir do qual o nome do processo pode ter vindo cortado no evento.</summary>
    public const int NtfsNameCut = 14;

    public static bool IsNtfsSystemProc(string? process)
    {
        var p = (process ?? "").Trim();
        if (p.Length == 0) return true; // sem nome = kernel
        foreach (var full in NtfsSystemProcs)
        {
            if (p.Equals(full, StringComparison.OrdinalIgnoreCase)) return true;
            var noExe = full.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? full[..^4] : full;
            if (p.Equals(noExe, StringComparison.OrdinalIgnoreCase)) return true;
            if (p.Length >= NtfsNameCut && full.StartsWith(p, StringComparison.OrdinalIgnoreCase)) return true;
        }
        return false;
    }

    public static bool IsFsutil(string? process)
    {
        var p = (process ?? "").Trim();
        return p.Equals("fsutil.exe", StringComparison.OrdinalIgnoreCase) || p.Equals("fsutil", StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>"0x1dd1e38235471b8" / "1dd1e38235471b8" / decimal -> ulong.</summary>
    public static ulong? ParseHex(string? s)
    {
        var v = (s ?? "").Trim();
        if (v.Length == 0) return null;
        if (v.StartsWith("0x", StringComparison.OrdinalIgnoreCase))
            return ulong.TryParse(v[2..], NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var h) ? h : null;
        return ulong.TryParse(v, NumberStyles.Integer, CultureInfo.InvariantCulture, out var d) ? d : null;
    }

    private static string Hex(ulong? v) => v is null ? "?" : "0x" + v.Value.ToString("x", CultureInfo.InvariantCulture);

    /// <summary>
    /// Ntfs/Operational 500 (diario USN criado) e 501 (diario USN apagado). Pistas para a staff; nunca bane.
    /// <para><paramref name="currentIds"/>: volume ("C:") -&gt; UsnJournalID lido agora pelo UsnCheck (null = volume sem
    /// diario). Volume ausente do dicionario = nao deu para conferir (sem admin, sem letra).</para>
    /// <list type="bullet">
    /// <item>501 so vale se o diario daquele volume HOJE e outro (ou nao existe): o SearchIndexer gera 501 com o MESMO id
    /// e o diario continua la. 501 que nao valeu nao vira achado (so conta em <paramref name="ignored"/>).</item>
    /// <item>So o ULTIMO evento (500/501) de cada (volume, JournalId) conta: o 501 tambem sai em consulta que nao apaga
    /// nada, e um evento mais novo com o mesmo id prova que o diario sobreviveu. Os 501 anteriores vao para
    /// <paramref name="ignored"/>; o diario mudar de id uma vez nao transforma os 501 antigos em apagamento.</item>
    /// <item>501 efetivo por fsutil.exe ate 24 h: high (prova do comando de apagar o diario; a staff decide). De 24 h a
    /// 7 d: medium. Processo fora do sistema: medium. Processo do sistema: low.</item>
    /// <item>501 nao conferido: no maximo medium; de processo do sistema, nada (o Windows faz isso sozinho e nao da para
    /// conferir).</item>
    /// <item>500 ate 10 min depois de um 501 no mesmo volume entra no mesmo achado (recriado_por/recriado_utc).</item>
    /// <item>500 sozinho por fsutil ou processo fora do sistema: NTFS_USN_CREATED low. 500 do sistema: nada.</item>
    /// </list>
    /// </summary>
    public static List<Finding> NtfsJournal(IEnumerable<EventInfo> events, IReadOnlyDictionary<string, ulong?> currentIds,
        DateTime nowUtc, out int ignored)
    {
        ignored = 0;
        var all = events.Where(e => e.Id is NtfsJournalCreated or NtfsJournalDeleted).OrderBy(e => e.Utc).ToList();
        // So o ULTIMO evento (500 ou 501) de cada (volume, JournalId) pode ter apagado aquele diario: um evento mais novo
        // com o mesmo id prova que o diario sobreviveu ao 501 anterior. Um ato = no maximo um achado por (volume, id).
        static (string Vol, string Id) KeyOf(EventInfo e)
        {
            var id = ParseHex(e.Get("JournalId"));
            return (e.Get("VolumeName").Trim().ToUpperInvariant(), id is null ? e.Get("JournalId").Trim().ToLowerInvariant() : Hex(id));
        }
        var lastOfJournal = new Dictionary<(string, string), EventInfo>();
        foreach (var e in all) lastOfJournal[KeyOf(e)] = e;
        var deletes = new List<EventInfo>();
        foreach (var e in all.Where(e => e.Id == NtfsJournalDeleted))
        {
            if (ReferenceEquals(lastOfJournal[KeyOf(e)], e)) deletes.Add(e);
            else ignored++; // o diario sobreviveu a este 501
        }
        var usedCreates = new HashSet<EventInfo>();
        var list = new List<(DateTime At, Finding F)>();

        foreach (var e in deletes)
        {
            var vol = e.Get("VolumeName").Trim();
            var proc = e.Get("ProcessName").Trim();
            var journal = ParseHex(e.Get("JournalId"));
            var known = currentIds.TryGetValue(vol.ToUpperInvariant(), out var current)
                        || currentIds.TryGetValue(vol, out current);
            var effective = known && (current is null || current != journal);
            if (known && !effective) { ignored++; continue; }
            var system = IsNtfsSystemProc(proc);
            if (!known && system) { ignored++; continue; }

            var age = nowUtc - e.Utc;
            string sev;
            if (IsFsutil(proc)) sev = age <= TimeSpan.FromHours(24) ? Severity.High : Severity.Medium;
            else sev = system ? Severity.Low : Severity.Medium;
            if (!known) sev = ServiceRules.Min(sev, Severity.Medium);

            var recreate = all.FirstOrDefault(c => c.Id == NtfsJournalCreated && !usedCreates.Contains(c)
                && string.Equals(c.Get("VolumeName").Trim(), vol, StringComparison.OrdinalIgnoreCase)
                && c.Utc >= e.Utc && c.Utc - e.Utc <= TimeSpan.FromMinutes(10));
            if (recreate is not null) usedCreates.Add(recreate);

            var now = !known ? "não conferido" : current is null ? "sem diário" : Hex(current);
            var f = Finding.Create(FindingCodes.NtfsUsnDeleted, sev, "Diário USN apagado (evento 501)",
                    $"{vol} por {proc} em {Text.ShortUtc(e.Utc)} (diário {Hex(journal)} → {now})", nowUtc)
                .With(("volume", vol), ("processo", proc), ("quando_utc", Finding.FormatUtc(e.Utc)), ("diario_evento", Hex(journal)),
                    ("diario_atual", known ? (current is null ? "sem_diario" : Hex(current)) : null),
                    ("efetivo", known ? "sim" : "nao_conferido"), ("usn_atual", e.Get("CurrentUsn")),
                    ("recriado_por", recreate?.Get("ProcessName").Trim()),
                    ("recriado_utc", recreate is null ? null : Finding.FormatUtc(recreate.Utc)),
                    ("horas", Math.Max(0, (int)Math.Floor(age.TotalHours))));
            list.Add((e.Utc, f));
        }

        var creates = all.Where(c => c.Id == NtfsJournalCreated && !usedCreates.Contains(c))
            .GroupBy(c => (Vol: c.Get("VolumeName").Trim().ToUpperInvariant(), Id: c.Get("JournalId").Trim().ToLowerInvariant(), Min: Text.ShortUtc(c.Utc)))
            .Select(g => g.Last());
        foreach (var c in creates)
        {
            var proc = c.Get("ProcessName").Trim();
            if (IsNtfsSystemProc(proc) && !IsFsutil(proc)) continue;
            var vol = c.Get("VolumeName").Trim();
            var max = c.Get("MaximumSize");
            list.Add((c.Utc, Finding.Create(FindingCodes.NtfsUsnCreated, Severity.Low, "Diário USN criado por programa (evento 500)",
                    $"{vol} por {proc} em {Text.ShortUtc(c.Utc)}", nowUtc)
                .With(("volume", vol), ("processo", proc), ("quando_utc", Finding.FormatUtc(c.Utc)),
                    ("diario_evento", Hex(ParseHex(c.Get("JournalId")))), ("tamanho_max", max))));
        }

        return list.OrderByDescending(x => Severity.Rank(x.F.Severity)).ThenByDescending(x => x.At)
            .Take(NtfsMaxFindings).Select(x => x.F).ToList();
    }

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
