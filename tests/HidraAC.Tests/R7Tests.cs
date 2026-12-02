using HidraAC.Core;

/// <summary>Rodada 7: protocolo v1.4.</summary>
internal static class R7Tests
{
    [System.Runtime.InteropServices.DllImport("user32.dll")]
    private static extern bool SetWindowDisplayAffinity(IntPtr hWnd, uint affinity);

    public static void Run(T t)
    {
        t.Group("v1.4: pc no 1o sinal e paused");
        t.Eq(PcInfoRules.CleanOs("Microsoft Windows 11 Pro"), "Windows 11 Pro", "tira 'Microsoft '");
        t.Eq(PcInfoRules.CleanOs(""), null, "vazio = omitido");
        t.Eq(PcInfoRules.JoinNonEmpty(new[] { "NVIDIA RTX 4070", null, " ", "NVIDIA RTX 4070", "Intel UHD" }), "NVIDIA RTX 4070 + Intel UHD", "GPUs sem repetir");
        t.Eq(PcInfoRules.RoundGb(34_359_738_368UL, binary: true), 32, "RAM 32 GiB");
        t.Eq(PcInfoRules.RoundGb(1_000_204_886_016UL, binary: false), 1000, "disco 1000 GB");
        var hb = new HeartbeatRequest { Seq = 1, BootId = "b", Pc = new PcInfo { Os = "Windows 11 Pro", RamGb = 32, Monitors = 2, WindowsUserIsAdmin = true } };
        var json = Json.Serialize(hb);
        t.True(json.Contains("\"pc\":{\"os\":\"Windows 11 Pro\",\"ram_gb\":32,\"monitors\":2,\"windows_user_is_admin\":true}"), "pc no sinal, so o que foi lido");
        t.False(Json.Serialize(new HeartbeatRequest()).Contains("\"pc\""), "sinais seguintes sem pc");
        t.Eq(Json.Deserialize<HeartbeatResponse>("""{"ok":true,"paused":true}""")!.Paused, true, "paused=true lido");
        t.Eq(Json.Deserialize<HeartbeatResponse>("""{"ok":true}""")!.Paused, null, "sem paused = segue normal");
        t.Group("v1.4: data estruturado nos achados");
        var f = Finding.Create("PROCESS_MATCH", "high", "Cheat Engine", "cheatengine.exe (pid 4)")
            .With(("processo", "cheatengine.exe"), ("pid", 4), ("caminho", null), ("assinante", ""), ("titulo", new string('x', 400)), ("elevado", true));
        t.Eq(f.Data!.Keys.OrderBy(k => k).ToList(), new List<string> { "elevado", "pid", "processo", "titulo" }, "nulo/vazio nao entra");
        t.Eq(((string)f.Data["titulo"]).Length, 300, "texto ate 300");
        var many = Finding.Create("X", "low", "l", "d");
        for (var i = 0; i < 30; i++) many.With(("k" + i, i));
        t.Eq(many.Data!.Count, 20, "ate 20 chaves");
        var js = Json.Serialize(f);
        t.True(js.Contains("\"data\":{\"processo\":\"cheatengine.exe\",\"pid\":4,") && js.Contains("\"elevado\":true"), "data no JSON com numero e bool");
        t.False(Json.Serialize(Finding.Create("X", "low", "l", "d")).Contains("\"data\""), "sem data: campo omitido");
        t.Eq(f.DedupeKey, Finding.Create("PROCESS_MATCH", "high", "Cheat Engine", "cheatengine.exe (pid 4)").DedupeKey, "data nao muda a deduplicacao");
        var sys = HidraAC.Platform.Signer.Inspect(Path.Combine(Environment.SystemDirectory, "kernel32.dll"));
        t.Eq(sys.Status, "valida", "assinatura valida (Windows)");
        t.Eq(HidraAC.Platform.Signer.Inspect(Environment.ProcessPath!).Status, "nenhuma", "exe de teste: nenhuma");
        t.Eq(HidraAC.Platform.Signer.Inspect(@"C:\nao\existe.exe").Status, "nenhuma", "arquivo que nao existe: nenhuma");

        t.Group("v1.4: INJECTOR_IMPORTS (tabela de importacao do PE)");
        foreach (var is64 in new[] { false, true })
        {
            var bits = is64 ? "64" : "32";
            var pe = PeSample.Build(is64, new[] { "OpenProcess", "VirtualAllocEx", "WriteProcessMemory", "GetTickCount" }, new[] { "NtCreateThreadEx" });
            var r = PeImports.Parse(pe)!;
            t.Eq(r.Is64, is64, $"PE{bits}: arquitetura");
            t.True(r.Dlls.Contains("KERNEL32.dll") && r.Dlls.Contains("ntdll.dll"), $"PE{bits}: DLLs normais e delay-load");
            t.True(r.Functions.Contains("WriteProcessMemory") && r.Functions.Contains("NtCreateThreadEx"), $"PE{bits}: funcoes das duas tabelas");
            t.Eq(PeImports.InjectionApis(r.Functions), new[] { "OpenProcess", "VirtualAllocEx", "WriteProcessMemory", "NtCreateThreadEx" }, $"PE{bits}: conjunto de injecao completo (exec via delay-load)");
            var noExec = PeImports.Parse(PeSample.Build(is64, new[] { "OpenProcess", "VirtualAllocEx", "WriteProcessMemory" }, Array.Empty<string>()))!;
            t.Eq(PeImports.InjectionApis(noExec.Functions).Count, 0, $"PE{bits}: sem API de execucao remota nao e injetor");
        }
        t.Eq(PeImports.Parse(new byte[100]), null, "nao e PE");
        var notepad = PeImports.Parse(File.ReadAllBytes(Path.Combine(Environment.SystemDirectory, "notepad.exe")));
        t.True(notepad is not null && notepad.Functions.Count > 10 && PeImports.InjectionApis(notepad.Functions).Count == 0, "PE real (notepad): le importacoes e nao e injetor");
        t.Eq(BehaviorRules.InjectorSeverity("downloads"), "high", "injetor em Downloads = high");
        t.Eq(BehaviorRules.InjectorSeverity("process"), "high", "injetor rodando = high");
        t.Eq(BehaviorRules.InjectorSeverity("module"), "medium", "injetor em outro lugar = medium");

        t.Group("v1.4: MASQUERADE e ELEVATED_PROCESS");
        var rar = new MasqueradeRule { Name = "winrar.exe", Signer = "win.rar GmbH", Paths = new() { @"\Program Files\WinRAR\" } };
        t.Eq(BehaviorRules.MasqueradeReason(rar, @"C:\Program Files\WinRAR\WinRAR.exe", "valida", "win.rar GmbH"), null, "WinRAR de verdade");
        t.Eq(BehaviorRules.MasqueradeReason(rar, @"C:\Users\x\AppData\Local\Temp\winrar.exe", "valida", "win.rar GmbH"), "fora da pasta esperada", "fora da pasta");
        t.Eq(BehaviorRules.MasqueradeReason(rar, @"C:\Program Files\WinRAR\WinRAR.exe", "nenhuma", ""), "sem a assinatura de win.rar GmbH", "sem assinatura");
        t.Eq(BehaviorRules.MasqueradeReason(rar, @"C:\Program Files\WinRAR\WinRAR.exe", "valida", "Fulano Ltda"), "assinado por Fulano Ltda, esperado win.rar GmbH", "assinante errado");
        var roots = new[] { @"C:\Windows", @"C:\Program Files", @"C:\Program Files (x86)" };
        var watch = new[] { "spotify.exe", "discord" };
        t.Eq(BehaviorRules.ElevatedSeverity("Spotify.exe", @"C:\Users\x\AppData\Roaming\Spotify\Spotify.exe", "valida", watch, roots, false, false), "medium", "Spotify elevado (assinado) = medium");
        t.Eq(BehaviorRules.ElevatedSeverity("Discord.exe", @"C:\x\Discord.exe", "nenhuma", watch, roots, false, false), "high", "da lista sem assinatura = high");
        t.Eq(BehaviorRules.ElevatedSeverity("loader.exe", @"C:\Users\x\Desktop\loader.exe", "nenhuma", watch, roots, false, false), "high", "elevado sem assinatura fora do sistema = high");
        t.Eq(BehaviorRules.ElevatedSeverity("tool.exe", @"C:\Program Files\Tool\tool.exe", "nenhuma", watch, roots, false, false), null, "em Program Files nao acusa");
        t.Eq(BehaviorRules.ElevatedSeverity("app.exe", @"C:\Users\x\app.exe", "valida", watch, roots, false, false), null, "assinado fora da lista nao acusa");
        t.Eq(BehaviorRules.ElevatedSeverity("x.exe", @"C:\Users\x\x.exe", "nenhuma", watch, roots, isGame: true, isSelf: false), null, "o jogo fica de fora");
        t.Eq(BehaviorRules.ElevatedSeverity("EasyAntiCheat.exe", @"C:\x\EasyAntiCheat.exe", "nenhuma", watch, roots, false, false), null, "anti-cheat fica de fora");
        t.Eq(BehaviorRules.ElevatedSeverity("HidraAC.exe", @"C:\x\HidraAC.exe", "nenhuma", watch, roots, false, isSelf: true), null, "o proprio Hidra fica de fora");
        t.Eq(HidraAC.Checks.TokenInfo.IsElevated(Environment.ProcessId), HidraAC.Platform.SystemProbe.IsAdmin(), "elevacao do proprio processo pelo token");
        var pol = Policy.Parse("""{"masquerade":[{"name":"winrar.exe","signer":"win.rar GmbH","paths":["\\Program Files\\WinRAR\\",""]}],"elevated_watch":["spotify.exe",""],"overlay_allowlist":["discord"],"handle_allowlist":["steam"]}""");
        t.Eq((pol.Masquerade.Single().Paths.Count, pol.ElevatedWatch.Count, pol.OverlayAllowlist.Single(), pol.HandleAllowlist.Single()), (1, 1, "discord", "steam"), "politica v1.4 lida");

        t.Group("v1.4: janelas escondidas, overlay e acessos ao jogo");
        t.True(WindowRules.IsHiddenFromCapture(0x11) && WindowRules.IsHiddenFromCapture(1) && !WindowRules.IsHiddenFromCapture(0), "afinidade de captura");
        var mon = new System.Drawing.Rectangle(0, 0, 1920, 1080);
        t.Eq(WindowRules.Coverage(new System.Drawing.Rectangle(0, 0, 960, 1080), mon), 0.5, "metade do monitor");
        t.Eq(WindowRules.Coverage(new System.Drawing.Rectangle(-100, -100, 50, 50), mon), 0.0, "fora do monitor");
        t.True(WindowRules.IsOverlay(0x8 | 0x80000, mon, mon), "topmost + layered em tela cheia = overlay");
        t.False(WindowRules.IsOverlay(0x80000, mon, mon), "sem topmost nao e overlay");
        t.False(WindowRules.IsOverlay(0x8, mon, mon), "topmost sem layered/transparente nao e overlay");
        t.False(WindowRules.IsOverlay(0x8 | 0x20, new System.Drawing.Rectangle(0, 0, 400, 300), mon), "pequena nao e overlay");
        t.True(WindowRules.Allowed("Discord.exe", new[] { "steam" }, new[] { "discord" }), "overlay permitido pela lista");
        t.True(HandleRules.Suspicious(0x20) && HandleRules.Suspicious(0x2) && HandleRules.Suspicious(0x1FFFFF), "VM_WRITE / CREATE_THREAD / ALL_ACCESS");
        t.False(HandleRules.Suspicious(0x1000 | 0x10), "consulta + VM_READ nao acusa");
        t.Eq(HandleRules.AccessText(0x20 | 0x8 | 0x10), "VM_WRITE|VM_OPERATION|VM_READ", "texto do acesso");
        t.Eq(HandleRules.AccessText(0x1FFFFF), "ALL_ACCESS", "ALL_ACCESS");
        t.True(HandleRules.IgnoredOwner("csrss.exe", 600, 1, 2), "csrss ignorado");
        t.Eq(FalseAlarmRules.Allow("steam.exe", () => "valida", new[] { "steam" }), AllowState.ListedSigned, "allowlist da politica (com assinatura valida, rodada 12)");
        t.False(HandleRules.IgnoredOwner("loader.exe", 600, 1, 2), "loader acusa");
        var table = new byte[16 + 2 * 40];
        BitConverter.GetBytes(2UL).CopyTo(table, 0);
        BitConverter.GetBytes(0xFFFF800012345678UL).CopyTo(table, 16);
        BitConverter.GetBytes(1234UL).CopyTo(table, 24);
        BitConverter.GetBytes(0x4CUL).CopyTo(table, 32);
        BitConverter.GetBytes(0x1FFFFFU).CopyTo(table, 40);
        var rows = HandleRules.ParseTable(table, table.Length).ToList();
        t.Eq((rows.Count, rows[0].Object, rows[0].Pid, rows[0].Handle, rows[0].Access), (2, 0xFFFF800012345678UL, 1234, 0x4CUL, 0x1FFFFFU), "tabela de handles x64 lida");

        // janela real com SetWindowDisplayAffinity(WDA_EXCLUDEFROMCAPTURE): o scanner precisa enxergar
        var seen = 0u;
        var th = new Thread(() =>
        {
            using var f = new Form { StartPosition = FormStartPosition.Manual, Location = new System.Drawing.Point(-5000, -5000), ShowInTaskbar = false, Text = "hidra-teste-captura" };
            f.Show();
            SetWindowDisplayAffinity(f.Handle, 0x11);
            Application.DoEvents();
            seen = HidraAC.Checks.WindowScanner.All().FirstOrDefault(w => w.Handle == f.Handle)?.Affinity ?? 99;
        });
        th.SetApartmentState(ApartmentState.STA);
        th.Start();
        th.Join();
        t.Eq(seen, 0x11u, "janela escondida do print detectada (GetWindowDisplayAffinity)");

        t.Group("v1.4: fontes novas da telagem");
        t.Eq(ReportRows.SafeCommand("loader.exe --token abc123 --user x"), "loader.exe --token=*** --user x", "tira token");
        t.Eq(ReportRows.SafeCommand("app.exe password=segredo key=XYZ"), "app.exe password=*** key=***", "tira senha e key=");
        t.Eq(ReportRows.SafeCommand(new string('a', 300)).Length, 200, "corta em 200");
        t.Eq(ReportRows.Rot13("P:\\Hfref\\k\\Qrfxgbc\\purng.rkr"), "C:\\Users\\x\\Desktop\\cheat.exe", "UserAssist ROT13");
        var ua = new byte[72];
        BitConverter.GetBytes(5).CopyTo(ua, 4);
        BitConverter.GetBytes(new DateTime(2026, 12, 2, 3, 0, 0, DateTimeKind.Utc).ToFileTimeUtc()).CopyTo(ua, 60);
        t.Eq(ReportRows.ParseUserAssist(ua), (5, (DateTime?)new DateTime(2026, 12, 2, 3, 0, 0, DateTimeKind.Utc)), "UserAssist: vezes e ultima");
        t.Eq(ReportRows.ParseUserAssist(new byte[16]), null, "UserAssist curto");
        t.Eq(ReportRows.ParseHostsLine("127.0.0.1  a.com\tb.com  # bloqueio").ToList(), new List<(string, string)> { ("127.0.0.1", "a.com"), ("127.0.0.1", "b.com") }, "hosts com dois nomes");
        t.Eq(ReportRows.ParseHostsLine("# so comentario").Count(), 0, "comentario");
        t.Eq(ReportRows.ParseWer("Version=1\r\nEventType=APPCRASH\r\nSig[0].Value=game.exe\r\nSig[3].Value=cheat.dll\r\n"), ((string?)"game.exe", (string?)"cheat.dll"), "Report.wer: programa e modulo");
        t.Eq(ReportRows.ParseWer("AppName=Jogo X\nSig[0].Value=x.exe"), ((string?)"Jogo X", (string?)null), "AppName tem preferencia");
        t.True(ReportRows.LooksLikeVpn("Ethernet 3", "TAP-Windows Adapter V9") && ReportRows.LooksLikeVpn("NordLynx", "x") && !ReportRows.LooksLikeVpn("Wi-Fi", "Intel(R) Wi-Fi 6"), "VPN pelo nome/descricao");
        t.Eq(HidraAC.Platform.ReportSources.ExeFromCommand("\"C:\\Program Files\\X\\svc.exe\" /run"), "C:\\Program Files\\X\\svc.exe", "exe entre aspas");
        t.Eq(HidraAC.Platform.ReportSources.ExeFromCommand("C:\\Windows\\system32\\svchost.exe -k netsvcs"), "C:\\Windows\\system32\\svchost.exe", "exe com argumentos");
        var rep = new ScreenshareReport { BootId = "b" };
        ReportRows.Put(rep, "ifeo", Enumerable.Range(0, 150).Select(i => ReportRows.Row(("programa", "p" + i), ("debugger", ""))).ToList());
        t.Eq(((List<Dictionary<string, object>>)rep.Sections.Extra["ifeo"]).Count, 100, "teto da secao (ifeo 100)");
        t.True(rep.Truncated["ifeo"], "truncated marcado");
        t.False(((List<Dictionary<string, object>>)rep.Sections.Extra["ifeo"])[0].ContainsKey("debugger"), "campo vazio fica de fora");
        var repJson = Json.Serialize(rep);
        t.True(repJson.Contains("\"sections\":{\"ifeo\":[{\"programa\":\"p0\"}"), "secao extra dentro de sections, com chaves em portugues");

        var live = HidraAC.Platform.PcInfoCollector.Collect(false);
        t.True(live.Os is not null && live.Build is not null && live.Monitors >= 1 && live.RamGb > 0, "coleta real (WMI/registro) neste PC");
    }
}
