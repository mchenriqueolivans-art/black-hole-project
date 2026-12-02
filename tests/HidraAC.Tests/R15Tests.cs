using System.Text.Json;
using HidraAC.Core;
using HidraAC.Platform;

/// <summary>
/// Rodada 15 (1.9.0, protocolo v1.11): diario da sessao (como o Hidra caiu), cabo de panico, limpeza em rajada e
/// modo analise da staff.
/// </summary>
internal static class R15Tests
{
    private static readonly DateTime T0 = new(2026, 12, 2, 14, 0, 0, DateTimeKind.Utc);

    private static EventInfo Ev(int id, DateTime utc, string provider = "", Dictionary<string, string>? data = null, params string[] unnamed)
        => new(utc, provider, id, data ?? new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase), unnamed, null);

    private static SessionJournalData J(string? closed = null, bool game = false, bool review = false)
        => new()
        {
            BootId = "boot-a",
            StartedAt = Finding.FormatUtc(T0.AddMinutes(-30)),
            LastBeatAt = Finding.FormatUtc(T0),
            Game = game,
            Review = review,
            Closed = closed,
            ClosedAt = closed is null ? null : Finding.FormatUtc(T0),
            Acked = true,
        };

    public static void Run(T t)
    {
        var none = Array.Empty<EventInfo>();
        var bootBefore = T0.AddHours(-3); // Windows ligado antes: nao reiniciou
        var bootAfter = T0.AddMinutes(2);  // Windows ligou depois do ultimo "vivo"

        t.Group("R15: como a sessao anterior acabou");
        t.Eq(SessionJournalRules.Classify(J("sair"), bootBefore, none, none, true).Ended, SessionEnd.Clean, "fechou pelo menu: limpo");
        t.Eq(SessionJournalRules.Classify(J("sair"), bootBefore, none, none, true).Reason, "sair", "motivo sair");
        t.Eq(SessionJournalRules.Classify(J("hidra"), bootBefore, none, none, true).Ended, SessionEnd.Clean, "trava do proprio Hidra: limpo");

        var killed = SessionJournalRules.Classify(J(game: true, review: true), bootBefore, none, none, true);
        t.Eq(killed.Ended, SessionEnd.Killed, "Windows seguiu ligado e o Hidra sumiu: morto a forca");
        t.True(killed.Game && killed.Review, "leva jogo/analise do diario");
        t.Eq(killed.BootId, "boot-a", "leva o boot da sessao anterior");

        var crashEv = Ev(1000, T0.AddSeconds(5), "Application Error", null, "HidraAC.exe", "1.9.0.0");
        t.Eq(SessionJournalRules.Classify(J(), bootBefore, none, new[] { crashEv }, true).Ended, SessionEnd.Crash, "erro do proprio app: travou");
        var otherCrash = Ev(1000, T0.AddSeconds(5), "Application Error", null, "chrome.exe");
        t.Eq(SessionJournalRules.Classify(J(), bootBefore, none, new[] { otherCrash }, true).Ended, SessionEnd.Killed, "erro de OUTRO programa nao conta");
        t.Eq(SessionJournalRules.Classify(J(), bootBefore, none, none, false).Ended, SessionEnd.Unknown, "eventos ilegiveis: nao acusa morte, fica desconhecido");

        var power = SessionJournalRules.Classify(J(), bootAfter, new[] { Ev(41, bootAfter, "Microsoft-Windows-Kernel-Power") }, none, true);
        t.Eq(power.Ended, SessionEnd.Power, "evento 41 depois do ultimo vivo: tomada/botao");
        t.Eq(SessionJournalRules.Classify(J(), bootAfter, new[] { Ev(6008, bootAfter, "EventLog") }, none, true).Ended, SessionEnd.Power, "6008 tambem");

        var d1074 = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            ["param1"] = @"C:\Windows\system32\shutdown.exe (PC-JOGADOR)",
            ["param5"] = "Desligar",
        };
        var stop = Ev(1074, T0.AddSeconds(4), "User32", d1074);
        var sd = SessionJournalRules.Classify(J(), bootAfter, new[] { stop, Ev(6006, T0.AddSeconds(20), "EventLog") }, none, true);
        t.Eq(sd.Ended, SessionEnd.Shutdown, "1074 logo depois do vivo: desligamento pedido");
        t.True(sd.By!.Contains("shutdown.exe"), "quem pediu: shutdown.exe");
        t.Eq(sd.Kind, "desligar", "tipo desligar");
        t.Eq(SessionJournalRules.KindOf("restart"), "reiniciar", "restart (ingles)");
        t.Eq(SessionJournalRules.KindOf("reiniciar"), "reiniciar", "reiniciar (portugues)");

        // Inicializacao Rapida: o contador nao zera (boot "antes"), mas o 6006/1074 mostram que desligou.
        var fast = SessionJournalRules.Classify(J("windows"), bootBefore, new[] { stop, Ev(6006, T0.AddSeconds(20), "EventLog") }, none, true);
        t.Eq(fast.Ended, SessionEnd.Shutdown, "inicializacao rapida: desligamento reconhecido pelos eventos");
        var lateStop = Ev(1074, T0.AddHours(2), "User32", d1074);
        t.Eq(SessionJournalRules.Classify(J(), bootAfter, new[] { lateStop }, none, true).Ended, SessionEnd.Unknown,
            "desligou 2 h depois do Hidra cair: nao e aquele desligamento");
        t.Eq(SessionJournalRules.Classify(J("windows"), bootBefore, none, none, true).Reason, "sessao", "saiu da conta (Windows seguiu): limpo");
        t.Eq(SessionJournalRules.Classify(J("windows"), bootAfter, none, none, true).Ended, SessionEnd.Clean, "Windows desligou sem 1074 legivel: limpo");

        t.Group("R15: diario novo e relato pendente");
        PrevRun Fake(SessionJournalData j) => new() { BootId = j.BootId, Ended = SessionEnd.Killed };
        var first = SessionJournalRules.Begin("boot-b", T0, null, false, missing: false, Fake);
        t.True(first.Pending is null, "primeira vez (sem diario, sem pareamento antigo): nada a contar");
        var gone = SessionJournalRules.Begin("boot-b", T0, null, false, missing: true, Fake);
        t.True(gone.Pending?.Missing == true, "pareado e sem diario: diario sumiu");
        var bad = SessionJournalRules.Begin("boot-b", T0, null, true, missing: true, Fake);
        t.Eq(bad.Pending?.Reason, "diario-ilegivel", "diario corrompido: desconhecido");
        var normal = SessionJournalRules.Begin("boot-b", T0, J(), false, false, Fake);
        t.Eq(normal.Pending?.BootId, "boot-a", "sessao anterior aceita: relata ela");
        t.Eq(normal.BootId, "boot-b", "diario novo com o boot novo");
        var offline = J();
        offline.Acked = false;
        offline.Pending = new PrevRun { BootId = "boot-0", Ended = SessionEnd.Power };
        var carried = SessionJournalRules.Begin("boot-c", T0, offline, false, false, Fake);
        t.Eq(carried.Pending?.BootId, "boot-0", "sessao anterior nunca chegou ao servidor: repassa o relato de antes");

        t.Group("R15: USB no diario");
        var ju = J();
        for (var i = 0; i < 7; i++)
            SessionJournalRules.AddUsb(ju, new UsbRemoval { At = Finding.FormatUtc(T0.AddSeconds(i * 10)), Name = "USB " + i, Id = "USB\\" + i }, T0.AddMinutes(1));
        t.Eq(ju.Usb.Count, SessionJournalRules.MaxUsb, "guarda no maximo 5");
        t.Eq(ju.Usb[^1].Name, "USB 6", "mais novo por ultimo");
        SessionJournalRules.AddUsb(ju, new UsbRemoval { At = Finding.FormatUtc(T0.AddSeconds(60.5)), Name = "USB 6", Id = "USB\\6" }, T0.AddMinutes(1));
        t.Eq(ju.Usb.Count, SessionJournalRules.MaxUsb, "mesmo aparelho no mesmo instante: nao repete");
        SessionJournalRules.AddUsb(ju, new UsbRemoval { At = Finding.FormatUtc(T0.AddMinutes(20)), Name = "novo", Id = "USB\\n" }, T0.AddMinutes(20));
        t.Eq(ju.Usb.Count, 1, "remocoes de mais de 10 min saem");

        var mouse = UsbNames.FromInterfacePath(@"\\?\HID#VID_046D&PID_C52B&MI_00#7&2a1b&0&0000#{4d1e55b2-f16f-11cf-88cb-001111000030}");
        t.Eq(mouse?.Name, "HID 046D:C52B", "HID: fabricante:produto");
        var pen = UsbNames.FromInterfacePath(@"\\?\USBSTOR#Disk&Ven_SanDisk&Prod_Cruzer_Blade&Rev_1.00#4C530001#{53f56307-b6bf-11d0-94f2-00a0c91efb8b}");
        t.True(pen?.Name.Contains("SanDisk Cruzer Blade") == true, "pendrive: fabricante e modelo");
        t.True(UsbNames.FromInterfacePath(@"\\?\ROOT#NET#0000#{cac88484-7515-4c03-82e6-71a87abac361}") is null, "placa virtual: ignora");
        t.True(UsbNames.FromInterfacePath(@"\\?\SCSI#Disk&Ven_NVMe&Prod_Samsung#4&1#{53f56307-b6bf-11d0-94f2-00a0c91efb8b}") is null, "SSD interno: ignora");
        t.True(UsbNames.FromInterfacePath(null) is null, "vazio: ignora");

        t.Group("R15: diario em disco (protegido)");
        var path = Path.Combine(Path.GetTempPath(), $"hidra-r15-{Guid.NewGuid():N}.dat");
        try
        {
            var s1 = new SessionStore(path);
            s1.Alive(true, false); // antes do Begin: nao grava por cima do diario anterior
            t.False(File.Exists(path), "antes do Begin nada e gravado");
            t.True(s1.Begin("boot-1", paired: false) is null, "sem diario e sem pareamento antigo: nada");
            s1.Alive(true, true);
            s1.AddUsb(new UsbRemoval { At = Finding.FormatUtc(DateTime.UtcNow), Name = "HID 1:2", Id = "HID\\1" });
            s1.Acked();
            var raw = File.ReadAllBytes(path);
            t.False(System.Text.Encoding.UTF8.GetString(raw).Contains("boot-1"), "arquivo nao e texto puro (DPAPI)");
            var pr = new SessionStore(path).Begin("boot-2", paired: true);
            t.Eq(pr?.BootId, "boot-1", "proxima abertura le a anterior");
            t.True(pr!.Game && pr.Review, "jogo e analise do ultimo vivo");
            t.Eq(pr.Usb?.Count ?? 0, 1, "USB removido vai junto");
            t.True(pr.Ended is SessionEnd.Killed or SessionEnd.Unknown, "sem fechar: morto/desconhecido");
            var s3 = new SessionStore(path);
            var pending = s3.Begin("boot-3", paired: true);
            t.Eq(pending?.BootId, "boot-1", "boot-2 nunca teve sinal aceito: repassa o relato do boot-1");
            s3.MarkClosed("sair");
            s3.Acked();
            t.Eq(new SessionStore(path).Begin("boot-4", paired: true)?.Ended, SessionEnd.Clean, "fechou pelo menu: limpo");
            File.WriteAllBytes(path, new byte[] { 1, 2, 3 });
            t.Eq(new SessionStore(path).Begin("boot-5", paired: true)?.Reason, "diario-ilegivel", "arquivo estragado: desconhecido");
            File.Delete(path);
            t.True(new SessionStore(path).Begin("boot-6", paired: true)?.Missing == true, "arquivo apagado com o PC pareado: sumiu");
        }
        finally
        {
            try { File.Delete(path); } catch { /* ignora */ }
        }

        t.Group("R15: protocolo v1.11");
        var req = new HeartbeatRequest { BootId = "b", PrevRun = new PrevRun { BootId = "a", Ended = SessionEnd.Power, Usb = new() { new UsbRemoval { At = "2026-12-02T14:00:00Z", Name = "x", Id = "y" } } } };
        var js = JsonSerializer.Serialize(req, Json.Options);
        t.True(js.Contains("\"prev_run\":{") && js.Contains("\"ended\":\"power\"") && js.Contains("\"last_beat_at\"") == false, "prev_run em snake_case (sem campos nulos)");
        t.True(js.Contains("\"usb\":[{\"at\":\"2026-12-02T14:00:00Z\""), "usb com at/name/id");
        t.False(JsonSerializer.Serialize(new HeartbeatRequest(), Json.Options).Contains("prev_run"), "sem relato: campo nao vai");
        var resp = JsonSerializer.Deserialize<HeartbeatResponse>("{\"ok\":true,\"review\":true}", Json.Options);
        t.True(resp?.Review == true, "review do servidor");
        t.True(JsonSerializer.Deserialize<HeartbeatResponse>("{\"ok\":true}", Json.Options)?.Review is null, "servidor antigo: sem review");

        t.Group("R15: cabo de panico configurado");
        const string taskPanic = """
            <Task xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task"><Triggers><EventTrigger>
            <Subscription>&lt;QueryList&gt;&lt;Query Path="Microsoft-Windows-Kernel-PnP/Configuration"&gt;&lt;Select&gt;*[System[EventID=410]]&lt;/Select&gt;&lt;/Query&gt;&lt;/QueryList&gt;</Subscription>
            </EventTrigger></Triggers><Actions><Exec><Command>cmd.exe</Command><Arguments>/c wevtutil cl System &amp; shutdown /s /f /t 0</Arguments></Exec></Actions></Task>
            """;
        var fp = DeadmanRules.FromTaskXml(@"\Limpeza", taskPanic, T0);
        t.Eq(fp?.Code, FindingCodes.DeadmanTrigger, "tarefa: aparelho saiu -> apaga registros e desliga");
        t.Eq(fp?.Severity, Severity.High, "comando destrutivo: grave");
        const string taskScript = """
            <Task><Triggers><EventTrigger><Subscription>DriverFrameworks-UserMode</Subscription></EventTrigger></Triggers>
            <Actions><Exec><Command>powershell.exe</Command><Arguments>-File C:\x\a.ps1</Arguments></Exec></Actions></Task>
            """;
        t.Eq(DeadmanRules.FromTaskXml(@"\X", taskScript, T0)?.Severity, Severity.Medium, "aparelho -> script desconhecido: medio");
        const string taskVendor = """
            <Task><Triggers><EventTrigger><Subscription>Kernel-PnP</Subscription></EventTrigger></Triggers>
            <Actions><Exec><Command>C:\Program Files\Logitech\LGHUB\lghub.exe</Command><Arguments>--background</Arguments></Exec></Actions></Task>
            """;
        t.True(DeadmanRules.FromTaskXml(@"\Logitech", taskVendor, T0) is null, "aparelho -> abre programa do fabricante: normal");
        const string taskLogon = """
            <Task><Triggers><LogonTrigger/></Triggers><Actions><Exec><Command>shutdown.exe</Command><Arguments>/s</Arguments></Exec></Actions></Task>
            """;
        t.True(DeadmanRules.FromTaskXml(@"\Desligar", taskLogon, T0) is null, "desligar agendado sem gatilho de aparelho: normal");
        t.True(DeadmanRules.FromTaskXml(@"\Microsoft\Windows\X", taskPanic, T0) is null, "tarefa da Microsoft: ignora");
        t.True(DeadmanRules.FromTaskXml(@"\Ruim", "<nao e xml", T0) is null, "XML quebrado: ignora");
        const string taskTool = """
            <Task><Triggers><BootTrigger/></Triggers><Actions><Exec><Command>C:\tools\buskill.exe</Command></Exec></Actions></Task>
            """;
        t.Eq(DeadmanRules.FromTaskXml(@"\BK", taskTool, T0)?.Severity, Severity.High, "ferramenta de panico conhecida: grave mesmo sem gatilho");
        var wmi = DeadmanRules.FromWmi("usb", "SELECT * FROM __InstanceDeletionEvent WITHIN 1 WHERE TargetInstance ISA 'Win32_USBHub'", "kill",
            "taskkill /f /im HidraAC.exe", T0);
        t.Eq(wmi?.Severity, Severity.High, "WMI: USB saiu -> taskkill: grave");
        t.True(DeadmanRules.FromWmi("bvt", "SELECT * FROM __TimerEvent", "BVTConsumer", "cscript KernCap.vbs", T0) is null, "WMI de timer (padrao do Windows): ignora");
        t.Eq(HidraAC.Checks.DeadmanCheck.RefName("\\\\.\\root\\subscription:__EventFilter.Name=\"usb\""), "usb", "nome da referencia WMI");

        t.Group("R15: limpeza em rajada");
        var burst = new CleanupBurst();
        var cleared = Finding.Create(FindingCodes.EventLogCleared, Severity.High, "Registros apagados", "System 2026-12-02 14:00Z");
        var usn = Finding.Create(FindingCodes.UsnJournalReset, Severity.High, "USN", "C:");
        var pf = Finding.Create(FindingCodes.PrefetchEmpty, Severity.Medium, "Prefetch", "vazio");
        t.True(burst.Observe(new[] { cleared, usn }, T0, false, false) is null, "1a varredura e a linha de base");
        t.True(burst.Observe(new[] { cleared }, T0.AddMinutes(1), false, false) is null, "uma limpeza so: nada");
        var b = burst.Observe(new[] { usn }, T0.AddMinutes(3), true, false);
        t.Eq(b?.Code, FindingCodes.CleanupBurst, "duas limpezas diferentes em 10 min: rajada");
        t.Eq(b?.Severity, Severity.High, "durante a analise: grave");
        t.True(b!.Detail.Contains("2026-12-02 14:03Z") && b.Detail.Contains("análise"), "detalhe com hora (o servidor confere a janela)");
        t.True(burst.Observe(new[] { pf }, T0.AddMinutes(4), true, false) is null, "nao repete dentro de 10 min");
        var later = burst.Observe(new[] { pf, cleared }, T0.AddMinutes(30), false, false);
        t.Eq(later?.Severity, Severity.Medium, "fora da analise e sem jogo: medio");
        var b2 = new CleanupBurst();
        b2.Observe(Array.Empty<Finding>(), T0, false, false);
        var ccleaner = Finding.Create(FindingCodes.ProcessMatch, Severity.Medium, "CCleaner aberto", "ccleaner64.exe");
        var aim = Finding.Create(FindingCodes.ProcessMatch, Severity.High, "Aimbot", "x.exe");
        t.True(b2.Observe(new[] { aim, usn }, T0.AddMinutes(1), false, true) is null, "programa que nao e limpeza nao conta");
        t.Eq(b2.Observe(new[] { ccleaner }, T0.AddMinutes(2), false, true)?.Severity, Severity.High, "limpador + USN com jogo aberto: grave");

        t.Group("R15: modo analise (varredura e prints)");
        var pol = Policy.BuiltIn();
        pol.Normalize();
        t.Eq(ScanScheduler.IntervalSeconds(pol, false, review: true), Math.Min(pol.ScanSeconds, 10), "analise: varredura a cada 10 s");
        t.Eq(ScanScheduler.IntervalSeconds(pol, false), pol.ScanSeconds, "sem analise: normal");
        var ss = new ScanScheduler();
        ss.Due(T0, false, pol, out _);
        ss.Done(T0);
        t.True(ss.Due(T0.AddSeconds(1), false, pol, out var why, review: true) && why == "analise comecou", "analise comecou: varre na hora");
        ss.Done(T0.AddSeconds(1));
        t.False(ss.Due(T0.AddSeconds(5), false, pol, out _, review: true), "5 s depois: ainda nao");
        t.True(ss.Due(T0.AddSeconds(12), false, pol, out _, review: true), "10 s depois: varre");

        pol.PrintOnlyInGame = true;
        var ps = new PrintScheduler();
        t.False(ps.Tick(T0, false, pol, out _), "sem jogo e sem analise: sem print");
        t.True(ps.Tick(T0.AddSeconds(5), false, pol, out var pwhy, review: true) && pwhy == "analise comecou", "analise comecou: print na hora, mesmo sem jogo");
        t.False(ps.Tick(T0.AddSeconds(30), false, pol, out _, review: true), "30 s depois: nao");
        t.True(ps.Tick(T0.AddSeconds(66), false, pol, out _, review: true), "1 min depois: print");
        t.False(ps.Tick(T0.AddSeconds(200), false, pol, out _), "analise acabou e sem jogo: para");
    }
}
