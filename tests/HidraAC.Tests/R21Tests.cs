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