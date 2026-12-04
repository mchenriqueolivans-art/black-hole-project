using System.Diagnostics;
using HidraAC;
using HidraAC.Checks;
using HidraAC.Core;
using HidraAC.Platform;

/// <summary>
/// Aprimoramentos da area 1.12.0 (ramo aprimora-drael), sem tirar nada do que o R20Tests ja garante:
/// fase da partida com trava e soma em ms, laco proprio de 1 s, carimbo nos achados de fora do Scanner
/// (fase_idade_s / desde_a_abertura), foco por qualquer exe do mesmo jogo + PID reaproveitado, GetProcesses()
/// so a cada 5 s sem jogo; pe_imp_id + pe_profiles (PE_PROFILE_MATCH, teto medium) + pe_id que saia vazio;
/// FINGERPRINT_NEAR com segunda passada, baldes do jogo primeiro, data.contexto e comparacao memorizada.
/// </summary>
internal static class R20AprimoraTests
{
    private static readonly DateTime Now = new(2026, 12, 4, 12, 0, 0, DateTimeKind.Utc);

    private static GameProbe Open(bool focus, int pid = 100) => new("superhero", "SuperHero.exe", pid, focus);

    private static string[] Funcs(int n, string prefix = "Func") => Enumerable.Range(0, n).Select(i => $"{prefix}{i:D3}").ToArray();

    private static readonly string[] Dlls3 = { "kernel32.dll", "user32.dll", "dxgi.dll" };

    public static void Run(T t)
    {
        Tracker(t);
        PhaseLoop(t);
        Stamp(t);
        Watcher(t);
        ImportId(t);
        SecondPass(t);
        Context(t);
    }

    // ---------------------------------------------------------------- 1. trava + milissegundos
    private static void Tracker(T t)
    {
        t.Group("GameTracker (aprimorado): ms e trava");
        var half = new GameTracker();
        for (var i = 0; i < 20; i++) half.Tick(Open(true), Now.AddMilliseconds(500 * i));
        t.True(half.InMatchSeconds >= 9, "20 leituras a cada 500 ms somam >= 9 s (antes: 0) -> " + half.InMatchSeconds);
        t.True(half.InMatchSeconds <= 10, "e nao mais que 10 s");
        t.True(half.Current.FocusStreakSeconds >= 9, "foco continuo tambem em ms");

        var almost = new GameTracker();
        for (var i = 0; i < 10; i++) almost.Tick(Open(true), Now.AddMilliseconds(999 * i));
        t.True(almost.InMatchSeconds >= 8, "10 leituras a 999 ms somam >= 8 s (antes: 0) -> " + almost.InMatchSeconds);

        var race = new GameTracker();
        race.Tick(Open(true), Now);
        race.Tick(Open(false), Now.AddSeconds(1));
        var back = Now.AddSeconds(7);
        Parallel.For(0, 8, _ => race.Tick(Open(true), back));
        t.Eq(race.AltTabs, 1, "8 leituras simultaneas na volta contam 1 alt-tab so");

        var snap = race.Tick(Open(true), Now.AddSeconds(8));
        t.True(snap.TakenAt == Now.AddSeconds(8), "a foto nova leva a hora da leitura (TakenAt)");
        t.True(race.Tick(GameProbe.None, Now.AddSeconds(9)).TakenAt == Now.AddSeconds(9), "foto sem jogo tambem leva TakenAt");
        t.True(GameSnapshot.None.TakenAt is null, "GameSnapshot.None sem TakenAt");
    }

    // ---------------------------------------------------------------- 2. laco proprio de 1 s
    private static void PhaseLoop(T t)
    {
        t.Group("GamePhases.TickInterval (laco proprio)");
        t.Eq(GamePhases.TickInterval, TimeSpan.FromSeconds(1), "fase lida a cada 1 s");
        t.Eq(GamePhases.EnumerateEvery, TimeSpan.FromSeconds(5), "enumeracao completa no maximo a cada 5 s");

        var tr = new GameTracker();
        for (var s = 0; s <= 40; s++) tr.Tick(Open(!(s >= 12 && s < 20)), Now.AddSeconds(s));
        t.Eq(tr.AltTabs, 1, "8 s fora entre os segundos 12 e 20 = 1 alt-tab");
        t.True(tr.InMatchSeconds is >= 30 and <= 32, "tempo de jogo entre 30 e 32 s -> " + tr.InMatchSeconds);

        var slow = new GameTracker();
        slow.Tick(Open(true), Now);
        slow.Tick(Open(true), Now.AddSeconds(25)); // varredura longa sem o laco separado
        t.Eq(slow.InMatchSeconds, 0L, "sem leitura no meio, 25 s de varredura nao contam (por isso o laco separado)");
    }

