using System.Buffers.Binary;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace HidraAC.Core;

/// <summary>Codigo de pareamento XXXX-XXXX (alfabeto sem 0/O/1/I/L).</summary>
public static class PairCode
{
    public const string Alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

    /// <summary>Enquanto digita: so letras/numeros, maiusculas, no maximo 8, com o traco depois do 4o ("abcd2" -> "ABCD-2").</summary>
    public static string FormatPartial(string? input)
    {
        var sb = new StringBuilder(9);
        foreach (var ch in input ?? "")
        {
            if (sb.Length >= 8) break;
            if (char.IsAsciiLetterOrDigit(ch)) sb.Append(char.ToUpperInvariant(ch));
        }
        return sb.Length > 4 ? sb.ToString(0, 4) + "-" + sb.ToString(4, sb.Length - 4) : sb.ToString();
    }

    /// <summary>Aceita com/sem traco, espacos e minusculas. Devolve "ABCD-2345".</summary>
    public static bool TryNormalize(string? input, out string code)
    {
        code = "";
        if (string.IsNullOrWhiteSpace(input)) return false;
        var sb = new StringBuilder(8);
        foreach (var ch in input)
        {
            if (char.IsWhiteSpace(ch) || ch is '-' or '–' or '—' or '_' or '.') continue;
            var up = char.ToUpperInvariant(ch);
            if (!Alphabet.Contains(up)) return false;
            sb.Append(up);
        }
        if (sb.Length != 8) return false;
        code = sb.ToString(0, 4) + "-" + sb.ToString(4, 4);
        return true;
    }

    /// <summary>
    /// Codigo copiado no botao "Copiar codigo" da sala (site, 2026-12-02): so aceita quando a area de transferencia
    /// tem APENAS o codigo (com ou sem traco/espacos). Texto comprido ou com outra coisa junto e ignorado,
    /// para o app nunca "pescar" um pedaço de outro texto que o jogador copiou.
    /// </summary>
    public static bool TryFromClipboard(string? text, out string code)
    {
        code = "";
        if (text is null) return false;
        var t = text.Trim();
        if (t.Length is < 8 or > 12) return false;
        return TryNormalize(t, out code);
    }
}

/// <summary>Hash dos componentes de hwid: sha256 hex minusculo de "hidra:" + valor.</summary>
public static class HwidHash
{
    public const string Prefix = "hidra:";
    public const string KnownGenericBoard = "03000200-0400-0500-0006-000700080009";

    /// <summary>Valor vazio/ausente vira "" (nao hasheia o prefixo sozinho).</summary>
    public static string Hash(string? raw)
    {
        var v = (raw ?? "").Trim();
        return v.Length == 0 ? "" : Sha256Hex(Prefix + v);
    }

    public static string Sha256Hex(string s)
        => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(s))).ToLowerInvariant();

    /// <summary>UUID de placa generico: vazio, so um digito repetido (0000.../FFFF...), FFFFFFFF-... ou o padrao 03000200-...</summary>
    public static bool IsGenericBoardUuid(string? uuid)
    {
        var v = (uuid ?? "").Trim();
        if (v.Length == 0) return true;
        if (v.StartsWith("FFFFFFFF-", StringComparison.OrdinalIgnoreCase)) return true;
        if (string.Equals(v, KnownGenericBoard, StringComparison.OrdinalIgnoreCase)) return true;
        var hex = v.Replace("-", "");
        if (hex.Length == 0) return true;
        return hex.All(c => char.ToUpperInvariant(c) == char.ToUpperInvariant(hex[0]));
    }

    public static string CleanBoard(string? uuid) => IsGenericBoardUuid(uuid) ? "" : uuid!.Trim();
}

/// <summary>Registro BAM: dado binario cujos 8 primeiros bytes sao FILETIME (little-endian) da ultima execucao.</summary>
public static class BamParser
{
    public static DateTime? ParseLastRun(byte[]? data)
    {
        if (data is null || data.Length < 8) return null;
        var ft = BinaryPrimitives.ReadInt64LittleEndian(data.AsSpan(0, 8));
        if (ft <= 0 || ft > DateTime.MaxValue.ToFileTimeUtc()) return null;
        try { return DateTime.FromFileTimeUtc(ft); }
        catch (ArgumentOutOfRangeException) { return null; }
    }
}

