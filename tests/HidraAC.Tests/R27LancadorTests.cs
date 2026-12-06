using System.Diagnostics;
using HidraAC.Core;
using HidraAC.Platform;

/// <summary>
/// Seguranca (2026-12-06, 2a rodada): o profiler do .NET carrega antes do Main, entao as tarefas agendadas abrem o
/// Hidra pelo lancador nativo HidraAC-Iniciar.exe, que limpa o ambiente antes de criar o processo elevado.
/// </summary>
internal static class R27LancadorTests
{
    public static void Run(T t)
    {
        Regras(t);
        Tarefas(t);
        Gravacao(t);
        Fonte(t);
        LancadorDeVerdade(t);
    }

    private static void Regras(T t)
    {
        t.Group("Lancador: caminho e comando das tarefas");
        var inst = InstallRules.InstalledExe(@"C:\Program Files");
        var launcher = InstallRules.LauncherPath(inst);
        t.Eq(launcher, @"C:\Program Files\HidraAC\HidraAC-Iniciar.exe", "lancador fica ao lado do exe instalado");
        t.Eq(InstallRules.TaskCommand(inst, launcherReady: true, testBuild: false), launcher, "com lancador: as tarefas abrem o lancador");
        t.Eq(InstallRules.TaskCommand(inst, launcherReady: false, testBuild: false), inst, "pacote sem lancador: abre o exe como antes");
        t.Eq(InstallRules.TaskCommand(@"C:\dev\HidraAC.exe", launcherReady: true, testBuild: true), @"C:\dev\HidraAC.exe", "build de teste: sempre o exe");
    }

    private static void Tarefas(T t)
    {
        t.Group("Lancador: tarefas antigas migram (e voltam se o lancador faltar)");
        var inst = InstallRules.InstalledExe(@"C:\Program Files");
        var launcher = InstallRules.LauncherPath(inst);
        const string user = @"PC\jogador";
        var oldMain = AutostartTask.BuildXml(inst, "", user);
        var oldGuard = AutostartTask.BuildGuardXml(inst, "", user, new DateTime(2026, 12, 6, 10, 0, 0));
        t.True(AutostartTask.NeedsUpdate(oldMain, launcher, ""), "tarefa \"Hidra AC\" que abria o HidraAC.exe direto: recria para o lancador");
        t.True(AutostartTask.NeedsUpdate(oldGuard, launcher, "--guard"), "tarefa \"Hidra AC Guarda\" antiga: recria para o lancador");
        var newMain = AutostartTask.BuildXml(launcher, "", user);
        var newGuard = AutostartTask.BuildGuardXml(launcher, "", user, new DateTime(2026, 12, 6, 10, 0, 0));
        t.False(AutostartTask.NeedsUpdate(newMain, launcher, ""), "ja aponta para o lancador: nao recria");
        t.False(AutostartTask.NeedsUpdate(newGuard, launcher, "--guard"), "guarda ja no lancador: nao recria");
        t.True(AutostartTask.NeedsUpdate(newMain, inst, ""), "lancador sumiu (pacote sem ele): volta para o exe");
        t.True(newGuard.Contains("<Command>\"C:\\Program Files\\HidraAC\\HidraAC-Iniciar.exe\"</Command>") && newGuard.Contains("<Arguments>--guard</Arguments>"),
            "guarda: lancador entre aspas com --guard repassado");
        t.True(newMain.Contains("<RunLevel>HighestAvailable</RunLevel>") && newMain.Contains("<LogonType>InteractiveToken</LogonType>"), "mesma conta e mesmo nivel de antes");
        var server = AutostartTask.BuildXml(launcher, "--server \"https://x.y\"", user);
        t.False(AutostartTask.NeedsUpdate(server, launcher, "--server \"https://x.y\""), "servidor proprio: argumentos vao para o lancador");
    }

