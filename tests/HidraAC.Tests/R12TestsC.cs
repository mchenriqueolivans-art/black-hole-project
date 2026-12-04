using HidraAC;
using HidraAC.Core;

/// <summary>Rodada 12, grupo C: alarmes falsos (overlay, DLL, titulo, driver, hora) e o adendo A/B/C.</summary>
internal static partial class R12Tests
{
    private const string PolicyR12 = """
    {"version":"2026.12.02-5",
     "overlay_allowlist":["discord","steam","obs64","rtss","nvcontainer"],
     "handle_allowlist":["discord","steam","explorer","taskmgr","hd-agent"],
     "elevated_watch":["discord.exe","steam.exe","chrome.exe"],
     "masquerade":[
       {"name":"discord.exe","signer":"Discord Inc","paths":[]},
       {"name":"svchost.exe","signer":"","paths":[":\\Windows\\System32\\",":\\Windows\\SysWOW64\\"]},
       {"name":"explorer.exe","signer":"","paths":[":\\Windows\\explorer.exe",":\\Windows\\SysWOW64\\explorer.exe"]}],
     "signatures":{"windows":[{"match":"aim","label":"curta"},{"match":"cheat engine","label":"Cheat Engine","severity":"high"}],
                   "processes":[{"match":"ida","label":"curta"},{"match":"x64dbg","label":"x64dbg","severity":"high"}]}}
    """;