    // ---------------------------------------------------------------- 3. carimbo fora do Scanner
    private static void Stamp(T t)
    {
        t.Group("StampGamePhase (aprimorado): fase_idade_s e desde_a_abertura");
        var t0 = new DateTime(2000, 1, 2, 0, 0, 0, DateTimeKind.Utc);
        var game = new GameSnapshot("em_partida", "superhero", "SuperHero.exe", 100, true, 60, 754, 300, 2, t0) { TakenAt = t0 };
        var f = Finding.Create("APP_SUSPENDED", Severity.Medium, "Congelado", "detalhe", Now);
        var key = f.DedupeKey;
        Scanner.StampGamePhase(f, game, t0.AddSeconds(7));
        t.Eq(f.Data!["fase"].ToString(), "em_partida", "fase");
        t.Eq((bool)f.Data!["em_jogo"], true, "em_jogo");
        t.Eq((long)f.Data!["jogo_segundos"], 754L, "jogo_segundos");
        t.Eq((long)f.Data!["fase_idade_s"], 7L, "fase_idade_s = idade da foto");
        t.Eq((long)f.Data!["desde_a_abertura"], 300L, "desde_a_abertura em em_partida");
        t.Eq(f.DedupeKey, key, "DedupeKey igual antes e depois");

        var own = Finding.Create("OWN", Severity.Low, "x", "y", Now).With(("fase", "pos_jogo"));
        Scanner.StampGamePhase(own, game, t0.AddSeconds(7));
        t.Eq(own.Data!["fase"].ToString(), "pos_jogo", "fase do check continua");
        t.False(own.Data!.ContainsKey("fase_idade_s"), "sem extras quando o check ja tinha fase");
        t.False(own.Data!.ContainsKey("desde_a_abertura"), "sem desde_a_abertura tambem");

        var manual = GameSnapshot.None with { Fase = "em_partida", InFocus = true, InMatchSeconds = 10, SinceOpenedSeconds = 20 };
        var fm = Finding.Create("X", Severity.Low, "x", "y", Now);
        Scanner.StampGamePhase(fm, manual, t0);
        t.False(fm.Data!.ContainsKey("fase_idade_s"), "foto sem TakenAt nao inventa idade");
        t.True(fm.Data!.ContainsKey("desde_a_abertura"), "mas leva desde_a_abertura em em_partida");

        var old = game with { TakenAt = t0.AddSeconds(30) };
        var fo = Finding.Create("X", Severity.Low, "x", "y", Now);
        Scanner.StampGamePhase(fo, old, t0);
        t.Eq((long)fo.Data!["fase_idade_s"], 0L, "relogio antes da foto = 0, nunca negativo");

        var off = new GameSnapshot("aberto", "superhero", "SuperHero.exe", 100, false, 0, 30, 60, 0, t0) { TakenAt = t0 };
        var foff = Finding.Create("X", Severity.Low, "x", "y", Now);
        Scanner.StampGamePhase(foff, off, t0.AddSeconds(2));
        t.False(foff.Data!.ContainsKey("desde_a_abertura"), "fora da partida sem desde_a_abertura");
        t.Eq((long)foff.Data!["fase_idade_s"], 2L, "fase_idade_s vale em qualquer fase");

        t.Eq(game.Data().Count(), 4, "Data() continua com 4 chaves");

        var full = Finding.Create("BIG", Severity.Low, "x", "y", Now);
        for (var i = 0; i < 18; i++) full.With(($"k{i:D2}", i));
        Scanner.StampGamePhase(full, game, t0.AddSeconds(7));
        t.True(full.Data!.ContainsKey("fase"), "achado com 18 chaves ainda ganha a fase");
        t.True(full.Data!.Count <= Finding.MaxDataKeys, "teto de 20 chaves respeitado");
        t.False(full.Data!.ContainsKey("fase_idade_s"), "os extras e que ficam de fora");

        t.Group("Agent.StampAll");
        var list = new List<Finding>
        {
            Finding.Create("MENU_PROBE", Severity.Info, "Teste de menu", "x", Now),
            Finding.Create("USB_REMOVED_IN_REVIEW", Severity.Medium, "USB", "y", Now).With(("fase", "pos_jogo")),
        };
        Agent.StampAll(list, game, t0.AddSeconds(3));
        t.Eq(list[0].Data!["fase"].ToString(), "em_partida", "achado avulso ganha a fase");
        t.Eq((long)list[0].Data!["fase_idade_s"], 3L, "com a idade da foto");
        t.Eq(list[1].Data!["fase"].ToString(), "pos_jogo", "nunca sobrescreve");
    }

