namespace HidraAC.Core;

/// <summary>Regras puras da protecao do proprio Hidra (v1.3.0 do app).</summary>
public static class SelfModuleRules
{
    /// <summary>
    /// Assinantes aceitos para DLL dentro do Hidra (Microsoft, antivirus, drivers de video), JA NORMALIZADOS
    /// (NormalizeSigner): comparacao por IGUALDADE, nunca por trecho ("Microsoft Cheats Ltd" nao passa).
    /// </summary>
    public static readonly string[] TrustedSigners =
    {
        "microsoft", "microsoft windows", "microsoft windows publisher", "microsoft windows catálogo", "net",
        "nvidia", "advanced micro devices", "amd", "intel",
        "avast software", "avast", "avg technologies", "gen digital", "nortonlifelock", "symantec",
        "kaspersky lab", "kaspersky", "eset", "bitdefender", "mcafee", "trend micro", "sophos", "malwarebytes",
        "avira operations", "avira", "webroot", "panda security", "f secure", "g data software", "g data cyberdefense",
        "check point software technologies", "crowdstrike", "sentinelone", "sentinel labs", "cylance", "blackberry",
        "carbon black", "vmware", "emsisoft", "comodo security solutions", "trellix", "musarubra us", "withsecure",
    };

    private static readonly HashSet<string> LegalSuffixes = new(StringComparer.Ordinal)
    {
        "inc", "incorporated", "corporation", "corp", "co", "company", "llc", "ltd", "limited", "plc", "gmbh", "ag", "kg",
        "sa", "sl", "srl", "sro", "spol", "s", "r", "o", "oyj", "ab", "as", "jsc", "ao", "bv", "nv", "pty", "kk",
    };

    /// <summary>"AVAST Software s.r.o." -> "avast software"; "Microsoft Corporation" -> "microsoft"; ".NET" -> "net".</summary>
    public static string NormalizeSigner(string? signer)
    {
        var chars = (signer ?? "").ToLowerInvariant().Select(c => char.IsLetterOrDigit(c) ? c : ' ').ToArray();
        var tokens = new string(chars).Split(' ', StringSplitOptions.RemoveEmptyEntries).Where(t => !LegalSuffixes.Contains(t));
        return string.Join(" ", tokens);
    }

    public static bool IsTrustedSigner(string? signer) => TrustedSigners.Contains(NormalizeSigner(signer), StringComparer.Ordinal);

    /// <summary>
    /// DLL suspeita no processo do Hidra: fora de C:\Windows\(System32|SysWOW64|WinSxS), fora das pastas do proprio
    /// app (exe e extracao do single-file) e sem assinatura valida de um assinante aceito.
    /// </summary>
    public static bool IsSuspicious(string path, string sigStatus, string signer, string windowsDir, IEnumerable<string> appDirs, string ownExe)
    {
        if (string.IsNullOrWhiteSpace(path)) return false;
        if (path.Equals(ownExe, StringComparison.OrdinalIgnoreCase)) return false;
        foreach (var sub in new[] { "System32", "SysWOW64", "WinSxS" })
            if (Under(path, Path.Combine(windowsDir, sub))) return false;
        if (appDirs.Any(d => !string.IsNullOrWhiteSpace(d) && Under(path, d))) return false;
        if (sigStatus == "valida" && IsTrustedSigner(signer)) return false; // ".NET" = certificado do runtime da Microsoft
        return true;
    }

    /// <summary>
    /// A pasta do exe entra nas pastas do app (DLL de la nao e estranha)? Single-file: nunca (nada e extraido). Build
    /// de pasta: so se for a pasta instalada em Arquivos de Programas (ou o build de teste); nunca Downloads, onde
    /// qualquer um poe um version.dll ao lado do exe (seguranca, 2026-12-06).
    /// </summary>
    public static bool ExemptExeDir(bool singleFile, bool testBuild, string exeDir, string installedDir)
    {
        if (singleFile || string.IsNullOrWhiteSpace(exeDir)) return false;
        if (testBuild) return true;
        try
        {
            return !string.IsNullOrWhiteSpace(installedDir)
                   && string.Equals(Path.GetFullPath(exeDir).TrimEnd('\\'), Path.GetFullPath(installedDir).TrimEnd('\\'), StringComparison.OrdinalIgnoreCase);
        }
        catch
        {
            return false;
        }
    }

    private static bool Under(string path, string dir) => path.StartsWith(dir.TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase);
}

/// <summary>DACL do processo do Hidra: SYSTEM e Administradores tudo; Everyone so consulta/espera.</summary>
public static class ProcessDacl
{
    public const uint ProcessAllAccess = 0x1FFFFF;
    public const uint QueryLimited = 0x1000, QueryInformation = 0x400, Synchronize = 0x100000, ReadControl = 0x20000;
    public const uint Terminate = 0x1, CreateThread = 0x2, VmOperation = 0x8, VmWrite = 0x20, SuspendResume = 0x800;

    /// <summary>Direitos de Everyone: sem TERMINATE, SUSPEND_RESUME, VM_WRITE, VM_OPERATION, CREATE_THREAD (nem VM_READ).</summary>
    public const uint EveryoneRights = QueryLimited | QueryInformation | Synchronize | ReadControl;

    /// <summary>"D:P" = protegida (nao herda). SY = SYSTEM, BA = Administradores, WD = Everyone.</summary>
    public static string Sddl() => $"D:P(A;;0x{ProcessAllAccess:X};;;SY)(A;;0x{ProcessAllAccess:X};;;BA)(A;;0x{EveryoneRights:X};;;WD)";

    public static bool EveryoneCan(uint right) => (EveryoneRights & right) == right;
}

/// <summary>Modo --guard: decide se abre o Hidra (sem janela, rapido).</summary>
public static class GuardRules
{
    /// <summary>Abre o Hidra so se ele NAO esta rodando e um jogo da politica esta aberto.</summary>
    public static bool ShouldLaunch(bool hidraRunning, Policy? policy, IEnumerable<string> runningProcessNames)
        => !hidraRunning && policy is not null
           && runningProcessNames.Any(n => policy.Games.Any(g => SignatureMatcher.IsGameExe(n, g)));

    /// <summary>Argumentos do Hidra normal aberto pela guarda: os mesmos sem --guard.</summary>
    public static IReadOnlyList<string> LaunchArgs(IEnumerable<string> args)
        => args.Where(a => !a.Equals("--guard", StringComparison.OrdinalIgnoreCase)).ToList();
}
