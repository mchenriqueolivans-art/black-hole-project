using HidraAC.Checks;
using HidraAC.Core;

/// <summary>
/// Rodada 21 (2026-12-04, app 1.13.0 / protocolo v1.15): o anti-cheat passa a dizer de onde ele consegue ver.
/// 1) EVIDENCE_COVERAGE: 1 por abertura, com quantas fontes lendo e quais mortas (e por que);
/// 2) EVIDENCE_GAP: fonte que JA deu evidencia e para de dar em 2 varreduras seguidas (1 aviso por fonte).
/// Tudo le os numeros que os checks ja gravam em ctx.Stats: nenhuma syscall nova.
/// </summary>
internal static class R21Tests
{
    private static readonly DateTime Now = new(2026, 12, 4, 12, 0, 0, DateTimeKind.Utc);

    public static void Run(T t)
    {
        // ---------------------------------------------------------------- leitura pura dos stats
        t.Group("EvidenceRules.Collect");
        t.Eq(EvidenceRules.Fontes.Count(f => f.DependeDoJogo), 1, "uma fonte depende do jogo aberto");
        t.True(EvidenceRules.Fontes.Select(f => f.Nome).Distinct().Count() == EvidenceRules.Fontes.Count, "nomes de fonte unicos");
        t.Eq(EvidenceRules.Collect(new Dictionary<string, object>()).Count, 0, "stats vazios: nada foi consultado");

        var mortos = EvidenceRules.Collect(MuitoVazio());
        var amcache = mortos.Single(e => e.Nome == "amcache");
        t.False(amcache.Viva, "zero lido = fonte morta");
        t.Eq(amcache.Motivo, "Amcache.hve ilegivel ou sem execucao registrada", "motivo conhecido entra no achado");
        t.Eq(amcache.Chave, "amcache_files", "a fonte diz de onde vem o numero");
        t.Eq(mortos.Single(e => e.Nome == "prefetch").Motivo, "EnablePrefetcher=0 e nenhum .pf na pasta", "prefetch desligado e explicado");
        t.Eq(mortos.Single(e => e.Nome == "pca").Motivo, "DisablePCA=1: o Windows parou de anotar aplicativo e driver", "PCA desligado por politica");
        t.Eq(EvidenceRules.Collect(PcaLigado()).Single(e => e.Nome == "pca").Motivo, "nenhum arquivo PCA na janela da politica", "PCA ligado: outro motivo");
        t.Eq(mortos.Single(e => e.Nome == "eventos_24h").Valor, 0L, "eventos somam os dois grupos");
        t.Eq(EvidenceRules.Collect(EventosOk()).Single(e => e.Nome == "eventos_24h").Valor, 7L, "system=5 + security4616=2 = 7");
        t.True(EvidenceRules.Collect(EventosOk()).Single(e => e.Nome == "eventos_24h").Viva, "tem evento = fonte viva");
        t.Eq(EvidenceRules.Collect(JournalsParciais()).Single(e => e.Nome == "journal_usn").Valor, 1L, "so conta volume com journal ok");
        t.Eq(EvidenceRules.Collect(new Dictionary<string, object> { ["usn_volumes"] = new List<string> { "C::E-ACESSE" } }).Single(e => e.Nome == "journal_usn").Motivo,
            "journal USN indisponivel nos volumes", "sem journal em nenhum volume");
        t.Eq(EvidenceRules.De(true), 1L, "bool vira 1/0");
        t.Eq(EvidenceRules.De("42"), 42L, "numero escrito como texto");
        t.Eq(EvidenceRules.De(null), 0L, "ausente e zero");

        // nao consultada na leitura (o check nem escreveu a chave) sai da cobertura inteira
        var semJogo = EvidenceRules.Collect(PcaLigado());
        t.False(semJogo.Any(e => e.Nome == "modulos_do_jogo"), "fonte nao consultada nao entra na conta");
        t.Eq(semJogo.Count, EvidenceRules.Fontes.Count - 1, "todas as outras contam");

        // ---------------------------------------------------------------- cobertura (1 por execucao)
        t.Group("EvidenceTracker cobertura");
        var tr = new EvidenceTracker();
        var primeiro = tr.Avaliar(GameSnapshot.None, MuitoVazio(), Now);
        var cobertura = primeiro.Single(f => f.Code == FindingCodes.EvidenceCoverage);
        t.Eq(cobertura.Severity, "info", "cobertura e info: nao e alerta");
        t.Eq((int)cobertura.Data!["total"]!, EvidenceRules.Fontes.Count - 1,
            "total = tudo que foi consultado nesta execucao (sem jogo aberto a fonte do jogo sai da conta)");
        t.Eq((int)cobertura.Data!["vivas"]!, 0, "nada vivo nesta leitura");
        t.True(cobertura.Detail!.Contains("0 de " + (EvidenceRules.Fontes.Count - 1) + " fontes"), "detail resume");
        var fontes = (System.Collections.IDictionary)cobertura.Data!["fontes"]!;
        t.Eq(fontes.Count, EvidenceRules.Fontes.Count - 1, "data.fontes lista cada fonte consultada");
        t.True(fontes.Contains("amcache"), "nome da fonte como chave");
        t.True(fontes["amcache"] is null, "fonte morta vai como null");
        t.True(((string)cobertura.Data!["mortas"]!).Contains("amcache (Amcache.hve"), "mortas explica o por que");
        t.Eq(fontes.Count, EvidenceRules.Collect(MuitoVazio()).Count, "uma entrada por fonte consultada");
        t.Eq(tr.Avaliar(GameSnapshot.None, MuitoVazio(), Now.AddSeconds(30)).Count(f => f.Code == FindingCodes.EvidenceCoverage), 0,
            "cobertura nao repete na segunda varredura");

        t.Group("EvidenceTracker cobertura viva");
        var vivo = new EvidenceTracker();
        var cheio = vivo.Avaliar(Partida(), TudoOk(), Now);
        var vivas = cheio.Single(f => f.Code == FindingCodes.EvidenceCoverage);
        System.Console.WriteLine("");
        t.Eq((int)vivas.Data!["vivas"]!, EvidenceRules.Fontes.Count, "jogo aberto: todas as 15 contam e todas leem");
        t.False(vivas.Data!.ContainsKey("mortas"), "sem mortas nao fala em mortas");
        var fontes2 = (System.Collections.IDictionary)vivas.Data!["fontes"]!;
        t.Eq((long)fontes2["amcache"]!, 3911L, "valor vivo vai em numero");
        t.Eq((long)fontes2["modulos_do_jogo"]!, 180L, "fonte dependente do jogo tambem conta quando existe");
        t.Eq(vivo.Avaliar(Partida(), TudoOk(), Now.AddSeconds(30)).Count, 0, "tudo continua vivo: nada saida");

        t.Group("EVIDENCE_COVERAGE com erro de verificacao");
        var comErro = new EvidenceTracker().Avaliar(Partida(), TudoOk(), Now, 2);
        t.True(comErro.Single().Detail!.Contains("2 erro(s)"), "cita erros de verificacao");
        t.Eq((int)comErro.Single().Data!["erros_de_verificacao"]!, 2, "e o numero vai em data");

        // ---------------------------------------------------------------- gap (2 varreduras, 1 aviso)
        t.Group("EvidenceTracker gap");
        var g = new EvidenceTracker();
        t.Eq(g.Avaliar(Partida(), TudoOk(), Now).Count, 1, "primeira varredura so emite a cobertura");
        t.Eq(g.JaDeuEvidencia.Count, EvidenceRules.Fontes.Count, "guarda quem ja deu evidencia");
        t.Eq(g.Avaliar(Partida(), AmcacheMorto(), Now.AddSeconds(30)).Count, 0,
            "uma varredura sem dado ainda nao e acusacao");
        var gap = g.Avaliar(Partida(), AmcacheMorto(), Now.AddMinutes(1)).Single(f => f.Code == FindingCodes.EvidenceGap);
        t.Eq(gap.Severity, "medium", "durante a partida o aviso sobe para medium");
        t.Eq((string)gap.Data!["fonte"]!, "amcache", "data.fonte");
        t.Eq((string)gap.Data!["stat"]!, "amcache_files", "data.stat aponta a chave lida");
        t.Eq((long)gap.Data!["ultima_leitura"]!, 3911L, "ultima leitura com dado");
        t.Eq((int)gap.Data!["varreduras_sem_dado"]!, 2, "duas varreduras seguidas");
        t.True(gap.Label!.Contains("amcache"), "rotulo nomeia a fonte");
        t.True(gap.Detail!.Contains("3911") && gap.Detail.Contains("Amcache.hve"), "detail traz o valor anterior e o motivo");
        t.Eq(g.Avaliar(Partida(), AmcacheMorto(), Now.AddMinutes(2)).Count, 0, "mesma fonte nao avisa duas vezes");
        t.Eq(g.Avaliar(Partida(), AmcacheMorto(), Now.AddMinutes(3)).Count, 0, "nem na quarta varredura");
        t.Eq(g.Avaliar(Partida(), TudoOk(), Now.AddMinutes(4)).Count, 0, "voltou a ler: nada saida");
        var voltou = g.Avaliar(Partida(), PrefetchMorto(), Now.AddMinutes(5));
        t.Eq(voltou.Count, 0, "outra fonte morrendo agora conta desde zero");
        var outroGap = g.Avaliar(Partida(), PrefetchMorto(), Now.AddMinutes(6)).Single(f => f.Code == FindingCodes.EvidenceGap);
        t.True(outroGap.Label!.Contains("prefetch"), "aviso por fonte independente");
        // quem nunca ligou (nao deu evidencia em nenhuma varredura) nao e acusado
        var nunca = new EvidenceTracker();
        nunca.Avaliar(GameSnapshot.None, MuitoVazio(), Now);
        t.Eq(nunca.Avaliar(GameSnapshot.None, MuitoVazio(), Now.AddSeconds(30)).Count, 0,
            "tudo morto desde o comeco e silencio: ninguem PAROU de dar evidencia");
        nunca.Avaliar(Partida(), SoJanelas(), Now.AddSeconds(60));
        t.Eq(nunca.Avaliar(Partida(), SoJanelas(), Now.AddMinutes(90)).Count, 0, "fonte viva em silencio");
        t.Eq(nunca.Avaliar(Partida(), MuitoVazio(), Now.AddMinutes(120)).Count(f => f.Code == FindingCodes.EvidenceGap), 0,
            "uma varredura sem dado ainda nao acusa");
        var accusado = nunca.Avaliar(Partida(), MuitoVazio(), Now.AddMinutes(150));
        t.Eq(accusado.Count(f => f.Code == FindingCodes.EvidenceGap), 1, "so quem viveu recebe aviso");
        t.Eq((string)accusado.Single(f => f.Code == FindingCodes.EvidenceGap).Data!["fonte"], "janelas",
            "a fonte acusada e a que deu evidencia e depois parou");

        t.Group("Gap fora da partida");
        var fora = new EvidenceTracker();
        fora.Avaliar(GameSnapshot.None, TudoOk(), Now);
        fora.Avaliar(GameSnapshot.None, AmcacheMorto(), Now.AddSeconds(30));
        var baixo = fora.Avaliar(GameSnapshot.None, AmcacheMorto(), Now.AddMinutes(1)).Single(f => f.Code == FindingCodes.EvidenceGap);
        t.Eq(baixo.Severity, "low", "fora da partida = low");
        t.False(baixo.Detail!.Contains("durante a partida"), "detail nao fala em partida");

        t.Group("Gap durante a partida");
        var p = new EvidenceTracker();
        p.Avaliar(Partida(), TudoOk(), Now);
        p.Avaliar(Partida(), DriversMortos(), Now.AddSeconds(30));
        var meioPartida = p.Avaliar(Partida(), DriversMortos(), Now.AddSeconds(60));
        var meio = meioPartida.Single(f => f.Code == FindingCodes.EvidenceGap);
        t.Eq(meio.Severity, "medium", "durante a partida sobe para medium");
        t.True(meio.Detail!.Contains("durante a partida"), "detail diz quando aconteceu");

        t.Group("Fonte do jogo fechado nao e morta");
        var j = new EvidenceTracker();
        j.Avaliar(Partida(), TudoOk(), Now);
        for (var i = 1; i <= 4; i++)
            t.Eq(j.Avaliar(GameSnapshot.None, SemJogo(), Now.AddMinutes(i)).Count(f => f.Code == FindingCodes.EvidenceGap), 0,
                "fechar o jogo cala " + i + "x");

        // ---------------------------------------------------------------- fiação no Scanner
        t.Group("Scanner emite a cobertura");
        using var ctx = new ScanContext { Policy = Policy.BuiltIn(), IsAdmin = true, NowUtc = Now };
        var amcacheFake = new StatsCheck("amcache_files", 5);
        var janelasFake = new StatsCheck("windows", 3);
        var scan = new Scanner(new ICheck[] { amcacheFake, janelasFake });
        var r1 = scan.Run(ctx);
        var noRun = r1.Findings.Single(f => f.Code == FindingCodes.EvidenceCoverage);
        t.Eq(noRun.Code, FindingCodes.EvidenceCoverage, "sai do Scanner: Agent e --selftest ganham de graco");
        t.Eq(noRun.Data!["fase"], GamePhases.SemJogo, "cobertura tambem carimba a fase");
        t.Eq((int)noRun.Data!["vivas"]!, 2, "conta so o que as verificacoes escreveram");
        amcacheFake.Valor = 0;
        janelasFake.Valor = 0;
        var r2 = scan.Run(ctx);
        t.Eq(r2.Findings.Count(f => f.Code == FindingCodes.EvidenceCoverage), 0, "uma vez por execucao do app");
        t.Eq(r2.Findings.Count(f => f.Code == FindingCodes.EvidenceGap), 0, "a 1a varredura sem dado ainda nao acusa");
        var r3 = scan.Run(ctx);
        t.Eq(r3.Findings.Count(f => f.Code == FindingCodes.EvidenceGap), 2, "na 2a varredura as duas fontes morrem juntas");

        t.Group("JSON da cobertura");
        var json = Json.Serialize(new[] { primeiro });
        t.True(json.Contains("\"code\":\"EVIDENCE_COVERAGE\""), "codigo no JSON");
        t.True(json.Contains("\"fontes\":{"), "fontes sai como objeto");
        t.True(json.Contains("\"amcache\":null"), "morta = null no JSON");
        t.True(json.Contains("\"varreduras_sem_dado\"") == false, "cobertura nao leva campo de gap");

        // ---------------------------------------------------------------- aprimoramentos da 1.13.0 (ramo aprimora-drael)
        Aprimoramentos(t);
    }