/// <summary>
/// Endereco do servidor (rodada 12). Build normal: so https do dominio oficial (blackholecup.com.br ou www., porta
/// padrao) — um --server na tarefa/atalho nao desvia o token e os prints para outro lugar. Build de teste
/// (HIDRA_TEST_MANIFEST): https para qualquer host e http so para 127.0.0.1/localhost.
/// </summary>
public static class ServerUrl
{
    public const string Default = "https://blackholecup.com.br";
    public static readonly string[] OfficialHosts = { "blackholecup.com.br", "www.blackholecup.com.br" };

    /// <summary>Com as regras do build atual.</summary>
    public static bool TryParse(string? input, out Uri? baseUri, out string error)
        => TryParse(input, HidraAC.BuildInfo.TestManifest, out baseUri, out error);

    public static bool TryParse(string? input, bool testBuild, out Uri? baseUri, out string error)
    {
        baseUri = null;
        error = "";
        if (!testBuild)
        {
            var ok = Uri.TryCreate((input ?? "").Trim(), UriKind.Absolute, out var o)
                     && o.Scheme == Uri.UriSchemeHttps && string.IsNullOrEmpty(o.UserInfo) && o.IsDefaultPort
                     && OfficialHosts.Contains(o.Host.ToLowerInvariant());
            if (!ok)
            {
                error = "Este Hidra AC só conecta no servidor oficial (https://blackholecup.com.br).";
                return false;
            }
            baseUri = new Uri(o!.GetLeftPart(UriPartial.Authority) + "/");
            return true;
        }
        var v = (input ?? "").Trim();
        if (!Uri.TryCreate(v, UriKind.Absolute, out var u) || string.IsNullOrEmpty(u.Host))
        {
            error = "Endereço do servidor inválido.";
            return false;
        }
        if (!string.IsNullOrEmpty(u.UserInfo))
        {
            error = "Endereço do servidor inválido.";
            return false;
        }
        if (u.Scheme == Uri.UriSchemeHttps)
        {
            // ok
        }
        else if (u.Scheme == Uri.UriSchemeHttp)
        {
            var host = u.Host.ToLowerInvariant();
            if (host is not ("127.0.0.1" or "localhost"))
            {
                error = "HTTP só é aceito para 127.0.0.1 ou localhost. Use https://.";
                return false;
            }
        }
        else
        {
            error = "O servidor precisa começar com https://";
            return false;
        }
        baseUri = new Uri(u.GetLeftPart(UriPartial.Authority) + "/");
        return true;
    }
}

/// <summary>Tipos de inicio de servico e nomes seguros.</summary>
public static class ServiceDefaults
{
    public static readonly string[] RequiredNames =
        { "PcaSvc", "DPS", "DusmSvc", "EventLog", "SysMain", "SSDPSRV", "CDPSvc", "DiagTrack" };

    /// <summary>auto_fix_services/botao Ativar: so os nomes de RequiredNames (igualdade, sem curinga).</summary>
    public static bool CanAutoFix(string? serviceName)
        => RequiredNames.Contains((serviceName ?? "").Trim(), StringComparer.OrdinalIgnoreCase);

    public static List<RequiredService> Required()
        => RequiredNames.Select(n => new RequiredService { Name = n, Label = n }).ToList();

    /// <summary>Nome curto das ligas para a tela do jogador (o label da politica nao cabe).</summary>
    public static string ShortName(string? name)
    {
        var n = (name ?? "").Trim();
        if (n.Equals("DusmSvc", StringComparison.OrdinalIgnoreCase)) return "Data Usage";
        return RequiredNames.FirstOrDefault(r => r.Equals(n, StringComparison.OrdinalIgnoreCase)) ?? n;
    }

    /// <summary>Valor Start do registro -> auto | manual | disabled | unknown.</summary>
    public static string StartName(int? regStart) => regStart switch
    {
        0 or 1 or 2 => "auto",
        3 => "manual",
        4 => "disabled",
        _ => "unknown",
    };

    /// <summary>Tipo de inicio "normal" usado pelo botao Ativar (palavra do sc.exe): SSDPSRV manual, resto automatico.</summary>
    public static string NormalStartFor(string name)
        => string.Equals(name, "SSDPSRV", StringComparison.OrdinalIgnoreCase) ? "demand" : "auto";

