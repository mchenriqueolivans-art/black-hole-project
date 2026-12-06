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
        PastaDeDados(t);
        LogSemLink(t);
        ModoSingleFile(t);
    }

    private static void ModoSingleFile(T t)
    {
        t.Group("Seguranca: HidraAC.dll ao lado do exe nao muda o modo");
        t.False(HidraAC.BuildInfo.SingleFile, "build de pasta (dotnet build/testes): SingleFile = false pela constante");
        var hidraDll = Path.Combine(AppContext.BaseDirectory, "HidraAC.dll");
        t.True(File.Exists(hidraDll), "(aqui existe HidraAC.dll ao lado: antes isso decidia o modo)");
        var csproj = File.ReadAllText(FindUp(Path.Combine("src", "HidraAC", "HidraAC.csproj")) ?? "");
        var singleGroup = csproj.IndexOf("Condition=\"'$(PublishSingleFile)' == 'true'\"", StringComparison.Ordinal);
        t.True(singleGroup >= 0 && csproj.IndexOf("HIDRA_SINGLE_FILE", singleGroup, StringComparison.Ordinal) > singleGroup,
            "csproj: PublishSingleFile liga HIDRA_SINGLE_FILE");
        var installedDir = @"C:\Program Files\HidraAC";
        t.False(SelfModuleRules.ExemptExeDir(true, false, installedDir, installedDir), "single-file: nenhuma pasta isenta");
        t.True(SelfModuleRules.ExemptExeDir(false, false, @"c:\program files\hidraac\", installedDir), "build de pasta instalado: isenta a pasta instalada");
        t.False(SelfModuleRules.ExemptExeDir(false, false, @"C:\Users\a\Downloads", installedDir), "Downloads nunca e isenta (version.dll plantado vira SELF_TAMPER)");
        t.False(SelfModuleRules.ExemptExeDir(false, false, @"C:\Program Files\HidraAC2", installedDir), "pasta vizinha nao");
        t.True(SelfModuleRules.ExemptExeDir(false, true, @"C:\dev\bin", installedDir), "build de teste: a pasta do exe");
        var inst = InstallRules.InstalledExe(@"C:\Program Files");
        t.True(InstallRules.TaskTargetOk(inst, inst, false) && InstallRules.TaskTargetOk(@"c:\program files\hidraac\HIDRAAC.EXE", inst, false), "tarefa so para o exe instalado");
        t.False(InstallRules.TaskTargetOk(@"C:\Users\a\Downloads\HidraAC.exe", inst, false), "exe em Downloads: nao cria tarefa elevada");
        t.False(InstallRules.TaskTargetOk(null, inst, false) || InstallRules.TaskTargetOk("", inst, false), "caminho desconhecido: nao cria");
        t.True(InstallRules.TaskTargetOk(@"C:\dev\bin\HidraAC.exe", inst, true), "build de teste: pode");
    }

    private static string? FindUp(string relative)
    {
        for (var d = new DirectoryInfo(AppContext.BaseDirectory); d is not null; d = d.Parent)
        {
            var p = Path.Combine(d.FullName, relative);
            if (File.Exists(p)) return p;
        }
        return null;
    }

    private static void PastaDeDados(T t)
    {
        t.Group("Seguranca: pasta de dados plantada por usuario comum");
        t.True(DataDirRules.IsTrustedOwner("S-1-5-32-544") && DataDirRules.IsTrustedOwner("S-1-5-18"), "Administradores e SYSTEM: dono aceito");
        t.False(DataDirRules.IsTrustedOwner("S-1-5-21-1-2-3-1001") || DataDirRules.IsTrustedOwner(null) || DataDirRules.IsTrustedOwner(""), "usuario comum ou dono ilegivel: nao");
        t.Eq(DataDirRules.Decide(true, false, true, false, trustedOwner: false), DataDirAction.Quarantine, "existe com dono de usuario + elevado: tira do caminho e recria");
        t.Eq(DataDirRules.Decide(true, false, true, false, trustedOwner: true), DataDirAction.Use, "dono Administradores: usa");
        t.Eq(DataDirRules.Decide(true, false, false, false, trustedOwner: false), DataDirAction.Use, "sem admin nao da para corrigir: usa como antes");
        t.Eq(DataDirRules.Decide(true, true, true, false, trustedOwner: false), DataDirAction.Refuse, "link continua recusado");
        t.Eq(DataDirRules.Decide(false, false, true, false, trustedOwner: false), DataDirAction.Create, "nao existe: cria");
        t.Eq(DataDirRules.QuarantinePath(@"C:\ProgramData\HidraAC\", 638000000000000000), @"C:\ProgramData\HidraAC.suspeita-638000000000000000", "nome da pasta tirada do caminho");
        var child = DataDirGuard.ChildAcl(isDirectory: true);
        t.True(child.GetOwner(typeof(System.Security.Principal.SecurityIdentifier))?.Value == "S-1-5-32-544" && !child.AreAccessRulesProtected,
            "subpasta: dono Administradores e herda da pasta");
        var childFile = DataDirGuard.ChildAcl(isDirectory: false);
        t.True(childFile is System.Security.AccessControl.FileSecurity && childFile.GetOwner(typeof(System.Security.Principal.SecurityIdentifier))?.Value == "S-1-5-32-544",
            "arquivo: dono Administradores");

        var tmp = Path.Combine(Path.GetTempPath(), "hidra-r26-" + Guid.NewGuid().ToString("N"));
        try
        {
            var root = Path.Combine(tmp, "HidraAC");
            Directory.CreateDirectory(Path.Combine(root, "logs"));
            File.WriteAllText(Path.Combine(root, "logs", "x.log"), "x");
            t.True(DataDirGuard.OwnerSid(root) is { Length: > 0 }, "le o dono da pasta");
            t.True(DataDirGuard.OwnerSid(Path.Combine(tmp, "nao-existe")) is null, "pasta que nao existe: dono desconhecido");
            var aside = DataDirGuard.MoveAside(root, 42);
            t.Eq(aside, root + ".suspeita-42", "movida para HidraAC.suspeita-<ticks>");
            t.True(!Directory.Exists(root) && File.Exists(Path.Combine(root + ".suspeita-42", "logs", "x.log")), "conteudo antigo fica so na pasta suspeita");
            t.True(DataDirGuard.MoveAside(root, 43) is null, "nada para mover: null (nao usa a pasta)");
        }
        finally
        {
            try { Directory.Delete(tmp, true); } catch { /* ignora */ }
        }
    }

    private static void LogSemLink(T t)
    {
        t.Group("Seguranca: log do Hidra nunca segue junction/symlink");
        var tmp = Path.Combine(Path.GetTempPath(), "hidra-r26log-" + Guid.NewGuid().ToString("N"));
        try
        {
            var target = Path.Combine(tmp, "alvo");
            var link = Path.Combine(tmp, "logs-link");
            Directory.CreateDirectory(target);
            Mklink($"/J \"{link}\" \"{target}\"");
            if (Directory.Exists(link) && DataDirGuard.IsReparsePoint(link))
            {
                Log.Init(link);
                Log.Info("nao pode chegar no alvo");
                t.Eq(Directory.GetFiles(target).Length, 0, "pasta do log e junction: nada gravado no alvo");
            }
            else
            {
                t.True(true, "mklink /J indisponivel: pulado");
            }

            var logs = Path.Combine(tmp, "logs");
            Directory.CreateDirectory(logs);
            for (var d = 1; d <= 9; d++) File.WriteAllText(Path.Combine(logs, $"hidra-2020010{d}.log"), "velho");
            var victim = Path.Combine(target, "vitima.txt");
            File.WriteAllText(victim, "nao apagar");
            Mklink($"\"{Path.Combine(logs, "hidra-20200100.log")}\" \"{victim}\""); // symlink de arquivo (precisa de modo desenvolvedor/admin)
            var fileLink = File.Exists(Path.Combine(logs, "hidra-20200100.log")) && DataDirGuard.IsReparsePoint(Path.Combine(logs, "hidra-20200100.log"));
            Log.Init(logs);
            Log.Info("linha de hoje");
            var today = Path.Combine(logs, $"hidra-{DateTime.Now:yyyyMMdd}.log");
            t.True(File.Exists(today) && File.ReadAllText(today).Contains("linha de hoje"), "pasta comum: grava o log do dia");
            t.False(File.Exists(Path.Combine(logs, "hidra-20200101.log")), "poda: os mais velhos que os 7 recentes saem");
            t.True(File.Exists(Path.Combine(logs, "hidra-20200109.log")), "poda: os recentes ficam");
            if (fileLink)
                t.True(File.Exists(Path.Combine(logs, "hidra-20200100.log")) && File.ReadAllText(victim) == "nao apagar",
                    "symlink com nome de log: a poda pula (nem o link nem o alvo sao mexidos)");
            else t.True(File.Exists(victim), "symlink de arquivo indisponivel: pulado");
        }
        finally
        {
            Log.Reset();
            try { Directory.Delete(tmp, true); } catch { /* ignora */ }
        }
    }

    private static void Mklink(string args)
    {
        try
        {
            using var p = Process.Start(new ProcessStartInfo("cmd.exe", "/c mklink " + args)
            { CreateNoWindow = true, UseShellExecute = false, RedirectStandardOutput = true, RedirectStandardError = true });
            p?.WaitForExit(5000);
        }
        catch
        {
            // sem mklink: o teste pula
        }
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

        Environment.SetEnvironmentVariable("CORECLR_PROFILER", "{teste-hidra}"); // so neste processo de teste
        try
        {
            t.True(RuntimeEnvGuard.SuspiciousEverywhere().Contains("CORECLR_PROFILER"), "varredura acha a variavel no processo");
        }
        finally
        {
            Environment.SetEnvironmentVariable("CORECLR_PROFILER", null);
        }
        t.False(RuntimeEnvGuard.StartedClean(), "testes nao foram reabertos limpos");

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
