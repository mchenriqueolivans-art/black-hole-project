using System.Globalization;

namespace HidraAC.Core;

/// <summary>
/// v1.11 (app 1.9.0): diario da sessao em %ProgramData%\HidraAC\sessao.dat. Gravado ao abrir, a cada 10 s, quando o
/// jogo/analise muda, quando um aparelho USB sai e ao fechar. Na abertura seguinte diz ao servidor como a sessao
/// anterior acabou (fechou pelo menu, Windows desligou, processo morto, tomada puxada, travou) sem depender do PC
/// guardar prova: o que importa ja esta no servidor; o diario so conta COMO o Hidra caiu.
/// </summary>
public sealed class SessionJournalData
{
    public string BootId { get; set; } = "";
    public string StartedAt { get; set; } = "";
    /// <summary>Ultima vez que o Hidra estava vivo (a cada 10 s).</summary>
    public string LastBeatAt { get; set; } = "";
    public bool Game { get; set; }
    public bool Review { get; set; }
    /// <summary>null = nao fechou direito | "sair" (menu) | "windows" (Windows encerrando a sessao)</summary>
    public string? Closed { get; set; }
    public string? ClosedAt { get; set; }
    /// <summary>true depois que o 1o sinal desta sessao foi aceito pelo servidor.</summary>
    public bool Acked { get; set; }
    /// <summary>Relato ainda nao entregue de uma sessao anterior (a ultima que o servidor conhece).</summary>
    public PrevRun? Pending { get; set; }
    /// <summary>Aparelhos USB removidos nos ultimos 10 min (no maximo 5, mais novo por ultimo).</summary>
    public List<UsbRemoval> Usb { get; set; } = new();
}

public sealed class UsbRemoval
{
    public string At { get; set; } = "";
    public string Name { get; set; } = "";
    public string Id { get; set; } = "";
}

