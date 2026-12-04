using System.Buffers.Binary;
using System.Diagnostics;
using System.Text;
using HidraAC.Checks;
using HidraAC.Core;
using HidraAC.Platform;
using HidraAC.UI;

/// <summary>
/// Aprimoramentos da area 1.11.0 (ramo aprimora-drael), sem tirar nada do que o R19Tests ja garante:
/// trava de 2 min mais robusta (cursor devolvido certo, reforco que nao conta "ja bloqueado", hooks reinstalados),
/// PCA (outra unidade, code page, Prefetch que nao cobre, dois orcamentos, campos novos), Amcache (acento, timeout,
/// hora da chave e .LOG1/.LOG2) e EMULATOR_REG_CHANGED (dica que casou, fabricante->filho, filtro de entrada).
/// Nada aqui roda a trava real.
/// </summary>
internal static class R19AprimoraTests
{
    private static readonly DateTime Now = new(2026, 12, 4, 12, 0, 0, DateTimeKind.Utc);

    private static Policy CheatPolicy(params (string Match, string Label, string Severity)[] extra)
    {
        var sigs = new List<string>
        {
            "{\"match\":\"cheat\",\"label\":\"Cheatachado\",\"severity\":\"high\"}",
            "{\"match\":\"aimbot\",\"label\":\"Aimbot\",\"severity\":\"medium\"}",
        };
        sigs.AddRange(extra.Select(e => $"{{\"match\":\"{e.Match}\",\"label\":\"{e.Label}\",\"severity\":\"{e.Severity}\"}}"));
        var json = "{ \"version\":\"r19a-test\", \"signatures\":{ \"processes\":[" + string.Join(",", sigs) + "] } }";
        return Policy.Parse(json).Normalize();
    }

    private static PcaEntry App(string path, DateTime utc) => new(path, utc, "app_launch", null, null, null);

    private static PcaEntry Driver(string path, DateTime utc, string message = "Driver blocked by shim")
        => new(path, utc, "general_db", "1", message, null);

    private static RegSnapshot Snap(params (string Key, string Value)[] values)
        => new(values.ToDictionary(v => v.Key, v => v.Value, StringComparer.Ordinal), null);

    private static string D(Finding f, string key) => f.Data is not null && f.Data.TryGetValue(key, out var v) ? v.ToString() ?? "" : "<ausente>";

    public static void Run(T t)
    {
        BanLockTests(t);
        PcaTests(t);
        AmcacheTests(t);
        RegfTests(t);
        EmulatorTests(t);
    }

    // ------------------------------------------------------------------ 1+2. trava de 2 min (so regra pura)
    private static void BanLockTests(T t)
    {
        t.Group("R19a: trava de ban — cursor devolvido e reforco contado certo");
        // simulacao do contador de exibicao do Windows (por thread): hide = --counter, show = ++counter
        var counter = 0;
        var ledger = new BanLockRules.CursorLedger();
        if (ledger.OnHide(--counter)) counter++;                       // Begin
        for (var i = 0; i < 120; i++)                                   // 120 reforcos (1 por segundo)
            if (ledger.OnHide(--counter)) counter++;
        t.Eq(counter, -1, "120 reforcos nao empilham: o cursor continua escondido uma vez so");
        for (var i = 0; i < ledger.ShowsToRestore; i++) counter++;
        t.True(counter >= 0, $"liberacao devolve o cursor (contador {counter})");
        t.Eq(counter, 0, "contador volta exatamente a 0");

        var direct = new BanLockRules.CursorLedger();
        for (var i = 0; i < 7; i++) direct.OnHide(-1);
        t.Eq(direct.ShowsToRestore, 7, "N hides que valeram = N shows na liberacao");
        var huge = new BanLockRules.CursorLedger();
        for (var i = 0; i < 1500; i++) huge.OnHide(0);
        t.Eq(huge.ShowsToRestore, 1000, "teto de 1000 shows (nunca laco sem fim)");
        huge.Reset();
        t.Eq(huge.ShowsToRestore, 0, "ledger zera depois de devolver");

        t.Eq(BanLockRules.Classify(true, true), ReblockOutcome.Reblocked, "(true,true) = religou");
        t.Eq(BanLockRules.Classify(false, true), ReblockOutcome.AlreadyBlocked, "(false,true) = ja estava bloqueado (nao conta)");
        t.Eq(BanLockRules.Classify(false, false), ReblockOutcome.Failed, "(false,false) = falha de verdade");
        t.Eq(BanLockRules.Classify(true, false), ReblockOutcome.Reblocked, "(true,false) = religou");
        t.True(typeof(BanLock).GetProperty("ReblockFailures") is not null, "BanLock conta as falhas do reforco");
        t.True(typeof(BanLock).GetProperty("Reblocks") is not null, "Reblocks continua existindo");

        t.Group("R19a: trava de ban — hooks reinstalados depois da parte pesada");
        t.True(BanLockRules.RehookEveryMs > BanLockRules.ReassertEveryMs, "rehook e mais espacado que o reforco de 1 s");
        t.True(BanLockRules.RehookEveryMs < BanArt.LockSeconds * 1000L, "rehook acontece varias vezes dentro dos 2 min");
        t.False(BanLockRules.ShouldRehook(0, 4999), "4,999 s: ainda nao");
        t.True(BanLockRules.ShouldRehook(0, 5000), "5 s: reinstala");
        t.True(typeof(BanLock).GetProperty("Rehooks") is not null, "BanLock conta os rehooks");
        t.True(typeof(BanScreen).GetMethod("Warm",
            System.Reflection.BindingFlags.Static | System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Public) is not null,
            "BanScreen.Warm existe (prepara a arte antes da primeira pintura)");
        // o que nao pode mudar
        t.Eq(BanArt.LockSeconds, 120, "duracao continua 120 s");
        t.Eq(BanArt.SafetySeconds, 130, "rede de seguranca continua 130 s");
        t.Eq(BanLockRules.ReassertEveryMs, 1000L, "reforco continua a cada 1 s");
        t.Eq(BanLockRules.KillAfter, TimeSpan.FromSeconds(2), "vigia continua encerrando em 2 s");
        t.Eq(BanLockRules.MinGap, TimeSpan.FromMinutes(10), "MinGap continua 10 min");
    }

