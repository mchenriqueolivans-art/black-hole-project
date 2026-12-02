namespace HidraAC.Core;

/// <summary>Regras puras das deteccoes por comportamento (v1.4).</summary>
public static class BehaviorRules
{
    /// <summary>Anti-cheats e protecoes de jogo que rodam elevados de proposito.</summary>
    public static readonly string[] AntiCheats =
    {
        "easyanticheat", "eac_launcher", "beservice", "battleye", "bedaisy", "vgc", "vgtray", "faceit", "esea",
        "ricochet", "nprotect", "gameguard", "xigncode", "mhyprot", "acesvc", "wellbia", "hidraac",
    };

    public static bool IsAntiCheat(string processName)
        => AntiCheats.Any(a => processName.Contains(a, StringComparison.OrdinalIgnoreCase));

    /// <summary>MASQUERADE: nome conhecido fora das pastas esperadas OU sem a assinatura valida do fabricante.</summary>
    public static string? MasqueradeReason(MasqueradeRule rule, string path, string sigStatus, string signer)
    {
        if (rule.Paths.Count > 0 && !rule.Paths.Any(p => path.Contains(p.Trim(), StringComparison.OrdinalIgnoreCase)))
            return "fora da pasta esperada";
        if (!string.IsNullOrWhiteSpace(rule.Signer)
            && !(sigStatus == "valida" && signer.Contains(rule.Signer.Trim(), StringComparison.OrdinalIgnoreCase)))
            return sigStatus == "valida" ? $"assinado por {signer}, esperado {rule.Signer}" : $"sem a assinatura de {rule.Signer}";
        return null;
    }

    /// <summary>
    /// ELEVATED_PROCESS: processo da lista elevated_watch rodando elevado (medium; high sem assinatura), ou qualquer
    /// elevado sem assinatura valida fora de C:\Windows e Program Files (high). Hidra, jogo e anti-cheats ficam de fora.
    /// </summary>
    public static string? ElevatedSeverity(string processName, string path, string sigStatus, IEnumerable<string> watch,
        IEnumerable<string> trustedRoots, bool isGame, bool isSelf)
    {
        if (isSelf || isGame || IsAntiCheat(processName)) return null;
        var unsigned = sigStatus != "valida";
        var name = SignatureMatcher.StripExe(processName);
        if (watch.Any(w => SignatureMatcher.StripExe(w).Equals(name, StringComparison.OrdinalIgnoreCase)))
            return unsigned ? Severity.High : Severity.Medium;
        var outside = !trustedRoots.Any(r => path.StartsWith(r.TrimEnd('\\') + "\\",StringComparison.OrdinalIgnoreCase));
        return unsigned && outside && path.Length > 0 ? Severity.High : null;
    }

    /// <summary>INJECTOR_IMPORTS: high em Downloads/Desktop/Temp ou rodando; medium no resto.</summary>
    public static string InjectorSeverity(string source)
        => source is "downloads" or "desktop" or "temp" or "process" ? Severity.High : Severity.Medium;
}
