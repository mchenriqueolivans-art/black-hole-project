using HidraAC;
using HidraAC.Checks;
using HidraAC.Core;
using HidraAC.Net;

/// <summary>
/// Rodada 20 (2026-12-04, app 1.12.0 / protocolo v1.14). Duas frentes escolhidas pelo leitor:
/// 1) todo achado carimba a FASE DA PARTIDA (sem_jogo | aberto | em_partida) com tempo de jogo e alt-tabs;
/// 2) o cheat RECOMPILADO/RENOMEADO: o SHA-256 muda no rebuild, entao a comparacao passa a ser pelas
///    importacoes do PE (DLLs + funcoes) e pelo tamanho -> FINGERPRINT_NEAR.
/// </summary>
internal static class R20Tests
{
    private static readonly DateTime Now = new(2026, 12, 4, 12, 0, 0, DateTimeKind.Utc);

    // ---------------------------------------------------------------- fase da partida
    private static GameProbe Open(bool focus, int pid = 100) => new("superhero", "SuperHero.exe", pid, focus);

    public static void Run(T t)
    {
        t.Group("GamePhases");
        t.Eq(GamePhases.Of(false, true), "sem_jogo", "sem processo nunca e em_partida");
        t.Eq(GamePhases.Of(true, false), "aberto", "jogo aberto sem foco");
        t.Eq(GamePhases.Of(true, true), "em_partida", "jogo na frente");
        t.Eq(GamePhases.Format(0), "0 min", "zero");
        t.Eq(GamePhases.Format(59), "menos de 1 min", "menos de 1 min");
        t.Eq(GamePhases.Format(60), "1 min", "1 min");
        t.Eq(GamePhases.Format(754), "12 min", "12 min");
        t.Eq(GamePhases.Format(3900), "1 h 05 min", "hora e minuto");
        var snap = GameSnapshot.None with { Fase = "em_partida", InFocus = true, InMatchSeconds = 754, AltTabs = 3 };
        t.True(GamePhases.Describe(snap).Contains("em_partida"), "Describe cita a fase");
        t.True(GamePhases.Describe(snap).Contains("12 min"), "Describe cita o tempo");
        t.True(GamePhases.Describe(snap).Contains("3 alt-tab"), "Describe cita alt-tabs");
        t.False(GamePhases.Describe(GameSnapshot.None with { AltTabs = 0 }).Contains("alt-tab"), "sem alt-tab nao fala");
        t.Eq(GameSnapshot.None.Fase, "sem_jogo", "foto vazia = sem_jogo");
        t.False(GameSnapshot.None.EmPartida, "foto vazia nao esta em partida");

        // tempo com o jogo na frente
        t.Group("GameTracker");
        var tr = new GameTracker();
        var s0 = tr.Tick(GameProbe.None, Now);
        t.Eq(s0.Fase, "sem_jogo", "comeca sem jogo");
        t.Eq(s0.InMatchSeconds, 0L, "sem tempo contado");
        var s1 = tr.Tick(Open(true), Now.AddSeconds(1));
        t.Eq(s1.Fase, "em_partida", "abriu na frente = em_partida");
        t.Eq(s1.FocusStreakSeconds, 0L, "primeira leitura do foco nao conta");
        t.Eq(s1.SinceOpenedSeconds, 0L, "partida acabou de ser vista");
        var s2 = tr.Tick(Open(true), Now.AddSeconds(11));
        t.Eq(s2.InMatchSeconds, 10L, "conta 10 s depois da primeira leitura");
        t.Eq(s2.FocusStreakSeconds, 10L, "foco continuo tambem");
        var bigGap = tr.Tick(Open(true), Now.AddMinutes(2));
        t.Eq(bigGap.InMatchSeconds, 10L, "lacuna maior que 20 s nao entra como tempo de jogo");
        var back = tr.Tick(Open(true), Now.AddSeconds(11 - 3)); // relogio voltou
        t.Eq(back.InMatchSeconds, 10L, "relogio para atras nao subtrai");
        var unfocused = tr.Tick(Open(false), Now.AddSeconds(12));
        t.Eq(unfocused.Fase, "aberto", "sem foco = aberto");
        t.False(unfocused.InFocus, "em_jogo false");
        t.Eq(unfocused.FocusStreakSeconds, 0L, "foco continuo zerou");
        t.Eq(tr.AltTabs, 0, "sair nao conta alt-tab");
        t.Eq(tr.Tick(Open(true), Now.AddSeconds(13)).AltTabs, 0, "saiu e voltou em 1 s: troca de janela rapida");
        var away = tr.Tick(Open(false), Now.AddSeconds(60));
        t.Eq(away.Fase, "aberto", "ficou fora da frente");
        var again = tr.Tick(Open(true), Now.AddSeconds(70));
        t.Eq(again.Fase, "em_partida", "voltou para a frente");
        t.Eq(tr.AltTabs, 1, "58 s fora = 1 alt-tab de verdade");
        t.True(again.OpenedAtUtc == Now.AddSeconds(1), "opened_at continua valendo quando o jogo reabre focado");
        var reopen = new GameTracker();
        reopen.Tick(Open(true, 100), Now);
        reopen.Tick(Open(true, 100), Now.AddSeconds(5));
        var reopened = reopen.Tick(Open(true, 200), Now.AddSeconds(10));
        t.Eq(reopened.SinceOpenedSeconds, 0L, "trocou o processo do jogo: zera a memoria anterior");
        t.Eq(reopened.Pid, 200, "novo pid na foto");
        t.Eq(reopen.InMatchSeconds, 5L, "o total da execucao mantem o tempo de antes");

        // fechou o jogo: zera a fase, mas o total da execucao fica
        var keep = new GameTracker();
        keep.Tick(Open(true), Now);
        keep.Tick(Open(true), Now.AddSeconds(10));
        keep.Tick(GameProbe.None, Now.AddSeconds(20));
        var closed = keep.Tick(GameProbe.None, Now.AddSeconds(30));
        t.Eq(closed.Fase, "sem_jogo", "fechou o jogo");
        t.Eq(closed.InMatchSeconds, 10L, "total da execucao continua valendo");
        t.Eq(closed.Pid, 0, "pid limpo");

        // probe sem id de jogo nao vale como partida
        t.Eq(new GameProbe(null, "SuperHero.exe", 100, true).HasGame, false, "processo sem id de jogo nao conta");
        t.Eq(new GameProbe("superhero", "", 0, true).HasGame, false, "sem pid nao conta");

        // dados que vao no achado
        var data = new GameSnapshot("em_partida", "superhero", "SuperHero.exe", 100, true, 60, 754, 300, 2, Now).Data().ToDictionary(d => d.Key, d => d.Value!);
        t.Eq(data["fase"].ToString(), "em_partida", "data.fase");
        t.Eq((bool)data["em_jogo"], true, "data.em_jogo");
        t.Eq((long)data["jogo_segundos"], 754L, "data.jogo_segundos");
        t.Eq((int)data["alt_tabs"], 2, "data.alt_tabs");
        t.Eq(data.Count, 4, "4 chaves durante a partida");
        var offData = new GameSnapshot("aberto", "superhero", "SuperHero.exe", 100, false, 0, 30, 60, 0, Now).Data().ToDictionary(d => d.Key, d => d.Value);
        t.Eq(offData.Count, 2, "fora da partida so fase + em_jogo");
        t.False(offData.ContainsKey("jogo_segundos"), "sem tempo de jogo quando nao esta jogando");

        // ---------------------------------------------------------------- carimbo no achado
        t.Group("Scanner.StampGamePhase");
        var scan = new Scanner(new ICheck[] { new FakeCheck(), new OwnPhaseCheck() });
        using var ctx = new ScanContext
        {
            Policy = Policy.BuiltIn(),
            IsAdmin = true,
            StartupBuildHash = "aa",
            Game = new GameSnapshot("em_partida", "superhero", "SuperHero.exe", 100, true, 60, 754, 300, 2, Now),
            NowUtc = Now,
        };
        var scanned = scan.Run(ctx);
        t.Eq(scanned.Findings.Count, 3, "3 achados do teste (a cobertura v1.15 so sai quando ha stats escritos)");
        var stamped = scanned.Findings.First(f => f.Code == "FAKE");
        t.Eq(stamped.Data!["fase"].ToString(), "em_partida", "todo achado leva a fase");
        t.Eq((bool)stamped.Data!["em_jogo"]!, true, "todo achado leva em_jogo");
        t.Eq((long)stamped.Data!["jogo_segundos"]!, 754L, "tempo de jogo junto");
        t.Eq(stamped.DedupeKey.Contains("fase"), false, "a chave de dedupe nao muda com a fase");
        t.Eq(scanned.Findings.First(f => f.Code == "OWN").Data!["fase"].ToString(), "pos_jogo", "check que ja escreveu a fase ganha");

        using var ctx2 = new ScanContext { Policy = Policy.BuiltIn(), IsAdmin = true, NowUtc = Now };
        var plain = new Scanner(new ICheck[] { new FakeCheck() }).Run(ctx2);
        t.Eq(plain.Findings.First().Data!["fase"].ToString(), "sem_jogo", "sem leitura de jogo = sem_jogo");
        t.False(plain.Findings.First().Data!.ContainsKey("jogo_segundos"), "sem_jogo nao leva tempo");

        // ---------------------------------------------------------------- sinal
        t.Group("Agent.FillGamePhase");
        var state = new GameState { Id = "superhero", Running = true };
        Agent.FillGamePhase(state, new GameSnapshot("em_partida", "superhero", "SuperHero.exe", 100, true, 60, 754, 300, 2, Now));
        t.Eq(state.Fase, "em_partida", "sinal leva a fase");
        t.Eq(state.SegundosEmPartida, 754L, "sinal leva o tempo");
        t.Eq(state.AltTabs, 2, "sinal leva alt-tabs");
        var json = Json.Serialize(state);
        t.True(json.Contains("\"fase\":\"em_partida\""), "fase sai em snake_case");
        t.True(json.Contains("\"segundos_em_partida\":754"), "segundos_em_partida no JSON");
        var quiet = Json.Serialize(new GameState());
        t.False(quiet.Contains("fase"), "GameState vazio nao inventa fase");

        // ---------------------------------------------------------------- imports quase iguais
        t.Group("PeProfileRules");
        var dlls = new[] { "kernel32.dll", "user32.dll", "dxgi.dll" };
        string[] Funcs(int n) => Enumerable.Range(0, n).Select(i => $"Func{i:D3}").ToArray();
        t.True(PeProfileRules.Of(null, 10) is null, "PE ilegivel = sem perfil");
        t.True(PeProfileRules.Of(new PeImports.Result(true, dlls, Array.Empty<string>()), 10) is null, "sem funcoes importadas");
        var pa = new PeProfile(1_000_000, true, dlls, Funcs(40));
        t.Eq(pa.FunctionCount, 40, "conta funcoes");
        t.Eq(pa.GroupKey, "64|3|40", "grupo por bits/DLLs/faixa de funcoes");
        t.Eq(new PeProfile(1_000_000, false, dlls, Funcs(40)).GroupKey, "32|3|40", "32 bits tem outro grupo");
        t.Eq(new PeProfile(1_000_000, true, dlls, Funcs(45)).GroupKey, "64|3|40", "mesma faixa de funcoes = mesmo grupo");
        t.True(pa.Id.Length == 16 && pa.Id.All(c => c is >= '0' and <= '9' or >= 'a' and <= 'f'), "id curto em hex minusculo");
        t.Eq(pa.Id, new PeProfile(1_000_000, true, dlls, Funcs(40)).Id, "id estavel");
        t.False(pa.Id.Equals(new PeProfile(1_500_000, true, dlls, Funcs(40)).Id, StringComparison.Ordinal), "tamanho diferente = id diferente");

        var pb = new PeProfile(1_030_000, true, dlls, Funcs(40)); // rebuild: mesmo shape, 3% maior
        t.True(PeProfileRules.Near(pa, pb, out var shared, out var score), "recompilado = quasi igual");
        t.Eq(shared, 40, "todas as funcoes em comum");
        t.True(score >= 90, "pontuacao alta (" + score + ")");
        var pc = new PeProfile(1_030_000, true, dlls, Funcs(40).Concat(new[] { "Extra1" }).ToArray());
        t.True(PeProfileRules.SharedFunctions(pc, pa) == 40, "funcoes extra nao reduzem as comuns");
        var pd = new PeProfile(1_010_000, true, new[] { "kernel32.dll", "opengl32.dll" }, Funcs(40)); // uma DLL a menos
        t.True(PeProfileRules.Similarity(pa, pd) < PeProfileRules.Similarity(pa, pb), "DLLs trocadas pontuam menos");
        var pe = new PeProfile(1_600_000, true, dlls, Funcs(40)); // +60% de tamanho
        t.True(!PeProfileRules.Near(pa, pe, out _, out _), "tamanho muito diferente nao pareia");
        var outro = new PeProfile(1_000_000, true, dlls, Enumerable.Range(100, 40).Select(i => $"Outra{i}").ToArray());
        t.False(PeProfileRules.Near(pa, outro, out _, out _), "importacoes sem nada em comum nao pareia");
        var pf = new PeProfile(1_000_000, true, dlls, Funcs(6));
        var pg = new PeProfile(1_000_100, true, dlls, Funcs(6));
        t.True(!PeProfileRules.Near(pf, pg, out _, out _), "poucas importacoes nao da para concluir");
        t.True(PeProfileRules.Near(pa, pa, out _, out _), "o mesmo arquivo quasi igual");

        // ---------------------------------------------------------------- pares
        t.Group("PeNearRules.FindPairs");
        var rebuilt = new List<PeSubject>
        {
            Subj(@"C:\Users\x\Downloads\aimbot_v2.exe", 1_000_000, new string('a', 64), "downloads", pa),
            Subj(@"C:\Users\x\Desktop\aimbot_final.exe", 1_030_000, new string('b', 64), "desktop", pb),
        };
        var pairs = PeProfileRules.FindPairs(rebuilt);
        t.Eq(pairs.Count, 1, "1 par");
        t.Eq(pairs[0].Left.Path, @"C:\Users\x\Downloads\aimbot_v2.exe", "o arquivo lido primeiro e o da esquerda");
        t.Eq(pairs[0].SharedFunctions, 40, "funcoes em comum");
        t.Eq(PeProfileRules.Reason(pairs[0]), "nome e/ou tamanho mudaram; o maior tem 30000 bytes a mais que o menor", "motivo do par");
        t.Eq(PeProfileRules.SeverityOf(pairs[0]), "low", "solto na pasta = low");
        var sameName = PeProfileRules.FindPairs(new List<PeSubject>
        {
            Subj(@"C:\Users\x\Downloads\cheat.exe", 1_000_000, new string('a', 64), "downloads", pa),
            Subj(@"C:\Users\x\AppData\Local\Temp\cheat.exe", 1_000_000, new string('c', 64), "temp", pa),
        });
        t.Eq(sameName.Single().Score, 100, "tamanho igual = 100%");
        t.True(PeProfileRules.Reason(sameName.Single()).StartsWith("mesmo nome"), "motivo = mesmo nome");
        var vivo = PeProfileRules.FindPairs(new List<PeSubject>
        {
            Subj(@"D:\jogo\aimbot.exe", 1_000_000, new string('a', 64), "process", pa),
            Subj(@"C:\Users\x\Downloads\aimbot.exe.bak", 1_020_000, new string('d', 64), "downloads", pb),
        });
        t.Eq(PeProfileRules.SeverityOf(vivo.Single()), "medium", "dentro do jogo = medium");
        t.Eq(PeProfileRules.FindPairs(new List<PeSubject>
        {
            Subj(@"C:\a.exe", 1_000_000, new string('a', 64), "downloads", pa),
            Subj(@"C:\b.exe", 1_000_000, new string('a', 64), "downloads", pa), // mesmo hash
        }).Count, 0, "hash igual ja e o mesmo arquivo (HASH_MATCH cuida)");
        var many = Enumerable.Range(0, 10).Select(i => Subj($@"C:\Users\x\Downloads\c{i}.exe", 1_000_000, i.ToString("x64").PadLeft(64, '0'), "downloads", pa)).ToList();
        t.Eq(PeProfileRules.FindPairs(many).Count, PeProfileRules.MaxFindings, "teto de achados por varredura");
        t.Eq(PeProfileRules.FindPairs(many).Select(p => p.Score).OrderByDescending(s => s).First(), 100, "os melhores primeiro");
        t.Eq(PeProfileRules.FindPairs(Array.Empty<PeSubject>()).Count, 0, "nada para comparar");
        t.Eq(PeProfileRules.FindPairs(new List<PeSubject> { Subj(@"C:\so.exe", 1, new string('a', 64), "temp", pf) }).Count, 0, "arquivo sozinho nao pareia");
        t.Eq(FingerprintCheck.SourceRank("process"), 0, "process entra primeiro na comparacao");
        t.True(FingerprintCheck.SourceRank("module") < FingerprintCheck.SourceRank("temp"), "antes das pastas de usuario");

        // ---------------------------------------------------------------- pe_id no protocolo
        t.Group("FileReport.pe_id");
        var fr = new FileReport { Sha256 = new string('a', 64), Name = "aimbot.exe", Path = @"C:\a.exe", Size = 10, Signer = "", Source = "downloads", PeId = pa.Id };
        var filesJson = Json.Serialize(new FilesRequest { Files = new() { fr } });
        t.True(filesJson.Contains("\"pe_id\":\"" + pa.Id + "\""), "pe_id sai no JSON");
        t.Eq(Json.Deserialize<FilesRequest>(filesJson)!.Files.Single().PeId, pa.Id, "pe_id volta igual");
        t.False(Json.Serialize(new FileReport { Sha256 = "a", Name = "b", Path = "c" }).Contains("pe_id"), "vazio nao aparece");
    }

    private static PeSubject Subj(string path, long bytes, string sha, string source, PeProfile profile)
        => new(path, bytes, sha, source, profile);

    private sealed class FakeCheck : ICheck
    {
        public string Name => "fake";
        public IEnumerable<Finding> Run(ScanContext ctx) => new[]
        {
            Finding.Create("FAKE", Severity.High, "Um achado", "detalhe", ctx.NowUtc),
            Finding.Create("FAKE", Severity.Low, "Outro", "com dados proprios", ctx.NowUtc).With(("processo", "aimbot.exe")),
        };
    }

    private sealed class OwnPhaseCheck : ICheck
    {
        public string Name => "own_phase";
        public IEnumerable<Finding> Run(ScanContext ctx)
            => new[] { Finding.Create("OWN", Severity.Medium, "Ja tinha fase", "detalhe", ctx.NowUtc).With(("fase", "pos_jogo")) };
    }
}