    private static void Gravacao(T t)
    {
        t.Group("Lancador: o Hidra instalado grava o lancador embutido ao lado do exe");
        var tmp = Path.Combine(Path.GetTempPath(), "hidra-r27-" + Guid.NewGuid().ToString("N"));
        try
        {
            var dir = Path.Combine(tmp, "HidraAC");
            Directory.CreateDirectory(dir);
            var exe = Path.Combine(dir, "HidraAC.exe");
            File.WriteAllText(exe, "exe");
            var path = Path.Combine(dir, InstallRules.LauncherName);

            t.True(Launcher.Prepare(exe, null) is null && !File.Exists(path), "pacote sem lancador e nada na pasta: tarefas abrem o exe");
            var v1 = new byte[] { (byte)'M', (byte)'Z', 1, 2, 3 };
            t.Eq(Launcher.Prepare(exe, v1), path, "lancador embutido: gravado e usado");
            t.True(File.ReadAllBytes(path).AsSpan().SequenceEqual(v1), "conteudo = o embutido");
            var stamp = new DateTime(2020, 1, 1, 0, 0, 0, DateTimeKind.Utc);
            File.SetLastWriteTimeUtc(path, stamp);
            t.Eq(Launcher.Prepare(exe, v1), path, "mesmo conteudo: usa");
            t.Eq(File.GetLastWriteTimeUtc(path), stamp, "mesmo conteudo: nao regrava");
            var v2 = new byte[] { (byte)'M', (byte)'Z', 9, 9 };
            t.Eq(Launcher.Prepare(exe, v2), path, "versao nova do lancador: troca");
            t.True(File.ReadAllBytes(path).AsSpan().SequenceEqual(v2) && !File.Exists(path + ".novo"), "trocado sem sobrar o .novo");
            t.Eq(Launcher.Prepare(exe, null), path, "pacote sem lancador mas ele ja esta la: usa o que esta");

            using (new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read)) // lancador aberto (em uso)
                t.Eq(Launcher.Prepare(exe, v1), path, "nao deu para trocar (em uso): usa o que ja estava");
            t.False(File.Exists(path + ".novo"), "temporario apagado");

            var target = Path.Combine(tmp, "alvo");
            var link = Path.Combine(tmp, "link");
            Directory.CreateDirectory(target);
            File.WriteAllText(Path.Combine(target, "HidraAC.exe"), "exe");
            Mklink($"/J \"{link}\" \"{target}\"");
            if (Directory.Exists(link) && DataDirGuard.IsReparsePoint(link))
            {
                t.True(Launcher.Prepare(Path.Combine(link, "HidraAC.exe"), v1) is null, "pasta do exe e um link: nao grava nem usa");
                t.False(File.Exists(Path.Combine(target, InstallRules.LauncherName)), "nada gravado no alvo do link");
            }
            else t.True(true, "mklink /J indisponivel: pulado");
            t.True(Launcher.Prepare(Path.Combine(tmp, "nao-existe", "HidraAC.exe"), v1) is null, "pasta que nao existe: null");
        }
        finally
        {
            try { Directory.Delete(tmp, true); } catch { /* ignora */ }
        }

