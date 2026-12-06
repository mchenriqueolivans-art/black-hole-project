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

    /// <summary>v1.14: fase da partida - sem_jogo | aberto | em_partida.</summary>
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    public string? Fase { get; set; }

    /// <summary>O jogo esta na janela da frente nesta leitura.</summary>
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    public bool? EmFoco { get; set; }

    /// <summary>Segundos com o jogo em frente nesta execucao do app (v1.14).</summary>
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    public long? SegundosEmPartida { get; set; }

    /// <summary>Saidas e voltas de verdade durante a partida (v1.14).</summary>
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    public int? AltTabs { get; set; }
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
    /// <summary>Mesmo hwid do pareamento, junto com o pc (1o sinal e a cada 10 min).</summary>
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    public Hwid? Hwid { get; set; }
    /// <summary>Informacoes do PC (v1.4), so no 1o sinal de cada abertura.</summary>
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    public PcInfo? Pc { get; set; }
    /// <summary>App 1.6.0: verificacoes e arquivos que falharam na ultima varredura (o servidor ignora se nao conhecer).</summary>
    public int ScanErrors { get; set; }
    /// <summary>App 1.6.0: enviados/aceitos por tipo desde a abertura (achados, prints, arquivos, relatorios).</summary>
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    public Dictionary<string, SendCounter>? Counters { get; set; }
    /// <summary>v1.11 (app 1.9.0): como a sessao anterior acabou. Vai ate o servidor aceitar um sinal desta abertura.</summary>
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    public PrevRun? PrevRun { get; set; }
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
    /// <summary>v1.10 (app 1.8.0): alguem foi banido nos ultimos 10 min. Aviso pequeno no canto, uma vez por id.</summary>
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    public BanNotice? BanNotice { get; set; }
    /// <summary>v1.11: a staff esta analisando este jogador agora (screenshare). Varredura a cada 10 s e print por minuto.</summary>
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    public bool? Review { get; set; }
    /// <summary>
    /// v1.17 (app 1.15.0): cofre de cheats. Impressoes digitais (SHA-256) de arquivos que o site quer guardar e que
    /// este PC ja listou. O site nunca manda caminho: o app so manda arquivo que ele mesmo achou (ver SampleRules).
    /// </summary>
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    public List<string>? Amostras { get; set; }
    /// <summary>
    /// v1.18 (app 1.16.0): versao oficial mais nova publicada no site. Vem so com o jogo fechado, sem analise e fora
    /// da partida. O app baixa por GET /api/ac/atualizacao, confere e se reinstala (ver UpdateRules / Updater).
    /// </summary>
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    public UpdateOffer? Atualizacao { get; set; }
}

/// <summary>v1.18: {version, sha256, size} do instalador oficial publicado (+ "sig" desde a correcao de 2026-12-06).</summary>
public sealed class UpdateOffer
{
    public string Version { get; set; } = "";
    public string Sha256 { get; set; } = "";
    public long Size { get; set; }
    /// <summary>
    /// Assinatura do dono (ECDSA P-256/SHA-256, IEEE P1363, base64) sobre "hidra-update|v1|{version}|{sha256}|{size}".
    /// O site so repassa o campo "sig" do HidraAC.json; sem ela o app recusa a oferta (ver UpdateRules).
    /// </summary>
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    public string? Sig { get; set; }
}

/// <summary>v1.17: POST /api/ac/amostra em JSON quando nao deu para mandar o arquivo pedido.</summary>
public sealed class SampleMissRequest
{
    public string Sha256 { get; set; } = "";
    /// <summary>sumiu | grande | mudou | erro</summary>
    public string Falta { get; set; } = "";
}

/// <summary>v1.17: resposta do POST /api/ac/amostra.</summary>
public sealed class SampleResponse
{
    public bool Ok { get; set; }
    public bool? Stored { get; set; }
    public bool? Already { get; set; }
    public bool? Full { get; set; }
    public bool? Noted { get; set; }
    public bool? Paused { get; set; }
}

public sealed class BanNotice
{
    public long Id { get; set; }
    public string? Name { get; set; }
    public string? Reason { get; set; }
    public string? At { get; set; }
    public string? Message { get; set; }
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

