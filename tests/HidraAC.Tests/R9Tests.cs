using System.Runtime.InteropServices;
using HidraAC.Core;

/// <summary>Rodada 9: seguranca do proprio Hidra.</summary>
internal static class R9Tests
{
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(uint access, bool inherit, int pid);

    [DllImport("kernel32.dll")]
    private static extern bool CloseHandle(IntPtr h);

    public static void Run(T t)
    {
        t.Group("Seguranca: DLL estranha dentro do Hidra");
        const string win = @"C:\Windows";
        var app = new[] { @"C:\Users\x\AppData\Local\Temp\.net\HidraAC" };
        const string exe = @"C:\Jogos\HidraAC.exe";
        t.False(SelfModuleRules.IsSuspicious(@"C:\Windows\System32\kernel32.dll", "valida", "Microsoft Windows", win, app, exe), "System32");
        t.False(SelfModuleRules.IsSuspicious(@"C:\Windows\WinSxS\amd64_x\comctl32.dll", "nenhuma", "", win, app, exe), "WinSxS");
        t.False(SelfModuleRules.IsSuspicious(@"C:\Users\x\AppData\Local\Temp\.net\HidraAC\abc123\native.dll", "nenhuma", "", win, app, exe), "extracao do single-file");
        t.False(SelfModuleRules.IsSuspicious(exe, "nenhuma", "", win, app, exe), "o proprio exe");
        t.False(SelfModuleRules.IsSuspicious(@"C:\Program Files\NVIDIA\nvhook.dll", "valida", "NVIDIA Corporation", win, app, exe), "driver de video assinado");
        t.False(SelfModuleRules.IsSuspicious(@"C:\Program Files\Avast\aswhook.dll", "valida", "Gen Digital Inc.", win, app, exe), "antivirus assinado");
        t.False(SelfModuleRules.IsSuspicious(@"C:\Program Files\dotnet\host\fxr\8.0\hostfxr.dll", "valida", ".NET", win, app, exe), "runtime .NET da Microsoft");
        t.True(SelfModuleRules.IsSuspicious(@"C:\Users\x\Desktop\bypass.dll", "nenhuma", "", win, app, exe), "DLL sem assinatura no Desktop");
        t.True(SelfModuleRules.IsSuspicious(@"C:\Windows\Temp\x.dll", "nenhuma", "", win, app, exe), "Windows Temp nao e pasta do sistema");
        t.True(SelfModuleRules.IsSuspicious(@"C:\x\y.dll", "valida", "Fulano Software", win, app, exe), "assinada por desconhecido");
        t.True(SelfModuleRules.IsSuspicious(@"C:\x\y.dll", "invalida", "Microsoft Corporation", win, app, exe), "assinatura invalida mesmo com nome da Microsoft");
        t.True(SelfModuleRules.IsSuspicious(@"C:\x\y.dll", "valida", "My .NET Tools", win, app, exe), "'.NET' so vale exato");

        t.Group("Seguranca: DACL do processo");
        t.Eq(ProcessDacl.Sddl(), "D:P(A;;0x1FFFFF;;;SY)(A;;0x1FFFFF;;;BA)(A;;0x121400;;;WD)", "SDDL: SYSTEM e Admins tudo; Everyone so consulta");
        foreach (var (right, name) in new[] { (ProcessDacl.Terminate, "TERMINATE"), (ProcessDacl.SuspendResume, "SUSPEND_RESUME"), (ProcessDacl.VmWrite, "VM_WRITE"), (ProcessDacl.VmOperation, "VM_OPERATION"), (ProcessDacl.CreateThread, "CREATE_THREAD"), (0x10u, "VM_READ") })
            t.False(ProcessDacl.EveryoneCan(right), "Everyone sem " + name);
        t.True(ProcessDacl.EveryoneCan(ProcessDacl.QueryLimited) && ProcessDacl.EveryoneCan(ProcessDacl.Synchronize), "Everyone ainda consulta/espera");

        t.Group("Seguranca: guarda (--guard)");
        var pol = Policy.Parse("""{"games":[{"id":"superhero","name":"Super Hero","exe":["SuperHero.exe"]}]}""");
        t.True(GuardRules.ShouldLaunch(false, pol, new[] { "explorer", "SuperHero" }), "Hidra caiu com o jogo aberto: reabre");
        t.False(GuardRules.ShouldLaunch(true, pol, new[] { "SuperHero" }), "Hidra rodando: sai");
        t.False(GuardRules.ShouldLaunch(false, pol, new[] { "explorer" }), "sem jogo: sai");
        t.False(GuardRules.ShouldLaunch(false, null, new[] { "SuperHero" }), "sem politica salva: sai");
        t.Eq(GuardRules.LaunchArgs(new[] { "--server", "http://127.0.0.1:8911", "--guard" }), new[] { "--server", "http://127.0.0.1:8911" }, "abre com os mesmos args sem --guard");
        t.True(CliOptions.Parse(new[] { "--guard" }).Guard, "--guard lido");
        var gx = AutostartTask.BuildGuardXml(@"C:\x\HidraAC.exe", "--server http://127.0.0.1:8911", @"PC\u", new DateTime(2026, 12, 2, 10, 0, 0));
        var gd = System.Xml.Linq.XDocument.Parse(gx);
        System.Xml.Linq.XNamespace ns = "http://schemas.microsoft.com/windows/2004/02/mit/task";
        string V(string n) => gd.Descendants(ns + n).First().Value;
        t.Eq((V("Interval"), V("StartBoundary"), V("Arguments"), V("MultipleInstancesPolicy"), V("RunLevel")),
            ("PT1M", "2026-12-02T10:00:00", "--server http://127.0.0.1:8911 --guard", "IgnoreNew", "HighestAvailable"), "tarefa guarda: a cada 1 min, --guard, IgnoreNew");
        t.False(gd.Descendants(ns + "Duration").Any(), "repeticao sem fim (sem Duration)");
        t.Eq(AutostartTask.DeleteArgs(AutostartTask.GuardTaskName), new[] { "/Delete", "/TN", "Hidra AC Guarda", "/F" }, "desconectar apaga a guarda tambem");
        var tmp = Path.Combine(Path.GetTempPath(), "hidra-pol-" + Guid.NewGuid() + ".json");
        var old = HidraAC.Platform.PolicyStore.FilePath;
        HidraAC.Platform.PolicyStore.FilePath = tmp;
        try
        {
            HidraAC.Platform.PolicyStore.Save(pol);
            t.Eq(HidraAC.Platform.PolicyStore.Load()?.Games.Single().Exe.Single(), "SuperHero.exe", "policy.json salvo e lido pela guarda");
        }
        finally
        {
            HidraAC.Platform.PolicyStore.FilePath = old;
            File.Delete(tmp);
        }

        t.Group("Seguranca: rede e sinal");
        using (var h = HidraAC.Net.ApiClient.CreateHandler())
        {
            t.Eq(h.SslOptions.EnabledSslProtocols, System.Security.Authentication.SslProtocols.Tls12 | System.Security.Authentication.SslProtocols.Tls13, "so TLS 1.2/1.3");
            t.True(h.SslOptions.RemoteCertificateValidationCallback is null, "validacao de certificado padrao (nada aceita certificado invalido)");
            t.False(h.AllowAutoRedirect, "nao segue redirecionamento");
        }
        t.Eq(HidraAC.Net.ApiClient.MaxResponseBytes, 1024 * 1024, "resposta ate 1 MB");
        var hb = Json.Serialize(new HeartbeatRequest { Pc = new PcInfo { Os = "x" }, Hwid = new Hwid { Machine = "m", Board = "", Disk = "d" } });
        t.True(hb.Contains("\"hwid\":{\"machine\":\"m\",\"board\":\"\",\"disk\":\"d\"}"), "hwid vai junto com o pc");
        t.False(Json.Serialize(new HeartbeatRequest()).Contains("\"hwid\""), "sinal comum sem hwid");
        var srcPath = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", "..", "..", "..", "..", "src", "HidraAC"));
        if (Directory.Exists(srcPath))
        {
            var all = string.Concat(Directory.GetFiles(srcPath, "*.cs", SearchOption.AllDirectories).Select(File.ReadAllText));
            t.False(all.Contains("ServerCertificateCustomValidationCallback") || all.Contains("RemoteCertificateValidationCallback ="), "nenhum codigo troca a validacao de certificado");
        }

        // por ultimo: aplica a DACL neste processo de teste e confere que Everyone nao consegue mais encerrar
        var applied = HidraAC.Platform.SelfProtection.ProtectProcess();
        var sddl = HidraAC.Platform.SelfProtection.CurrentProcessSddl() ?? "";
        t.True(applied && sddl.Contains(";;;WD)") && sddl.StartsWith("D:P"), "DACL aplicada no processo: " + sddl);
        if (!HidraAC.Platform.SystemProbe.IsAdmin())
        {
            var term = OpenProcess(0x1 /* PROCESS_TERMINATE */, false, Environment.ProcessId);
            t.True(term == IntPtr.Zero, "usuario comum nao abre o Hidra para encerrar");
            if (term != IntPtr.Zero) CloseHandle(term);
            var q = OpenProcess(0x1000, false, Environment.ProcessId);
            t.True(q != IntPtr.Zero, "consulta limitada continua funcionando");
            if (q != IntPtr.Zero) CloseHandle(q);
        }
    }
}
