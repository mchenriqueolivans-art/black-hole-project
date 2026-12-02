namespace HidraAC.Core;

/// <summary>Comparacao da politica: trecho contido, sem diferenciar maiusculas.</summary>
public static class SignatureMatcher
{
    public static IEnumerable<Signature> Matches(string? text, IEnumerable<Signature>? signatures)
    {
        if (string.IsNullOrWhiteSpace(text) || signatures is null) yield break;
        foreach (var sig in signatures)
        {
            var m = sig?.Match?.Trim();
            if (string.IsNullOrEmpty(m)) continue;
            if (text.Contains(m, StringComparison.OrdinalIgnoreCase)) yield return sig!;
        }
    }

    /// <summary>Primeiro texto que bate (ex.: instance id OU nome do aparelho); cada assinatura no maximo uma vez.</summary>
    public static IEnumerable<Signature> MatchesAny(IEnumerable<string?> texts, IEnumerable<Signature>? signatures)
    {
        if (signatures is null) yield break;
        foreach (var sig in signatures)
        {
            if (texts.Any(t => Matches(t, new[] { sig }).Any())) yield return sig;
        }
    }

    /// <summary>A assinatura de trecho mais longo que bate (ex.: VID_2508&amp;PID_0032 ganha de VID_2508).</summary>
    public static Signature? BestMatch(IEnumerable<string?> texts, IEnumerable<Signature>? signatures)
        => MatchesAny(texts, signatures).OrderByDescending(s => s.Match.Length).FirstOrDefault();

    /// <summary>v1.1 module_allowlist: DLL cujo nome contem um dos trechos nunca gera achado.</summary>
    public static bool IsAllowlisted(string? moduleName, IEnumerable<string>? allowlist)
        => !string.IsNullOrWhiteSpace(moduleName) && allowlist is not null
           && allowlist.Any(a => !string.IsNullOrWhiteSpace(a) && moduleName.Contains(a.Trim(), StringComparison.OrdinalIgnoreCase));

    /// <summary>"Cheat.EXE" -> "Cheat". Nomes sem .exe ficam iguais.</summary>
    public static string StripExe(string? name)
    {
        var n = (name ?? "").Trim();
        return n.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? n[..^4] : n;
    }

    /// <summary>games[].exe compara o nome inteiro do processo (com ou sem .exe), sem diferenciar maiusculas.</summary>
    public static bool IsGameExe(string? processName, GameDef game)
        => !string.IsNullOrWhiteSpace(processName)
           && game.Exe.Any(e => string.Equals(StripExe(e), StripExe(processName), StringComparison.OrdinalIgnoreCase));

    /// <summary>Nome do arquivo no fim de um caminho com \ ou /.</summary>
    public static string FileName(string? path)
    {
        var p = (path ?? "").TrimEnd('\\', '/');
        var i = p.LastIndexOfAny(new[] { '\\', '/' });
        return i >= 0 ? p[(i + 1)..] : p;
    }

    public static bool InSuspiciousDir(string? path, IEnumerable<string> dirs, out string matchedDir)
    {
        matchedDir = "";
        if (string.IsNullOrWhiteSpace(path)) return false;
        foreach (var d in dirs)
        {
            if (!string.IsNullOrWhiteSpace(d) && path.Contains(d, StringComparison.OrdinalIgnoreCase))
            {
                matchedDir = d;
                return true;
            }
        }
        return false;
    }
}
