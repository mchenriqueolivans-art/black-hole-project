using System.Diagnostics;
using System.Text;
using HidraAC;
using HidraAC.Checks;
using HidraAC.Core;
using HidraAC.Platform;

/// <summary>
/// Fechamento do ramo aprimora-drael (app 1.14.0, protocolo v1.16): o que os revisores acharam e foi corrigido sem
/// remover nada — Raw Input ligado pela primeira vez sem alarme falso do polling USB, "dois aparelhos" sem clique de
/// macro/mesa/VM, clone so com simultaneidade, foco por outro exe so da mesma instalacao (foco_por), uma enumeracao
/// so sem jogo, fase do INICIO da queda, Amcache parcial refeito e logs sem pico, PCA com um File.Exists por caminho,
/// nome do Amcache sem letra-lixo na frente e code page do sistema.
/// </summary>
internal static class R23FechamentoTests
{
    private static readonly DateTime Now = new(2026, 12, 4, 12, 0, 0, DateTimeKind.Utc);

    public static void Run(T t)
    {
        Cadencia(t);
        DoisAparelhos(t);
        Clone(t);
        Foco(t);
        Queda(t);
        Amcache(t);
        Pca(t);
    }

    // ---------------------------------------------------------------- #1/#13: polling USB nao vira high
    private static CadenceReport Ring(Func<int, long> intervaloUs, Func<int, (short, short)> passo)
    {
        var ring = new CadenceStats();
        long acc = 0;
        for (var i = 0; i < CadenceStats.Capacity; i++)
        {
            acc += intervaloUs(i);
            var (dx, dy) = passo(i);
            ring.Record(acc, dx, dy);
        }
        return ring.Drain(() => 1_000_000); // relogio em microssegundos
    }

    private static void Cadencia(T t)
    {
        t.Group("Fechamento 1.14.0: mouse USB de 125 Hz (8 ms ± 0,2) com passos variados nao sai high");
        var rnd = new Random(1234);
        var usb = Ring(_ => 8000 + rnd.Next(-200, 201), _ => ((short)rnd.Next(-25, 26), (short)rnd.Next(-15, 16)));
        t.True(usb.Context is { BateComPollingUsb: true }, "mediana bate com o polling de 8 ms");
        t.True(usb.CvPercent <= CadenceRules.MetronomeCvPercent, $"Cv baixo como um metrônomo ({usb.CvPercent:F2}%)");
        t.Eq(CadenceRules.RawSeverity(usb), Severity.High, "os limiares sozinhos davam high (por isso o teto)");
        t.True(CadenceRules.ExplainedByUsbPolling(usb.Context), "explicado pelo polling USB (passos variados)");
        t.Eq(CadenceRules.Severity(usb), Severity.Low, "INPUT_REGULARITY no maximo low");
        t.False(CadenceRules.Severity(usb) == Severity.High, "nunca high");
        using (var ctx = new ScanContext { Policy = Policy.BuiltIn(), IsAdmin = true, NowUtc = Now, Game = GameSnapshot.None })
        {
            var f = InputCheck.RegularityFinding(ctx, usb, Array.Empty<(string, CadenceReport)>());
            t.True(f is not null && f.Severity == Severity.Low, "achado sai low");
            object? semTeto = null;
            f?.Data?.TryGetValue("severidade_sem_teto", out semTeto);
            t.Eq(semTeto, (object?)"high", "data.severidade_sem_teto = high (dado para a staff)");
        }

        var rnd2 = new Random(99);
        var macro = Ring(_ => 8000 + rnd2.Next(-200, 201), _ => (3, 0));
        t.True(macro.Context is { DeltaRepetidoPct: > 90 }, "passo repetido");
        t.False(CadenceRules.ExplainedByUsbPolling(macro.Context), "passo repetido nao e so polling");
        t.Eq(CadenceRules.Severity(macro), Severity.High, "macro com passo fixo continua high");

        var rnd3 = new Random(7);
        var recoil = Ring(_ => 8000 + rnd3.Next(-200, 201), _ => (0, 4));
        t.Eq(CadenceRules.Severity(recoil), Severity.High, "puxada vertical fixa continua high");

        var semContexto = CadenceStats.Analyze(Enumerable.Range(0, 400).Select(i => (long)i * 8000).ToArray(), 1_000_000);
        t.Eq(CadenceRules.Severity(semContexto), CadenceRules.RawSeverity(semContexto), "sem contexto (Analyze puro): igual a antes");
        t.Eq(CadenceRules.Severity(semContexto), Severity.High, "metrônomo puro sem contexto: high");
        t.Eq(CadenceRules.FixedStepPct, 25.0, "limite do passo fixo: 25%");
    }