    private static readonly Regex SafeName = new("^[A-Za-z0-9_.\\-]{1,80}\\*?$", RegexOptions.CultureInvariant);

    /// <summary>Nome vindo da politica so e usado em registro/sc.exe se for seguro.</summary>
    public static bool IsSafeName(string? name) => name is not null && SafeName.IsMatch(name);
}

public static class VersionUtil
{
    /// <summary>true se current &lt; min (versoes x.y.z). Min vazio/ilegivel = nao desatualizado.</summary>
    public static bool IsOutdated(string current, string? min)
    {
        if (string.IsNullOrWhiteSpace(min)) return false;
        if (!System.Version.TryParse(Pad(min), out var m)) return false;
        if (!System.Version.TryParse(Pad(current), out var c)) return false;
        return c < m;
    }

    private static string Pad(string v)
    {
        var core = v.Trim().Split('-', '+')[0];
        return core.Count(ch => ch == '.') == 0 ? core + ".0" : core;
    }
}

public static class ImageMath
{
    /// <summary>Reduz mantendo proporcao para largura maxima; nunca aumenta.</summary>
    public static (int Width, int Height) FitWidth(int width, int height, int maxWidth)
    {
        if (width <= 0 || height <= 0) return (0, 0);
        if (width <= maxWidth) return (width, height);
        var h = (int)Math.Round(height * (double)maxWidth / width);
        return (maxWidth, Math.Max(1, h));
    }
}

/// <summary>Argumentos de linha de comando.</summary>
public sealed class CliOptions
{
    public bool SelfTest { get; private set; }
    public string? Server { get; private set; }
    /// <summary>--elevado: ja foi relancado pedindo admin (evita laco).</summary>
    public bool Elevated { get; private set; }
    /// <summary>--ban-preview: mostra a trava de banimento por 8 s sem travar nada (para conferir a arte).</summary>
    public bool BanPreview { get; private set; }
    /// <summary>--guard: chamado pela tarefa a cada 1 min; reabre o Hidra se ele caiu com o jogo aberto.</summary>
    public bool Guard { get; private set; }
    /// <summary>--esperar=PID (atualizacao automatica, app 1.16.0): espera o Hidra antigo fechar antes de abrir.</summary>
    public int WaitPid { get; private set; }

    public static CliOptions Parse(IEnumerable<string> args)
    {
        var o = new CliOptions();
        var list = args.ToList();
        for (var i = 0; i < list.Count; i++)
        {
            var a = list[i].Trim();
            if (a.Equals("--selftest", StringComparison.OrdinalIgnoreCase)) o.SelfTest = true;
            else if (a.Equals(Elevation.ElevatedFlag, StringComparison.OrdinalIgnoreCase)) o.Elevated = true;
            else if (a.Equals("--ban-preview", StringComparison.OrdinalIgnoreCase)) o.BanPreview = true;
            else if (a.Equals("--guard", StringComparison.OrdinalIgnoreCase)) o.Guard = true;
            else if (a.StartsWith(UpdateRules.WaitFlag, StringComparison.OrdinalIgnoreCase)
                && int.TryParse(a[UpdateRules.WaitFlag.Length..], System.Globalization.NumberStyles.None, System.Globalization.CultureInfo.InvariantCulture, out var pid) && pid > 0)
                o.WaitPid = pid;
            else if (a.StartsWith("--server=", StringComparison.OrdinalIgnoreCase)) o.Server = a["--server=".Length..];
            else if (a.Equals("--server", StringComparison.OrdinalIgnoreCase) && i + 1 < list.Count) o.Server = list[++i].Trim();
        }
        return o;
    }
}

/// <summary>
/// Hwid desta abertura x o salvo no pareamento (device.dat): parte que nao deu para ler, ou disco que caiu no
/// "Index 0", usa a salva (senao o servidor veria DEVICE_MISMATCH num PC que nao mudou).
/// </summary>
public static class HwidMerge
{
    public static Hwid With(Hwid now, Hwid? saved, bool diskFallback)
    {
        if (saved is null) return now;
        return new Hwid
        {
            Machine = now.Machine.Length > 0 ? now.Machine : saved.Machine,
            Board = now.Board.Length > 0 ? now.Board : saved.Board,
            Disk = (now.Disk.Length == 0 || diskFallback) && saved.Disk.Length > 0 ? saved.Disk : now.Disk,
        };
    }
}