    // ---------------------------------------------------------------- 4 e 5. GameWatcher
    private static void Watcher(T t)
    {
        t.Group("GameWatcher (aprimorado): foco do mesmo jogo e PID reaproveitado");
        var g = new GameDef { Id = "x", Name = "X", Exe = new() { "Launcher", "Client-Win64-Shipping" } };
        t.True(GameWatcher.IsFocused(200, "Client-Win64-Shipping.exe", 100, g), "cliente do mesmo jogo na frente = foco");
        t.False(GameWatcher.IsFocused(200, "chrome.exe", 100, g), "navegador na frente nao e foco");
        t.False(GameWatcher.IsFocused(0, "Client-Win64-Shipping.exe", 100, g), "sem janela na frente nao e foco");
        t.True(GameWatcher.IsFocused(100, "", 100, g), "o proprio processo guardado na frente = foco");
        t.False(GameWatcher.StillGame("chrome.exe", g), "PID reaproveitado pelo chrome nao e mais o jogo");
        t.True(GameWatcher.StillGame("Launcher.exe", g), "com .exe");
        t.True(GameWatcher.StillGame("Launcher", g), "sem .exe");
        t.False(GameWatcher.StillGame("", g), "nome vazio nao e jogo");

        t.Group("GameWatcher (aprimorado): sem GetProcesses() a cada segundo");
        var policy = Policy.Parse("{\"version\":\"t\"}");
        var none = new GameWatcher(() => Array.Empty<Process>());
        for (var i = 0; i < 10; i++) none.Tick(policy, Now.AddSeconds(i));
        t.True(none.Enumerations <= 2 && none.Enumerations >= 1, "10 leituras sem jogo = no maximo 2 enumeracoes -> " + none.Enumerations);

        string me;
        using (var cur = Process.GetCurrentProcess()) me = cur.ProcessName;
        var gamePolicy = Policy.Parse("{\"version\":\"t\",\"games\":[{\"id\":\"teste\",\"name\":\"Teste\",\"exe\":[\"" + me + "\"]}]}");
        var hinted = new GameWatcher(() => Array.Empty<Process>());
        hinted.Hint(Environment.ProcessId, "teste");
        var hs = hinted.Tick(gamePolicy, Now);
        t.Eq(hinted.Enumerations, 0, "dica valida: nenhuma enumeracao");
        t.True(hs.Fase != GamePhases.SemJogo, "dica valida: o jogo aparece (" + hs.Fase + ")");
        t.Eq(hs.Pid, Environment.ProcessId, "pid da dica");
        hinted.Tick(gamePolicy, Now.AddSeconds(1));
        t.Eq(hinted.Enumerations, 0, "depois segue pelo PID guardado");

        var dead = new GameWatcher(() => Array.Empty<Process>());
        dead.Hint(int.MaxValue - 1, "teste");
        GameSnapshot ds = GameSnapshot.None;
        var threw = false;
        try { ds = dead.Tick(gamePolicy, Now); }
        catch { threw = true; }
        t.False(threw, "dica com PID morto nao lanca");
        t.Eq(dead.Enumerations, 1, "dica morta cai para a enumeracao");
        t.Eq(ds.Fase, GamePhases.SemJogo, "sem jogo");

        var badHint = new GameWatcher(() => Array.Empty<Process>());
        badHint.Hint(0, "teste");
        badHint.Hint(5, null);
        badHint.Tick(gamePolicy, Now);
        t.Eq(badHint.Enumerations, 1, "dica invalida e ignorada");

        var clock = new GameWatcher(() => Array.Empty<Process>());
        clock.Tick(policy, Now);
        clock.Tick(policy, Now.AddSeconds(1));
        t.Eq(clock.Enumerations, 1, "dentro dos 5 s nao enumera de novo");
        clock.Tick(policy, Now.AddSeconds(-30));
        t.Eq(clock.Enumerations, 2, "relogio para tras enumera e reajusta");
        clock.Tick(policy, Now.AddSeconds(-29));
        t.Eq(clock.Enumerations, 2, "e volta a respeitar os 5 s");

        var plain = new GameWatcher(() => Array.Empty<Process>());
        plain.Probe(policy);
        plain.Probe(policy);
        t.Eq(plain.Enumerations, 2, "Probe(policy) publico continua sem limite (comportamento de sempre)");
    }