    // ---------------------------------------------------------------- #13: dois aparelhos sem clique/absoluto
    private static void DoisAparelhos(T t)
    {
        t.Group("Fechamento 1.14.0: 'dois aparelhos' so com movimento relativo de verdade");
        Signature? Nenhuma(string _) => null;
        var mouse = new DeviceTraffic("VID_046D&PID_C08B", @"\\?\HID#VID_046D&PID_C08B", 800, 0);
        var tecladoGamer = new DeviceTraffic("VID_1532&PID_0227", @"\\?\HID#VID_1532&PID_0227", 20, 300) { ButtonEvents = 20 };
        var mesa = new DeviceTraffic("VID_056A&PID_0374", @"\\?\HID#VID_056A&PID_0374", 150, 0) { AbsoluteEvents = 150 };
        var touchpad = new DeviceTraffic("HID_TOUCHPAD", @"\\?\HID#ELAN0001", 300, 0);
        t.True(HardwareInputRules.Severity(new[] { mouse, tecladoGamer }, Nenhuma) is null, "mouse + macro de teclado gamer (so clique): nada");
        t.True(HardwareInputRules.Severity(new[] { mouse, mesa }, Nenhuma) is null, "mouse + mesa digitalizadora (absoluto): nada");
        t.Eq(HardwareInputRules.Severity(new[] { mouse, touchpad }, Nenhuma), Severity.Low, "dois com movimento relativo: low (regra de sempre)");
        t.Eq(HardwareInputRules.Severity(new[] { mouse, touchpad, tecladoGamer }, Nenhuma), Severity.Low, "clique nao vira o terceiro aparelho");
        var kmbox = new Signature { Match = "VID_1532&PID_0227", Label = "KMBox", Severity = Severity.High };
        t.Eq(HardwareInputRules.Severity(new[] { mouse, tecladoGamer }, k => k == kmbox.Match ? kmbox : null), Severity.High,
            "aparelho da lista de assinaturas conta mesmo so com clique (triggerbot)");
        t.True(HardwareInputRules.OutOfCount(new[] { mouse, tecladoGamer, mesa }, Nenhuma).Contains("(so clique)"), "fora_da_conta: so clique");
        t.True(HardwareInputRules.OutOfCount(new[] { mouse, tecladoGamer, mesa }, Nenhuma).Contains("(absoluto)"), "fora_da_conta: absoluto");
        t.Eq(HardwareInputRules.OutOfCount(new[] { mouse, touchpad }, Nenhuma), "", "todos contam: vazio");
        t.Eq(mesa.RelativeMoves, 0L, "mesa: 0 movimento relativo");
        t.Eq(new DeviceTraffic("k", "", 10, 0) { ButtonEvents = 3 }.RelativeMoves, 7L, "relativo = mouse - clique - absoluto");

        var log = new InputActivityLog();
        log.Record("VID_056A&PID_0374", "p", true, 0, false, true);
        log.Record("VID_056A&PID_0374", "p", true, 0, false, true);
        log.Record("VID_046D&PID_C08B", "q", true, 0);
        var tr = log.Drain();
        t.Eq(tr.Single(x => x.Key == "VID_056A&PID_0374").AbsoluteEvents, 2L, "Record conta o absoluto a parte");
        t.Eq(tr.Single(x => x.Key == "VID_056A&PID_0374").MouseEvents, 2L, "e continua em MouseEvents (como antes)");
        t.Eq(tr.Single(x => x.Key == "VID_046D&PID_C08B").AbsoluteEvents, 0L, "relativo: 0 absoluto");
    }