    // ==================================================================================================================
    // Aprimoramentos da 1.13.0 (ramo aprimora-drael). Tudo aditivo: nenhuma assercao acima mudou.
    // ==================================================================================================================
    private static void Aprimoramentos(T t)
    {
        var relogio = Now;
        DateTime Prox() => relogio = relogio.AddSeconds(30);

        // ---------------------------------------------------------------- 1. Avaliar isolado
        t.Group("Aprimora 1.13.0: avaliacao da fonte nunca lanca");
        var motivoQuebrado = new EvidenceSource("x", "x", _ => 0, _ => throw new InvalidOperationException("regra quebrada"));
        Evidence? ev1 = null;
        var lancou1 = false;
        try { ev1 = motivoQuebrado.Avaliar(new Dictionary<string, object> { ["x"] = 0 }); }
        catch (Exception) { lancou1 = true; }
        t.False(lancou1, "Motivo que lanca nao derruba Avaliar");
        t.False(ev1?.Viva ?? true, "a fonte continua morta");
        t.Eq(ev1?.Motivo, EvidenceSource.MotivoPadrao, "motivo quebrado cai no motivo padrao");

        var detalheQuebrado = new EvidenceSource("x", "x", _ => 0, Detalhe: _ => throw new InvalidOperationException());
        var ev1b = detalheQuebrado.Avaliar(new Dictionary<string, object> { ["x"] = 0 });
        t.True(ev1b is not null && ev1b.Detalhe is null, "Detalhe que lanca vira null, sem derrubar");

        var decimalGrande = new EvidenceSource("x", "x", s => EvidenceRules.De(s["x"]));
        Evidence? ev2 = null;
        var lancou2 = false;
        try { ev2 = decimalGrande.Avaliar(new Dictionary<string, object> { ["x"] = decimal.MaxValue }); }
        catch (Exception) { lancou2 = true; }
        t.False(lancou2, "decimal.MaxValue (OverflowException) nao derruba Avaliar");
        t.Eq(ev2?.Valor ?? -1, 0L, "estouro vira zero");

        t.Group("Aprimora 1.13.0: cobertura que lanca nao apaga a varredura");
        var fonteRuim = new EvidenceSource("ruim", "ruim", _ => throw new ArgumentException("fora do filtro de proposito"));
        var scanRuim = new Scanner(new ICheck[] { new HighCheck() }, new EvidenceTracker(new[] { fonteRuim }));
        ScanResult? rRuim = null;
        var lancou3 = false;
        using (var ctxRuim = NovoCtx(GameSnapshot.None))
        {
            try { rRuim = scanRuim.Run(ctxRuim); }
            catch (Exception) { lancou3 = true; }
        }
        t.False(lancou3, "Scanner.Run nao lanca");
        t.True(rRuim?.Findings.Any(f => f.Code == FindingCodes.ProcessMatch && f.Severity == Severity.High) == true,
            "o achado HIGH do check continua no resultado");
        t.True(rRuim?.Errors.Any(e => e.StartsWith("evidence:", StringComparison.Ordinal)) == true, "erro registrado como evidence:");
        t.Eq(rRuim?.ErrorCount ?? 0, 1, "e conta como erro de verificacao");
        var trTesteInj = new EvidenceTracker(new[] { new EvidenceSource("so_essa", "k", s => EvidenceRules.DeNumero(s, "k")) });
        var covInj = trTesteInj.Avaliar(GameSnapshot.None, new Dictionary<string, object> { ["k"] = 4, ["amcache_files"] = 9 }, Now);
        t.Eq((int)covInj.Single().Data!["total"]!, 1, "tracker injetado usa so a propria lista de fontes");

        // ---------------------------------------------------------------- 2. verificacao que lanca = falhou
        t.Group("Aprimora 1.13.0: verificacao que lanca conta como falhou");
        var flaky = new AmcacheFlaky(5, new UnauthorizedAccessException("negado"), new UnauthorizedAccessException("negado"),
            new UnauthorizedAccessException("negado"));
        var scanFlaky = new Scanner(new ICheck[] { flaky });
        ScanResult RodarFlaky()
        {
            using var c = NovoCtx(GameSnapshot.None);
            return scanFlaky.Run(c);
        }
        var f1 = RodarFlaky();
        t.Eq(f1.Findings.Count(f => f.Code == FindingCodes.EvidenceCoverage), 1, "1a varredura: cobertura");
        var f2 = RodarFlaky();
        t.Eq(f2.Findings.Count(f => f.Code == FindingCodes.EvidenceGap), 0, "1a falha ainda nao acusa");
        t.True(f2.Errors.Any(e => e.StartsWith("amcache: UnauthorizedAccessException", StringComparison.Ordinal)),
            "o erro do check continua em Errors como antes");
        // Fechamento do ramo (1.14.0): excecao passageira em 2 varreduras nao vira gap; so a 3a seguida.
        var f2b = RodarFlaky();
        t.Eq(f2b.Findings.Count(f => f.Code == FindingCodes.EvidenceGap), 0, "2 falhas seguidas: ainda nao acusa (1.14.0)");
        var f3 = RodarFlaky();
        var gapFalha = f3.Findings.Where(f => f.Code == FindingCodes.EvidenceGap).ToList();
        t.Eq(gapFalha.Count, 1, "3 falhas seguidas depois de ter dado dado: 1 EVIDENCE_GAP");
        if (gapFalha.Count == 1)
        {
            var gf = gapFalha[0];
            t.Eq(gf.Data!["fonte"], (object)"amcache", "data.fonte");
            t.Eq(gf.Data!["causa"], (object)"falha", "data.causa = falha");
            t.Eq(gf.Data!["erro"], (object)"UnauthorizedAccessException", "data.erro = tipo da excecao");
            t.True(gf.Detail.Contains("falhou em 3 varreduras seguidas"), "detail diz que a verificacao falhou");
            t.False(gf.Detail.Contains("e zero em"), "e nao diz zero");
            t.Eq(gf.Severity, "low", "fora da partida continua low");
            t.Eq((long)gf.Data!["ultima_leitura"], 5L, "ultima leitura com dado");
        }
        t.True(f3.Errors.Any(e => e.StartsWith("amcache:", StringComparison.Ordinal)), "Errors segue com o item do check");

        t.Group("Aprimora 1.13.0: check pulado de proposito continua sem gap");
        var pulado = new AmcacheFlaky(5, null, null, null);
        var scanPulado = new Scanner(new ICheck[] { pulado });
        var gapsPulado = 0;
        for (var i = 0; i < 4; i++)
        {
            using var c = NovoCtx(GameSnapshot.None);
            gapsPulado += scanPulado.Run(c).Findings.Count(f => f.Code == FindingCodes.EvidenceGap);
        }
        t.Eq(gapsPulado, 0, "chave ausente sem excecao = nao consultada (como antes)");

        t.Group("Aprimora 1.13.0: falharam na cobertura");
        var trFalhou = new EvidenceTracker();
        var covFalhou = trFalhou.Avaliar(GameSnapshot.None, new Dictionary<string, object> { ["windows"] = 3 }, Now, 1,
            new Dictionary<string, string> { ["amcache"] = "IOException" }).Single(f => f.Code == FindingCodes.EvidenceCoverage);
        var falharam = covFalhou.Data!["falharam"] as System.Collections.IDictionary;
        t.True(falharam is not null && (string?)falharam["amcache"] == "IOException", "data.falharam[amcache] = IOException");
        var fontesFalhou = (System.Collections.IDictionary)covFalhou.Data!["fontes"];
        t.False(fontesFalhou.Contains("amcache"), "fonte que falhou fica fora de data.fontes");
        t.Eq((int)covFalhou.Data!["total"], fontesFalhou.Count, "total = fontes.Count (nao muda)");
        t.Eq((int)covFalhou.Data!["vivas"], 1, "vivas nao muda");
        t.False(covFalhou.Detail.Contains("amcache"), "detail da cobertura igual ao de antes");
        var semFalha = new EvidenceTracker().Avaliar(GameSnapshot.None, new Dictionary<string, object> { ["windows"] = 3 }, Now)
            .Single();
        t.False(semFalha.Data!.ContainsKey("falharam"), "sem falha nao existe data.falharam");
        t.Eq(new EvidenceTracker().Avaliar(GameSnapshot.None, new Dictionary<string, object>(), Now, 1,
            new Dictionary<string, string> { ["amcache"] = "IOException" }).Count, 0, "so falha, nenhuma leitura: sem cobertura");

        t.Group("Aprimora 1.13.0: gap de causa zero igual ao de antes");
        var zero = new EvidenceTracker();
        zero.Avaliar(GameSnapshot.None, TudoOk(), Now);
        zero.Avaliar(GameSnapshot.None, AmcacheMorto(), Now.AddSeconds(30));
        var gz = zero.Avaliar(GameSnapshot.None, AmcacheMorto(), Now.AddMinutes(1)).Single(f => f.Code == FindingCodes.EvidenceGap);
        t.Eq(gz.Data!["causa"], (object)"zero", "data.causa = zero");
        t.False(gz.Data!.ContainsKey("erro"), "sem data.erro quando nao falhou");
        t.Eq(gz.Detail, "amcache: 3911 na ultima leitura com dado (" + Finding.FormatUtc(Now)
            + ") e zero em 2 varreduras seguidas. Amcache.hve ilegivel ou sem execucao registrada.", "detail byte a byte igual");
        t.Eq(gz.Data!["aviso"], (object)1, "data.aviso = 1");

        t.Group("Aprimora 1.13.0: falha do check do jogo com o jogo fechado");
        var jogoFalha = new EvidenceTracker();
        jogoFalha.Avaliar(Partida(), TudoOk(), Now);
        var falhaJogo = new Dictionary<string, string> { ["game"] = "Win32Exception" };
        var gapsJogo = 0;
        for (var i = 1; i <= 3; i++)
            gapsJogo += jogoFalha.Avaliar(GameSnapshot.None, SemJogo(), Now.AddMinutes(i), 1, falhaJogo)
                .Count(f => f.Code == FindingCodes.EvidenceGap);
        t.Eq(gapsJogo, 0, "fase sem_jogo: falha da fonte do jogo nao vira gap");
        var jogoAberto = new EvidenceTracker();
        jogoAberto.Avaliar(Partida(), TudoOk(), Now);
        jogoAberto.Avaliar(Partida(), SemJogo(), Now.AddMinutes(1), 1, falhaJogo);
        t.Eq(jogoAberto.Avaliar(Partida(), SemJogo(), Now.AddMinutes(2), 1, falhaJogo).Count(f => f.Code == FindingCodes.EvidenceGap), 0,
            "2 falhas seguidas: ainda nao (1.14.0 exige 3)");
        var gJogo = jogoAberto.Avaliar(Partida(), SemJogo(), Now.AddMinutes(3), 1, falhaJogo).Where(f => f.Code == FindingCodes.EvidenceGap).ToList();
        t.Eq(gJogo.Count, 1, "em partida a falha do check do jogo conta");
        // Fechamento do ramo: causa=falha (excecao do proprio Hidra) fica low mesmo em partida.
        t.True(gJogo.Count == 1 && (string)gJogo[0].Data!["fonte"] == "modulos_do_jogo" && gJogo[0].Severity == "low",
            "modulos_do_jogo, causa=falha: low mesmo em partida (1.14.0)");
        t.Eq(jogoAberto.Avaliar(Partida(), SemJogo(), Now.AddMinutes(4), 1, falhaJogo).Count, 0, "causa=falha nunca escala");
        t.Eq(jogoAberto.Avaliar(Partida(), SemJogo(), Now.AddMinutes(5), 1, falhaJogo).Count, 0, "nem na seguinte");

        // ---------------------------------------------------------------- 3. re-armar, teto e escalada
        t.Group("Aprimora 1.13.0: escalada unica ao entrar na partida");
        relogio = Now;
        var esc = new EvidenceTracker();
        esc.Avaliar(GameSnapshot.None, TudoOk(), relogio);
        esc.Avaliar(GameSnapshot.None, AmcacheMorto(), Prox());
        var lowGap = esc.Avaliar(GameSnapshot.None, AmcacheMorto(), Prox()).Where(f => f.Code == FindingCodes.EvidenceGap).ToList();
        var lowQuando = relogio;
        t.Eq(lowGap.Count, 1, "fora da partida: 1 gap");
        t.True(lowGap.Count == 1 && lowGap[0].Severity == "low" && (int)lowGap[0].Data!["aviso"] == 1, "low com aviso=1");
        t.False(lowGap.Count == 1 && lowGap[0].Data!.ContainsKey("escalado"), "aviso normal nao leva escalado");
        var subiu = esc.Avaliar(Partida(), AmcacheMorto(), Prox()).Where(f => f.Code == FindingCodes.EvidenceGap).ToList();
        t.Eq(subiu.Count, 1, "entrou em partida ainda muda: 1 escalada");
        if (subiu.Count == 1)
        {
            // Fechamento do ramo (1.14.0): a partida comecar nao e prova nova — a escalada e so dado (info).
            t.Eq(subiu[0].Severity, "info", "escalada = info (so dado, sem prova nova nao sobe)");
            t.Eq(subiu[0].Data!["escalado"], (object)true, "data.escalado");
            t.Eq(subiu[0].Data!["continua_desde"], (object)Finding.FormatUtc(lowQuando), "data.continua_desde = hora do aviso low");
            t.Eq(subiu[0].Data!["aviso"], (object)1, "escalada nao conta aviso novo");
            t.Eq(subiu[0].Detail, "amcache: continua sem dado desde " + Finding.FormatUtc(lowQuando) + ". Agora durante a partida.",
                "detail da escalada");
        }
        t.Eq(esc.Avaliar(Partida(), AmcacheMorto(), Prox()).Count, 0, "depois da escalada: nada");
        t.Eq(esc.Avaliar(Partida(), AmcacheMorto(), Prox()).Count, 0, "nem na seguinte");
        esc.Avaliar(GameSnapshot.None, AmcacheMorto(), Prox());
        t.Eq(esc.Avaliar(Partida(), AmcacheMorto(), Prox()).Count, 0, "sair e voltar para a partida nao escala de novo");

        t.Group("Aprimora 1.13.0: re-arma depois de 2 leituras boas, teto de 3");
        relogio = Now;
        var teto = new EvidenceTracker();
        teto.Avaliar(GameSnapshot.None, TudoOk(), relogio);
        var avisos = new List<int>();
        for (var rodada = 0; rodada < 4; rodada++)
        {
            if (rodada > 0)
            {
                teto.Avaliar(GameSnapshot.None, TudoOk(), Prox());
                teto.Avaliar(GameSnapshot.None, TudoOk(), Prox());
            }
            for (var m = 0; m < 3; m++)
                foreach (var f in teto.Avaliar(GameSnapshot.None, AmcacheMorto(), Prox()).Where(f => f.Code == FindingCodes.EvidenceGap))
                    avisos.Add((int)f.Data!["aviso"]);
        }
        t.Eq(avisos, new List<int> { 1, 2, 3 }, "3 quedas = avisos 1, 2, 3; a 4a queda fica calada (teto)");

        t.Group("Fechamento 1.14.0: fonte que oscila avisa 1 vez por execucao");
        t.True(EvidenceRules.FontesQueOscilam.SetEquals(new[] { "processos_elevados", "eventos_24h", "threads_dos_servicos" }),
            "lista das fontes que oscilam");
        t.Eq(EvidenceRules.MaxGaps("processos_elevados"), 1, "processos_elevados: 1");
        t.Eq(EvidenceRules.MaxGaps("amcache"), EvidenceRules.MaxGapsPorFonte, "amcache: teto de sempre");
        t.Eq(EvidenceRules.GapVarredurasFalha, 3, "excecao: 3 varreduras seguidas");
        relogio = Now;
        var oscila = new EvidenceTracker();
        oscila.Avaliar(GameSnapshot.None, TudoOk(), relogio);
        Dictionary<string, object> SemElevado() => new(TudoOk()) { ["elevated_processes"] = 0 };
        var avisosOscila = 0;
        for (var rodada = 0; rodada < 3; rodada++)
        {
            if (rodada > 0)
            {
                oscila.Avaliar(GameSnapshot.None, TudoOk(), Prox());
                oscila.Avaliar(GameSnapshot.None, TudoOk(), Prox());
            }
            for (var m = 0; m < 3; m++)
                avisosOscila += oscila.Avaliar(GameSnapshot.None, SemElevado(), Prox())
                    .Count(f => f.Code == FindingCodes.EvidenceGap && (string)f.Data!["fonte"] == "processos_elevados");
        }
        t.Eq(avisosOscila, 1, "processos_elevados cai 3 vezes: 1 aviso so (sem re-armacao)");

        t.Group("Aprimora 1.13.0: 1 leitura boa nao re-arma");
        relogio = Now;
        var umaSo = new EvidenceTracker();
        umaSo.Avaliar(GameSnapshot.None, TudoOk(), relogio);
        umaSo.Avaliar(GameSnapshot.None, AmcacheMorto(), Prox());
        t.Eq(umaSo.Avaliar(GameSnapshot.None, AmcacheMorto(), Prox()).Count(f => f.Code == FindingCodes.EvidenceGap), 1, "1o aviso");
        umaSo.Avaliar(GameSnapshot.None, TudoOk(), Prox());
        var gapsUmaSo = umaSo.Avaliar(GameSnapshot.None, AmcacheMorto(), Prox()).Count(f => f.Code == FindingCodes.EvidenceGap)
            + umaSo.Avaliar(GameSnapshot.None, AmcacheMorto(), Prox()).Count(f => f.Code == FindingCodes.EvidenceGap);
        t.Eq(gapsUmaSo, 0, "voltou so 1 varredura e morreu de novo: sem aviso novo");
        umaSo.Avaliar(GameSnapshot.None, TudoOk(), Prox());
        umaSo.Avaliar(GameSnapshot.None, new Dictionary<string, object> { ["windows"] = 3 }, Prox());   // amcache nao consultado
        umaSo.Avaliar(GameSnapshot.None, TudoOk(), Prox());
        umaSo.Avaliar(GameSnapshot.None, AmcacheMorto(), Prox());
        t.Eq(umaSo.Avaliar(GameSnapshot.None, AmcacheMorto(), Prox()).Count(f => f.Code == FindingCodes.EvidenceGap), 0,
            "leitura boa interrompida por 'nao consultada' tambem nao re-arma");

        t.Group("Aprimora 1.13.0: gap que ja saiu medium nao escala");
        var jaMedium = new EvidenceTracker();
        jaMedium.Avaliar(Partida(), TudoOk(), Now);
        jaMedium.Avaliar(Partida(), AmcacheMorto(), Now.AddSeconds(30));
        var gMedium = jaMedium.Avaliar(Partida(), AmcacheMorto(), Now.AddSeconds(60)).Single(f => f.Code == FindingCodes.EvidenceGap);
        t.Eq(gMedium.Severity, "medium", "saiu medium em partida");
        var depoisMedium = 0;
        for (var i = 3; i <= 5; i++)
            depoisMedium += jaMedium.Avaliar(Partida(), AmcacheMorto(), Now.AddSeconds(30 * i)).Count;
        t.Eq(depoisMedium, 0, "nenhum escalado depois de um medium");

        // ---------------------------------------------------------------- 4. data.motivos
        t.Group("Aprimora 1.13.0: data.motivos na cobertura");
        var covVazio = new EvidenceTracker().Avaliar(GameSnapshot.None, MuitoVazio(), Now).Single(f => f.Code == FindingCodes.EvidenceCoverage);
        var motivos = covVazio.Data!["motivos"] as System.Collections.IDictionary;
        t.True(motivos is not null, "data.motivos e objeto");
        t.Eq(motivos?.Count ?? 0, EvidenceRules.Fontes.Count - 1, "uma entrada por fonte morta (todas menos modulos_do_jogo)");
        t.Eq(motivos?["pca"] as string, "DisablePCA=1: o Windows parou de anotar aplicativo e driver", "motivos[pca]");
        t.Eq(motivos?["prefetch"] as string, "EnablePrefetcher=0 e nenhum .pf na pasta", "motivos[prefetch]");
        t.True(((string)covVazio.Data!["mortas"]).Contains("amcache (Amcache.hve"), "data.mortas continua igual");
        t.True(Json.Serialize(new List<Finding> { covVazio }).Contains("\"motivos\":{"), "motivos sai como objeto no JSON");
        var covCheia = new EvidenceTracker().Avaliar(Partida(), TudoOk(), Now).Single();
        t.False(covCheia.Data!.ContainsKey("motivos"), "sem morta, sem motivos");
        var covPior = new EvidenceTracker().Avaliar(Partida(), MuitoVazio(), Now, 2,
            new Dictionary<string, string> { ["game"] = "IOException" }).Single(f => f.Code == FindingCodes.EvidenceCoverage);
        Scanner.StampGamePhase(covPior, Partida());
        t.True(covPior.Data!.Count <= Finding.MaxDataKeys, "pior caso cabe no teto de chaves");
        t.True(covPior.Data!.ContainsKey("fase") && covPior.Data!.ContainsKey("alt_tabs"), "o carimbo da fase nao foi cortado");
        t.True(covPior.Data!.ContainsKey("motivos") && covPior.Data!.ContainsKey("falharam") && covPior.Data!.ContainsKey("erros_de_verificacao"),
            "motivos, falharam e erros juntos");

        // ---------------------------------------------------------------- 5. data.detalhe_fonte
        t.Group("Aprimora 1.13.0: data.detalhe_fonte no gap");
        var gUsn = GapDe("journal_usn", GameSnapshot.None, new Dictionary<string, object>(TudoOk()) { ["usn_volumes"] = new List<string> { "C::sem journal" } });
        t.True(gUsn is not null && ((string)gUsn.Data!["detalhe_fonte"]).Contains("C: sem journal"), "USN: C: sem journal");
        t.Eq(gUsn?.Data!["motivo"] as string, "journal USN indisponivel nos volumes", "data.motivo do USN inalterado");
        t.Eq(gUsn?.Severity, "low", "severidade inalterada (low fora da partida)");
        var gUsnErro = GapDe("journal_usn", GameSnapshot.None, new Dictionary<string, object>(TudoOk()) { ["usn_volumes"] = new List<string> { "C::E-ACESSE" } });
        t.True(gUsnErro is not null && ((string)gUsnErro.Data!["detalhe_fonte"]).Contains("E-ACESSE"), "USN: erro do volume");
        var gMouse = GapDe("registro_do_mouse", Partida(), new Dictionary<string, object>(TudoOk()) { ["mouse_reg_values"] = 0, ["mouse_reg_error"] = "sem acesso" });
        t.Eq(gMouse?.Data!["detalhe_fonte"] as string, "sem acesso", "mouse: texto do mouse_reg_error");
        t.Eq(gMouse?.Severity, "medium", "severidade inalterada (medium em partida)");
        var gMouseSem = GapDe("registro_do_mouse", GameSnapshot.None, new Dictionary<string, object>(TudoOk()) { ["mouse_reg_values"] = 0 });
        t.True(gMouseSem is not null && !gMouseSem.Data!.ContainsKey("detalhe_fonte"), "sem mouse_reg_error: sem detalhe_fonte");
        var gDrivers = GapDe("drivers", GameSnapshot.None, DriversMortos());
        t.True(gDrivers is not null && !gDrivers.Data!.ContainsKey("detalhe_fonte"), "drivers: sem detalhe_fonte");
        var gPrefetch = GapDe("prefetch", GameSnapshot.None, PrefetchMorto());
        t.Eq(gPrefetch?.Data!["detalhe_fonte"] as string, "EnablePrefetcher=1", "prefetch: EnablePrefetcher=valor");
        var gPca = GapDe("pca", GameSnapshot.None, new Dictionary<string, object>(TudoOk()) { ["pca_entries"] = 0, ["pca_disable_policy"] = "1/?" });
        t.Eq(gPca?.Data!["detalhe_fonte"] as string, "pca_disable_policy=1/?", "pca: valor bruto da politica");
        var covSemDetalhe = new EvidenceTracker().Avaliar(GameSnapshot.None, MuitoVazio(), Now).Single();
        t.False(Json.Serialize(new List<Finding> { covSemDetalhe }).Contains("detalhe_fonte"), "cobertura nao leva detalhe_fonte");

        // ---------------------------------------------------------------- 6. contratos
        t.Group("Contratos da cobertura");
        // Fechamento do ramo (1.14.0): os nomes das verificacoes vem do proprio Scanner.DefaultChecks() (sem ler o
        // codigo-fonte): se um check mudar de nome, este contrato quebra mesmo fora do repositorio.
        var nomesDosChecks = Scanner.DefaultChecks().Select(c => c.Name).ToHashSet(StringComparer.Ordinal);
        t.True(nomesDosChecks.Count >= 10, $"Scanner.DefaultChecks() tem os checks ({nomesDosChecks.Count})");
        foreach (var f in EvidenceRules.Fontes.Where(f => f.Verificacao is not null))
            t.True(nomesDosChecks.Contains(f.Verificacao!), "Scanner.DefaultChecks() tem o check \"" + f.Verificacao + "\" (" + f.Nome + ")");
        t.True(EvidenceRules.Fontes.All(f => f.Verificacao is not null), "toda fonte declara a verificacao que a grava");
        var pastaChecks = AcharPastaChecks();
        // Sem a pasta src o contrato das chaves de stats nao pode ser conferido: FALHA (antes passava sozinho).
        t.True(pastaChecks is not null, "contrato das chaves de stats: pasta src/HidraAC/Checks encontrada");
        if (pastaChecks is not null)
        {
            var fonte = string.Join("\n", Directory.GetFiles(pastaChecks, "*.cs").Select(File.ReadAllText));
            foreach (var f in EvidenceRules.Fontes)
            {
                t.True(fonte.Contains("Stats[\"" + f.Chave + "\"] ="), "algum check grava Stats[\"" + f.Chave + "\"]");
                if (f.Verificacao is not null)
                    t.True(fonte.Contains("Name => \"" + f.Verificacao + "\""), "existe check com Name \"" + f.Verificacao + "\" (" + f.Nome + ")");
            }
        }

        relogio = Now;
        var deNovo = new EvidenceTracker();
        deNovo.Avaliar(GameSnapshot.None, TudoOk(), relogio);
        var avisosDeNovo = new List<int>();
        foreach (var leitura in new[] { AmcacheMorto(), AmcacheMorto(), TudoOk(), TudoOk(), AmcacheMorto(), AmcacheMorto() })
            foreach (var f in deNovo.Avaliar(GameSnapshot.None, leitura, Prox()).Where(f => f.Code == FindingCodes.EvidenceGap))
                avisosDeNovo.Add((int)f.Data!["aviso"]);
        t.Eq(avisosDeNovo, new List<int> { 1, 2 }, "mesma fonte que volta e morre de novo: 2o gap com aviso=2");

        var usnReal = new List<string> { $"{"C:"}:{"ok"}", $"{"D:"}:{"sem journal"}" };
        t.Eq(EvidenceRules.Collect(new Dictionary<string, object> { ["usn_volumes"] = usnReal }).Single(e => e.Nome == "journal_usn").Valor, 1L,
            "usn_volumes no formato do UsnCheck: 1 volume ok");

        var covMouse = new EvidenceTracker().Avaliar(GameSnapshot.None, new Dictionary<string, object>(TudoOk()) { ["mouse_reg_values"] = 0 }, Now);
        var jsonMouse = Json.Serialize(covMouse);
        string? mortasLidas = null;
        var parseOk = true;
        try
        {
            using var doc = System.Text.Json.JsonDocument.Parse(jsonMouse);
            mortasLidas = doc.RootElement[0].GetProperty("data").GetProperty("mortas").GetString();
        }
        catch (Exception) { parseOk = false; }
        t.True(parseOk, "JSON da cobertura e valido");
        t.True(mortasLidas is not null && mortasLidas.Contains("HKCU\\Control Panel\\Mouse"), "barra invertida volta simples depois do parse");

        var nanLancou = false;
        long nan = 1;
        try { nan = EvidenceRules.De(double.NaN); }
        catch (Exception) { nanLancou = true; }
        t.False(nanLancou, "De(NaN) nao lanca");
        t.True(nan <= 0, "De(NaN) nao vira fonte viva");
        t.Eq(EvidenceRules.De(uint.MaxValue), 4294967295L, "uint inteiro, sem sinal");
    }

