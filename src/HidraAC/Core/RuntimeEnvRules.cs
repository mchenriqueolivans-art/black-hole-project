namespace HidraAC.Core;

public enum RuntimeEnvAction
{
    /// <summary>Ambiente limpo (ou sem administrador): segue.</summary>
    Continue,
    /// <summary>Elevado com variavel que carrega codigo no .NET: reabre sem elas (com --ambiente-limpo) e sai.</summary>
    RelaunchClean,
    /// <summary>Ja foi reaberto limpo e a variavel continua: sai sem rodar como administrador.</summary>
    Exit,
}

/// <summary>
/// Seguranca (2026-12-06): variaveis de ambiente do .NET que poem codigo de outra pessoa dentro do Hidra elevado
/// antes do Main (profiler do CLR, startup hook, JIT/GC alternativo) ou abrem porta de diagnostico / gravam arquivo
/// onde o atacante quiser. A tarefa agendada roda o Hidra elevado com o ambiente do usuario (HKCU\Environment), que
/// qualquer programa sem admin altera. StartupHookSupport=false no csproj ja desliga o DOTNET_STARTUP_HOOKS; o
/// profiler nao tem chave, entao o Hidra elevado que acha essas variaveis se reabre sem elas e o SelfCheck manda
/// SELF_TAMPER. Variaveis comuns de quem programa (DOTNET_ROOT, DOTNET_CLI_TELEMETRY_OPTOUT...) nao contam.
/// </summary>
public static class RuntimeEnvRules
{
    public const string CleanFlag = "--ambiente-limpo";

    private static readonly string[] KnobPrefixes = { "DOTNET_", "COMPlus_" };

    /// <summary>Configuracoes do runtime (depois de DOTNET_ ou COMPlus_) que carregam DLL, abrem diagnostico ou gravam arquivo.</summary>
    private static readonly HashSet<string> RiskyKnobs = new(StringComparer.OrdinalIgnoreCase)
    {
        "STARTUP_HOOKS", "AltJit", "AltJitName", "AltJitNgen", "AltJitOs", "JitName", "GCName", "GCPath",
        "DiagnosticPorts", "DefaultDiagnosticPortSuspend", "EnableEventPipe", "EventPipeOutputPath", "EventPipeConfig",
        "DbgEnableMiniDump", "DbgMiniDumpName", "JitStdOutFile",
    };

    /// <summary>Esta variavel (com este valor) poe codigo ou diagnostico no Hidra? Vazio ou "0" nao liga nada.</summary>
    public static bool IsTampering(string? name, string? value)
    {
        if (string.IsNullOrWhiteSpace(name) || string.IsNullOrWhiteSpace(value) || value.Trim() == "0") return false;
        var n = name.Trim();
        if (n.StartsWith("CORECLR_", StringComparison.OrdinalIgnoreCase)) return true; // profiler do .NET (DLL nativa)
        if (n.Equals("COR_ENABLE_PROFILING", StringComparison.OrdinalIgnoreCase) || n.StartsWith("COR_PROFILER", StringComparison.OrdinalIgnoreCase)) return true;
        foreach (var p in KnobPrefixes)
            if (n.StartsWith(p, StringComparison.OrdinalIgnoreCase)) return RiskyKnobs.Contains(n[p.Length..]);
        return false;
    }

    /// <summary>Nomes (em ordem, sem repetir) das variaveis adulteradas em 'env' (Environment.GetEnvironmentVariables()).</summary>
    public static List<string> Tampering(System.Collections.IDictionary? env)
    {
        var list = new List<string>();
        if (env is null) return list;
        foreach (System.Collections.DictionaryEntry e in env)
        {
            var name = e.Key as string;
            if (IsTampering(name, e.Value as string)) list.Add(name!.Trim());
        }
        return list.Distinct(StringComparer.OrdinalIgnoreCase).OrderBy(n => n, StringComparer.OrdinalIgnoreCase).ToList();
    }

    /// <summary>Tirar do ambiente ao reabrir limpo: tudo do runtime (o Hidra e autocontido, nao precisa de nenhuma).</summary>
    public static bool ShouldStrip(string? name)
    {
        var n = (name ?? "").Trim();
        return n.StartsWith("CORECLR_", StringComparison.OrdinalIgnoreCase)
               || n.StartsWith("COR_ENABLE_PROFILING", StringComparison.OrdinalIgnoreCase)
               || n.StartsWith("COR_PROFILER", StringComparison.OrdinalIgnoreCase)
               || KnobPrefixes.Any(p => n.StartsWith(p, StringComparison.OrdinalIgnoreCase));
    }

    public static RuntimeEnvAction Decide(bool elevated, bool tampered, bool alreadyCleaned)
    {
        if (!elevated || !tampered) return RuntimeEnvAction.Continue;
        return alreadyCleaned ? RuntimeEnvAction.Exit : RuntimeEnvAction.RelaunchClean;
    }

    public static bool HasCleanFlag(IEnumerable<string> args)
        => args.Any(a => a.Trim().Equals(CleanFlag, StringComparison.OrdinalIgnoreCase));

    /// <summary>Argumentos da reabertura limpa: os mesmos + --ambiente-limpo (uma vez so).</summary>
    public static IReadOnlyList<string> CleanArgs(IEnumerable<string> args)
        => args.Where(a => !a.Trim().Equals(CleanFlag, StringComparison.OrdinalIgnoreCase)).Append(CleanFlag).ToList();
}