    // ------------------------------------------------------------------ 3-5. PCA
    private static void PcaTests(T t)
    {
        var policy = CheatPolicy();

        t.Group("R19a: PCA — arquivo em outra unidade / caminho longo / code page");
        var loc = PcaReader.Locate(@"\Riot Games\x.exe", () => new[] { "C:\\", "D:\\" },
            p => p.Equals(@"D:\Riot Games\x.exe", StringComparison.OrdinalIgnoreCase));
        t.Eq(loc.ResolvedPath, @"D:\Riot Games\x.exe", "caminho sem letra achado na unidade D:");
        t.True(loc.DriveLess, "DriveLess = true");
        t.Eq(loc.DrivesChecked, 2, "duas unidades conferidas");
        var nowhere = PcaReader.Locate(@"\Riot Games\x.exe", () => new[] { "C:\\", "D:\\", "E:\\" }, _ => false);
        t.Eq(nowhere.ResolvedPath, null, "em lugar nenhum = null");
        t.Eq(nowhere.DrivesChecked, 3, "todas as unidades conferidas");
        t.False(PcaReader.Locate(@"\\server\share\x.exe", () => new[] { "C:\\" }, _ => false).DriveLess, "UNC nao e caminho sem letra");
        t.False(PcaRules.IsDriveLess(@"\\?\C:\x.exe"), @"\\?\ nao e caminho sem letra");
        t.True(PcaRules.IsDriveLess(@"\drives\AnyDesk.exe"), @"\drives\AnyDesk.exe e caminho sem letra");
        t.Eq(PcaReader.Locate("", null, _ => true).ResolvedPath, null, "vazio nao acha nada");
        t.Eq(PcaReader.Locate(@"C:\x\a.exe", null, _ => throw new IOException("x")).ResolvedPath, null, "delegate que lanca = nao achou");

        var line = PcaRules.ParseLine("2026-12-03 10:00:00.000|0|\\Riot Games\\CheatEngine.exe|Cheat Engine|Alguem|7.5|mrid|Installer failed", PcaKind.GeneralDb)!;
        Func<string, PcaLocation> locate = p => PcaReader.Locate(p, () => new[] { "C:\\", "D:\\" },
            x => x.Equals(@"D:\Riot Games\CheatEngine.exe", StringComparison.OrdinalIgnoreCase));
        var plain = PcaCheck.Evaluate(new[] { line }, policy, Now, _ => false, true, null);
        var located = PcaCheck.Evaluate(new[] { line }, policy, Now, _ => false, true, locate);
        t.Eq(located.Count, plain.Count, "localizar nao muda quantos achados saem");
        t.Eq(located.Count, 1, "um PCA_MATCH");
        t.Eq(D(plain[0], "apagado"), "sim", "sem localizador: igual a hoje (apagado sim)");
        t.True(plain[0].Detail.Contains("JA APAGADO"), "sem localizador: detail igual a hoje");
        t.Eq(D(located[0], "apagado"), "nao", "achado em D: = nao apagado");
        t.Eq(D(located[0], "caminho_sem_letra"), "sim", "caminho_sem_letra = sim");
        t.Eq(D(located[0], "unidades_conferidas"), "2", "unidades_conferidas = 2");
        t.Eq(D(located[0], "caminho_resolvido"), @"D:\Riot Games\CheatEngine.exe", "caminho_resolvido");
        t.True(located[0].Detail.Contains(@"arquivo ainda existe em D:\Riot Games\CheatEngine.exe"), "detail diz onde o arquivo esta");
        t.False(located[0].Detail.Contains("JA APAGADO"), "detail nao diz mais JA APAGADO");
        t.Eq(D(located[0], "produto"), "Cheat Engine", "produto do PcaGeneralDb");
        t.Eq(D(located[0], "versao"), "7.5", "versao do PcaGeneralDb");
        t.Eq(D(located[0], "mensagem"), "Installer failed", "mensagem do PcaGeneralDb");
        t.Eq(D(located[0], "caminho"), @"\Riot Games\CheatEngine.exe", "caminho original continua igual");

        var longPath = @"C:\" + new string('a', 290) + @"\CheatEngine.exe";
        t.False(PcaReader.ExistsOnDisk(longPath), "ExistsOnDisk continua com o teto de 260 (inalterado)");
        var longFound = PcaCheck.Evaluate(new[] { App(longPath, Now.AddHours(-30)) }, policy, Now, _ => false, true,
            p => PcaReader.Locate(p, null, x => x == longPath)).Single();
        t.Eq(D(longFound, "apagado"), "nao", "caminho de 300 caracteres que existe nao vira apagado");
        t.Eq(D(longFound, "caminho_sem_letra"), "<ausente>", "caminho com letra nao ganha caminho_sem_letra");

        var ansi = PcaReader.ReadText(new byte[] { 0x41, 0x92, 0x42 }, 1252);
        t.True(ansi.Contains('\u2019'), "0x92 em CP-1252 vira o apostrofo tipografico (antes saia controle Latin1)");
        t.Eq(PcaReader.ReadText(new byte[] { 0xFF, 0xFE, 0x41, 0x00 }, 1252), "A", "UTF-16 com BOM igual a antes");
        t.Eq(PcaReader.ReadText(new byte[] { 0x41, 0x00, 0x42, 0x00 }), "AB", "UTF-16 sem BOM igual a antes");
        t.Eq(PcaReader.ReadText(new byte[] { 0x41, 0xE7 }, -5), "A\u00E7", "code page invalida volta para Latin1");
        t.True(PcaCheck.Evaluate(new[] { App(@"C:\x\CheatEngine.exe", Now.AddHours(-30)) }, policy, Now, _ => false)
            .Single().Detail.Contains("JA APAGADO"), "assinatura antiga (_ => false) continua dando apagado sim");

        t.Group("R19a: PCA — Prefetch so cobre quando grava e e lido");
        t.False(PcaRules.PrefetchCovers(3, false, true), "SysMain parado: nao cobre");
        t.False(PcaRules.PrefetchCovers(3, true, false), "sem admin: nao cobre");
        t.False(PcaRules.PrefetchCovers(null, true, true), "EnablePrefetcher desconhecido: nao cobre");
        t.False(PcaRules.PrefetchCovers(0, true, true), "EnablePrefetcher 0: nao cobre");
        t.True(PcaRules.PrefetchCovers(3, true, true), "tudo certo: cobre");
        t.False(PcaRules.PrefetchCovers(3, null, true), "SysMain desconhecido: nao cobre");
        var freshExisting = new[] { App(@"C:\x\CheatEngine.exe", Now.AddHours(-1)) };
        var notCovered = PcaCheck.Evaluate(freshExisting, policy, Now, _ => true, prefetchCovers: false);
        t.Eq(notCovered.Count, 1, "existente + fresco sem Prefetch cobrindo: o PCA reporta");
        t.Eq(D(notCovered[0], "prefetch_cobre"), "nao", "prefetch_cobre = nao");
        t.Eq(D(notCovered[0], "apagado"), "nao", "e diz que o arquivo existe");
        t.Eq(PcaCheck.Evaluate(freshExisting, policy, Now, _ => true, prefetchCovers: true).Count, 0,
            "com Prefetch cobrindo: deixa para PREFETCH_MATCH/BAM_MATCH (igual a antes)");
        t.Eq(D(PcaCheck.Evaluate(new[] { App(@"C:\x\CheatEngine.exe", Now.AddHours(-30)) }, policy, Now, _ => false, true).Single(),
            "prefetch_cobre"), "sim", "prefetch_cobre = sim quando cobre");

        t.Group("R19a: PCA — dois orcamentos, dedupe por caminho, campos novos");
        var twoDrivers = PcaCheck.Evaluate(new[] { Driver(@"C:\d\a.sys", Now.AddHours(-2)), Driver(@"C:\d\b.sys", Now.AddHours(-3)) },
            policy, Now, _ => true, true);
        t.Eq(twoDrivers.Count(f => f.Code == FindingCodes.PcaDriverBlocked), 2, "mesma mensagem, caminhos diferentes: 2 drivers");
        var sameDriver = PcaCheck.Evaluate(new[] { Driver(@"C:\d\a.sys", Now.AddHours(-2)), Driver(@"C:\D\A.SYS", Now.AddHours(-3)) },
            policy, Now, _ => true, true);
        t.Eq(sameDriver.Count(f => f.Code == FindingCodes.PcaDriverBlocked), 1, "mesmo caminho repetido (maiuscula ou nao): 1");
        var drv = new PcaEntry(@"C:\d\x.sys", Now.AddHours(-2), "general_db", "1", "Driver blocked", "Pub", "Produto X", "2.0");
        var drvFinding = PcaCheck.Evaluate(new[] { drv }, policy, Now, _ => true, true).Single();
        t.Eq(D(drvFinding, "produto"), "Produto X", "driver traz produto");
        t.Eq(D(drvFinding, "versao"), "2.0", "driver traz versao");
        t.Eq(D(drvFinding, "mensagem"), "Driver blocked", "driver traz mensagem");
        t.True(drvFinding.Data!.ContainsKey("data_utc"), "driver continua com data_utc");

        var mixed = Enumerable.Range(0, 20).Select(i => Driver($@"C:\d\drv{i}.sys", Now.AddHours(-2 - i)))
            .Concat(new[]
            {
                App(@"C:\x\CheatEngine.exe", Now.AddHours(-30)),
                App(@"C:\x\Aimbot.exe", Now.AddHours(-31)),
                App(@"C:\x\cheat2.exe", Now.AddHours(-32)),
            }).ToArray();
        var mixedOut = PcaCheck.Evaluate(mixed, policy, Now, _ => false, true);
        t.Eq(mixedOut.Count(f => f.Code == FindingCodes.PcaMatch), 3, "20 drivers nao engolem os 3 cheats (orcamento proprio)");
        t.Eq(mixedOut.Count(f => f.Code == FindingCodes.PcaDriverBlocked), PcaRules.MaxDriverFindings, "drivers param no teto deles (15)");

        var sameCheat = Enumerable.Range(0, 20).Select(i => App(@"C:\x\CheatEngine.exe", Now.AddHours(-30 - i)))
            .Concat(new[] { App(@"C:\y\Aimbot.exe", Now.AddHours(-60)) }).ToArray();
        var sameOut = PcaCheck.Evaluate(sameCheat, policy, Now, _ => false, true);
        t.Eq(sameOut.Count, PcaRules.MaxFindings, "estourou: 15 PCA_MATCH");
        t.True(sameOut.Any(f => f.Detail.Contains("CheatEngine.exe")) && sameOut.Any(f => f.Detail.Contains("Aimbot.exe")),
            "o segundo cheat nao some atras das repeticoes do primeiro");
        t.Eq(D(sameOut[0], "ocorrencias_pca"), "20", "ocorrencias_pca conta as linhas do mesmo caminho");

        var five = Enumerable.Range(0, 5).Select(i => App(@"C:\x\CheatEngine.exe", Now.AddHours(-30 - i))).ToArray();
        var fiveOut = PcaCheck.Evaluate(five, policy, Now, _ => false, true);
        t.Eq(fiveOut.Count, 5, "sem estouro: todos, como hoje");
        t.Eq(fiveOut.Select(f => D(f, "data_utc")).ToArray(), five.Select(e => Finding.FormatUtc(e.Utc)).ToArray(), "mesma ordem de hoje");

        var many = Enumerable.Range(1, 40).Select(i => App($@"C:\x\CheatEngine{i}.exe", Now.AddHours(-30))).ToArray();
        var manyOut = PcaCheck.Evaluate(many, policy, Now, _ => false);
        t.Eq(manyOut.Count, PcaRules.MaxFindings, "teto de 15 PCA_MATCH mantido");
        t.True(manyOut[0].Detail.Contains("CheatEngine1.exe") && manyOut[14].Detail.Contains("CheatEngine15.exe"), "os 15 primeiros, na ordem");

        var db = PcaRules.ParseLine("2026-12-02 22:18:10.011|0|C:\\Users\\x\\Aimbot.exe|Aimbot|Alguem LTDA|1.0|mrid-do-app|Installer failed", PcaKind.GeneralDb)!;
        t.Eq(db.Product, "Aimbot", "ParseLine pega o produto (campo 4)");
        t.Eq(db.Version, "1.0", "ParseLine pega a versao (campo 6)");
        t.Eq(db.Publisher, "Alguem LTDA", "assinante continua igual");
        t.Eq(PcaRules.ParseLine(@"C:\x\a.exe|2026-12-02 22:18:10.011", PcaKind.AppLaunch)!.Product, null, "app_launch nao tem produto");
        t.Eq(PcaRules.DisabledWhere(1, 0), "hklm", "DisablePCA so no HKLM");
        t.Eq(PcaRules.DisabledWhere(0, 1), "hkcu", "DisablePCA so no HKCU");
        t.Eq(PcaRules.DisabledWhere(1, 1), "hklm+hkcu", "DisablePCA nos dois");
        t.Eq(PcaRules.MaxDriverFindings, PcaRules.MaxFindings, "orcamento dos drivers = o de PCA_MATCH (15)");
    }