    private static ScanContext NovoCtx(GameSnapshot game)
        => new() { Policy = Policy.BuiltIn(), IsAdmin = true, NowUtc = Now, Game = game };

    /// <summary>TudoOk, depois 2 leituras com <paramref name="morto"/>: devolve o gap da fonte pedida (ou null).</summary>
    private static Finding? GapDe(string fonte, GameSnapshot game, Dictionary<string, object> morto)
    {
        var tr = new EvidenceTracker();
        tr.Avaliar(game, TudoOk(), Now);
        tr.Avaliar(game, morto, Now.AddSeconds(30));
        return tr.Avaliar(game, morto, Now.AddSeconds(60))
            .FirstOrDefault(f => f.Code == FindingCodes.EvidenceGap && f.Data?["fonte"] as string == fonte);
    }

    private static string? AcharPastaChecks()
    {
        try
        {
            for (var dir = new DirectoryInfo(AppContext.BaseDirectory); dir is not null; dir = dir.Parent)
            {
                var alvo = Path.Combine(dir.FullName, "src", "HidraAC", "Checks");
                if (Directory.Exists(alvo)) return alvo;
            }
        }
        catch (Exception) { }
        return null;
    }

    private sealed class HighCheck : ICheck
    {
        public string Name => "high_fake";