    // ---------------------------------------------------------------- #16: clone so com simultaneidade
    private static void Clone(T t)
    {
        t.Group("Fechamento 1.14.0: INPUT_DEVICE_CLONE so com as duas unidades ao mesmo tempo");
        var trocouDePorta = new DeviceTraffic("VID_258A&PID_002A", "p", 900, 0) { Units = 2, UnitSimultaneousWindows = 0 };
        var cloneVivo = new DeviceTraffic("VID_046D&PID_C08B", "q", 900, 0) { Units = 2, UnitSimultaneousWindows = 5 };
        t.Eq(HardwareInputRules.Clones(new[] { trocouDePorta, cloneVivo }).Count, 2, "Clones() continua listando os dois (igual)");
        var rep = HardwareInputRules.ClonesToReport(new[] { trocouDePorta, cloneVivo });
        t.Eq(rep.Select(c => c.Key).ToList(), new List<string> { "VID_046D&PID_C08B" }, "achado so do clone simultaneo");
        t.Eq(HardwareInputRules.ClonesAsData(new[] { trocouDePorta, cloneVivo }), "VID_258A&PID_002A:2", "o outro vai como dado");
        using var ctx = new ScanContext { Policy = Policy.BuiltIn(), IsAdmin = true, NowUtc = Now, Game = GameSnapshot.None };
        var fs = InputCheck.CloneFindings(ctx, new[] { trocouDePorta, cloneVivo }, "Jogo").ToList();
        t.Eq(fs.Count, 1, "um INPUT_DEVICE_CLONE");
        t.True(fs.Count == 1 && fs[0].Severity == Severity.Medium, "medium (nunca high)");
        t.Eq(InputCheck.CloneFindings(ctx, new[] { trocouDePorta }, "Jogo").Count(), 0, "troca de porta sozinha: nenhum achado");
    }

    // ---------------------------------------------------------------- #21 e #7: foco e enumeracao
    private static void Foco(T t)
    {
        t.Group("Fechamento 1.14.0: foco por outro exe so da mesma instalacao (foco_por)");
        var g = new GameDef { Id = "val", Name = "VALORANT", Exe = new() { "VALORANT", "VALORANT-Win64-Shipping", "RiotClientServices" } };
        const string raiz = @"C:\Riot Games\VALORANT\live\VALORANT.exe";
        const string shipping = @"C:\Riot Games\VALORANT\live\ShooterGame\Binaries\Win64\VALORANT-Win64-Shipping.exe";
        const string lancador = @"C:\Riot Games\Riot Client\RiotClientServices.exe";
        t.Eq(GameWatcher.FocusBy(100, "VALORANT-Win64-Shipping.exe", shipping, 100, shipping, g), "jogo", "o proprio processo: jogo");
        t.Eq(GameWatcher.FocusBy(200, "VALORANT.exe", raiz, 100, shipping, g), "outro_exe", "lancador da MESMA instalacao: outro_exe");
        t.Eq(GameWatcher.FocusBy(200, "VALORANT-Win64-Shipping.exe", shipping, 100, raiz, g), "outro_exe", "o contrario tambem");
        t.Eq(GameWatcher.FocusBy(300, "RiotClientServices.exe", lancador, 100, shipping, g), "", "cliente Riot em outra pasta: sem foco");
        t.Eq(GameWatcher.FocusBy(300, "chrome.exe", @"C:\x\chrome.exe", 100, shipping, g), "", "navegador: sem foco");
        t.Eq(GameWatcher.FocusBy(200, "VALORANT.exe", "", 100, shipping, g), "", "caminho desconhecido: so o PID vale (main)");
        t.Eq(GameWatcher.FocusBy(0, "VALORANT.exe", raiz, 100, shipping, g), "", "sem janela na frente");
        t.False(GameWatcher.SameInstall(@"C:\Jogo\a.exe", @"C:\Jogo2\b.exe"), "C:\\Jogo nao e C:\\Jogo2");
        t.True(GameWatcher.SameInstall(@"C:\Jogo\a.exe", @"C:\Jogo\b.exe"), "mesma pasta");

        var tracker = new GameTracker();
        var s = tracker.Tick(new GameProbe("val", "VALORANT.exe", 100, true) { FocusBy = "outro_exe" }, Now);
        var extra = s.ExtraData(Now).ToDictionary(x => x.Key, x => x.Value);
        t.Eq(extra.GetValueOrDefault("foco_por"), (object?)"outro_exe", "data.foco_por = outro_exe (extra, em partida)");
        var s2 = tracker.Tick(new GameProbe("val", "VALORANT.exe", 100, false), Now.AddSeconds(1));
        t.False(s2.ExtraData(Now.AddSeconds(1)).Any(x => x.Key == "foco_por"), "sem foco: sem foco_por");
        t.False(GameSnapshot.None.ExtraData(Now).Any(x => x.Key == "foco_por"), "foto vazia: sem foco_por");

        t.Group("Fechamento 1.14.0: sem jogo, uma enumeracao a cada 5 s no app (dica 'sem jogo')");
        var policy = Policy.Parse("{\"version\":\"t\"}");
        var w = new GameWatcher(() => Array.Empty<Process>());
        w.HintNoGame(Now);
        w.Tick(policy, Now.AddSeconds(1));
        w.Tick(policy, Now.AddSeconds(3));
        t.Eq(w.Enumerations, 0, "o GameAndPrintLoop acabou de enumerar: o Tick nao enumera de novo");
        w.Tick(policy, Now.AddSeconds(6));
        t.Eq(w.Enumerations, 1, "passou 5 s sem dica nova: enumera");
        w.HintNoGame(Now.AddSeconds(10));
        w.Tick(policy, Now.AddSeconds(11));
        t.Eq(w.Enumerations, 1, "dica nova: segura de novo");
        w.HintNoGame(Now.AddSeconds(2)); // dica velha nao volta o relogio
        w.Tick(policy, Now.AddSeconds(16));
        t.Eq(w.Enumerations, 2, "dica velha nao atrasa a proxima enumeracao");
    }