    // ------------------------------------------------------------------ 6-7. Amcache
    private static void AmcacheTests(T t)
    {
        var policy = CheatPolicy(("trapaca", "Trapaca", "high"));

        t.Group("R19a: Amcache — nome acentuado e timeout sem perder o parcial");
        var accented = new List<AmcacheFile>();
        AmcacheRules.Extract("\u001fC:\\Users\\João\\CheatEngineç.exe\u001f", accented);
        t.True(accented.Any(f => f.Name == "CheatEngineç.exe"), "CheatEngineç.exe sai do hive");
        var gratis = new List<AmcacheFile>();
        AmcacheRules.Extract("\u0000\u0000AimbotGrátis.exe\u0000", gratis);
        t.True(gratis.Any(f => f.Name == "AimbotGrátis.exe"), "AimbotGrátis.exe sai do hive");
        var cyr = new List<AmcacheFile>();
        AmcacheRules.Extract("\u0000чит.exe\u0000", cyr);
        t.True(cyr.Any(f => f.Name == "чит.exe"), "nome cirilico tambem sai");
        var accentedOut = AmcacheCheck.Evaluate(accented.Concat(gratis).ToList(), policy, Now, _ => null);
        t.True(accentedOut.Any(f => D(f, "nome") == "CheatEngineç.exe" && f.Severity == Severity.High), "CheatEngineç casa com 'cheat'");
        t.True(accentedOut.Any(f => D(f, "nome") == "AimbotGrátis.exe" && f.Severity == Severity.Medium), "AimbotGrátis casa com 'aimbot'");
        var folded = AmcacheCheck.Evaluate(new[] { new AmcacheFile("Trapaça.exe", @"C:\x\Trapaça.exe") }, policy, Now, _ => null);
        t.Eq(folded.Count, 1, "Trapaça.exe casa com a assinatura ascii 'trapaca' pelo nome sem acento");
        t.Eq(D(folded[0], "nome"), "Trapaça.exe", "o nome reportado continua o original");
        t.Eq(AmcacheRules.Fold("Trapaça Grátis.exe"), "Trapaca Gratis.exe", "Fold tira so os acentos");
        var junk = new List<AmcacheFile>();
        AmcacheRules.Extract("Ā죦⸠匀琀爀椀猀\u0000 Ħ죦", junk);
        t.Eq(junk.Count, 0, "lixo do alinhamento trocado continua 0");
        var multiplication = new List<AmcacheFile>();
        AmcacheRules.Extract("\u0000a×b.exe\u0000", multiplication);
        t.False(multiplication.Any(f => f.Name.Contains('×')), "× continua fora da classe");
        var partial = new List<AmcacheFile>();
        t.True(AmcacheRules.TryExtract("\u0000notepad.exe\u0000", partial) && partial.Count == 1, "TryExtract normal = completo");

        // desempenho (alarme, nao regra): ~6 MB parecidos com o hive, decodificados nos dois alinhamentos
        var rng = new Random(19);
        var bytes = new byte[6 * 1024 * 1024];
        rng.NextBytes(bytes);
        var planted = 0;
        for (var pos = 4096; pos + 200 < bytes.Length; pos += 8192)
        {
            var name = Encoding.Unicode.GetBytes($"\0C:\\Program Files\\Appç\\ferramentaç{planted}.exe\0");
            Array.Copy(name, 0, bytes, pos, name.Length);
            planted++;
        }
        var watch = Stopwatch.StartNew();
        var perf = new List<AmcacheFile>();
        var seen = new HashSet<AmcacheFile>();
        var complete = AmcacheRules.TryExtract(Encoding.Unicode.GetString(bytes, 0, bytes.Length), perf, seen)
                       & AmcacheRules.TryExtract(Encoding.Unicode.GetString(bytes, 1, bytes.Length - 1), perf, seen);
        watch.Stop();
        Console.WriteLine($"   (Amcache sintetico 6 MB: {watch.ElapsedMilliseconds} ms, {perf.Count} nome(s), {planted} plantado(s))");
        t.True(complete, "6 MB sinteticos sem estourar o tempo do regex");
        t.True(watch.ElapsedMilliseconds < 5000, $"6 MB em menos de 5 s ({watch.ElapsedMilliseconds} ms)");
        t.True(perf.Count(f => f.Name.StartsWith("ferramentaç", StringComparison.Ordinal)) == planted, "todos os nomes plantados acharam");

        t.Group("R19a: Amcache — hora da chave e .LOG1/.LOG2");
        var files = new[]
        {
            new AmcacheFile("CheatEngine.exe", @"C:\Users\x\Downloads\CheatEngine.exe"),
            new AmcacheFile("Aimbot.exe", @"C:\Tools\Aimbot.exe", FromLog: true),
        };
        var times = new Dictionary<string, DateTime> { ["cheatengine.exe"] = Now.AddDays(-400).AddHours(-3) };
        var withTimes = AmcacheCheck.Evaluate(files, policy, Now, _ => false, times);
        var ce = withTimes.Single(f => D(f, "nome") == "CheatEngine.exe");
        t.Eq(D(ce, "ultima_gravacao_utc"), Finding.FormatUtc(Now.AddDays(-400).AddHours(-3)), "ultima_gravacao_utc da chave");
        t.Eq(D(ce, "idade_dias"), "400", "idade_dias (inteiro, floor)");
        t.Eq(ce.Severity, Severity.High, "severidade continua a da assinatura");
        t.Eq(D(ce, "fonte_log"), "<ausente>", "nome do hive principal nao ganha fonte_log");
        var fromLog = withTimes.Single(f => D(f, "nome") == "Aimbot.exe");
        t.Eq(D(fromLog, "fonte_log"), "sim", "nome so visto no .LOG = fonte_log sim");
        t.Eq(D(fromLog, "ultima_gravacao_utc"), "<ausente>", "sem hora no mapa = sem o campo");
        var noTimes = AmcacheCheck.Evaluate(new[] { files[0] }, policy, Now, _ => false);
        var noTimesNew = AmcacheCheck.Evaluate(new[] { files[0] }, policy, Now, _ => false, null);
        t.Eq(string.Join(",", noTimes[0].Data!.Keys), "nome,caminho_amcache,ocorrencias,fonte,apagado", "sem mapa: data igual ao de hoje");
        t.Eq(string.Join(",", noTimesNew[0].Data!.Keys), string.Join(",", noTimes[0].Data!.Keys), "sobrecarga com null = igual");
        t.Eq(noTimes[0].Detail, noTimesNew[0].Detail, "detail igual");
        var logContent = new List<AmcacheFile>();
        AmcacheRules.Extract("\u0000\u0000Device\u001fHarddiskVolume3\u001fcheat_novo.exe\u0000", logContent);
        var logFound = AmcacheCheck.Evaluate(logContent.Select(f => f with { FromLog = true }).ToList(), policy, Now, _ => null, null).Single();
        t.Eq(D(logFound, "fonte_log"), "sim", "conteudo de LOG sintetico vira fonte_log");
        var mixedGroup = AmcacheCheck.Evaluate(new[]
        {
            new AmcacheFile("cheat_x.exe", @"C:\a\cheat_x.exe"),
            new AmcacheFile("cheat_x.exe", @"C:\b\cheat_x.exe", FromLog: true),
        }, policy, Now, _ => null, null).Single();
        t.Eq(D(mixedGroup, "fonte_log"), "<ausente>", "grupo com hive principal nao e so de log");
    }