    private static void GroupC(T t)
    {
        t.Group("Adendo A: politica 2026.12.02-5 com as quatro listas (snake_case)");
        var p = Policy.Parse(PolicyR12);
        t.Eq(string.Join(",", p.OverlayAllowlist), "discord,steam,obs64,rtss,nvcontainer", "overlay_allowlist");
        t.Eq(string.Join(",", p.HandleAllowlist), "discord,steam,explorer,taskmgr,hd-agent", "handle_allowlist");
        t.Eq(string.Join(",", p.ElevatedWatch), "discord.exe,steam.exe,chrome.exe", "elevated_watch");
        t.Eq(p.Masquerade.Count, 3, "masquerade com 3 regras");
        t.True(p.Masquerade[0].Name == "discord.exe" && p.Masquerade[0].Signer == "Discord Inc" && p.Masquerade[0].Paths.Count == 0, "discord: assinante, sem pastas");
        t.True(p.Masquerade[1].Signer == "" && p.Masquerade[1].Paths.SequenceEqual(new[] { @":\Windows\System32\", @":\Windows\SysWOW64\" }), "svchost: sem assinante, 2 pastas");
        t.Eq(p.Masquerade[2].Paths[0], @":\Windows\explorer.exe", "explorer: caminho exato");

        t.Group("B15: assinatura com match < 4 caracteres e descartada");
        t.Eq(string.Join(",", p.Signatures.Windows.Select(s => s.Match)), "cheat engine", "janela 'aim' descartada");
        t.Eq(string.Join(",", p.Signatures.Processes.Select(s => s.Match)), "x64dbg", "processo 'ida' descartado (pegaria nvidia)");
        t.Eq(Policy.BuiltIn().Signatures.Devices.Count, 13, "assinaturas embutidas intactas (6 + 7 aparelhos de controle da rodada 18)");

        t.Group("Adendo B: lista so vale com assinatura VALIDA");
        var calls = 0;
        string Sig(string s) { calls++; return s; }
        t.Eq(FalseAlarmRules.Allow("Discord.exe", () => Sig("valida"), p.OverlayAllowlist), AllowState.ListedSigned, "Discord assinado: nao acusa");
        t.Eq(FalseAlarmRules.Allow("Discord.exe", () => Sig("nenhuma"), p.OverlayAllowlist), AllowState.ListedUnsigned, "discord.exe sem assinatura: fluxo normal");
        t.Eq(FalseAlarmRules.Allow("steam.exe", () => Sig("invalida"), p.HandleAllowlist), AllowState.ListedUnsigned, "assinatura invalida tambem nao vale");
        calls = 0;
        t.Eq(FalseAlarmRules.Allow("loader.exe", () => Sig("valida"), p.OverlayAllowlist, FalseAlarmRules.KnownOverlays), AllowState.NotListed, "fora da lista");
        t.Eq(calls, 0, "fora da lista: nem confere a assinatura (cache/custo)");
        t.Eq(FalseAlarmRules.ListData(AllowState.ListedUnsigned).Single(), ("lista", (object?)"nome na lista, sem assinatura"), "data.lista");
        t.Eq(FalseAlarmRules.ListData(AllowState.NotListed).Length, 0, "sem data.lista fora da lista");
        var withList = Finding.Create("GAME_HANDLE_ACCESS", "high", "x", "y").With(FalseAlarmRules.ListData(AllowState.ListedUnsigned));
        t.Eq(withList.Data?["lista"], (object)"nome na lista, sem assinatura", "achado leva data.lista");
        t.True(HandleRules.IgnoredOwner("csrss.exe", 700, 1, 2) && HandleRules.IgnoredOwner("EasyAntiCheat.exe", 700, 1, 2), "SystemOwners e anti-cheat continuam como estao");
        t.False(HandleRules.IgnoredOwner("discord.exe", 700, 1, 2), "a handle_allowlist saiu do IgnoredOwner (agora exige assinatura)");

        t.Group("Adendo C: masquerade com pasta certa e assinante vazio = nada");
        var svc = p.Masquerade[1];
        t.Eq(BehaviorRules.MasqueradeReason(svc, @"C:\Windows\System32\svchost.exe", "", ""), (string?)null, "svchost em System32 sem conferir assinante = sem achado");
        t.Eq(BehaviorRules.MasqueradeReason(svc, @"D:\Windows\SysWOW64\svchost.exe", "nenhuma", ""), (string?)null, "SysWOW64 em outro disco tambem");
        t.Eq(BehaviorRules.MasqueradeReason(svc, @"C:\Users\a\AppData\svchost.exe", "", ""), "fora da pasta esperada", "svchost fora de System32 = MASQUERADE");
        t.Eq(BehaviorRules.MasqueradeReason(p.Masquerade[2], @"C:\Windows\explorer.exe", "", ""), (string?)null, "explorer no lugar certo");
        t.Eq(BehaviorRules.MasqueradeReason(p.Masquerade[0], @"C:\Users\a\AppData\Local\Discord\app-1\Discord.exe", "valida", "Discord Inc."), (string?)null, "Discord com assinante certo (sem pastas)");
        t.Eq(BehaviorRules.MasqueradeReason(p.Masquerade[0], @"C:\x\discord.exe", "nenhuma", ""), "sem a assinatura de Discord Inc", "discord.exe sem assinatura = MASQUERADE");

        t.Group("C13: OVERLAY_WINDOW por classe");
        t.Eq(FalseAlarmRules.ClassSeverity("CEF-OSC-WIDGET", "valida", true), Severity.Low, "CEF assinado = low");
        t.Eq(FalseAlarmRules.ClassSeverity("CEF-OSC-WIDGET", "nenhuma", false), Severity.High, "CEF sem assinatura = high");
        t.Eq(FalseAlarmRules.ClassSeverity("CEF-OSC-WIDGET", "invalida", false), Severity.High, "CEF com assinatura invalida = high");
        t.Eq(FalseAlarmRules.ClassSeverity("ImGui Platform", "nenhuma", true), Severity.High, "ImGui sem assinatura sobre o jogo = high");
        t.Eq(FalseAlarmRules.ClassSeverity("GLFW30", "nenhuma", false), Severity.Medium, "GLFW sem assinatura em outro monitor = medium");
        t.Eq(FalseAlarmRules.ClassSeverity("GLFW30", "valida", true), (string?)null, "GLFW assinado = nada");
        t.Eq(FalseAlarmRules.ClassSeverity("Chrome_WidgetWin_1", "nenhuma", true), (string?)null, "classe comum = nada");
        foreach (var o in new[] { "NVIDIA Share.exe", "nvcontainer.exe", "Discord.exe", "steamwebhelper.exe", "GameBar.exe", "obs64.exe", "RTSS.exe", "MSIAfterburner.exe", "Medal.exe", "Overwolf.exe", "AMDRSServ.exe", "RadeonSoftware.exe" })
            t.Eq(FalseAlarmRules.Allow(o, () => "valida", FalseAlarmRules.KnownOverlays), AllowState.ListedSigned, $"overlay embutido: {o}");
        t.Eq(FalseAlarmRules.Allow("obsidian.exe", () => "valida", FalseAlarmRules.KnownOverlays), AllowState.NotListed, "'obs' sozinho nao entra (obsidian)");

        t.Group("C14: MODULE_SUSPICIOUS_DIR");
        var gameDir = @"C:\Users\a\Desktop\SuperHero";
        t.False(FalseAlarmRules.ReportModuleDir(@"C:\Users\a\Desktop\SuperHero\bin\UnityPlayer.dll", gameDir, () => "nenhuma"), "DLL da pasta do jogo (no Desktop) nao conta");
        t.False(FalseAlarmRules.ReportModuleDir(@"C:\Users\a\AppData\Local\Temp\x\overlay.dll", gameDir, () => "valida"), "DLL assinada nao conta");
        t.True(FalseAlarmRules.ReportModuleDir(@"C:\Users\a\AppData\Local\Temp\x\inject.dll", gameDir, () => "nenhuma"), "DLL sem assinatura em Temp conta");
        t.True(FalseAlarmRules.ReportModuleDir(@"C:\Users\a\Desktop\SuperHeroCheat\m.dll", gameDir, () => "nenhuma"), "pasta vizinha com nome parecido conta");

        t.Group("C15: WINDOW_MATCH com dono navegador/Discord assinado = low");
        t.Eq(FalseAlarmRules.WindowMatchSeverity(Severity.High, "chrome.exe", () => "valida"), Severity.Low, "Chrome assinado (video no YouTube) = low");
        t.Eq(FalseAlarmRules.WindowMatchSeverity(Severity.High, "Discord.exe", () => "valida"), Severity.Low, "Discord assinado = low");
        t.Eq(FalseAlarmRules.WindowMatchSeverity(Severity.High, "chrome.exe", () => "nenhuma"), Severity.High, "chrome.exe sem assinatura = gravidade da assinatura");
        t.Eq(FalseAlarmRules.WindowMatchSeverity(Severity.High, "cheatengine-x86_64.exe", () => "valida"), Severity.High, "Cheat Engine assinado continua high");
        t.False(FalseAlarmRules.IsTitleOwner("chromehack.exe"), "nome tem que ser exato");

        t.Group("C16: DRIVER_SERVICE_INSTALLED e TIME_CHANGED");
        static string Ev(string provider, int id, string time, string data) =>
            $"<Event xmlns='http://schemas.microsoft.com/win/2004/08/events/event'><System><Provider Name='{provider}'/><EventID>{id}</EventID><TimeCreated SystemTime='{time}'/></System><EventData>{data}</EventData></Event>";
        string T7045(string name, string path) => Ev("Service Control Manager", 7045, "2026-12-02T00:30:00Z",
            $"<Data Name='ServiceName'>{name}</Data><Data Name='ImagePath'>{path}</Data><Data Name='ServiceType'>kernel mode driver</Data>");
        var drv = EventRules.DriverInstalls(new[]
        {
            EventInfo.Parse(T7045("vgk", @"\??\C:\Program Files\Riot Vanguard\vgk.sys")),
            EventInfo.Parse(T7045("x", @"\??\C:\Users\a\Downloads\x.sys")),
        }, path => path.Contains("vgk") ? ("valida", "Riot Games, Inc.") : ("nenhuma", ""), DateTime.UtcNow);
        var vgk = drv.Single(f => f.Detail.StartsWith("vgk"));
        t.True(vgk.Severity == Severity.Medium && (string?)vgk.Data?["assinante"] == "Riot Games, Inc.", "driver assinado = medium + assinante");
        t.Eq(drv.Single(f => f.Detail.StartsWith("x:")).Severity, Severity.High, "driver sem assinatura = high");
        var drvSigned = EventRules.DriverInstalls(new[] { EventInfo.Parse(T7045("y", @"\??\C:\Users\a\Downloads\y.sys")) }, _ => ("valida", "Fabricante"), DateTime.UtcNow);
        t.Eq(drvSigned.Single().Severity, Severity.Medium, "assinado em Downloads = medium (high so sem assinatura)");

        string T4616(string proc, string pid, string from, string to) => Ev("Microsoft-Windows-Security-Auditing", 4616, "2026-12-02T00:01:00Z",
            $"<Data Name='PreviousTime'>{from}</Data><Data Name='NewTime'>{to}</Data><Data Name='ProcessId'>{pid}</Data><Data Name='ProcessName'>{proc}</Data>");
        var tc = EventRules.TimeChanges(new[]
        {
            EventInfo.Parse(T4616(@"C:\x\tool.exe", "0x1a2c", "2026-12-02T00:00:00.0000000Z", "2026-12-02T00:00:01.5000000Z")), // 1,5 s
            EventInfo.Parse(T4616("", "0x4", "2026-12-02T00:00:00.000Z", "2026-12-01T20:00:00.000Z")),                         // kernel
            EventInfo.Parse(T4616("-", "0x0", "2026-12-02T00:00:00.000Z", "2026-12-01T20:00:00.000Z")),                        // vazio
            EventInfo.Parse(T4616(@"C:\x\speed.exe", "0x1a2d", "2026-12-02T00:00:00.000Z", "2026-12-02T00:00:03.000Z")),       // 3 s
        }, DateTime.UtcNow);
        t.Eq(tc.Count, 1, "so o salto de 3 s de um processo de verdade");
        t.True(tc[0].Detail.Contains("speed.exe"), "speed.exe acusado");
        t.Eq(EventRules.TimeJump("2026-12-02T00:00:00Z", "2026-12-02T00:00:01.9Z"), (TimeSpan?)TimeSpan.FromMilliseconds(1900), "diferenca lida");
        t.Eq(EventRules.TimeJump("lixo", "2026-12-02T00:00:01Z"), (TimeSpan?)null, "hora ilegivel nao ignora o evento");
    }
}