        public IEnumerable<Finding> Run(ScanContext ctx)
        {
            ctx.Stats["ruim"] = 1;
            return new[] { Finding.Create(FindingCodes.ProcessMatch, Severity.High, "cheat aberto", "fake", ctx.NowUtc) };
        }
    }

    /// <summary>Check fake com o Name real do Amcache. Cada passo: int = grava, Exception = lanca, null = pula.</summary>
    private sealed class AmcacheFlaky : ICheck
    {
        private readonly Queue<object?> _plano;

        public AmcacheFlaky(params object?[] plano) { _plano = new Queue<object?>(plano); }
        public string Name => "amcache";

        public IEnumerable<Finding> Run(ScanContext ctx)
        {
            var passo = _plano.Count > 0 ? _plano.Dequeue() : null;
            if (passo is Exception ex) throw ex;
            if (passo is int v) ctx.Stats["amcache_files"] = v;
            return Array.Empty<Finding>();
        }
    }

    // ---------------------------------------------------------------- fixtures
    private static GameSnapshot Partida()
        => new(GamePhases.EmPartida, "superhero", "SuperHero.exe", 100, true, 60, 754, 300, 2, Now);

    private static Dictionary<string, object> TudoOk()
    {
        var d = new Dictionary<string, object>();
        foreach (var f in EvidenceRules.Fontes) d[f.Chave] = f.Chave switch
        {
            "events_24h" => "system=5 security4616=2",
            "usn_volumes" => new List<string> { "C::ok", "D::ok" },
            _ => 100,
        };
        d["amcache_files"] = 3911;
        d["game_modules"] = 180;
        return d;
    }