    // ------------------------------------------------------------------ 7. RegfMini
    private static byte[] Hive(params byte[][] cells)
    {
        var buf = new byte[0x1000 + 0x1000];
        Encoding.ASCII.GetBytes("regf").CopyTo(buf, 0);
        Encoding.ASCII.GetBytes("hbin").CopyTo(buf, 0x1000);
        BinaryPrimitives.WriteInt32LittleEndian(buf.AsSpan(0x1000 + 8), 0x1000);
        var pos = 0x1020;
        foreach (var c in cells)
        {
            c.CopyTo(buf, pos);
            pos += c.Length;
        }
        if (pos < buf.Length) BinaryPrimitives.WriteInt32LittleEndian(buf.AsSpan(pos), buf.Length - pos); // celula livre
        return buf;
    }

    private static byte[] NkCell(string name, DateTime utc, bool ascii)
    {
        var nameBytes = ascii ? Encoding.ASCII.GetBytes(name) : Encoding.Unicode.GetBytes(name);
        var size = 4 + 0x4C + nameBytes.Length;
        size = (size + 7) / 8 * 8;
        var cell = new byte[size];
        BinaryPrimitives.WriteInt32LittleEndian(cell, -size);
        cell[4] = (byte)'n';
        cell[5] = (byte)'k';
        BinaryPrimitives.WriteUInt16LittleEndian(cell.AsSpan(4 + 2), (ushort)(ascii ? 0x20 : 0));
        BinaryPrimitives.WriteInt64LittleEndian(cell.AsSpan(4 + 4), utc.ToFileTimeUtc());
        BinaryPrimitives.WriteUInt16LittleEndian(cell.AsSpan(4 + 0x48), (ushort)nameBytes.Length);
        nameBytes.CopyTo(cell, 4 + 0x4C);
        return cell;
    }