    // ---------------------------------------------------------------- #11: fase do inicio da queda
    private static void Queda(T t)
    {
        t.Group("Fechamento 1.14.0: HEARTBEAT_GAP leva a fase do INICIO da queda");
        var mono = new DateTime(2026, 12, 4, 0, 0, 0, DateTimeKind.Utc);
        var emPartida = new GameSnapshot(GamePhases.EmPartida, "x", "x.exe", 10, true, 30, 300, 400, 0, Now) { TakenAt = mono };
        var gap = Finding.Create(FindingCodes.HeartbeatGap, Severity.Info, "Sem conexão por 90 s", "3 envio(s) falharam", Now);
        Agent.StampGap(gap, emPartida, mono, GameSnapshot.None, mono.AddSeconds(90));
        t.Eq(gap.Data!["fase"].ToString(), GamePhases.EmPartida, "fase = em_partida (quando a queda comecou)");
        t.Eq(gap.Data!["fase_no_envio"].ToString(), GamePhases.SemJogo, "fase_no_envio = sem_jogo (quando a conexao voltou)");
        t.Eq((long)gap.Data!["fase_idade_s"], 0L, "idade da foto no inicio da queda");
        var gap2 = Finding.Create(FindingCodes.HeartbeatGap, Severity.Info, "x", "y", Now);
        Agent.StampGap(gap2, null, mono, emPartida, mono.AddSeconds(5));
        t.Eq(gap2.Data!["fase"].ToString(), GamePhases.EmPartida, "sem foto do inicio: fase de agora (como antes)");
        t.Eq(gap2.Data!["fase_no_envio"].ToString(), GamePhases.EmPartida, "fase_no_envio igual");
    }