    // ---------------------------------------------------------------- 6. pe_imp_id e pe_profiles
    private static void ImportId(T t)
    {
        t.Group("PeProfile.ImportId (pe_imp_id)");
        var pa = new PeProfile(1_000_000, true, Dlls3, Funcs(40));
        var bigger = new PeProfile(1_400_000, true, Dlls3, Funcs(40));
        t.Eq(pa.ImportId, bigger.ImportId, "tamanho diferente = mesmo pe_imp_id");
        t.True(pa.ImportId.Length == 16 && pa.ImportId.All(c => c is >= '0' and <= '9' or >= 'a' and <= 'f'), "16 hex minusculos");
        var upper = new PeProfile(1_000_000, true, Dlls3, Funcs(40).Select(f => f.ToUpperInvariant()).ToArray());
        t.Eq(pa.ImportId, upper.ImportId, "caixa das funcoes nao muda o pe_imp_id");
        var changed = new PeProfile(1_000_000, true, Dlls3, Funcs(39).Append("Outra").ToArray());
        t.False(pa.ImportId == changed.ImportId, "uma funcao diferente = outro pe_imp_id");
        t.False(pa.ImportId == new PeProfile(1_000_000, false, Dlls3, Funcs(40)).ImportId, "32 bits = outro pe_imp_id");
        var oldId = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(
            System.Text.Encoding.UTF8.GetBytes($"64|{pa.DllKey}|40|1000000")))[..16].ToLowerInvariant();
        t.Eq(pa.Id, oldId, "pe_id continua a mesma formula de antes");
        t.Eq((pa with { Bytes = 2_000_000 }).Id, new PeProfile(2_000_000, true, Dlls3, Funcs(40)).Id, "with nao reaproveita o pe_id guardado");
        t.True(pa == new PeProfile(1_000_000, true, Dlls3, pa.Functions), "igualdade do record so pelas 4 propriedades");

        t.Group("FileReport.pe_imp_id");
        var fr = new FileReport { Sha256 = new string('a', 64), Name = "a.exe", Path = @"C:\a.exe", PeId = pa.Id, PeImpId = pa.ImportId };
        t.True(Json.Serialize(fr).Contains("\"pe_imp_id\":\"" + pa.ImportId + "\""), "pe_imp_id sai no JSON");
        t.False(Json.Serialize(new FileReport { Sha256 = "a" }).Contains("pe_imp_id"), "null nao aparece");

        t.Group("FingerprintCache.AttachPe (pe_id que saia vazio)");
        var cache = new FingerprintCache();
        var e = Entry(@"C:\Users\x\Downloads\aimbot.exe", 1_000_000, new string('a', 64), "downloads");
        cache.Add(e);
        cache.AttachPe(e, pa);
        var sent = cache.TakePending(10).Single();
        t.Eq(sent.PeId, pa.Id, "pe_id preenchido depois do Add");
        t.Eq(sent.PeImpId, pa.ImportId, "pe_imp_id preenchido");
        t.True(e.Pe == pa, "a entrada guarda o perfil");
        var late = new FingerprintCache();
        var e2 = Entry(@"C:\b.exe", 10, new string('b', 64), "temp");
        late.Add(e2);
        late.TakePending(10);
        late.AttachPe(e2, pa);
        t.True(e2.Pe == pa, "ja enviado: so guarda o perfil, nada quebra");
        late.AttachPe(e2, null);
        t.True(e2.Pe is null, "perfil nulo (PE ilegivel)");