    private static void RegfTests(T t)
    {
        t.Group("R19a: RegfMini (hora da chave InventoryApplicationFile)");
        var when = new DateTime(2026, 11, 30, 10, 0, 0, DateTimeKind.Utc);
        var when2 = new DateTime(2025, 1, 2, 3, 4, 5, DateTimeKind.Utc);
        var map = RegfMini.InventoryTimes(Hive(NkCell("cheatengine.exe|abc123", when, ascii: true),
            NkCell("Aimbot.exe|00FF", when2, ascii: false),
            NkCell("Root", when, ascii: true),
            NkCell("semexe|abc", when, ascii: true),
            NkCell("x.exe|naohex", when, ascii: true)));
        t.Eq(map.Count, 2, "so nomes arquivo.exe|hex entram");
        t.True(map.TryGetValue("cheatengine.exe", out var got) && got == when, "nome ASCII com a data certa");
        t.True(map.TryGetValue("aimbot.exe", out var got2) && got2 == when2, "nome UTF-16 em minusculas com a data certa");
        var older = RegfMini.InventoryTimes(Hive(NkCell("a.exe|1", when2, true), NkCell("a.exe|2", when, true)));
        t.Eq(older["a.exe"], when, "mesmo arquivo em duas chaves: fica a data maior");
        var bad = RegfMini.InventoryTimes(Hive(NkCell("old.exe|1", new DateTime(1990, 1, 1, 0, 0, 0, DateTimeKind.Utc), true),
            NkCell("future.exe|1", DateTime.UtcNow.AddDays(30), true)));
        t.Eq(bad.Count, 0, "data antes de 2000 ou no futuro fica fora");

        foreach (var (label, size) in new[] { ("tamanho 0", 0), ("positivo gigante", 0x7FFFFFF8), ("nao multiplo de 8", -13), ("negativo gigante", int.MinValue) })
        {
            var corrupt = Hive(NkCell("primeiro.exe|1", when, true));
            BinaryPrimitives.WriteInt32LittleEndian(corrupt.AsSpan(0x1020 + NkCell("primeiro.exe|1", when, true).Length), size);
            Dictionary<string, DateTime>? r = null;
            var threw = false;
            try { r = RegfMini.InventoryTimes(corrupt); }
            catch { threw = true; }
            t.True(!threw && r is not null && r.ContainsKey("primeiro.exe"), $"celula corrompida ({label}): nao lanca e guarda o que ja tinha");
        }
        // hbin seguinte continua sendo lido depois de um hbin abandonado
        var two = new byte[0x1000 + 0x2000];
        Encoding.ASCII.GetBytes("regf").CopyTo(two, 0);
        foreach (var off in new[] { 0x1000, 0x2000 })
        {
            Encoding.ASCII.GetBytes("hbin").CopyTo(two, off);
            BinaryPrimitives.WriteInt32LittleEndian(two.AsSpan(off + 8), 0x1000);
        }
        BinaryPrimitives.WriteInt32LittleEndian(two.AsSpan(0x1020), 3); // corrompido logo no primeiro
        NkCell("segundo.exe|ab", when, true).CopyTo(two, 0x2020);
        t.True(RegfMini.InventoryTimes(two).ContainsKey("segundo.exe"), "hbin corrompido e abandonado, o proximo e lido");
        var noRegf = Hive(NkCell("x.exe|1", when, true));
        noRegf[0] = (byte)'X';
        t.Eq(RegfMini.InventoryTimes(noRegf).Count, 0, "sem 'regf' = mapa vazio");
        t.Eq(RegfMini.InventoryTimes(new byte[10]).Count, 0, "buffer curto = mapa vazio");
        var hbinBad = Hive(NkCell("x.exe|1", when, true));
        BinaryPrimitives.WriteInt32LittleEndian(hbinBad.AsSpan(0x1000 + 8), 0x1234);
        t.Eq(RegfMini.InventoryTimes(hbinBad).Count, 0, "hbin com tamanho torto: para sem lancar");
        t.Eq(RegfMini.InventoryTimes(Hive(NkCell("x.exe|1", when, true)), maxSteps: 1).Count, 0, "teto de passos devolve o que tem");
    }