    /// <summary>
    /// Aditivo (ramo aprimora-drael): "desconectado" quando o sair vem do botao "Desconectar este PC". Nulo no sair
    /// de sempre (fechou pelo menu) e entao nem vai no JSON: o corpo antigo fica byte a byte igual.
    /// </summary>
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    public string? Motivo { get; set; }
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

    // v1.5: informacoes completas
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public string? Edition { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public string? InstallDate { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public string? LastBoot { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public string? Timezone { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public string? WindowsUser { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public string? SystemModel { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public string? SystemUuid { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public int? CpuCores { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public int? CpuThreads { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public List<PcGpu>? Gpus { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public List<PcDisk>? Disks { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public List<PcScreen>? Screens { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public List<PcAdapter>? Adapters { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public bool? Vpn { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public List<PcSteam>? Steam { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public List<PcService>? ServicesStart { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public long? ScanMs { get; set; }

    /// <summary>Copia rasa (para por o scan_ms do momento sem mexer no objeto do cache).</summary>
    public PcInfo Clone() => (PcInfo)MemberwiseClone();
}

public sealed class PcGpu
{
    private const System.Text.Json.Serialization.JsonIgnoreCondition N = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull;
    public string Name { get; set; } = "";
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public string? Vendor { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public double? VramGb { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public string? Driver { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public string? DriverDate { get; set; }
}

public sealed class PcDisk
{
    private const System.Text.Json.Serialization.JsonIgnoreCondition N = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull;
    public string Model { get; set; } = "";
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public int? SizeGb { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public string? Type { get; set; }
}

public sealed class PcScreen
{
    private const System.Text.Json.Serialization.JsonIgnoreCondition N = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull;
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public string? Name { get; set; }
    public string Resolution { get; set; } = "";
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public int? Hz { get; set; }
    public bool Primary { get; set; }
}

public sealed class PcAdapter
{
    public string Name { get; set; } = "";
    public bool Vpn { get; set; }
    public bool Up { get; set; }
}

public sealed class PcSteam
{
    private const System.Text.Json.Serialization.JsonIgnoreCondition N = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull;
    public string Id { get; set; } = "";
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public string? Name { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public string? LastLogin { get; set; }
}

public sealed class PcService
{
    private const System.Text.Json.Serialization.JsonIgnoreCondition N = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull;
    public string Name { get; set; } = "";
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public string? Started { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public string? State { get; set; }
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

/// <summary>Regras puras das informacoes completas do PC (v1.5).</summary>
public static class PcInfoV15
{
    /// <summary>Data do WMI "yyyyMMddHHmmss.ffffff+UUU" (UUU = minutos de diferenca do UTC) -> UTC.</summary>
    public static DateTime? ParseWmiDate(string? s)
    {
        if (string.IsNullOrWhiteSpace(s) || s.Length < 14) return null;
        if (!DateTime.TryParseExact(s[..14], "yyyyMMddHHmmss", System.Globalization.CultureInfo.InvariantCulture,
                System.Globalization.DateTimeStyles.None, out var local)) return null;
        var micro = 0;
        if (s.Length >= 21 && s[14] == '.') int.TryParse(s.AsSpan(15, 6), out micro);
        var offset = 0;
        if (s.Length >= 25 && (s[21] == '+' || s[21] == '-') && int.TryParse(s.AsSpan(22, 3), out var mins))
            offset = s[21] == '-' ? -mins : mins;
        return DateTime.SpecifyKind(local.AddTicks(micro * 10L).AddMinutes(-offset), DateTimeKind.Utc);
    }

    public static string? IsoFromWmi(string? s) => ParseWmiDate(s) is DateTime d ? Finding.FormatUtc(d) : null;

    /// <summary>"NVIDIA" / "AMD" / "Intel" pelo nome ou fabricante da placa de video.</summary>
    public static string? GpuVendor(string? name, string? compat)
    {
        var t = (name + " " + compat).ToLowerInvariant();
        if (t.Contains("nvidia") || t.Contains("geforce") || t.Contains("quadro")) return "NVIDIA";
        if (t.Contains("amd") || t.Contains("radeon") || t.Contains("advanced micro")) return "AMD";
        if (t.Contains("intel")) return "Intel";
        if (t.Contains("microsoft")) return "Microsoft";
        return string.IsNullOrWhiteSpace(compat) ? null : compat.Trim();
    }

    /// <summary>MSFT_PhysicalDisk: BusType 17 = NVMe; MediaType 4 = SSD, 3 = HDD.</summary>
    public static string? DiskType(int? mediaType, int? busType)
        => busType == 17 ? "NVMe" : mediaType switch { 4 => "SSD", 3 => "HDD", 5 => "SSD", _ => null };

    public static double RoundGb1(ulong bytes) => Math.Round(bytes / (1024d * 1024 * 1024), 1);

    private static readonly string[] VpnWords =
    {
        "tap-windows", "tap-", "wintun", "wireguard", "openvpn", "nordlynx", "protonvpn", "proton vpn", "radmin", "hamachi",
        "zerotier", "tailscale", "cloudflare warp", "warp interface", "expressvpn", "softether", "vpn",
    };

    /// <summary>Adaptador de VPN pelo nome/descricao (TAP, Wintun, WireGuard, OpenVPN, NordLynx, Radmin, Hamachi...).</summary>
    public static bool IsVpnAdapter(string? name, string? description)
    {
        var t = ((name ?? "") + " " + (description ?? "")).ToLowerInvariant();
        return VpnWords.Any(t.Contains);
    }

    /// <summary>
    /// loginusers.vdf da Steam: "users" { "7656..." { "AccountName" "x" "PersonaName" "y" "Timestamp" "1700000000" } }.
    /// Parser simples de VDF (texto entre aspas e chaves).
    /// </summary>
    public static List<PcSteam> ParseLoginUsers(string vdf)
    {
        var tokens = new List<string>();
        var sb = new System.Text.StringBuilder();
        for (var i = 0; i < vdf.Length; i++)
        {
            var c = vdf[i];
            if (c == '"')
            {
                sb.Clear();
                i++;
                while (i < vdf.Length && vdf[i] != '"')
                {
                    if (vdf[i] == '\\' && i + 1 < vdf.Length) i++;
                    sb.Append(vdf[i]);
                    i++;
                }
                tokens.Add(sb.ToString());
            }
            else if (c is '{' or '}')
            {
                tokens.Add(c.ToString());
            }
        }

        var list = new List<PcSteam>();
        // procura: <id> { ... } dentro de "users" { ... }
        for (var i = 0; i + 1 < tokens.Count; i++)
        {
            if (!tokens[i].Equals("users", StringComparison.OrdinalIgnoreCase) || tokens[i + 1] != "{") continue;
            var j = i + 2;
            while (j + 1 < tokens.Count && tokens[j] != "}")
            {
                var id = tokens[j];
                if (tokens[j + 1] != "{") { j++; continue; }
                var fields = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                var k = j + 2;
                var depth = 1;
                while (k < tokens.Count && depth > 0)
                {
                    if (tokens[k] == "{") { depth++; k++; continue; }
                    if (tokens[k] == "}") { depth--; k++; continue; }
                    if (depth == 1 && k + 1 < tokens.Count && tokens[k + 1] is not "{" and not "}")
                    {
                        fields[tokens[k]] = tokens[k + 1];
                        k += 2;
                        continue;
                    }
                    k++;
                }
                if (id.Length > 0 && id.All(char.IsDigit))
                {
                    string? last = null;
                    if (fields.TryGetValue("Timestamp", out var ts) && long.TryParse(ts, out var unix) && unix > 0)
                        last = Finding.FormatUtc(DateTimeOffset.FromUnixTimeSeconds(unix).UtcDateTime);
                    list.Add(new PcSteam
                    {
                        Id = id,
                        Name = fields.TryGetValue("PersonaName", out var pn) ? pn : (fields.TryGetValue("AccountName", out var an) ? an : null),
                        LastLogin = last,
                    });
                }
                j = k;
            }
            break;
        }
        return list;
    }
}

/// <summary>Quando o campo pc vai no sinal: no primeiro aceito e depois a cada 10 min.</summary>
public static class PcInfoSchedule
{
    public static bool Due(DateTime? lastSentUtc, DateTime nowUtc, TimeSpan every) => lastSentUtc is null || nowUtc - lastSentUtc.Value >= every;
}

/// <summary>Contador de envios de um tipo: sent = tentativas que sairam; acked = respostas 2xx do servidor.</summary>
public sealed class SendCounter
{
    public long Sent { get; set; }
    public long Acked { get; set; }
}
