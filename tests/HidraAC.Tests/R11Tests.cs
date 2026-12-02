using HidraAC.Core;
using HidraAC.Platform;

/// <summary>Rodada 11: congelamento, queda de conexao, fila em disco e limites do servidor.</summary>
internal static class R11Tests
{
    public static void Run(T t)
    {
        t.Group("Congelamento (APP_SUSPENDED): relogio injetavel");
        var d = new FreezeDetector();
        long b = 1_000_000, u = 500_000;
        t.Eq(d.Tick(b, u), null, "primeira batida");
        for (var i = 0; i < 5; i++)
        {
            b += 1000; u += 1000;
            t.Eq(d.Tick(b, u), null, $"batida normal {i + 1}");
        }
        b += 19_000; u += 19_000;
        t.Eq(d.Tick(b, u), null, "19 s parado (carga do PC) nao conta");
        b += 35_000; u += 35_000;
        var frozen = d.Tick(b, u);
        t.True(frozen is { Sleep: false, GapSeconds: 35 }, "35 s nos dois relogios = processo congelado");
        b += 1000; u += 1000;
        t.Eq(d.Tick(b, u), null, "volta ao normal");
        b += 3_600_000; u += 800;
        var slept = d.Tick(b, u);
        t.True(slept is { Sleep: true, GapSeconds: 3600 }, "1 h no comum e quase nada no unbiased = PC dormiu");
        b += 40_000; u += 40_000 - 500;
        t.True(d.Tick(b, u) is { Sleep: false }, "congelado mesmo com relogios um pouco diferentes");

        var f = FreezeDetector.Finding(new FreezeEvent(42, false), true, new DateTime(2026, 12, 2, 12, 0, 0, DateTimeKind.Utc));
        t.Eq(f.Code, "APP_SUSPENDED", "codigo APP_SUSPENDED");
        t.Eq(f.Severity, Severity.High, "high");
        t.Eq(f.Label, "Processo do Hidra AC ficou congelado 42 s", "label com os segundos");
        t.True(f.Data!["gap_s"] is long g && g == 42 && f.Data["game_open"] is true && f.Data["sleep"] is false, "data {gap_s, game_open, sleep:false}");

        t.Group("Queda de conexao (HEARTBEAT_GAP)");
        var now = new DateTime(2026, 12, 2, 12, 0, 0, DateTimeKind.Utc);
        var c = new ConnectionGap();
        t.Eq(c.Success(1000, now), null, "sucesso sem falha antes = nada");
        c.Fail(10_000, "rede");
        c.Fail(25_000, "rede");
        t.Eq(c.Success(50_000, now), null, "40 s sem conexao = nada (limite 45 s)");
        c.Fail(100_000, "rede");
        c.Fail(115_000, "status 503");
        c.Fail(130_000, "status 503");
        var gap = c.Success(170_000, now);
        t.True(gap is not null && gap.Code == "HEARTBEAT_GAP" && gap.Severity == Severity.Info, "70 s sem conexao = HEARTBEAT_GAP info");
        t.Eq(gap!.Label, "Sem conexão por 70 s", "label com os segundos");
        t.True(gap.Data!["gap_s"] is long gs && gs == 70 && gap.Data["failures"] is int fl && fl == 3 && (string)gap.Data["last_error"] == "status 503", "data {gap_s, failures, last_error}");
        t.Eq(c.Success(200_000, now), null, "zera depois de avisar");
        c.Fail(300_000, "rede");
        c.MarkFrozen();
        t.Eq(c.Success(400_000, now), null, "congelou no meio: quem conta e o APP_SUSPENDED");
        c.MarkFrozen(); // sem falhas: nao marca nada
        c.Fail(500_000, "rede");
        t.True(c.Success(560_000, now) is not null, "congelamento antigo nao apaga uma queda nova");

        t.Group("Espera entre tentativas (429/5xx/rede)");
        t.Eq(string.Join(",", Enumerable.Range(0, 9).Select(Backoff.Seconds)), "0,5,10,20,40,60,60,60,60", "5, 10, 20, 40 e teto de 60 s");
        t.Eq(Backoff.Seconds(1000), 60, "muitas falhas: continua 60 s");

        t.Group("Limites por hora (janela deslizante)");
        var hb = new HourlyBudget();
        var t0 = new DateTime(2026, 12, 2, 12, 0, 0, DateTimeKind.Utc);
        var ok = 0;
        for (var i = 0; i < 150; i++) if (hb.TryTake(t0.AddSeconds(i), RateLimits.PrintsPerHour)) ok++;
        t.Eq(ok, RateLimits.PrintsPerHour, "nunca passa do teto na hora");
        t.False(hb.TryTake(t0.AddMinutes(59), RateLimits.PrintsPerHour), "ainda na mesma hora");
        t.True(hb.TryTake(t0.AddMinutes(60).AddSeconds(1), RateLimits.PrintsPerHour), "uma hora depois libera");
        var fb = new HourlyBudget();
        t.True(fb.TryTake(t0, 300, 250), "lote de 250 cabe");
        t.False(fb.TryTake(t0, 300, 60), "lote que estoura nao entra inteiro");
        t.Eq(fb.Used(t0), 250, "lote recusado nao consome");

        t.Group("Limites do servidor: conta dos prints");
        const int periodic = 30, menuTests = 4, menuPrints = 1 + 6, findingPrints = 10, staffPrints = 10;
        var worst = periodic + menuTests * menuPrints + findingPrints + staffPrints;
        t.True(worst < RateLimits.PrintsPerHour, $"hora pesada ({worst} prints) abaixo do teto do app");
        t.True(RateLimits.PrintsPerHour < RateLimits.ServerPrintsPerHour, "teto do app abaixo dos 120 do servidor");
        t.True(RateLimits.AutoPrintsPerHour < RateLimits.PrintsPerHour, "automaticos deixam espaco para a staff");
        t.True(RateLimits.FindingsPerHour < RateLimits.ServerFindingsPerHour, "achados abaixo de 400");
        t.True(RateLimits.ReportsPerHour < RateLimits.ServerReportsPerHour, "telagens abaixo de 12");
        t.True(RateLimits.DistinctFilesPerRun < RateLimits.ServerDistinctFiles, "arquivos abaixo de 20.000");
        t.True(MenuProbeRules.MaxKeys + 1 <= 11, "teste de menu: no maximo 11 prints");

        t.Group("Arquivos distintos por execucao");
        var cache = new FingerprintCache { MaxDistinct = 3 };
        var when = new DateTime(2026, 12, 1, 0, 0, 0, DateTimeKind.Utc);
        for (var i = 0; i < 5; i++)
            cache.Add(new FingerprintEntry { File = new FileCandidate($@"C:\a\{i}.exe", 10, when, "process"), Sha256 = new string((char)('a' + i), 64), Signer = "" });
        t.Eq(cache.TakePending(100).Count, 3, "para de juntar no limite");
        cache.Add(new FingerprintEntry { File = new FileCandidate(@"C:\a\z.exe", 10, when, "process"), Sha256 = new string('9', 64), Signer = "" });
        t.Eq(cache.TakePending(100).Count, 0, "enviados contam no limite");

        t.Group("Fila de achados em disco");
        var dir = Path.Combine(Path.GetTempPath(), "hidra-r11-" + Guid.NewGuid().ToString("N"));
        var file = Path.Combine(dir, "pendentes.json");
        try
        {
            var q = new PendingFindings(file);
            t.Eq(q.Count, 0, "sem arquivo = vazia");
            var a = Finding.Create("APP_SUSPENDED", "high", "Processo do Hidra AC ficou congelado 30 s", "com o jogo aberto", when).With(("gap_s", 30L), ("game_open", true));
            var bb = Finding.Create("PROCESS_MATCH", "high", "Cheat Engine", "cheatengine.exe", when);
            q.Add(new[] { a, bb });
            t.True(File.Exists(file), "gravou no disco");
            var q2 = new PendingFindings(file);
            var back = q2.Peek(10);
            t.Eq(back.Count, 2, "outra abertura le os 2");
            t.Eq(back[0].Label, a.Label, "mesma ordem e texto");
            t.Eq(back[0].Data!["gap_s"].ToString(), "30", "data sobrevive ao disco");
            q2.Remove(new[] { back[0] });
            t.Eq(new PendingFindings(file).Peek(10).Single().Code, "PROCESS_MATCH", "tira so o enviado");
            q2.Remove(q2.Peek(10));
            t.False(File.Exists(file), "fila vazia apaga o arquivo");
            q2.Add(Enumerable.Range(0, PendingFindings.Max + 25).Select(i => Finding.Create("X", "info", "l", "d" + i, when)));
            var big = new PendingFindings(file);
            t.Eq(big.Count, PendingFindings.Max, "no maximo 1000");
            t.Eq(big.Peek(1)[0].Detail, "d25", "descarta os mais antigos");
            File.WriteAllText(file, "{lixo");
            t.Eq(new PendingFindings(file).Count, 0, "arquivo estragado = comeca vazia");
        }
        finally
        {
            try { Directory.Delete(dir, true); } catch { /* ignora */ }
        }
    }
}
