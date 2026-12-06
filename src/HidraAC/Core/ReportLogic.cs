using System.Buffers.Binary;
using System.Globalization;
using System.Text;

namespace HidraAC.Core;

// ---------------------------------------------------------------- DTOs do relatorio (v1.2)

public sealed class UsnItem { public string T { get; set; } = ""; public string Name { get; set; } = ""; public string Path { get; set; } = ""; public string Reason { get; set; } = ""; public string Vol { get; set; } = ""; }
public sealed class PrefetchItem { public string Name { get; set; } = ""; public string Exe { get; set; } = ""; public string LastRun { get; set; } = ""; [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)] public int? Runs { get; set; } }
public sealed class BamItem { public string Path { get; set; } = ""; public string LastRun { get; set; } = ""; }
public sealed class PcaItem { public string Path { get; set; } = ""; public string T { get; set; } = ""; }
public sealed class RecycleItem { public string Name { get; set; } = ""; public string Original { get; set; } = ""; public string DeletedAt { get; set; } = ""; public long Size { get; set; } }
public sealed class FileItem { public string Name { get; set; } = ""; public string Path { get; set; } = ""; public string T { get; set; } = ""; public long Size { get; set; } }
public sealed class RecentItem { public string Name { get; set; } = ""; public string Target { get; set; } = ""; public string T { get; set; } = ""; }
public sealed class GameLogItem { public string Game { get; set; } = ""; public string Name { get; set; } = ""; public string Path { get; set; } = ""; public string T { get; set; } = ""; public long Size { get; set; } }