    private static Dictionary<string, object> MuitoVazio()
        => new()
        {
            ["amcache_files"] = 0,
            ["pca_entries"] = 0,
            ["pca_disable_policy"] = "1/1",
            ["prefetch_files"] = 0,
            ["enable_prefetcher"] = "0",
            ["bam_entries"] = 0,
            ["drivers"] = 0,
            ["self_modules"] = 0,
            ["windows"] = 0,
            ["service_processes_checked"] = 0,
            ["events_24h"] = "system=0 security4616=0",
            ["usn_volumes"] = new List<string> { "C::sem journal" },
            ["pnp_devices"] = 0,
            ["mouse_reg_values"] = 0,
            ["fingerprints_candidates"] = 0,
            ["elevated_processes"] = 0,
            // app 1.17.0 (v1.19)
            ["data_usage_apps"] = 0,
            ["ntfs_log_ok"] = 0,
        };

    private static Dictionary<string, object> PcaLigado()
        => new(MuitoVazio()) { ["pca_disable_policy"] = "0/0" };

    private static Dictionary<string, object> EventosOk()
        => new() { ["events_24h"] = "system=5 security4616=2" };

    private static Dictionary<string, object> JournalsParciais()
        => new() { ["usn_volumes"] = new List<string> { "C::ok", "D::E-AQUES" } };

