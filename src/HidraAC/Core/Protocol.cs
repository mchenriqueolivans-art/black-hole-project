namespace HidraAC.Core;

// DTOs do protocolo v1 (docs/PROTOCOLO.md). Nomes em snake_case via Json.Options.

public sealed class Hwid
{
    public string Machine { get; set; } = "";
    public string Board { get; set; } = "";
    public string Disk { get; set; } = "";
}

public sealed class PairRequest
{
    public string Code { get; set; } = "";
    public Hwid Hwid { get; set; } = new();
    public string DeviceName { get; set; } = "";
    public string AppVersion { get; set; } = "";
    public string BuildHash { get; set; } = "";
}

public sealed class PlayerInfo
{
    public string? DiscordId { get; set; }
    public string? Name { get; set; }
}

public sealed class PairResponse
{
    public bool Ok { get; set; }
    public string? Token { get; set; }
    public PlayerInfo? Player { get; set; }
    public Policy? Policy { get; set; }
}

public sealed class PolicyResponse
{
    public bool Ok { get; set; }
    public Policy? Policy { get; set; }
}

public sealed class GameState
{
    public string? Id { get; set; }
    public bool Running { get; set; }
}

public sealed class ServiceReport
{
    public string Name { get; set; } = "";
    public bool Running { get; set; }
    /// <summary>auto | manual | disabled | unknown</summary>
    public string Start { get; set; } = "unknown";
}

public sealed class HeartbeatRequest
{
    public long Seq { get; set; }
    public string BootId { get; set; } = "";
    /// <summary>protegido | alerta | parado</summary>
    public string State { get; set; } = "parado";
    public GameState Game { get; set; } = new();
    public List<ServiceReport> Services { get; set; } = new();
    public int FindingsOpen { get; set; }
    public string AppVersion { get; set; } = "";
    public string BuildHash { get; set; } = "";
    public bool Debugger { get; set; }
    public bool Admin { get; set; }
    /// <summary>Quantos monitores o PC tem (v1.1).</summary>
    public int Monitors { get; set; }
    /// <summary>Informacoes do PC (v1.4), so no 1o sinal de cada abertura.</summary>
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    public PcInfo? Pc { get; set; }
}

public sealed class HeartbeatResponse
{
    public bool Ok { get; set; }
    public int? NextSeconds { get; set; }
    public string? PolicyVersion { get; set; }
    /// <summary>null | "print" | "rescan" | "report"</summary>
    public string? Command { get; set; }
    /// <summary>v1.4: "Parar analise" da organizacao. true = so o sinal continua.</summary>
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    public bool? Paused { get; set; }
}

public sealed class FindingsRequest
{
    public string BootId { get; set; } = "";
    public List<Finding> Findings { get; set; } = new();
}

public sealed class FindingsResponse
{
    public bool Ok { get; set; }
    public int Accepted { get; set; }
}

public sealed class PrintResponse
{
    public bool Ok { get; set; }
    public long? Id { get; set; }
}

public sealed class ExitRequest
{
    public string BootId { get; set; } = "";
}

public sealed class OkResponse
{
    public bool Ok { get; set; }
}

public sealed class ErrorResponse
{
    public bool Ok { get; set; }
    public string? Error { get; set; }
    public string? Message { get; set; }
    /// <summary>So no 403 banned: id, motivo e desde quando.</summary>
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    public BanInfo? Ban { get; set; }
}

public static class PrintReasons
{
    public const string Periodic = "periodico";
    public const string Finding = "achado";
    public const string Requested = "pedido";
}

public static class AgentStates
{
    public const string Protected = "protegido";
    public const string Alert = "alerta";
    public const string Stopped = "parado";

    /// <summary>"alerta" se algum achado da ultima varredura for low/medium/high; senao "protegido".</summary>
    public static string From(IEnumerable<Finding>? lastScan)
        => OpenCount(lastScan) > 0 ? Alert : Protected;

    /// <summary>Achados abertos = os da ultima varredura que nao sao "info".</summary>
    public static int OpenCount(IEnumerable<Finding>? lastScan)
        => lastScan?.Count(f => Severity.Rank(f.Severity) >= Severity.Rank(Severity.Low)) ?? 0;
}

/// <summary>Informacoes do PC (v1.4), so no 1o sinal de cada abertura. Campos que nao deu para ler ficam de fora.</summary>
public sealed class PcInfo
{
    private const System.Text.Json.Serialization.JsonIgnoreCondition N = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull;
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public string? Os { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public string? Build { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public string? Cpu { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public string? Gpu { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public int? RamGb { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public string? Board { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public string? Bios { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public string? Resolution { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public int? Monitors { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public int? DiskGb { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public bool? WindowsUserIsAdmin { get; set; }
}

public static class PcInfoRules
{
    /// <summary>"Microsoft Windows 11 Pro" -> "Windows 11 Pro".</summary>
    public static string? CleanOs(string? caption)
    {
        var c = (caption ?? "").Trim();
        if (c.StartsWith("Microsoft ", StringComparison.OrdinalIgnoreCase)) c = c[10..];
        return c.Length == 0 ? null : c;
    }

    public static string? JoinNonEmpty(IEnumerable<string?> parts, string sep = " + ")
    {
        var s = string.Join(sep, parts.Select(p => (p ?? "").Trim()).Where(p => p.Length > 0).Distinct());
        return s.Length == 0 ? null : s;
    }

    /// <summary>RAM em GiB (binario); disco em GB (decimal, como a etiqueta do fabricante).</summary>
    public static int RoundGb(ulong bytes, bool binary)
        => (int)Math.Round(bytes / (binary ? 1024d * 1024 * 1024 : 1e9));
}