public sealed class ReportSections
{
    private const System.Text.Json.Serialization.JsonIgnoreCondition N = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull;
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public List<UsnItem>? Usn { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public List<PrefetchItem>? Prefetch { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public List<BamItem>? Bam { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public List<PcaItem>? Pca { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public List<RecycleItem>? Recycle { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public List<FileItem>? Downloads { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public List<RecentItem>? Recent { get; set; }
    [System.Text.Json.Serialization.JsonIgnore(Condition = N)] public List<GameLogItem>? GameLogs { get; set; }

    /// <summary>v1.4: secoes extras (processos, janelas, drivers, servicos...), cada uma uma lista de objetos planos.</summary>
    [System.Text.Json.Serialization.JsonExtensionData]
    public Dictionary<string, object> Extra { get; set; } = new();
}

public sealed class ScreenshareReport
{
    public string BootId { get; set; } = "";
    /// <summary>inicio | jogo | pedido</summary>
    public string Reason { get; set; } = "inicio";
    public string GeneratedAt { get; set; } = "";
    public int WindowHours { get; set; } = 48;
    public string? Game { get; set; }
    public ReportSections Sections { get; set; } = new();
    public Dictionary<string, bool> Truncated { get; set; } = new();
}

public sealed class GameLogDir
{
    public string Game { get; set; } = "";
    public string Dir { get; set; } = "";
}

public static class ReportReasons
{
    public const string Start = "inicio";
    public const string Game = "jogo";
    public const string Requested = "pedido";
}

/// <summary>Regras puras do relatorio de telagem.</summary>
public static class ReportRules
{
    public const int MaxUsn = 5000, MaxPrefetch = 1024, MaxBam = 2000, MaxPca = 2000, MaxRecycle = 500,
        MaxDownloads = 500, MaxRecent = 500, MaxGameLogs = 200;

    public static readonly TimeSpan MinInterval = TimeSpan.FromMinutes(2);
    public static readonly TimeSpan RecentWindow = TimeSpan.FromDays(7);

    public static readonly HashSet<string> InterestExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        "exe", "dll", "sys", "pf", "bat", "cmd", "ps1", "vbs", "ahk", "lua", "py", "jar", "msi", "scr", "zip", "rar", "7z",
    };

    public static bool IsInteresting(string? fileName)
    {
        var n = (fileName ?? "").Trim().TrimEnd('"');
        var dot = n.LastIndexOf('.');
        return dot >= 0 && dot < n.Length - 1 && InterestExtensions.Contains(n[(dot + 1)..]);
    }

    /// <summary>Pode gerar agora? Pedido da staff sempre; o resto no maximo 1 a cada 2 min.</summary>
    public static bool CanGenerate(string reason, DateTime? lastUtc, DateTime nowUtc)
        => reason == ReportReasons.Requested || lastUtc is null || nowUtc - lastUtc.Value >= MinInterval;

    // ---------- USN

    public const uint DataOverwrite = 0x1, FileCreate = 0x100, FileDelete = 0x200, RenameOld = 0x1000, RenameNew = 0x2000, Close = 0x80000000;

    /// <summary>Razao principal de um registro (apagar &gt; renomear &gt; criar &gt; sobrescrever). null = sem interesse.</summary>
    public static string? UsnReason(uint reason)
    {
        if ((reason & FileDelete) != 0) return "FILE_DELETE";
        if ((reason & RenameNew) != 0) return "RENAME_NEW_NAME";
        if ((reason & RenameOld) != 0) return "RENAME_OLD_NAME";
        if ((reason & FileCreate) != 0) return "FILE_CREATE";
        if ((reason & DataOverwrite) != 0) return "DATA_OVERWRITE";
        return null;
    }

    /// <summary>Agrupa por (caminho, razao, minuto): mantem o primeiro de cada grupo, em ordem.</summary>
    public static List<UsnItem> GroupUsn(IEnumerable<UsnItem> items)
    {
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var list = new List<UsnItem>();
        foreach (var i in items)
        {
            var minute = i.T.Length >= 16 ? i.T[..16] : i.T;
            if (seen.Add(i.Vol + "|" + i.Path + "|" + i.Reason + "|" + minute)) list.Add(i);
        }
        return list;
    }

    /// <summary>Aplica o teto: fica com os mais recentes (por chave de data), marca truncated.</summary>
    public static List<T> Cap<T>(List<T> items, int max, Func<T, string> date, Dictionary<string, bool> truncated, string section)
    {
        var cut = items.Count > max;
        truncated[section] = truncated.TryGetValue(section, out var t) && t || cut;
        return cut ? items.OrderByDescending(date, StringComparer.Ordinal).Take(max).ToList() : items;
    }

    /// <summary>Le um registro USN_RECORD_V2 ou V3 a partir de 'offset'. null se invalido.</summary>
    public static (uint Length, ulong ParentLow, ulong ParentHigh, ulong FileLow, long TimeStamp, uint Reason, string Name)? ParseUsnRecord(ReadOnlySpan<byte> buf, int offset)
    {
        if (offset + 8 > buf.Length) return null;
        var len = BinaryPrimitives.ReadUInt32LittleEndian(buf[offset..]);
        if (len < 60 || offset + len > buf.Length) return null;
        var r = buf.Slice(offset, (int)len);
        var major = BinaryPrimitives.ReadUInt16LittleEndian(r[4..]);
        if (major == 2)
        {
            var fileRef = BinaryPrimitives.ReadUInt64LittleEndian(r[8..]);
            var parent = BinaryPrimitives.ReadUInt64LittleEndian(r[16..]);
            var ts = BinaryPrimitives.ReadInt64LittleEndian(r[32..]);
            var reason = BinaryPrimitives.ReadUInt32LittleEndian(r[40..]);
            var nameLen = BinaryPrimitives.ReadUInt16LittleEndian(r[56..]);
            var nameOff = BinaryPrimitives.ReadUInt16LittleEndian(r[58..]);
            if (nameOff + nameLen > len) return null;
            return (len, parent, 0, fileRef, ts, reason, Encoding.Unicode.GetString(r.Slice(nameOff, nameLen)));
        }
        if (major == 3)
        {
            if (len < 76) return null;
            var fileRef = BinaryPrimitives.ReadUInt64LittleEndian(r[8..]);
            var parentLow = BinaryPrimitives.ReadUInt64LittleEndian(r[24..]);
            var parentHigh = BinaryPrimitives.ReadUInt64LittleEndian(r[32..]);
            var ts = BinaryPrimitives.ReadInt64LittleEndian(r[48..]);
            var reason = BinaryPrimitives.ReadUInt32LittleEndian(r[56..]);
            var nameLen = BinaryPrimitives.ReadUInt16LittleEndian(r[72..]);
            var nameOff = BinaryPrimitives.ReadUInt16LittleEndian(r[74..]);
            if (nameOff + nameLen > len) return null;
            return (len, parentLow, parentHigh, fileRef, ts, reason, Encoding.Unicode.GetString(r.Slice(nameOff, nameLen)));
        }
        return null;
    }

    // ---------- Lixeira ($I)

    /// <summary>$I v1 (Vista-8: nome fixo de 520 bytes) e v2 (Win10+: tamanho do nome + nome UTF-16).</summary>
    public static (long Size, DateTime DeletedUtc, string Original)? ParseRecycleInfo(ReadOnlySpan<byte> b)
    {
        if (b.Length < 24) return null;
        var version = BinaryPrimitives.ReadInt64LittleEndian(b);
        var size = BinaryPrimitives.ReadInt64LittleEndian(b[8..]);
        var ft = BinaryPrimitives.ReadInt64LittleEndian(b[16..]);
        if (ft <= 0 || ft > DateTime.MaxValue.ToFileTimeUtc()) return null;
        string name;
        if (version == 2)
        {
            if (b.Length < 28) return null;
            var chars = BinaryPrimitives.ReadInt32LittleEndian(b[24..]);
            if (chars <= 0 || 28 + chars * 2L > b.Length) return null;
            name = Encoding.Unicode.GetString(b.Slice(28, chars * 2));
        }
        else if (version == 1)
        {
            name = Encoding.Unicode.GetString(b.Slice(24, Math.Min(520, b.Length - 24)));
        }
        else
        {
            return null;
        }
        var nul = name.IndexOf('\0');
        if (nul >= 0) name = name[..nul];
        return name.Length == 0 ? null : (size, DateTime.FromFileTimeUtc(ft), name);
    }

    // ---------- PCA

    /// <summary>
    /// PcaAppLaunchDic.txt: "caminho|2026-12-02 03:00:00.123". PcaGeneralDb*.txt: "data|status|caminho|...".
    /// Datas em UTC. null se a linha nao tem os dois.
    /// </summary>
    public static (string Path, DateTime Utc)? ParsePcaLine(string? line)
    {
        if (string.IsNullOrWhiteSpace(line)) return null;
        var parts = line.Trim().Split('|');
        if (parts.Length == 2 && TryDate(parts[1], out var t1) && parts[0].Length > 0) return (parts[0].Trim(), t1);
        if (parts.Length >= 3 && TryDate(parts[0], out var t2) && parts[2].Trim().Length > 0) return (parts[2].Trim(), t2);
        return null;
    }

    private static bool TryDate(string s, out DateTime utc)
        => DateTime.TryParse(s.Trim(), CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out utc);

    // ---------- .lnk (Recent)

    /// <summary>Alvo de um atalho .lnk (LinkInfo: caminho local + sufixo). null se nao tiver.</summary>
    public static string? ParseLnkTarget(ReadOnlySpan<byte> b)
    {
        if (b.Length < 76 || BinaryPrimitives.ReadUInt32LittleEndian(b) != 0x4C) return null;
        var flags = BinaryPrimitives.ReadUInt32LittleEndian(b[20..]);
        var pos = 76;
        if ((flags & 0x1) != 0) // HasLinkTargetIDList
        {
            if (pos + 2 > b.Length) return null;
            pos += 2 + BinaryPrimitives.ReadUInt16LittleEndian(b[pos..]);
        }
        if ((flags & 0x2) == 0 || pos + 28 > b.Length) return null; // HasLinkInfo
        var info = b[pos..];
        var infoSize = (int)BinaryPrimitives.ReadUInt32LittleEndian(info);
        var headerSize = (int)BinaryPrimitives.ReadUInt32LittleEndian(info[4..]);
        var infoFlags = BinaryPrimitives.ReadUInt32LittleEndian(info[8..]);
        if (infoSize > info.Length || (infoFlags & 0x1) == 0) return null; // VolumeIDAndLocalBasePath
        var localOff = (int)BinaryPrimitives.ReadUInt32LittleEndian(info[16..]);
        var suffixOff = (int)BinaryPrimitives.ReadUInt32LittleEndian(info[24..]);
        string basePath, suffix;
        if (headerSize >= 0x24 && infoSize >= 0x24)
        {
            var localU = (int)BinaryPrimitives.ReadUInt32LittleEndian(info[28..]);
            var suffixU = (int)BinaryPrimitives.ReadUInt32LittleEndian(info[32..]);
            basePath = Utf16Z(info, localU, infoSize);
            suffix = Utf16Z(info, suffixU, infoSize);
        }
        else
        {
            basePath = AnsiZ(info, localOff, infoSize);
            suffix = AnsiZ(info, suffixOff, infoSize);
        }
        if (basePath.Length == 0) return null;
        return suffix.Length == 0 ? basePath : basePath.TrimEnd('\\') + "\\" + suffix;
    }

    private static string AnsiZ(ReadOnlySpan<byte> b, int off, int end)
    {
        if (off <= 0 || off >= end) return "";
        var i = off;
        while (i < end && b[i] != 0) i++;
        return Encoding.Latin1.GetString(b[off..i]);
    }

    private static string Utf16Z(ReadOnlySpan<byte> b, int off, int end)
    {
        if (off <= 0 || off >= end) return "";
        var i = off;
        while (i + 1 < end && (b[i] != 0 || b[i + 1] != 0)) i += 2;
        return Encoding.Unicode.GetString(b[off..i]);
    }

    // ---------- Prefetch (SCCA ja descomprimido)

    /// <summary>
    /// Le o SCCA (Win8: versao 26; Win10/11: 30/31): nome do executavel, ultima execucao e numero de execucoes.
    /// Run count fica em 0xD0 ou 0xC8 conforme a variante; usa o que for plausivel.
    /// </summary>
    public static (string Exe, DateTime? LastRunUtc, int? Runs)? ParseScca(ReadOnlySpan<byte> d)
    {
        if (d.Length < 0xD4 || BinaryPrimitives.ReadUInt32LittleEndian(d[4..]) != 0x41434353) return null; // "SCCA"
        var version = BinaryPrimitives.ReadUInt32LittleEndian(d);
        var exe = Encoding.Unicode.GetString(d.Slice(0x10, 60));
        var nul = exe.IndexOf('\0');
        if (nul >= 0) exe = exe[..nul];
        DateTime? last = null;
        if (version is 26 or 30 or 31)
        {
            var ft = BinaryPrimitives.ReadInt64LittleEndian(d[0x80..]);
            if (ft > 0 && ft < DateTime.MaxValue.ToFileTimeUtc()) last = DateTime.FromFileTimeUtc(ft);
        }
        int? runs = null;
        foreach (var off in version == 26 ? new[] { 0xD0 } : new[] { 0xD0, 0xC8 })
        {
            if (off + 4 > d.Length) continue;
            var v = BinaryPrimitives.ReadInt32LittleEndian(d[off..]);
            if (v is > 0 and < 1_000_000) { runs = v; break; }
        }
        return (exe, last, runs);
    }

    /// <summary>"CHEATENGINE.EXE-1A2B3C4D.pf" -> "CHEATENGINE.EXE".</summary>
    public static string ExeFromPfName(string pfName)
    {
        var n = pfName.EndsWith(".pf", StringComparison.OrdinalIgnoreCase) ? pfName[..^3] : pfName;
        var dash = n.LastIndexOf('-');
        return dash > 0 ? n[..dash] : n;
    }
}

/// <summary>Ajudantes das secoes extras da v1.4.</summary>
public static class ReportRows
{
    /// <summary>Tetos de cada secao nova.</summary>
    public static readonly Dictionary<string, int> Max = new()
    {
        ["processos"] = 600, ["janelas"] = 800, ["acessos"] = 300, ["drivers"] = 600, ["servicos"] = 800, ["tarefas"] = 500,
        ["autoruns"] = 300, ["ifeo"] = 100, ["wmi"] = 50, ["defender"] = 300, ["eventos"] = 500, ["hosts"] = 300,
        ["programas"] = 800, ["certificados"] = 200, ["amcache"] = 2000, ["userassist"] = 500, ["crashes"] = 200,
        ["conexoes"] = 500, ["rede"] = 50, ["usb"] = 300, ["pci"] = 300, ["injecao"] = 300,
        // App 1.17.0 (v1.19)
        ["uso_dados"] = 1000,
    };

    /// <summary>Linha plana: tira nulos/vazios, corta texto em 300.</summary>
    public static Dictionary<string, object> Row(params (string Key, object? Value)[] values)
    {
        var d = new Dictionary<string, object>(StringComparer.Ordinal);
        foreach (var (k, v) in values)
        {
            if (v is null || (v is string s0 && s0.Length == 0)) continue;
            d[k] = v is string s ? Text.Truncate(s, Finding.MaxDetail) : v;
        }
        return d;
    }

    private static readonly System.Text.RegularExpressions.Regex Secret = new(
        @"(?i)(token|password|passwd|pwd|senha|secret|apikey|api_key|key)(\s*[=:]\s*|\s+)(""[^""]*""|\S+)",
        System.Text.RegularExpressions.RegexOptions.CultureInvariant);

    /// <summary>Linha de comando segura: tira o que parece token/senha e corta em 200.</summary>
    public static string SafeCommand(string? cmd)
    {
        var c = Secret.Replace((cmd ?? "").Trim(), m => m.Groups[1].Value + "=***");
        return c.Length <= 200 ? c : c[..200];
    }

    /// <summary>UserAssist guarda os nomes em ROT13.</summary>
    public static string Rot13(string s)
    {
        var a = s.ToCharArray();
        for (var i = 0; i < a.Length; i++)
        {
            var c = a[i];
            if (c is >= 'a' and <= 'z') a[i] = (char)('a' + (c - 'a' + 13) % 26);
            else if (c is >= 'A' and <= 'Z') a[i] = (char)('A' + (c - 'A' + 13) % 26);
        }
        return new string(a);
    }

    /// <summary>Dados do UserAssist (versao 5, 72 bytes): vezes em +4, ultima execucao (FILETIME) em +60.</summary>
    public static (int Count, DateTime? LastUtc)? ParseUserAssist(byte[]? data)
    {
        if (data is null || data.Length < 68) return null;
        var count = BitConverter.ToInt32(data, 4);
        var ft = BitConverter.ToInt64(data, 60);
        DateTime? last = ft > 0 && ft < DateTime.MaxValue.ToFileTimeUtc() ? DateTime.FromFileTimeUtc(ft) : null;
        return (Math.Max(0, count), last);
    }

    /// <summary>Linha do hosts: "1.2.3.4 a.com b.com # comentario" -> pares (ip, host).</summary>
    public static IEnumerable<(string Ip, string Host)> ParseHostsLine(string line)
    {
        var l = line;
        var hash = l.IndexOf('#');
        if (hash >= 0) l = l[..hash];
        var parts = l.Split(new[] { ' ', '\t' }, StringSplitOptions.RemoveEmptyEntries);
        if (parts.Length < 2) yield break;
        foreach (var h in parts.Skip(1)) yield return (parts[0], h);
    }

    /// <summary>Report.wer (WER): chaves AppName / Sig[0].Value (programa) e Sig[3].Value (modulo com falha).</summary>
    public static (string? Program, string? Module) ParseWer(string text)
    {
        var kv = text.Split('\n').Select(l => l.TrimEnd('\r')).Select(l => l.Split('=', 2)).Where(p => p.Length == 2)
            .GroupBy(p => p[0].Trim(), StringComparer.OrdinalIgnoreCase).ToDictionary(g => g.Key, g => g.First()[1].Trim(), StringComparer.OrdinalIgnoreCase);
        kv.TryGetValue("AppName", out var app);
        if (string.IsNullOrEmpty(app)) kv.TryGetValue("Sig[0].Value", out app);
        kv.TryGetValue("Sig[3].Value", out var mod);
        return (string.IsNullOrEmpty(app) ? null : app, string.IsNullOrEmpty(mod) ? null : mod);
    }

    private static readonly string[] VpnWords =
        { "vpn", "tap-windows", "wireguard", "openvpn", "tailscale", "zerotier", "hamachi", "radmin", "nordlynx", "proton", "expressvpn", "softether", "wintun" };

    public static bool LooksLikeVpn(string name, string description)
        => VpnWords.Any(w => name.Contains(w, StringComparison.OrdinalIgnoreCase) || description.Contains(w, StringComparison.OrdinalIgnoreCase));

    /// <summary>Aplica o teto da secao (mantem os primeiros) e marca truncated.</summary>
    public static void Put(ScreenshareReport r, string section, List<Dictionary<string, object>> rows)
    {
        var max = Max.TryGetValue(section, out var m) ? m : 500;
        r.Truncated[section] = r.Truncated.TryGetValue(section, out var t) && t || rows.Count > max;
        r.Sections.Extra[section] = rows.Count > max ? rows.Take(max).ToList() : rows;
    }
}