    /// <summary>Tudo OK menos o amcache.</summary>
    private static Dictionary<string, object> AmcacheMorto()
        => new(TudoOk()) { ["amcache_files"] = 0 };

    private static Dictionary<string, object> PrefetchMorto()
        => new(TudoOk()) { ["prefetch_files"] = 0, ["enable_prefetcher"] = "1" };

    private static Dictionary<string, object> DriversMortos()
        => new(TudoOk()) { ["drivers"] = 0 };

    /// <summary>So janelas respondem: o resto nao foi consultado (chave ausente).</summary>
    private static Dictionary<string, object> SoJanelas() => new() { ["windows"] = 40 };

    /// <summary>Jogo aberto, mas sem modulos lidos.</summary>
    private static Dictionary<string, object> SemJogo()
    {
        var d = TudoOk();
        d.Remove("game_modules");
        return d;
    }

    private sealed class StatsCheck : ICheck
    {
        private readonly string _chave;

        public int Valor { get; set; }

        public StatsCheck(string chave, int valor) { _chave = chave; Valor = valor; }
        public string Name => "stats_" + _chave;

        public IEnumerable<Finding> Run(ScanContext ctx)
        {
            ctx.Stats[_chave] = Valor;
            return Array.Empty<Finding>();
        }
    }
}