        t.Group("PE_PROFILE_MATCH");
        var withProfile = Policy.Parse("{\"version\":\"t\",\"signatures\":{\"pe_profiles\":[{\"imp_id\":\"" + pa.ImportId.ToUpperInvariant()
            + "\",\"label\":\"Cheat X (perfil)\",\"severity\":\"high\"},{\"imp_id\":\"xyz\",\"label\":\"ruim\"},{\"imp_id\":\"0123456789abcdef\",\"label\":\"\"}]}}");
        t.Eq(withProfile.Signatures.PeProfiles.Count, 1, "imp_id invalido e label vazio sao ignorados");
        t.Eq(withProfile.Signatures.PeProfiles[0].ImpId, pa.ImportId, "imp_id normalizado para minusculas");
        var (findings, _) = RunCheck(withProfile, new[] { (Entry(@"C:\Users\x\Downloads\aimbot.exe", 1_000_000, new string('a', 64), "downloads"), pa) }, candidates: true);
        var match = findings.Where(f => f.Code == FindingCodes.PeProfileMatch).ToList();
        t.Eq(match.Count, 1, "1 PE_PROFILE_MATCH");
        t.Eq(match.Single().Severity, Severity.Medium, "cadastrado high sai medium (teto)");
        t.Eq(match.Single().Label, "Cheat X (perfil)", "label da staff");
        t.Eq(match.Single().Data!["pe_imp_id"].ToString(), pa.ImportId, "data.pe_imp_id");
        t.Eq((int)match.Single().Data!["apis"], 40, "data.apis");
        t.Eq(match.Single().Data!["origem"].ToString(), "downloads", "data.origem");
        t.Eq(PeProfileRules.ProfileMatchSeverity("low"), Severity.Low, "cadastrado low continua low");
        t.Eq(PeProfileRules.ProfileMatchSeverity("info"), Severity.Info, "info continua info");

        var noProfile = Policy.Parse("{\"version\":\"t\"}");
        var (none, _) = RunCheck(noProfile, new[] { (Entry(@"C:\Users\x\Downloads\aimbot.exe", 1_000_000, new string('a', 64), "downloads"), pa) }, candidates: true);
        t.Eq(none.Count, 0, "politica sem pe_profiles: nenhum achado novo");

