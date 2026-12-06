using System.Collections;
using System.Diagnostics;
using System.Text.Json;
using HidraAC.Core;
using HidraAC.Platform;

/// <summary>Correcoes de seguranca (auditoria, 2026-12-06): ambiente do .NET, pasta de dados/log, modo single-file.</summary>
internal static class R26SegurancaTests
{
    public static void Run(T t)
    {
        AmbienteDotnet(t);
    }

    private static void AmbienteDotnet(T t)
    {
        t.Group("Seguranca: profiler/startup hook do .NET no Hidra elevado");
        t.True(RuntimeEnvRules.IsTampering("CORECLR_ENABLE_PROFILING", "1"), "profiler do CoreCLR ligado");
        t.True(RuntimeEnvRules.IsTampering("CORECLR_PROFILER_PATH_64", @"C:\Users\x\AppData\Local\p.dll"), "caminho da DLL do profiler");
        t.True(RuntimeEnvRules.IsTampering("coreclr_profiler", "{GUID}"), "nome em minusculas tambem conta");
        t.True(RuntimeEnvRules.IsTampering("COR_ENABLE_PROFILING", "1") && RuntimeEnvRules.IsTampering("COR_PROFILER_PATH", "x.dll"), "profiler antigo (COR_)");
        t.True(RuntimeEnvRules.IsTampering("DOTNET_STARTUP_HOOKS", @"C:\Users\x\h.dll"), "startup hook");
        t.True(RuntimeEnvRules.IsTampering("COMPlus_JitName", "evil.dll") && RuntimeEnvRules.IsTampering("DOTNET_GCName", "gc.dll"), "JIT/GC de outra DLL");
        t.True(RuntimeEnvRules.IsTampering("DOTNET_DiagnosticPorts", "x") && RuntimeEnvRules.IsTampering("DOTNET_DbgMiniDumpName", @"C:\Windows\x"), "porta de diagnostico e dump em qualquer lugar");
        t.False(RuntimeEnvRules.IsTampering("CORECLR_ENABLE_PROFILING", "0"), "\"0\" desliga: nao conta");
        t.False(RuntimeEnvRules.IsTampering("DOTNET_STARTUP_HOOKS", ""), "vazia nao conta");
        t.False(RuntimeEnvRules.IsTampering("DOTNET_ROOT", @"C:\Program Files\dotnet"), "DOTNET_ROOT de quem programa: ok");
        t.False(RuntimeEnvRules.IsTampering("DOTNET_CLI_TELEMETRY_OPTOUT", "1") || RuntimeEnvRules.IsTampering("DOTNET_NOLOGO", "1"), "telemetria/nologo do SDK: ok");
        t.False(RuntimeEnvRules.IsTampering("COMPlus_TieredPGO", "1"), "ajuste de desempenho comum: ok");
        t.False(RuntimeEnvRules.IsTampering("PATH", "x") || RuntimeEnvRules.IsTampering(null, "1"), "outras variaveis");

        var env = new Hashtable
        {
            ["PATH"] = @"C:\Windows",
            ["DOTNET_ROOT"] = @"C:\Program Files\dotnet",
            ["CORECLR_PROFILER"] = "{1}",
            ["DOTNET_STARTUP_HOOKS"] = @"C:\h.dll",
            ["CORECLR_ENABLE_PROFILING"] = "0",
        };
        t.Eq(string.Join(",", RuntimeEnvRules.Tampering(env)), "CORECLR_PROFILER,DOTNET_STARTUP_HOOKS", "lista so as adulteradas, em ordem");
        t.Eq(RuntimeEnvRules.Tampering(null).Count, 0, "sem ambiente");

        t.Eq(RuntimeEnvRules.Decide(elevated: true, tampered: true, alreadyCleaned: false), RuntimeEnvAction.RelaunchClean, "elevado + adulterado: reabre limpo");
        t.Eq(RuntimeEnvRules.Decide(elevated: true, tampered: true, alreadyCleaned: true), RuntimeEnvAction.Exit, "ja reaberto e continua: sai (sem laco)");
        t.Eq(RuntimeEnvRules.Decide(elevated: true, tampered: false, alreadyCleaned: false), RuntimeEnvAction.Continue, "ambiente limpo: segue");
        t.Eq(RuntimeEnvRules.Decide(elevated: false, tampered: true, alreadyCleaned: false), RuntimeEnvAction.Continue, "sem admin: segue (a reabertura elevada confere)");
        t.Eq(string.Join(" ", RuntimeEnvRules.CleanArgs(new[] { "--guard", "--ambiente-limpo", "--server=x" })), "--guard --server=x --ambiente-limpo",
            "reabre com os mesmos argumentos + --ambiente-limpo uma vez");
        t.True(RuntimeEnvRules.HasCleanFlag(new[] { "--guard", " --AMBIENTE-LIMPO " }) && !RuntimeEnvRules.HasCleanFlag(new[] { "--guard" }), "marca de reaberto limpo");
        t.True(CliOptions.Parse(new[] { "--ambiente-limpo", "--guard" }).Guard, "a marca nao atrapalha os outros argumentos");

        t.True(RuntimeEnvRules.ShouldStrip("CORECLR_PROFILER") && RuntimeEnvRules.ShouldStrip("COR_PROFILER") && RuntimeEnvRules.ShouldStrip("DOTNET_ROOT")
            && RuntimeEnvRules.ShouldStrip("complus_x"), "reabertura tira tudo do runtime");
        t.False(RuntimeEnvRules.ShouldStrip("PATH") || RuntimeEnvRules.ShouldStrip("CORE") || RuntimeEnvRules.ShouldStrip("COR_X"), "o resto fica");
        var psi = new ProcessStartInfo("x.exe");
        psi.Environment["CORECLR_PROFILER_PATH"] = "p.dll";
        psi.Environment["DOTNET_STARTUP_HOOKS"] = "h.dll";
        psi.Environment["HIDRA_TESTE_FICA"] = "1";
        RuntimeEnvGuard.StripRuntimeVars(psi);
        t.True(!psi.Environment.ContainsKey("CORECLR_PROFILER_PATH") && !psi.Environment.ContainsKey("DOTNET_STARTUP_HOOKS") && psi.Environment.ContainsKey("HIDRA_TESTE_FICA"),
            "processo filho sem as variaveis do runtime");

        var rc = Path.Combine(AppContext.BaseDirectory, "HidraAC.runtimeconfig.json");
        var hookOff = false;
        if (File.Exists(rc))
        {
            using var doc = JsonDocument.Parse(File.ReadAllText(rc));
            hookOff = doc.RootElement.GetProperty("runtimeOptions").TryGetProperty("configProperties", out var cp)
                      && cp.TryGetProperty("System.StartupHookProvider.IsSupported", out var v) && v.ValueKind == JsonValueKind.False;
        }
        t.True(hookOff, "HidraAC.runtimeconfig.json com System.StartupHookProvider.IsSupported = false (StartupHookSupport)");
    }
}