        var embedded = Launcher.Embedded();
        var built = FindUp(Path.Combine("launcher", "bin", InstallRules.LauncherName));
        if (embedded is not null)
            t.True(embedded.Length > 1024 && embedded[0] == (byte)'M' && embedded[1] == (byte)'Z', "lancador embutido neste build e um exe");
        else t.True(built is null, "sem launcher/bin/HidraAC-Iniciar.exe no build: nada embutido (tarefas como antes)");
    }

    private static void Fonte(T t)
    {
        t.Group("Lancador: o que o launcher.c faz");
        var c = ReadUp(Path.Combine("launcher", "launcher.c"));
        foreach (var prefix in new[] { "L\"CORECLR_\"", "L\"COREHOST_\"", "L\"DOTNET_\"", "L\"COMPLUS_\"", "L\"COR_ENABLE_PROFILING\"", "L\"COR_PROFILER\"" })
            t.True(c.Contains(prefix), "limpa " + prefix);
        t.True(c.Contains("_wcsnicmp"), "sem diferenciar maiusculas");
        t.True(c.Contains("SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_SYSTEM32)"), "DLLs so do System32");
        t.True(c.Contains("L\"HidraAC.exe\"") && c.Contains("CreateProcessW(target, line"), "abre o HidraAC.exe da mesma pasta pelo caminho absoluto");
        t.True(c.Contains("CREATE_UNICODE_ENVIRONMENT, environment"), "com o ambiente limpo");
        t.True(c.Contains("L\"--guard\"") && c.Contains("if (!g_quiet) MessageBoxW"), "--guard nunca mostra janela de erro");
        var ps = ReadUp(Path.Combine("launcher", "build-launcher.ps1"));
        t.True(ps.Contains("/SUBSYSTEM:WINDOWS") && ps.Contains("/DEPENDENTLOADFLAG:0x800"), "subsistema GUI (sem console) e DLLs dependentes so do System32");
        t.True(ReadUp(Path.Combine("launcher", "launcher.manifest")).Contains("level=\"requireAdministrator\""), "lancador publicado pede administrador, igual ao exe");
        var csproj = ReadUp(Path.Combine("src", "HidraAC", "HidraAC.csproj"));
        t.True(csproj.Contains("launcher/bin/HidraAC-Iniciar.exe\" LogicalName=\"HidraAC.launcher.exe\""), "csproj embute o lancador no exe unico");
        var autostart = ReadUp(Path.Combine("src", "HidraAC", "Platform", "Autostart.cs"));
        t.True(autostart.Contains("Launcher.Prepare(exe)") && autostart.Contains("AutostartTask.BuildGuardXml(command"), "Autostart usa o lancador nas duas tarefas");
    }

    /// <summary>Compila a variante de teste (asInvoker + filho falso) e confere o ambiente que chega no "HidraAC.exe".</summary>
    private static void LancadorDeVerdade(T t)
    {
        t.Group("Lancador: rodando de verdade (variante de teste, sem administrador)");
        var script = FindUp(Path.Combine("launcher", "build-launcher.ps1"));
        var vs = Directory.Exists(@"C:\Program Files\Microsoft Visual Studio\2022")
                 && Directory.GetFiles(@"C:\Program Files\Microsoft Visual Studio\2022", "vcvars64.bat", SearchOption.AllDirectories).Length > 0;
        if (script is null || !vs)
        {
            t.True(true, "Visual Studio 2022 (MSVC) indisponivel: pulado");
            return;
        }
        var tmp = Path.Combine(Path.GetTempPath(), "hidra-r27run-" + Guid.NewGuid().ToString("N"));
        try
        {
            var build = Run(Path.Combine(Environment.SystemDirectory, @"WindowsPowerShell\v1.0\powershell.exe"),
                new[] { "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, "-Test", "-OutputDirectory", tmp }, null, 240000);
            var launcher = Path.Combine(tmp, InstallRules.LauncherName);
            if (build != 0 || !File.Exists(launcher))
            {
                t.True(false, $"build de teste do lancador falhou (codigo {build})");
                return;
            }
            var output = Path.Combine(tmp, "saida.txt");
            var env = new Dictionary<string, string>
            {
                ["HIDRA_TESTE_SAIDA"] = output,
                ["CORECLR_ENABLE_PROFILING"] = "1",
                ["CORECLR_PROFILER"] = "{00000000-0000-0000-0000-000000000001}",
                ["CORECLR_PROFILER_PATH_64"] = @"C:\Users\x\AppData\Local\p.dll",
                ["coreclr_enable_notification_profilers"] = "1",
                ["COR_ENABLE_PROFILING"] = "1",
                ["COR_PROFILER_PATH"] = @"C:\q.dll",
                ["DOTNET_STARTUP_HOOKS"] = @"C:\h.dll",
                ["COMPlus_AltJit"] = "*",
                ["COREHOST_TRACEFILE"] = @"C:\Windows\t.txt",
                ["HIDRA_TESTE_FICA"] = "sim",
                ["COR_OUTRA"] = "fica",
            };
            var code = Run(launcher, new[] { "--guard", "--server", "https://a b.c" }, env, 15000);
            t.Eq(code, 0, "lancador saiu 0 (nao espera o Hidra)");
            for (var i = 0; i < 100 && !File.Exists(output); i++) Thread.Sleep(100);
            Thread.Sleep(200);
            var lines = File.Exists(output) ? File.ReadAllLines(output) : Array.Empty<string>();
            t.True(lines.Length > 0, "o \"HidraAC.exe\" da mesma pasta abriu");
            var cmd = lines.FirstOrDefault(l => l.StartsWith("CMD=", StringComparison.Ordinal)) ?? "";
            t.Eq(cmd, "CMD=\"" + Path.Combine(tmp, "HidraAC.exe") + "\" --guard --server \"https://a b.c\"", "linha de comando repassada como veio");
            var vars = lines.Where(l => l.StartsWith("ENV=", StringComparison.Ordinal)).Select(l => l[4..]).ToList();
            var bad = vars.Where(v => new[] { "CORECLR_", "COREHOST_", "DOTNET_", "COMPLUS_", "COR_ENABLE_PROFILING", "COR_PROFILER" }
                .Any(p => v.StartsWith(p, StringComparison.OrdinalIgnoreCase))).ToList();
            t.Eq(bad.Count, 0, "nenhuma variavel do runtime chega no Hidra" + (bad.Count > 0 ? ": " + string.Join(", ", bad.Select(b => b.Split('=')[0])) : ""));
            t.True(vars.Contains("HIDRA_TESTE_FICA=sim") && vars.Contains("COR_OUTRA=fica"), "o resto do ambiente fica");

            File.Delete(Path.Combine(tmp, "HidraAC.exe"));
            t.Eq(Run(launcher, new[] { "--guard" }, env, 15000), 2, "sem o HidraAC.exe ao lado: sai 2, sem janela (--guard)");
        }
        finally
        {
            try { Directory.Delete(tmp, true); } catch { /* ignora */ }
        }
    }

    private static int Run(string file, IEnumerable<string> args, Dictionary<string, string>? env, int timeoutMs)
    {
        var psi = new ProcessStartInfo(file) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true };
        foreach (var a in args) psi.ArgumentList.Add(a);
        if (env is not null) foreach (var (k, v) in env) psi.Environment[k] = v;
        using var p = Process.Start(psi)!;
        var o = p.StandardOutput.ReadToEndAsync();
        var e = p.StandardError.ReadToEndAsync();
        if (!p.WaitForExit(timeoutMs))
        {
            try { p.Kill(true); } catch { /* ignora */ }
            return -1;
        }
        _ = o.Result + e.Result;
        return p.ExitCode;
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

    private static string ReadUp(string relative) => FindUp(relative) is { } p ? File.ReadAllText(p) : "";

    private static string? FindUp(string relative)
    {
        for (var d = new DirectoryInfo(AppContext.BaseDirectory); d is not null; d = d.Parent)
        {
            var p = Path.Combine(d.FullName, relative);
            if (File.Exists(p)) return p;
        }
        return null;
    }
}