/// <summary>prev_run do sinal: como a sessao anterior acabou.</summary>
public sealed class PrevRun
{
    public string BootId { get; set; } = "";
    /// <summary>clean | killed | crash | power | shutdown | unknown</summary>
    public string Ended { get; set; } = SessionEnd.Unknown;
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    public string? Reason { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    public string? LastBeatAt { get; set; }
    public bool Game { get; set; }
    public bool Review { get; set; }
    /// <summary>Quem pediu o desligamento (evento 1074), ex.: C:\Windows\System32\shutdown.exe</summary>
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    public string? By { get; set; }
    /// <summary>reiniciar | desligar</summary>
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    public string? Kind { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    public List<UsbRemoval>? Usb { get; set; }
    /// <summary>true = o diario sumiu do PC (o token continua la).</summary>
    public bool Missing { get; set; }
}

public static class SessionEnd
{
    public const string Clean = "clean";
    public const string Killed = "killed";
    public const string Crash = "crash";
    public const string Power = "power";
    public const string Shutdown = "shutdown";
    public const string Unknown = "unknown";
}

/// <summary>Regras puras do diario (testaveis sem Windows).</summary>
public static class SessionJournalRules
{
    public const int MaxUsb = 5;
    public static readonly TimeSpan UsbKeep = TimeSpan.FromMinutes(10);
    /// <summary>Distancia maxima entre o ultimo "vivo" e o evento 1074 para dizer que foi aquele desligamento.</summary>
    public static readonly TimeSpan ShutdownWindow = TimeSpan.FromMinutes(2);

    public static DateTime? Parse(string? iso)
        => DateTime.TryParse(iso, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out var t)
            ? t : null;

    /// <summary>Guarda a remocao (mais nova por ultimo), descarta as velhas e repetidas no mesmo segundo.</summary>
    public static void AddUsb(SessionJournalData j, UsbRemoval r, DateTime nowUtc)
    {
        j.Usb.RemoveAll(u => Parse(u.At) is not { } at || nowUtc - at > UsbKeep);
        if (j.Usb.Any(u => u.Id == r.Id && Parse(u.At) is { } at && Parse(r.At) is { } rat && Math.Abs((rat - at).TotalSeconds) < 2)) return;
        j.Usb.Add(r);
        while (j.Usb.Count > MaxUsb) j.Usb.RemoveAt(0);
    }

    /// <summary>
    /// Diario novo desta abertura. previous = o que estava no disco (null = nao existe); missing = nao existe mas o PC
    /// esta pareado. O relato vai em Pending ate o servidor aceitar o 1o sinal.
    /// </summary>
    public static SessionJournalData Begin(string bootId, DateTime nowUtc, SessionJournalData? previous, bool unreadable,
        bool missing, Func<SessionJournalData, PrevRun> classify)
    {
        PrevRun? pending;
        if (unreadable) pending = new PrevRun { Ended = SessionEnd.Unknown, Reason = "diario-ilegivel" };
        else if (previous is null) pending = missing ? new PrevRun { Missing = true } : null;
        // A sessao anterior nunca chegou ao servidor (sem internet): ele nao a conhece. Repassa o relato de antes.
        else if (!previous.Acked) pending = previous.Pending;
        else pending = classify(previous);
        var now = Finding.FormatUtc(nowUtc);
        return new SessionJournalData { BootId = bootId, StartedAt = now, LastBeatAt = now, Pending = pending };
    }

    /// <summary>
    /// Como a sessao j acabou. bootUtc = quando o Windows atual ligou. system = eventos 41/6008/1074 do System desde
    /// pouco antes do ultimo "vivo"; app = 1000/1026 do Application. eventsOk = false se nao deu para ler os eventos.
    /// </summary>
    public static PrevRun Classify(SessionJournalData j, DateTime bootUtc, IReadOnlyList<EventInfo> system,
        IReadOnlyList<EventInfo> app, bool eventsOk)
    {
        var last = Parse(j.LastBeatAt) ?? Parse(j.StartedAt) ?? DateTime.MinValue;
        var closedAt = Parse(j.ClosedAt);
        var pr = new PrevRun
        {
            BootId = j.BootId,
            LastBeatAt = last == DateTime.MinValue ? null : Finding.FormatUtc(last),
            Game = j.Game,
            Review = j.Review,
            Usb = j.Usb.Count == 0 ? null : j.Usb.Select(u => new UsbRemoval { At = u.At, Name = u.Name, Id = u.Id }).ToList(),
        };
        if (j.Closed is "sair" or "hidra") return Done(pr, SessionEnd.Clean, j.Closed);

        // O Windows reiniciou desde o ultimo "vivo"? Com a Inicializacao Rapida o contador de tempo ligado NAO zera ao
        // desligar, entao tambem valem os eventos de parada/partida (6005/6006 EventLog, 12/13 Kernel-General, 41/6008).
        var restarted = (last != DateTime.MinValue && bootUtc > last)
                        || (eventsOk && system.Any(e => e.Utc >= last && e.Id is 41 or 6005 or 6006 or 6008 or 12 or 13));
        if (eventsOk)
        {
            var until = (closedAt ?? last) + ShutdownWindow;
            var stop = system.Where(e => e.Id == 1074 && e.Utc >= last.AddSeconds(-10) && e.Utc <= until)
                .OrderByDescending(e => e.Utc).FirstOrDefault();
            if (stop is not null && (restarted || j.Closed == "windows"))
            {
                pr.By = Text.Truncate(Param(stop, "param1", 0), 200);
                pr.Kind = KindOf(Param(stop, "param5", 4));
                return Done(pr, SessionEnd.Shutdown, "windows");
            }
        }
        if (!restarted)
        {
            // Windows nao reiniciou: o Hidra saiu da sessao (logoff), travou ou foi morto.
            if (j.Closed == "windows") return Done(pr, SessionEnd.Clean, "sessao");
            if (eventsOk && app.Any(e => e.Utc >= last.AddSeconds(-60) && IsOwnCrash(e))) return Done(pr, SessionEnd.Crash, null);
            return eventsOk ? Done(pr, SessionEnd.Killed, null) : Done(pr, SessionEnd.Unknown, "eventos-ilegiveis");
        }
        if (eventsOk && system.Any(e => (e.Id == 41 || e.Id == 6008) && e.Utc >= last)) return Done(pr, SessionEnd.Power, null);
        if (j.Closed == "windows") return Done(pr, SessionEnd.Clean, "windows");
        return Done(pr, SessionEnd.Unknown, eventsOk ? null : "eventos-ilegiveis");
    }

    private static PrevRun Done(PrevRun pr, string ended, string? reason)
    {
        pr.Ended = ended;
        pr.Reason = reason;
        return pr;
    }

    /// <summary>Application Error 1000 ou .NET Runtime 1026 do proprio HidraAC.exe.</summary>
    public static bool IsOwnCrash(EventInfo e)
        => (e.Id == 1000 || e.Id == 1026)
           && e.Unnamed.Concat(e.Data.Values).Any(v => v.Contains("hidraac", StringComparison.OrdinalIgnoreCase));

    private static string Param(EventInfo e, string name, int index)
    {
        var v = e.Get(name);
        if (v.Length == 0 && e.Unnamed.Count > index) v = e.Unnamed[index];
        return v.Trim();
    }

    /// <summary>Tipo do 1074 vem no idioma do Windows: "restart"/"reiniciar"/"reinicializar" ou "power off"/"desligar".</summary>
    public static string KindOf(string type)
    {
        var t = type.ToLowerInvariant();
        return t.Contains("restart") || t.Contains("rein") ? "reiniciar" : "desligar";
    }
}

/// <summary>
/// Nome e id de um aparelho a partir do caminho da interface que o Windows manda ao remover
/// (ex.: \\?\USB#VID_046D&amp;PID_C52B#5&amp;1a2b#{guid}).
/// </summary>
public static class UsbNames
{
    /// <summary>null = nao e USB/HID (ex.: placa de rede virtual, volume).</summary>
    public static (string Id, string Name)? FromInterfacePath(string? path)
    {
        if (string.IsNullOrWhiteSpace(path)) return null;
        var p = path.Trim();
        if (p.StartsWith(@"\\?\", StringComparison.Ordinal) || p.StartsWith(@"\??\", StringComparison.Ordinal)) p = p[4..];
        var parts = p.Split('#');
        if (parts.Length < 3) return null;
        var bus = parts[0].ToUpperInvariant();
        if (bus is not ("USB" or "HID" or "USBSTOR" or "SCSI" or "BTHENUM")) return null;
        if (bus == "SCSI" && !parts[1].Contains("USB", StringComparison.OrdinalIgnoreCase)) return null;
        var id = Text.Truncate($"{bus}\\{parts[1]}\\{parts[2]}", 120);
        string name;
        if (bus is "USBSTOR" or "SCSI")
        {
            // Disk&Ven_SanDisk&Prod_Cruzer_Blade&Rev_1.00 -> "pendrive SanDisk Cruzer Blade"
            var ven = Field(parts[1], "Ven_");
            var prod = Field(parts[1], "Prod_");
            name = ("pendrive/disco USB " + ven + " " + prod).Trim();
        }
        else
        {
            var vid = Field(parts[1], "VID_");
            var pid = Field(parts[1], "PID_");
            name = vid.Length > 0 ? $"{(bus == "HID" ? "HID" : "USB")} {vid}:{pid}".Trim() : bus + " " + parts[1];
        }
        return (id, Text.Truncate(name.Replace('_', ' '), 80));
    }

    private static string Field(string s, string key)
    {
        var i = s.IndexOf(key, StringComparison.OrdinalIgnoreCase);
        if (i < 0) return "";
        var rest = s[(i + key.Length)..];
        var end = rest.IndexOf('&');
        return end < 0 ? rest : rest[..end];
    }
}