        var pf = new PeProfile(1_000_000, true, Dlls3, Funcs(6));
        var small = Policy.Parse("{\"version\":\"t\",\"signatures\":{\"pe_profiles\":[{\"imp_id\":\"" + pf.ImportId + "\",\"label\":\"pequeno\",\"severity\":\"medium\"}]}}");
        var (few, _) = RunCheck(small, new[] { (Entry(@"C:\Users\x\Downloads\tiny.exe", 1_000_000, new string('c', 64), "downloads"), pf) }, candidates: true);
        t.Eq(few.Count(f => f.Code == FindingCodes.PeProfileMatch), 0, "menos de 12 funcoes: sem achado");
    }

    // ---------------------------------------------------------------- 7. segunda passada
    private static void SecondPass(T t)
    {
        t.Group("FindPairs (aprimorado): segunda passada e baldes do jogo primeiro");
        var pa = new PeProfile(1_000_000, true, Dlls3, Funcs(40));
        var plusDll = new PeProfile(1_002_000, true, Dlls3.Append("version.dll").ToArray(), Funcs(40).Append("GetFileVersionInfoW").ToArray());
        t.False(pa.GroupKey == plusDll.GroupKey, "baldes diferentes (3 x 4 DLLs)");
        var p2 = PeProfileRules.FindPairs(new[]
        {
            new PeSubject(@"C:\Users\x\Downloads\cheat.exe", 1_000_000, new string('a', 64), "downloads", pa),
            new PeSubject(@"C:\Users\x\Desktop\cheat2.exe", 1_002_000, new string('b', 64), "desktop", plusDll),
        });
        t.Eq(p2.Count, 1, "uma DLL a mais: o par sai na segunda passada (antes: 0)");
        t.Eq(p2.Single().Pass, 2, "marcado como passada 2");
        t.Eq(p2.Single().Left.Path, @"C:\Users\x\Downloads\cheat.exe", "esquerda = quem veio antes");

        var f63 = new PeProfile(1_000_000, true, Dlls3, Funcs(63));
        var f65 = new PeProfile(1_010_000, true, Dlls3, Funcs(65));
        var band = PeProfileRules.FindPairs(new[]
        {
            new PeSubject(@"C:\a\x.exe", 1_000_000, new string('a', 64), "downloads", f63),
            new PeSubject(@"C:\b\y.exe", 1_010_000, new string('b', 64), "downloads", f65),
        });
        t.Eq(band.Count, 1, "63 x 65 funcoes (faixas vizinhas): 1 par");
        t.Eq(band.Single().Pass, 2, "tambem da segunda passada");

        var same = PeProfileRules.FindPairs(new[]
        {
            new PeSubject(@"C:\a\x.exe", 1_000_000, new string('a', 64), "downloads", pa),
            new PeSubject(@"C:\b\y.exe", 1_000_000, new string('b', 64), "downloads", pa),
        });
        t.Eq(same.Single().Pass, 1, "mesmo balde continua passada 1");

        // 4 baldes cheios de downloads (60 cada, sem nada em comum) esgotam o teto; o par do jogo tem chave alfabetica maior.
        var crowd = new List<PeSubject>();
        var n = 0;
        foreach (var dllCount in new[] { 3, 4, 5, 6 })
        {
            var dlls = Enumerable.Range(0, dllCount).Select(i => $"d{i}.dll").ToArray();
            for (var k = 0; k < 60; k++, n++)
                crowd.Add(new PeSubject($@"C:\Users\x\Downloads\f{n:D3}.exe", 1_000_000, n.ToString("x").PadLeft(64, '0'), "downloads",
                    new PeProfile(1_000_000, true, dlls, Funcs(40, $"U{n}_"))));
        }
        var game9 = Enumerable.Range(0, 9).Select(i => $"g{i}.dll").ToArray();
        var cheat = new PeProfile(1_000_000, true, game9, Funcs(40));
        t.True(string.CompareOrdinal(cheat.GroupKey, "64|6|40") > 0, "balde do jogo vem depois em ordem alfabetica");
        crowd.Add(new PeSubject(@"D:\jogo\inject.dll", 1_000_000, new string('e', 64), "module", cheat));
        crowd.Add(new PeSubject(@"D:\jogo\aim.exe", 1_000_000, new string('f', 64), "process", cheat));
        var ordered = crowd.OrderBy(s => FingerprintCheck.SourceRank(s.Source)).ThenBy(s => s.Path, StringComparer.Ordinal).ToList();
        var found = PeProfileRules.FindPairs(ordered, out var compared);
        t.Eq(found.Count, 1, "o par vivo no jogo sai mesmo com o teto esgotado (antes: 0)");
        t.True(found.Single().Left.Source == "process", "process a esquerda");
        t.True(compared <= PeProfileRules.MaxComparisons, "teto de 4000 comparacoes no total -> " + compared);
        t.Eq(compared, PeProfileRules.MaxComparisons, "o teto foi usado ate o fim");
        t.Eq(PeProfileRules.SourceRank("process"), FingerprintCheck.SourceRank("process"), "SourceRank do check delega para PeProfileRules");
        t.Eq(PeProfileRules.FindPairs(Array.Empty<PeSubject>(), out var zero).Count, 0, "nada para comparar");
        t.Eq(zero, 0, "zero comparacoes");
    }

    // ---------------------------------------------------------------- 8. contexto e memoria
    private static void Context(T t)
    {
        t.Group("PeProfileRules.Similarity (conjuntos prontos = mesmo numero)");
        var pa = new PeProfile(1_000_000, true, Dlls3, Funcs(40));
        var cases = new (PeProfile A, PeProfile B)[]
        {
            (pa, new PeProfile(1_030_000, true, Dlls3, Funcs(40))),
            (pa, new PeProfile(1_010_000, true, new[] { "kernel32.dll", "opengl32.dll" }, Funcs(40))),
            (pa, new PeProfile(1_000_000, true, Dlls3, Enumerable.Range(100, 40).Select(i => $"Outra{i}").ToArray())),
            (pa, new PeProfile(1_000_000, true, Dlls3, Funcs(40).Select(f => f.ToUpperInvariant()).ToArray())),
            (pa, new PeProfile(900_000, true, new[] { "KERNEL32.dll", "kernel32.dll", "user32.dll" }, Funcs(30).Concat(Funcs(10).Select(f => f.ToLowerInvariant())).ToArray())),
            (new PeProfile(0, false, Array.Empty<string>(), Funcs(12)), new PeProfile(0, false, Array.Empty<string>(), Funcs(12))),
        };
        var i = 0;
        foreach (var (a, b) in cases)
        {
            i++;
            t.True(Math.Abs(PeProfileRules.Similarity(a, b) - PeProfileRules.SimilarityLegacy(a, b)) < 1e-9, $"par {i}: nova == antiga");
            t.True(Math.Abs(PeProfileRules.Similarity(b, a) - PeProfileRules.SimilarityLegacy(b, a)) < 1e-9, $"par {i} invertido");
        }

        t.Group("FINGERPRINT_NEAR data.contexto");
        var pb = new PeProfile(1_030_000, true, Dlls3, Funcs(40));
        var policy = Policy.Parse("{\"version\":\"t\"}");
        const string self = @"C:\Users\x\Downloads\tool.exe";
        var (upd, _) = RunCheck(policy, new[]
        {
            (Entry(self, 1_000_000, new string('a', 64), "downloads"), pa),
            (Entry(self, 1_030_000, new string('b', 64), "downloads", Now.AddDays(-1)), pb),
        });
        var near = upd.Single(f => f.Code == FindingCodes.FingerprintNear);
        var ctx = Ctx(near);
        t.Eq((bool)ctx["mesmo_caminho"], true, "update no lugar: mesmo_caminho");
        t.Eq((bool)ctx["mesma_pasta"], true, "e mesma pasta");
        t.Eq((bool)ctx["existe_a"], false, "arquivo de teste nao existe no disco");
        t.Eq(ctx["outra_evidencia"].ToString(), "nenhuma", "sem outra prova");
        t.Eq((int)ctx["passada"], 1, "passada 1");
        t.Eq(ctx["perfil_imp"].ToString(), pa.ImportId, "perfil_imp do arquivo da esquerda");
        t.Eq((int)ctx["apis_distintas_comuns"], 40, "40 funcoes em comum fora da lista de runtime");
        t.Eq(near.Data!.Count, 15, "14 chaves de antes + contexto");
        t.Eq(near.Severity, Severity.Low, "severidade nao muda");

        var (sib, _) = RunCheck(policy, new[]
        {
            (Entry(@"C:\Users\x\Downloads\pack\a.exe", 1_000_000, new string('a', 64), "downloads"), pa),
            (Entry(@"C:\Users\x\Downloads\pack\b.exe", 1_030_000, new string('b', 64), "downloads"), pb),
        });
        var sctx = Ctx(sib.Single(f => f.Code == FindingCodes.FingerprintNear));
        t.Eq((bool)sctx["mesma_pasta"], true, "irmaos na mesma pasta");
        t.Eq((bool)sctx["mesmo_caminho"], false, "mas caminhos diferentes");

        var injector = Entry(@"C:\Users\x\Downloads\inj.exe", 1_000_000, new string('a', 64), "downloads");
        injector.InjectionApis = new[] { "CreateRemoteThread", "WriteProcessMemory", "VirtualAllocEx" };
        var (inj, _) = RunCheck(policy, new[]
        {
            (injector, pa),
            (Entry(@"C:\Users\x\Desktop\inj2.exe", 1_030_000, new string('b', 64), "desktop"), pb),
        }, candidates: true);
        t.True(inj.Any(f => f.Code == FindingCodes.InjectorImports), "um lado gerou INJECTOR_IMPORTS");
        var ictx = Ctx(inj.Single(f => f.Code == FindingCodes.FingerprintNear));
        t.True(ictx["outra_evidencia"].ToString()!.Contains("INJECTOR_IMPORTS"), "outra_evidencia cita INJECTOR_IMPORTS");
        t.Eq((bool)ictx["mesma_pasta"], false, "pastas diferentes");

        var runtime = new[]
        {
            "GetLastError", "HeapAlloc", "HeapFree", "EnterCriticalSection", "LeaveCriticalSection",
            "InitializeCriticalSectionAndSpinCount", "GetProcAddress", "LoadLibraryW", "GetModuleHandleW",
            "QueryPerformanceCounter", "GetCurrentProcessId", "GetCurrentThreadId", "GetSystemTimeAsFileTime",
            "IsDebuggerPresent", "TlsAlloc", "TlsGetValue", "Sleep", "ExitProcess", "malloc", "memcpy",
        };
        t.True(runtime.All(PeProfileRules.RuntimeApis.Contains), "lista de runtime cobre as rotinas comuns");
        var ra = new PeProfile(500_000, true, Dlls3, runtime);
        var rb = new PeProfile(510_000, true, Dlls3, runtime);
        var (rt, _) = RunCheck(policy, new[]
        {
            (Entry(@"C:\Users\x\Downloads\r1.exe", 500_000, new string('a', 64), "downloads"), ra),
            (Entry(@"C:\Users\x\Downloads\r2.exe", 510_000, new string('b', 64), "downloads"), rb),
        });
        t.Eq((int)Ctx(rt.Single(f => f.Code == FindingCodes.FingerprintNear))["apis_distintas_comuns"], 0, "so rotina de runtime em comum = 0");

        t.Group("FINGERPRINT_NEAR memorizado");
        var cache = new FingerprintCache();
        foreach (var (e, p) in new[]
        {
            (Entry(@"C:\Users\x\Downloads\m1.exe", 1_000_000, new string('a', 64), "downloads"), pa),
            (Entry(@"C:\Users\x\Downloads\m2.exe", 1_030_000, new string('b', 64), "downloads"), pb),
        })
        {
            cache.Add(e);
            cache.AttachPe(e, p);
        }
        var check = new FingerprintCheck(cache, _ => new List<FileCandidate>());
        var first = RunOnce(check, policy);
        var second = RunOnce(check, policy);
        t.Eq(Stat<int>(first.Stats, "NearCompared"), 1, "1a varredura compara");
        t.Eq(Stat<bool>(first.Stats, "NearMemo"), false, "1a varredura sem memoria");
        t.Eq(Stat<int>(second.Stats, "NearCompared"), 0, "2a varredura com o mesmo cache: 0 comparacoes");
        t.Eq(Stat<bool>(second.Stats, "NearMemo"), true, "reaproveitou");
        t.Eq(string.Join("|", second.Findings.Select(f => f.DedupeKey)), string.Join("|", first.Findings.Select(f => f.DedupeKey)), "mesmos pares, achados saem de novo");
        var e3 = Entry(@"C:\Users\x\Downloads\m3.exe", 1_010_000, new string('c', 64), "downloads");
        cache.Add(e3);
        cache.AttachPe(e3, pa);
        var third = RunOnce(check, policy);
        t.Eq(Stat<bool>(third.Stats, "NearMemo"), false, "arquivo novo no cache: compara de novo");
        t.True(Stat<int>(third.Stats, "NearCompared") > 0, "e conta as comparacoes");

        t.Group("FINGERPRINT_NEAR + fase: teto de 20 chaves");
        var t0 = new DateTime(2000, 1, 2, 0, 0, 0, DateTimeKind.Utc);
        var game = new GameSnapshot("em_partida", "superhero", "SuperHero.exe", 100, true, 60, 754, 300, 2, t0) { TakenAt = t0 };
        var stamped = first.Findings.First(f => f.Code == FindingCodes.FingerprintNear);
        Scanner.StampGamePhase(stamped, game, t0.AddSeconds(1));
        t.True(stamped.Data!.Count <= Finding.MaxDataKeys, "no maximo 20 chaves -> " + stamped.Data!.Count);
        t.True(stamped.Data!.ContainsKey("fase"), "fase presente");
        t.True(stamped.Data!.ContainsKey("alt_tabs"), "alt_tabs presente");
        t.True(stamped.Data!.ContainsKey("contexto"), "contexto presente");
        var json = Json.Serialize(stamped);
        t.True(json.Contains("\"contexto\":{") && json.Contains("\"mesmo_caminho\":false"), "contexto sai como objeto no JSON");
    }

    // ---------------------------------------------------------------- ajudantes
    private static FingerprintEntry Entry(string path, long size, string sha, string source, DateTime? lastWrite = null)
        => new()
        {
            File = new FileCandidate(path, size, lastWrite ?? Now.AddDays(-2), source),
            Sha256 = sha,
            Signer = "",
            InjectionApis = Array.Empty<string>(),
        };

    /// <summary>Roda o FingerprintCheck com cache falso (nada de disco). candidates = os arquivos entram no laco por candidato.</summary>
    private static (List<Finding> Findings, Dictionary<string, object> Stats) RunCheck(Policy policy, (FingerprintEntry Entry, PeProfile Pe)[] files, bool candidates = false)
    {
        var cache = new FingerprintCache();
        foreach (var (e, p) in files)
        {
            cache.Add(e);
            cache.AttachPe(e, p);
        }
        var list = candidates ? files.Select(f => f.Entry.File).ToList() : new List<FileCandidate>();
        var r = RunOnce(new FingerprintCheck(cache, _ => list), policy);
        return (r.Findings, r.Stats);
    }

    private static (List<Finding> Findings, Dictionary<string, object> Stats) RunOnce(FingerprintCheck check, Policy policy)
    {
        using var ctx = new ScanContext { Policy = policy, IsAdmin = true, NowUtc = Now };
        var findings = check.Run(ctx).ToList();
        return (findings, ctx.Stats);
    }

    private static Dictionary<string, object> Ctx(Finding f) => (Dictionary<string, object>)f.Data!["contexto"];

    private static TV Stat<TV>(Dictionary<string, object> stats, string name)
    {
        var o = stats["fingerprints"];
        return (TV)o.GetType().GetProperty(name)!.GetValue(o)!;
    }
}