    // ------------------------------------------------------------------ 8. EMULATOR_REG_CHANGED
    private static void EmulatorTests(T t)
    {
        t.Group("R19a: EMULATOR_REG_CHANGED — dica, fabricante->filho, filtro de entrada");
        t.Eq(EmulatorRegRules.MatchedHint(@"HKCU\Software\XOptimizer"), "TiMi", "XOptimizer casa por causa de 'TiMi' (o juiz ve)");
        t.Eq(EmulatorRegRules.MatchedHint(@"HKCU\Control Panel\Mouse!MouseSpeed"), null, "ponteiro normal: sem dica");
        var xopt = MouseRegCheck.Evaluate(Snap((@"HKCU\Software\XOptimizer!x", "1")), Snap((@"HKCU\Software\XOptimizer!x", "2")), Now, false).Single();
        t.Eq(D(xopt, "dicas_emulador"), @"TiMi@HKCU\Software\XOptimizer", "dicas_emulador mostra qual dica casou e onde");
        t.Eq(D(xopt, "chaves_emulador"), "1", "contagem de emulador igual a antes");
        t.True(EmulatorRegRules.LooksLikeEmulator("XuanZhi"), "XuanZhi (LDPlayer) e emulador");
        t.True(EmulatorRegRules.LooksLikeEmulator(@"HKCU\Software\Tencent\MobileGamePC!x"), "Tencent\\MobileGamePC e emulador");
        t.True(EmulatorRegRules.LooksLikeEmulator("MuMuPlayer-12.0"), "MuMu e emulador");
        t.True(EmulatorRegRules.IsVendorChild("Tencent", "MobileGamePC"), "Tencent -> MobileGamePC aprovado");
        t.True(EmulatorRegRules.IsVendorChild("tencent", "GameLoop7"), "Tencent -> GameLoop* aprovado (sem maiuscula)");
        t.False(EmulatorRegRules.IsVendorChild("Tencent", "QQ"), "Tencent -> QQ nao");
        t.True(EmulatorRegRules.IsVendorChild("Netease", "MuMuPlayer-12.0"), "Netease -> MuMuPlayer aprovado");
        t.False(EmulatorRegRules.LooksLikeEmulator(@"NetEase\MarvelRivals"), "jogo da NetEase nao e emulador");
        t.False(EmulatorRegRules.LooksLikeEmulator("Netease"), "a raiz Netease sozinha nao e emulador");
        t.False(EmulatorRegRules.LooksLikeEmulator("Tencent"), "a raiz Tencent sozinha nao e emulador");

        var upper = EmulatorRegRules.ClassKeyPrefix + EmulatorRegRules.MouseClass + "!UpperFilters";
        t.True(EmulatorRegRules.IsInputFilterKey(upper), "UpperFilters da classe mouse e chave de filtro");
        t.True(EmulatorRegRules.IsInputFilterKey(EmulatorRegRules.ClassKeyPrefix + EmulatorRegRules.KeyboardClass + "!LowerFilters"), "LowerFilters do teclado tambem");
        t.False(EmulatorRegRules.IsInputFilterKey(@"HKCU\Control Panel\Mouse!MouseSpeed"), "ponteiro nao e filtro");
        var filt = MouseRegCheck.Evaluate(Snap((upper, "mouclass")), Snap((upper, "mouse|mouclass")), Now, false);
        t.Eq(filt.Count, 1, "filtro novo na classe do mouse: 1 achado");
        t.Eq(D(filt[0], "filtros_entrada"), "mouse", "filtros_entrada = so o que nao e do Windows");
        t.Eq(D(filt[0], "chaves_emulador"), "0", "chave de filtro nao conta como emulador");
        t.Eq(filt[0].Label, "Filtro de entrada de mouse/teclado mudou", "texto novo so para o caso de filtro");
        t.Eq(filt[0].Severity, Severity.Medium, "continua medium");
        t.Eq(D(filt[0], "so_ponteiro"), "<ausente>", "filtro nao e 'so ponteiro'");
        t.Eq(EmulatorRegRules.NonDefaultFilters(Snap((upper, "Interception|mouclass"), (@"HKCU\x!y", "a|b"))),
            new List<string> { "Interception" }, "NonDefaultFilters so olha as classes e ignora mouclass/kbdclass");

        var mouseOnly = MouseRegCheck.Evaluate(Snap((@"HKCU\Control Panel\Mouse!MouseSpeed", "0")),
            Snap((@"HKCU\Control Panel\Mouse!MouseSpeed", "1")), Now, false, new[] { "lghub" });
        t.Eq(D(mouseOnly.Single(), "software_mouse"), "lghub", "software de mouse aberto vai no achado");
        t.Eq(D(mouseOnly.Single(), "so_ponteiro"), "sim", "so o ponteiro mudou");
        t.Eq(mouseOnly.Single().Label, "Ponteiro/mouse mudou no registro", "texto de ponteiro igual a antes");
        t.Eq(D(mouseOnly.Single(), "dicas_emulador"), "<ausente>", "sem emulador: sem dicas");
        t.Eq(EmulatorRegRules.MouseSoftwareRunning(new[] { "lghub_agent", "LGHUB", "chrome", "iCUE", "lghub" }),
            new List<string> { "iCUE", "LGHUB", "lghub_agent" }, "processos de mouse: prefixo, distintos, em ordem");
        t.Eq(EmulatorRegRules.MouseSoftwareRunning(Enumerable.Range(0, 20).Select(i => $"Bloody{i}")).Count, EmulatorRegRules.MaxListed, "teto de 6");
        t.Eq(MouseRegCheck.Evaluate(RegSnapshot.Empty, Snap((upper, "mouse|mouclass")), Now, false, new[] { "lghub" }).Count, 0,
            "primeira foto continua so referencia");

        // a leitura real ja traz as classes do mouse/teclado (HKLM, sem admin)
        var snap = EmulatorRegReader.Snapshot();
        var classKeys = snap.Values.Keys.Count(EmulatorRegRules.IsInputFilterKey);
        Console.WriteLine($"   (foto do registro: {snap.Values.Count} valor(es), {classKeys} de filtro de classe; extras: " +
                          string.Join(",", EmulatorRegRules.NonDefaultFilters(snap)) + ")");
        t.True(snap.Error is null, "foto do registro sem erro");

        // Amcache real (so mostra; nada depende da maquina)
        AmcacheReader.Scan();
        Console.WriteLine($"   (Amcache real: status {AmcacheReader.LastStatus}, {AmcacheReader.LastMs} ms, {AmcacheReader.Times.Count} hora(s) de chave)");
        t.True(new[] { "ok", "sem_acesso", "ausente", "timeout", "erro" }.Contains(AmcacheReader.LastStatus), "LastStatus tem valor documentado");
    }
}