    // ---------------------------------------------------------------- #5/#6/#9/#20: Amcache e code page
    private static void Amcache(T t)
    {
        t.Group("Fechamento 1.14.0: letra-lixo na frente do nome do Amcache");
        t.Eq(AmcacheRules.StripLeadingNonAscii("àcheat.exe"), "cheat.exe", "byte de cabecalho virou 'à': sai");
        t.Eq(AmcacheRules.StripLeadingNonAscii("Жaimbot.exe"), "aimbot.exe", "cirilico grudado: sai");
        t.Eq(AmcacheRules.StripLeadingNonAscii("AimbotGrátis.exe"), "AimbotGrátis.exe", "acento no meio: fica");
        t.Eq(AmcacheRules.StripLeadingNonAscii("читер.exe"), "читер.exe", "nome todo cirilico: fica");
        t.Eq(AmcacheRules.StripLeadingNonAscii("àa.exe"), "a.exe", "resto com 5 caracteres ja e nome: sai a letra-lixo");
        t.Eq(AmcacheRules.StripLeadingNonAscii("à.exe"), "à.exe", "resto comeca com ponto: fica");
        t.Eq(AmcacheRules.StripLeadingNonAscii(""), "", "vazio");
        var found = new List<AmcacheFile>();
        AmcacheRules.Extract("\0\0àcheat.exe\0\0cheat.exe\0\0", found, new HashSet<AmcacheFile>());
        t.True(found.Count > 0 && found.All(f => f.Name == "cheat.exe"), "os dois registros saem com o mesmo nome (um grupo so)");
        t.Eq(AmcacheRules.GroupByName(found).Count, 1, "GroupByName: 1 grupo");

        t.Group("Fechamento 1.14.0: Amcache parcial refeito e logs sem pico");
        var a = new AmcacheFile("a.exe", "a.exe");
        var b = new AmcacheFile("b.exe", "b.exe");
        var c = new AmcacheFile("c.exe", "c.exe");
        t.Eq(AmcacheReader.KeepPrevious(new List<AmcacheFile> { a }, new[] { a, b, c }).Select(x => x.Name).ToList(),
            new List<string> { "a.exe", "b.exe", "c.exe" }, "parcial + o que ja havia (nada some pelo corte)");
        t.Eq(AmcacheReader.KeepPrevious(new List<AmcacheFile> { a }, null).Count, 1, "sem anterior: o parcial");
        t.Eq(AmcacheReader.IncompleteRetryEvery, TimeSpan.FromMinutes(5), "parcial refeito em 5 min");
        t.False(AmcacheReader.RetryIncomplete(0, 999_999_999), "leitura completa: nunca refaz sozinha");
        t.False(AmcacheReader.RetryIncomplete(1000, 1000 + 60_000), "parcial ha 1 min: ainda nao");
        t.True(AmcacheReader.RetryIncomplete(1000, 1000 + 300_000), "parcial ha 5 min: refaz");
        t.Eq(AmcacheReader.LogRereadEvery, TimeSpan.FromMinutes(10), "log relido no maximo a cada 10 min");
        t.True(AmcacheReader.LogDue(0, 5000, false), "nunca lido: le na hora");
        t.False(AmcacheReader.LogDue(5000, 5000 + 60_000, false), "lido ha 1 min: espera");
        t.True(AmcacheReader.LogDue(5000, 5000 + 600_000, false), "lido ha 10 min: le");
        t.True(AmcacheReader.LogDue(5000, 6000, true), "forcado: le");

        t.Group("Fechamento 1.14.0: PCA em ANSI pela code page do SISTEMA");
        var acp = PcaReader.SystemAnsiCodePage();
        t.True(acp is > 0, "GetACP devolve a code page do sistema (" + acp + ")");
        t.Eq(PcaReader.AnsiEncoding().CodePage, acp ?? 0, "sem parametro: usa a do sistema (nao a da regiao do usuario)");
        var cultura = System.Globalization.CultureInfo.CurrentCulture;
        try
        {
            System.Globalization.CultureInfo.CurrentCulture = new System.Globalization.CultureInfo("ja-JP");
            t.Eq(PcaReader.AnsiEncoding().CodePage, acp ?? 0, "regiao Japao no PC: continua a do sistema");
        }
        finally
        {
            System.Globalization.CultureInfo.CurrentCulture = cultura;
        }
        t.Eq(PcaReader.AnsiEncoding(1252).CodePage, 1252, "parametro explicito continua valendo (testes)");
    }

    // ---------------------------------------------------------------- #8: um File.Exists por caminho
    private static void Pca(T t)
    {
        t.Group("Fechamento 1.14.0: PCA confere o disco uma vez por caminho");
        var policy = Policy.Parse("{ \"version\":\"r23\", \"signatures\":{ \"processes\":[{\"match\":\"aimbot\",\"label\":\"Aimbot\",\"severity\":\"medium\"}] } }").Normalize();
        var entries = Enumerable.Range(0, 300)
            .Select(i => new PcaEntry(@"C:\Users\x\Downloads\aimbot.exe", Now.AddMinutes(-i - 1), "app_launch", null, null, null))
            .Concat(new[] { new PcaEntry(@"C:\Users\x\Desktop\aimbot.exe", Now.AddHours(-2), "app_launch", null, null, null) })
            .ToList();
        var chamadas = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        var achados = PcaCheck.Evaluate(entries, policy, Now, p =>
        {
            chamadas[p] = chamadas.GetValueOrDefault(p) + 1;
            return false;
        }, true, null);
        t.Eq(chamadas.Count, 2, "dois caminhos distintos conferidos");
        t.True(chamadas.Values.All(n => n == 1), "cada caminho: 1 File.Exists (antes: 1 por entrada)");
        t.True(achados.Count(f => f.Code == FindingCodes.PcaMatch) is > 0 and <= PcaRules.MaxFindings, "PCA_MATCH sai como antes (teto)");
    }
}
