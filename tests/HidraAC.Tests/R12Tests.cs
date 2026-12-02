using System.Buffers.Binary;
using HidraAC.Core;
using HidraAC.Net;
using HidraAC.Platform;

/// <summary>Rodada 12 (1.6.0): correcoes da revisao independente.</summary>
internal static partial class R12Tests
{
    public static void Run(T t)
    {
        GroupA(t);
        GroupB(t);
        GroupC(t);
        GroupD(t);
    }

    private static void GroupA(T t)
    {
        t.Group("A1: 401/403/426 so com o erro do servidor");
        var html401 = ApiClient.Parse<PolicyResponse>(401, "<html><body>Unauthorized</body></html>");
        t.False(html401.Revoked, "401 em HTML de proxy nao desconecta");
        t.True(html401.Transient, "401 em HTML = falha passageira");
        var html403 = ApiClient.Parse<PolicyResponse>(403, "<!DOCTYPE html><title>Cloudflare</title>");
        t.False(html403.Banned, "403 do Cloudflare nao bane");
        t.True(html403.Transient, "403 em HTML = falha passageira");
        var json403other = ApiClient.Parse<PolicyResponse>(403, """{"ok":false,"error":"forbidden"}""");
        t.False(json403other.Banned, "403 com outro erro nao bane");
        var revoked = ApiClient.Parse<PolicyResponse>(401, """{"ok":false,"error":"revoked","message":"x"}""");
        t.True(revoked.Revoked && !revoked.Transient, "401 revoked do servidor desconecta");
        var banned = ApiClient.Parse<PolicyResponse>(403, """{"ok":false,"error":"banned","message":"m","ban":{"id":7,"reason":"cheat"}}""");
        t.True(banned.Banned && banned.Ban?.Id == 7, "403 banned com o ban");
        var outdated = ApiClient.Parse<PolicyResponse>(426, """{"ok":false,"error":"outdated"}""");
        t.True(outdated.Outdated && !outdated.Transient, "426 outdated");
        t.False(ApiClient.Parse<PolicyResponse>(426, "upgrade required").Outdated, "426 sem JSON nao trava o app");
        t.True(ApiClient.Parse<PolicyResponse>(200, "<html>portal do wi-fi</html>").Transient, "200 em HTML (portal) = passageira");
        t.True(ApiClient.Parse<PolicyResponse>(502, "").Transient && ApiClient.Parse<PolicyResponse>(429, "").Transient, "502/429 = passageira");
        t.False(ApiClient.Parse<FindingsResponse>(400, """{"ok":false,"error":"bad_request"}""").Transient, "400 do servidor nao e passageira");
        t.Eq(ErrorText.For(html403).Contains("banido"), false, "texto do 403 estranho nao fala em banido");

        t.Group("A2: congelamento so e high com jogo aberto");
        var e = new FreezeEvent(30, false);
        t.Eq(FreezeDetector.Finding(e, false, DateTime.UtcNow).Severity, Severity.Info, "sem jogo = info (Modern Standby)");
        t.Eq(FreezeDetector.Finding(e, true, DateTime.UtcNow).Severity, Severity.High, "com jogo = high");
        var fresh = new FreezeDetector();
        t.Eq(fresh.Tick(10_000_000, 9_000_000), null, "detector novo: a 1a batida depois de horas parado nao acusa");

        t.Group("A3: vigia de liberacao e trava");
        t.Eq(BanLockRules.WatchEvery(true), TimeSpan.FromSeconds(20), "banido confere a cada 20 s");
        t.Eq(BanLockRules.WatchEvery(false), TimeSpan.FromSeconds(60), "desatualizado confere a cada 60 s");
        var m0 = MonoClock.Now;
        t.True(BanLockRules.CanLock(null, m0), "primeira trava");
        t.False(BanLockRules.CanLock(m0, m0.AddMinutes(9)), "outra trava em 9 min: nao");
        t.True(BanLockRules.CanLock(m0, m0.AddMinutes(10)), "10 min depois: pode");

        t.Group("A4: tempo maximo por chamada");
        t.Eq(ApiClient.JsonTimeout, TimeSpan.FromSeconds(10), "JSON 10 s");
        t.Eq(ApiClient.UploadTimeout, TimeSpan.FromSeconds(120), "print/telagem 120 s");

        t.Group("A5: relogio monotonico");
        var a = MonoClock.Now;
        Thread.Sleep(20);
        var b = MonoClock.Now;
        t.True(b > a && (b - a).TotalMilliseconds < 5000, "anda para frente com o TickCount64");
        var sched = new HourlyBudget();
        t.True(sched.TryTake(a, 1), "limite usa o relogio que recebe (o Agent passa o monotonico)");

        t.Group("A6: servico precisa de 2 amostras seguidas desligado");
        ServiceSnapshot S(string n, bool ok) => new(n, n, true, ok, "high");
        var w = new ServiceWatch();
        var now = DateTime.UtcNow;
        t.Eq(w.Evaluate(new[] { S("SysMain", true) }, false, true, null, now).TurnedOff.Count, 0, "ligado");
        t.Eq(w.Evaluate(new[] { S("SysMain", false) }, false, true, null, now).TurnedOff.Count, 0, "1a amostra parada (StopPending/reinicio): nada");
        t.Eq(w.Evaluate(new[] { S("SysMain", true) }, false, true, null, now).TurnedOff.Count, 0, "voltou: zera");
        t.Eq(w.Evaluate(new[] { S("SysMain", false) }, false, true, null, now).TurnedOff.Count, 0, "parou de novo: 1a amostra");
        t.Eq(w.Evaluate(new[] { S("SysMain", false) }, false, true, null, now).TurnedOff.Count, 1, "2a seguida: SERVICE_TURNED_OFF_DURING_RUN");
        t.True(typeof(ServiceListUnavailableException).IsSubclassOf(typeof(Exception)), "lista do Windows indisponivel vira excecao (sem 'nao existe')");

        t.Group("A7: PE truncado nunca derruba a varredura");
        var good = PeSample.Build(true, new[] { "OpenProcess", "VirtualAllocEx", "WriteProcessMemory" }, new[] { "NtCreateThreadEx" });
        var threw = false;
        for (var len = 0; len <= good.Length; len += 7)
        {
            try { PeImports.Parse(good[..len]); }
            catch { threw = true; }
        }
        t.False(threw, "todos os cortes do arquivo: sem excecao");
        var tiny = (byte[])good.Clone();
        BinaryPrimitives.WriteUInt16LittleEndian(tiny.AsSpan(0x84 + 16), 96); // PE32+ com cabecalho opcional de 96 bytes
        t.Eq(PeImports.Parse(tiny), null, "PE32+ com optSize 96 = ilegivel (antes: ArgumentOutOfRange)");
        var lying = (byte[])good.Clone();
        BinaryPrimitives.WriteUInt32LittleEndian(lying.AsSpan(0x84 + 20 + 108), 0xFFFFFFFF); // NumberOfRvaAndSizes absurdo
        t.True(PeImports.Parse(lying) is not null, "NumberOfRvaAndSizes absurdo e limitado ao cabecalho");
        var rnd = new Random(12);
        var fuzzThrew = false;
        for (var i = 0; i < 300; i++)
        {
            var f = (byte[])good.Clone();
            for (var k = 0; k < 12; k++) f[0x80 + rnd.Next(f.Length - 0x80)] = (byte)rnd.Next(256);
            try { PeImports.Parse(f); }
            catch { fuzzThrew = true; }
        }
        t.False(fuzzThrew, "300 arquivos com bytes trocados: sem excecao");

        t.Group("A8: hwid do pareamento quando a leitura falha");
        var saved = new Hwid { Machine = "m1", Board = "b1", Disk = "d1" };
        var ok = HwidMerge.With(new Hwid { Machine = "m1", Board = "b1", Disk = "d1" }, saved, false);
        t.True(ok.Machine == "m1" && ok.Disk == "d1", "leitura boa = ela mesma");
        var partial = HwidMerge.With(new Hwid { Machine = "m1", Board = "", Disk = "" }, saved, false);
        t.True(partial.Board == "b1" && partial.Disk == "d1", "parte que nao leu usa a salva");
        var fb = HwidMerge.With(new Hwid { Machine = "m1", Board = "b1", Disk = "d-index0" }, saved, true);
        t.Eq(fb.Disk, "d1", "disco do Index 0 (fallback) usa o salvo: sem DEVICE_MISMATCH falso");
        t.Eq(HwidMerge.With(new Hwid { Machine = "m2", Board = "b2", Disk = "d2" }, saved, false).Machine, "m2", "PC trocado de verdade continua aparecendo");
        t.Eq(HwidMerge.With(new Hwid { Disk = "x" }, null, true).Disk, "x", "sem salvo: o que leu");
        t.Eq(Wmi.Timeout, TimeSpan.FromSeconds(10), "WMI com 10 s");
        t.Eq(Wmi.Options().Timeout, TimeSpan.FromSeconds(10), "EnumerationOptions.Timeout = 10 s");

        t.Group("A9: fila: limite devolvido e lote recusado vai para rejeitados.json");
        var hb = new HourlyBudget();
        var h0 = MonoClock.Now;
        t.True(hb.TryTake(h0, 300, 50), "reserva 50");
        hb.Refund(50);
        t.Eq(hb.Used(h0), 0, "falhou: devolve os 50");
        var dir = Path.Combine(Path.GetTempPath(), "hidra-r12-" + Guid.NewGuid().ToString("N"));
        try
        {
            var q = new PendingFindings(Path.Combine(dir, "pendentes.json"));
            var bad = Finding.Create("PROCESS_MATCH", "high", "x", "ruim", DateTime.UtcNow);
            var good2 = Finding.Create("PROCESS_MATCH", "high", "x", "bom", DateTime.UtcNow);
            q.Add(new[] { bad, good2 });
            var head = q.Peek(1);
            t.Eq(q.Rejected(head, 400), 0, "1a recusa: fica");
            t.Eq(new PendingFindings(q.FilePath).Peek(1)[0].Detail, "ruim", "contagem de recusas sobrevive ao disco");
            q.Rejected(q.Peek(1), 400);
            t.Eq(q.Rejected(q.Peek(1), 422), 1, "3a recusa: sai da fila");
            t.Eq(q.Peek(10).Single().Detail, "bom", "o resto da fila anda");
            t.True(File.Exists(q.RejectedPath) && File.ReadAllText(q.RejectedPath).Contains("ruim"), "guardado em rejeitados.json");
            File.WriteAllText(q.FilePath, """[{"code":"X","severity":"info","label":"l","detail":"formato 1.5.0"}]""");
            t.Eq(new PendingFindings(q.FilePath).Peek(1)[0].Detail, "formato 1.5.0", "le a fila no formato da 1.5.0");
        }
        finally
        {
            try { Directory.Delete(dir, true); } catch { /* ignora */ }
        }

        t.Group("A10: telagem cabe nos 4 MB");
        var rep = new ScreenshareReport();
        var rows = Enumerable.Range(0, 4000).Select(i => ReportRows.Row(("caminho", $@"C:\x\{Guid.NewGuid():N}\{i}.exe"), ("sha256", Guid.NewGuid().ToString("N") + Guid.NewGuid().ToString("N")))).ToList();
        rep.Sections.Extra["processos"] = rows;
        rep.Sections.Extra["janelas"] = Enumerable.Range(0, 50).Select(i => ReportRows.Row(("titulo", "j" + i))).ToList();
        var full = ReportBuilder.GzipUnderLimit(rep, int.MaxValue);
        var small = ReportBuilder.GzipUnderLimit(rep, full.Length / 3);
        t.True(small.Length <= full.Length / 3, $"cortou ate caber ({full.Length / 1024} KB -> {small.Length / 1024} KB)");
        t.True(rep.Truncated.TryGetValue("processos", out var tr) && tr, "marcou truncated na maior secao");
        t.False(rep.Truncated.ContainsKey("janelas"), "secao pequena intacta");
        t.True(((System.Collections.IList)rep.Sections.Extra["processos"]).Count < 4000, "linhas cortadas");
    }
}
