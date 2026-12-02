using System.Diagnostics;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text.Json;
using HidraAC;
using HidraAC.Core;
using HidraAC.Net;
using HidraAC.Platform;

/// <summary>Rodada 12, grupo D: seguranca do proprio app (instalacao, pasta de dados, servidor, trava, hooks).</summary>
internal static partial class R12Tests
{
    private static void GroupD(T t)
    {
        t.Group("D17: instalacao em Arquivos de Programas");
        var inst = InstallRules.InstalledExe(@"C:\Program Files");
        t.Eq(inst, @"C:\Program Files\HidraAC\HidraAC.exe", "destino");
        var v15 = new Version(1, 5, 0, 0);
        var v16 = new Version(1, 6, 0, 0);
        InstallAction D(string cur, bool admin = true, bool test = false, bool single = true, bool exists = true, Version? c = null, Version? i = null, bool same = true)
            => InstallRules.Decide(cur, inst, admin, test, single, exists, c ?? v16, i ?? v16, () => same);
        var dl = @"C:\Users\a\Downloads\HidraAC.exe";
        t.Eq(D(dl, exists: false), InstallAction.CopyAndRelaunch, "1a vez elevado de Downloads: copia e relanca");
        t.Eq(D(inst), InstallAction.RunHere, "ja rodando do instalado");
        t.Eq(D(@"c:\program files\hidraac\HIDRAAC.EXE"), InstallAction.RunHere, "mesmo caminho com outra caixa");
        t.Eq(D(dl, admin: false, exists: false), InstallAction.RunHere, "sem admin: nao instala");
        t.Eq(D(dl, test: true, exists: false), InstallAction.RunHere, "build de teste: nao instala");
        t.Eq(D(dl, single: false, exists: false), InstallAction.RunHere, "build de pasta (dev): nao instala");
        t.Eq(D(dl, c: v16, i: v15), InstallAction.CopyAndRelaunch, "versao nova atualiza o instalado");
        t.Eq(D(dl, c: v15, i: v16), InstallAction.RelaunchInstalled, "versao velha nunca rebaixa o instalado");
        t.Eq(D(dl, same: true), InstallAction.RelaunchInstalled, "mesma versao e mesmo conteudo: abre o instalado");
        t.Eq(D(dl, same: false), InstallAction.CopyAndRelaunch, "mesma versao, outro build: troca");

        var xml = AutostartTask.BuildXml(inst, "", "u");
        System.Xml.Linq.XNamespace ns = "http://schemas.microsoft.com/windows/2004/02/mit/task";
        t.Eq(System.Xml.Linq.XDocument.Parse(xml).Descendants(ns + "Command").Single().Value, "\"C:\\Program Files\\HidraAC\\HidraAC.exe\"", "tarefa com o comando entre aspas");
        t.False(AutostartTask.NeedsUpdate(xml, inst, ""), "tarefa certa: nao recria");
        t.True(AutostartTask.NeedsUpdate(xml.Replace("\"C:\\Program Files\\HidraAC\\HidraAC.exe\"", "C:\\Program Files\\HidraAC\\HidraAC.exe"), inst, ""), "tarefa antiga sem aspas: recria");

        var dll = typeof(Agent).Assembly.GetCustomAttribute<DefaultDllImportSearchPathsAttribute>();
        t.True(dll is not null && dll.Paths == DllImportSearchPath.System32, "[assembly: DefaultDllImportSearchPaths(System32)]");

        var tempDll = Path.Combine(Path.GetTempPath(), ".net", "HidraAC", "abc123", "evil.dll");
        t.True(SelfModuleRules.IsSuspicious(tempDll, "nenhuma", "", @"C:\Windows", Array.Empty<string>(), @"C:\Program Files\HidraAC\HidraAC.exe"),
            "DLL em %TEMP%\\.net\\HidraAC nao e mais isenta (nada e extraido)");
        t.True(SelfModuleRules.IsTrustedSigner("Microsoft Corporation") && SelfModuleRules.IsTrustedSigner("Microsoft Windows"), "Microsoft");
        t.True(SelfModuleRules.IsTrustedSigner("AVAST Software s.r.o.") && SelfModuleRules.IsTrustedSigner("ESET, spol. s r.o."), "antivirus com sufixo juridico");
        t.True(SelfModuleRules.IsTrustedSigner("NVIDIA Corporation") && SelfModuleRules.IsTrustedSigner("Advanced Micro Devices, Inc.") && SelfModuleRules.IsTrustedSigner(".NET"), "video e .NET");
        t.False(SelfModuleRules.IsTrustedSigner("Microsoft Cheats Ltd"), "\"Microsoft Cheats Ltd\" nao passa (antes passava por trecho)");
        t.False(SelfModuleRules.IsTrustedSigner("NotNVIDIA Corp"), "nome que contem NVIDIA nao passa");
        t.False(SelfModuleRules.IsTrustedSigner("AMD Hacks LLC"), "AMD + outra palavra nao passa");
        t.False(SelfModuleRules.IsSuspicious(@"C:\Program Files\ESET\x.dll", "valida", "ESET, spol. s r.o.", @"C:\Windows", Array.Empty<string>(), "x"), "DLL do antivirus assinada: ok");
        t.True(SelfModuleRules.IsSuspicious(@"C:\x\m.dll", "valida", "Microsoft Cheats Ltd", @"C:\Windows", Array.Empty<string>(), "x"), "assinante falso parecido: SELF_TAMPER");

        t.Group("D18: pasta de dados");
        t.Eq(DataDirRules.Decide(false, false, true, false), DataDirAction.Create, "nao existe + elevado: cria");
        t.Eq(DataDirRules.Decide(false, false, false, false), DataDirAction.Refuse, "nao existe + sem admin: NAO cria (usuario viraria dono)");
        t.Eq(DataDirRules.Decide(false, false, false, true), DataDirAction.Create, "build de teste sem admin: cria");
        t.Eq(DataDirRules.Decide(true, true, true, false), DataDirAction.Refuse, "reparse point: recusa");
        t.Eq(DataDirRules.Decide(true, false, false, false), DataDirAction.Use, "existe: usa");
        t.True(DataDirRules.IsUnder(@"C:\ProgramData\HidraAC\logs\x.log", @"C:\ProgramData\HidraAC"), "arquivo dentro");
        t.False(DataDirRules.IsUnder(@"C:\ProgramData\HidraAC2\x", @"C:\ProgramData\HidraAC"), "pasta vizinha fora");
        var sec = DataDirGuard.SecureAcl();
        t.True(sec.GetOwner(typeof(System.Security.Principal.SecurityIdentifier))?.Value == "S-1-5-32-544", "dono = Administradores");
        t.True(sec.AreAccessRulesProtected, "DACL protegida (nao herda do ProgramData)");
        var tmp = Path.Combine(Path.GetTempPath(), "hidra-r12d-" + Guid.NewGuid().ToString("N"));
        try
        {
            DataDirGuard.EnsureFor(Path.Combine(tmp, "sub", "a.json"));
            t.True(Directory.Exists(Path.Combine(tmp, "sub")), "fora da pasta de dados (teste): so cria");
            var target = Path.Combine(tmp, "alvo");
            var link = Path.Combine(tmp, "link");
            Directory.CreateDirectory(target);
            using (var p = Process.Start(new ProcessStartInfo("cmd.exe", $"/c mklink /J \"{link}\" \"{target}\"") { CreateNoWindow = true, UseShellExecute = false, RedirectStandardOutput = true }))
                p?.WaitForExit(5000);
            if (Directory.Exists(link))
            {
                t.True(DataDirGuard.IsReparsePoint(link), "junction detectada como reparse point");
                t.False(DataDirGuard.IsReparsePoint(target), "pasta comum nao e");
            }
            else
            {
                t.True(true, "mklink indisponivel: pulado");
            }
        }
        finally
        {
            try { Directory.Delete(tmp, true); } catch { /* ignora */ }
        }

        t.Group("D19: servidor oficial no build normal");
        bool Ok(string u) => ServerUrl.TryParse(u, false, out _, out _);
        t.True(Ok("https://blackholecup.com.br") && Ok("https://www.blackholecup.com.br/hidra"), "dominio oficial (https)");
        t.False(Ok("http://127.0.0.1:8911"), "build normal: http local recusado");
        t.False(Ok("https://evil.com"), "outro dominio recusado");
        t.False(Ok("https://blackholecup.com.br.evil.com"), "sufixo enganoso recusado");
        t.False(Ok("https://blackholecup.com.br:8443"), "outra porta recusada");
        t.False(Ok("http://blackholecup.com.br"), "http do dominio recusado");
        t.True(ServerUrl.TryParse("http://127.0.0.1:8911", true, out _, out _), "build de teste: http local aceito");
        t.Eq(BuildInfo.TestManifest ? true : !ServerUrl.TryParse("http://127.0.0.1:1", out _, out _), true, "a sobrecarga curta usa a regra do build atual");

        var sc = new SendCounters();
        sc.Note(SendCounters.Findings, 5, true);
        sc.Note(SendCounters.Findings, 3, false);
        sc.Note(SendCounters.Prints, 1, true);
        sc.Note("outro", 9, true);
        var snap = sc.Snapshot();
        t.True(snap[SendCounters.Findings].Sent == 8 && snap[SendCounters.Findings].Acked == 5, "achados: sent 8, acked 5");
        t.True(snap.Keys.OrderBy(k => k).SequenceEqual(new[] { "achados", "arquivos", "prints", "relatorios" }), "os 4 tipos, nada alem");
        var hb = new HeartbeatRequest { Seq = 1, BootId = "b", Counters = snap };
        using (var doc = JsonDocument.Parse(Json.Serialize(hb)))
        {
            var c = doc.RootElement.GetProperty("counters");
            t.Eq(c.GetProperty("achados").GetProperty("sent").GetInt64(), 8L, "heartbeat.counters.achados.sent");
            t.Eq(c.GetProperty("prints").GetProperty("acked").GetInt64(), 1L, "heartbeat.counters.prints.acked");
        }

        t.Group("D20: auto_fix_services so nos 8 obrigatorios");
        t.True(ServiceDefaults.CanAutoFix("SysMain") && ServiceDefaults.CanAutoFix("pcasvc"), "obrigatorios");
        t.False(ServiceDefaults.CanAutoFix("WinDefend") || ServiceDefaults.CanAutoFix("CDPUserSvc_*") || ServiceDefaults.CanAutoFix("bam"), "outros nao");
        var other = ServiceFixer.FixOne(new ServiceState("Spooler", "Spooler", true, false, "disabled") { ActualName = "Spooler" }, TimeSpan.FromSeconds(1));
        t.True(!other.Ok && other.Message.Contains("fora da lista"), "servico fora da lista: nem chama o sc.exe");

        t.Group("D21: trava solta ou o processo encerra");
        t.Eq(BanLockRules.KillAfter, TimeSpan.FromSeconds(2), "2 s");
        var killed = 0;
        BanLockRules.StartKillWatchdog(() => true, () => Interlocked.Increment(ref killed), TimeSpan.FromMilliseconds(50)).Join(2000);
        t.Eq(killed, 1, "trava ainda la depois do prazo: encerra");
        BanLockRules.StartKillWatchdog(() => false, () => Interlocked.Increment(ref killed), TimeSpan.FromMilliseconds(50)).Join(2000);
        t.Eq(killed, 1, "trava ja solta: nao encerra");

        t.Group("D22: hooks de entrada");
        t.Eq(InputMonitor.ReinstallEvery, TimeSpan.FromSeconds(30), "reinstala a cada 30 s");
        using (var mon = new InputMonitor())
        {
            mon.SimulateInjected(true);
            mon.Drain();
            t.Eq(mon.Stats.Drain().Mouse, 0L, "sem jogo: nada anotado");
            mon.GamePid = 999_999;
            mon.SimulateInjected(true);
            mon.Drain();
            t.Eq(mon.Stats.Drain().Mouse, 0L, "jogo fora do primeiro plano: nada conta");
            var fg = MenuProber.ForegroundPid();
            if (fg > 0)
            {
                mon.GamePid = fg;
                mon.SimulateInjected(false);
                mon.SimulateInjected(true);
                t.Eq(mon.Stats.Drain().Keyboard, 0L, "callback so enfileira (conta so no Drain)");
                mon.SimulateInjected(false);
                mon.Drain();
                var rep = mon.Stats.Drain();
                t.True(rep.Keyboard == 2 && rep.Mouse == 1, "Drain conta o que estava com o jogo em primeiro plano");
            }
            mon.Suspended = true;
            mon.SimulateInjected(true);
            mon.Drain();
            t.Eq(mon.Stats.Drain().Mouse, 0L, "teste de menu (Suspended): nada anotado");
        }

        t.Group("D23: desconectar e ler servicos fora da thread da tela");
        var store = new TokenStore(Path.Combine(Path.GetTempPath(), "hidra-r12d-" + Guid.NewGuid().ToString("N") + ".dat"));
        using (var agent = new Agent(new ApiClient(new Uri("http://127.0.0.1:1/"), "1.0.0"), store, manageAutostart: false))
        {
            var caller = Environment.CurrentManagedThreadId;
            var forget = agent.ForgetDeviceAsync();
            t.True(forget.Wait(15000), "ForgetDeviceAsync termina");
            t.True(agent.RefreshServicesAsync().Wait(30000), "RefreshServicesAsync termina");
            t.True(caller == Environment.CurrentManagedThreadId, "quem chamou nao ficou preso");
        }
    }
}
