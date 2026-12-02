namespace HidraAC.Core;

/// <summary>
/// App 1.9.1 (dono, 2026-12-02: arquivo "Cheater Xiater Hacker" em Downloads passou batido porque so programas
/// eram olhados). Nome de QUALQUER arquivo ou pasta em Downloads/Area de Trabalho contra signatures.file_names.
/// Palavra inteira ("esp" nao pega "espanhol"); com 6+ letras tambem dentro de outra palavra ("XiaterHack" pega
/// "xiater"). "Anti-cheat"/"ant cheat" nao conta (o proprio Hidra se chama assim). Nome e facil de trocar: e pista
/// para a staff, nunca prova.
/// </summary>
public static class FileNameRules
{
    public const int MaxFindings = 20;
    public const int Depth = 2;

    private static readonly string[] Ignore = { "anti cheat", "anticheat", "ant cheat", "antcheat", "anti xiter", "ant xiter", "anti xiater", "ant xiater" };

    /// <summary>Minusculas, sem extensao, so letras/digitos separados por um espaco.</summary>
    public static string Normalize(string? name, bool stripExtension)
    {
        var n = (name ?? "").Trim();
        if (stripExtension)
        {
            var dot = n.LastIndexOf('.');
            if (dot > 0 && n.Length - dot <= 6) n = n[..dot];
        }
        var sb = new System.Text.StringBuilder(n.Length);
        var space = true;
        foreach (var ch in n.ToLowerInvariant())
        {
            if (char.IsLetterOrDigit(ch)) { sb.Append(ch); space = false; }
            else if (!space) { sb.Append(' '); space = true; }
        }
        var s = sb.ToString().Trim();
        foreach (var ig in Ignore) s = (" " + s + " ").Replace(" " + ig + " ", " ").Trim();
        return s;
    }

    public static Signature? Match(string? name, IEnumerable<Signature>? signatures, bool isFile = true)
    {
        if (signatures is null) return null;
        var norm = Normalize(name, isFile);
        if (norm.Length == 0) return null;
        var padded = " " + norm + " ";
        var joined = norm.Replace(" ", "");
        Signature? best = null;
        foreach (var sig in signatures)
        {
            var kw = Normalize(sig?.Match, false);
            if (kw.Length < 3) continue;
            var hit = padded.Contains(" " + kw + " ", StringComparison.Ordinal)
                      || (kw.Length >= 6 && !kw.Contains(' ') && joined.Contains(kw, StringComparison.Ordinal));
            if (!hit) continue;
            if (best is null || Severity.Rank(sig!.Severity) > Severity.Rank(best.Severity)) best = sig;
        }
        return best;
    }
}
