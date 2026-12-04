using HidraAC.Checks;
using HidraAC.Core;
using HidraAC.Platform;
using HidraAC.UI;

/// <summary>
/// Rodada 19 (2026-12-04, app 1.11.0 / protocolo v1.13). O leitor pediu tres coisas:
/// 1) o botao de banir = o jogador nao mexe em NADA do PC por 2 minutos (todos os monitores, sem teclado, sem mouse
///    e sem botao de iniciar/desligar);
/// 2) PCA_MATCH + AMCACHE_MATCH: pegar o rastro do CHEAT QUE JA FOI APAGADO (Prefetch e BAM esquecem dele);
/// 3) EMULATOR_REG_CHANGED: o "mouse falso" — registro do ponteiro/emulador trocado durante a partida.
/// Regras puras primeiro (sem disco), os checks ligados de verdade no fim.
/// </summary>
internal static class R19Tests
{
    private static readonly DateTime Now = new(2026, 12, 4, 12, 0, 0, DateTimeKind.Utc);

    /// <summary>Politica com dois nomes de cheat conhecidos (janela do PCA opcional).</summary>
    private static Policy CheatPolicy(int windowHours = 0)
    {
        var json = "{ \"version\":\"r19-test\""
            + (windowHours > 0 ? $", \"pca_window_hours\":{windowHours}" : "")
            + ", \"signatures\":{ \"processes\":["
            + "{\"match\":\"cheat\",\"label\":\"Cheatachado\",\"severity\":\"high\"},"
            + "{\"match\":\"aimbot\",\"label\":\"Aimbot\",\"severity\":\"medium\"}] } }";
        return Policy.Parse(json).Normalize();
    }

    private static PcaEntry App(string path, DateTime utc) => new(path, utc, "app_launch", null, null, null);

    private static RegSnapshot Snap(params (string Key, string Value)[] values)
        => new(values.ToDictionary(v => v.Key, v => v.Value, StringComparer.Ordinal), null);

    public static void Run(T t)
    {
        var policy = CheatPolicy();

        // ------------------------------------------------------------- 1. trava de 2 minutos
        t.Group("R19: trava total ao banir (2 min em todos os monitores)");
        t.Eq(BanArt.LockSeconds, 120, "a trava dura 2 minutos (pedido do dono)");
        t.Eq(BanArt.SafetySeconds, 130, "liberacao garantida 10 s depois");
        t.True(BanArt.SafetySeconds > BanArt.LockSeconds, "a rede de segurança solta antes de o timer morrer");
        t.Eq(BanLockRules.ReassertEveryMs, 1000L, "BlockInput é religado a cada 1 s");
        t.Eq(BanLockRules.ReassertEvery, TimeSpan.FromSeconds(1), "reforço por segundo");
        t.Eq(BanLockRules.MinGap, TimeSpan.FromMinutes(10), "duas travas do mesmo ban seguem separadas por 10 min");
        t.True(typeof(BanLock).GetProperty("Reblocks") is not null,
            "BanLock conta os reforços (BlockInput é estado global: outro programa solta)");

        // ------------------------------------------------------------- 2a. PCA: os dois formatos de arquivo
        t.Group("R19: PCA (rastro do cheat que foi apagado)");
        t.Eq(PcaRules.KindOf("PcaAppLaunchDic.txt"), PcaKind.AppLaunch, "diccionario de lancamentos");
        t.Eq(PcaRules.KindOf("PcaGeneralDb0.txt"), PcaKind.GeneralDb, "PcaGeneralDb0 = banco geral");
        t.Eq(PcaRules.SourceOf(PcaKind.AppLaunch), "app_launch", "fonte app_launch");
        t.Eq(PcaRules.SourceOf(PcaKind.GeneralDb), "general_db", "fonte general_db");

        var launch = PcaRules.ParseLine(@"C:\Users\Henrique\Downloads\CheatEngine.exe|2026-12-02 22:18:10.011", PcaKind.AppLaunch);
        t.True(launch is not null && launch.Path.EndsWith("CheatEngine.exe", StringComparison.Ordinal), "linha do app_launch tem caminho");
        t.Eq(launch!.Source, "app_launch", "a linha sabe de onde veio");
        t.Eq(launch.Utc.Year, 2026, "ano certo");
        t.Eq(launch.Utc.Hour, 22, "hora certa (o arquivo ja e UTC)");
        t.Eq(PcaRules.ParseLine(@"C:\x\a.exe|2026-13-45 1:0:0", PcaKind.AppLaunch), null, "data ruim = linha fora");
        t.Eq(PcaRules.ParseLine("|2026-12-02 22:18:10.011", PcaKind.AppLaunch), null, "sem caminho = fora");
        t.Eq(PcaRules.ParseLine("lixo sem nada", PcaKind.GeneralDb), null, "linha sem sentido = fora");

        var db = PcaRules.ParseLine(
            "2026-12-02 22:18:10.011|0|C:\\Users\\x\\Aimbot.exe|Aimbot|Alguem LTDA|1.0|mrid-do-app|Installer failed",
            PcaKind.GeneralDb);
        t.Eq(db!.Status, "0", "status sai do campo 2");
        t.Eq(db.Message, "Installer failed", "mensagem e o ultimo campo");
        t.Eq(db.Publisher, "Alguem LTDA", "assinante sai do campo 5 (vai no data do achado)");
        t.Eq(db.Utc, new DateTime(2026, 12, 2, 22, 18, 10).AddMilliseconds(11), "data UTC dos 8 campos");

        t.True(PcaRules.IsDriverBlocked(new PcaEntry(@"C:\a.sys", Now, "general_db", "1", null, null)), "status 1 = driver barrado");
        t.True(PcaRules.IsDriverBlocked(new PcaEntry(@"C:\a.sys", Now, "general_db", "3", "Driver blocked by shim", null)),
            "mensagem dizendo block+driver tambem vale");
        t.False(PcaRules.IsDriverBlocked(new PcaEntry(@"C:\a.sys", Now, "general_db", "3",
            "PCA resolve is called, resolver name: DetectorShim_KernelDriver, result: 0", null)),
            "passagem normal pelo shim nao e bloqueio");
        t.True(PcaRules.IsDriverShim(new PcaEntry(@"C:\a.sys", Now, "general_db", "3",
            "resolver name: DetectorShim_KernelDriver", null)), "shim de driver conta como passo do PCA");
        t.True(PcaRules.Disabled(1, 0) && PcaRules.Disabled(0, 1) && !PcaRules.Disabled(0, 0) && !PcaRules.Disabled(null, null),
            "DisablePCA=1 em qualquer das duas raizes desliga o PCA");

        // ------------------------------------------------------------- 2b. quem reporta (anti-duplicacao)
        var fresh = App(@"C:\Users\x\Downloads\CheatEngine.exe", Now.AddHours(-1));
        var old = App(@"C:\Users\x\Downloads\CheatEngine.exe", Now.AddDays(-3));
        t.True(PcaRules.ShouldReport(fresh, Now, existsOnDisk: false, freshCoveredByPrefetch: true),
            "apagado do disco = sempre reporta (Prefetch/BAM ja esqueceram dele)");
        t.False(PcaRules.ShouldReport(fresh, Now, existsOnDisk: true, freshCoveredByPrefetch: true),
            "existente + fresco + Prefetch ligado: deixa para PREFETCH_MATCH/BAM_MATCH (senao triplica)");
        t.True(PcaRules.ShouldReport(fresh, Now, existsOnDisk: true, freshCoveredByPrefetch: false),
            "com Prefetch desligado o PCA assume");
        t.True(PcaRules.ShouldReport(old, Now, existsOnDisk: true, freshCoveredByPrefetch: true),
            "mais velho que as 24 h dos outros: o PCA fala");
        t.True(PcaRules.ShouldReport(App(@"C:\x\a.exe", Now.AddHours(2)), Now, existsOnDisk: true, freshCoveredByPrefetch: true),
            "data no futuro (relogio mexido) nao engole nada");

        var pcaFindings = PcaCheck.Evaluate(
            new[] { App(@"%USERPROFILE%\Downloads\CheatEngine.exe", Now.AddHours(-30)), App(@"C:\Windows\System32\notepad.exe", Now.AddHours(-30)) },
            policy, Now, _ => false).ToList();
        t.Eq(pcaFindings.Count, 1, "so o nome com assinatura vira achado");
        t.Eq(pcaFindings[0].Code, FindingCodes.PcaMatch, "codigo PCA_MATCH");
        t.Eq(pcaFindings[0].Severity, Severity.High, "severidade vem da politica");
        t.Eq(pcaFindings[0].Data!["apagado"]!.ToString(), "sim", "data.apagado = sim");
        t.Eq(pcaFindings[0].Data!["fonte"]!.ToString(), "app_launch", "data.fonte diz o arquivo");
        t.True(pcaFindings[0].Detail.Contains("JA APAGADO"), "detail avisa que o arquivo sumiu do disco");
        t.True(pcaFindings[0].Detail.Contains("CheatEngine.exe"), "detail mostra qual programa");

        t.Eq(PcaCheck.Evaluate(new[] { App(@"C:\x\CheatEngine.exe", Now.AddHours(-1)) }, policy, Now, _ => true).Count, 0,
            "ainda existe e esta fresco: silencioso");
        t.Eq(PcaCheck.Evaluate(Array.Empty<PcaEntry>(), policy, Now, _ => false).Count, 0, "PCA vazio nao da ruido");

        var many = Enumerable.Range(1, 40).Select(i => App($@"C:\x\CheatEngine{i}.exe", Now.AddHours(-30))).ToArray();
        t.Eq(PcaCheck.Evaluate(many, policy, Now, _ => false).Count, PcaRules.MaxFindings, "teto de achados por varredura");

        t.Eq(PcaCheck.WindowHours(policy), PcaRules.DefaultWindowHours, "48 h quando a politica nao manda");
        t.Eq(PcaCheck.WindowHours(CheatPolicy(0)), PcaRules.DefaultWindowHours, "janela zero volta ao padrao");
        t.Eq(PcaCheck.WindowHours(CheatPolicy(6)), 6, "janela da politica vale");
        t.Eq(PcaCheck.WindowHours(CheatPolicy(9999)), 24 * 30, "janela absurda e aparada");
        t.True(PcaRules.Expand("%windir%\\a.exe").EndsWith("a.exe"), "variavel de ambiente do PCA e expandida");

        // ------------------------------------------------------------- 2c. Amcache.hve (prova 2 do cheat sumido)
        t.Group("R19: Amcache.hve (AMCACHE_MATCH)");
        var found = new List<AmcacheFile>();
        AmcacheRules.Extract("\u001fDevice\u001fHarddiskVolume3\u001fUsers\u001fx\u001fDownloads\u001fCheat Engine.exe\u001fchatgpt installer.exe\u001fnotepad.exe\u001f??", found);
        var pathy = new List<AmcacheFile>();
        AmcacheRules.Extract("\u001f\u001fDevice\u001fHarddiskVolume3\u001fUsers\u001fHenrique\u001fDownloads\u001fcheat engine.exe\u001f??", pathy);
        t.True(pathy.Any(f => f.Name.Equals("cheat engine.exe", StringComparison.OrdinalIgnoreCase)), "caminho inteiro do hive sai como nome de arquivo");
        t.True(found.Any(f => f.Name == "Cheat Engine.exe"), "nome com espaco dentro continua nome de arquivo");
        t.True(found.Any(f => f.Name == "chatgpt installer.exe"), "os dois casos de espaco funcionam");
        t.True(found.Any(f => f.Name == "notepad.exe"), "nome curto mas valido entra");
        t.Eq(AmcacheRules.Pick("depois disso aimbot.exe"), "aimbot.exe", "texto colado antes: fica a cauda");
        t.Eq(AmcacheRules.Pick("Cheat Engine.exe"), "Cheat Engine.exe", "um espaco a mais eh parte do nome");
        t.Eq(AmcacheRules.Pick("a b c d e.exe"), "e.exe", "muita palavra colada: cortou ate sobrar o arquivo");
        var emptyJunk = new List<AmcacheFile>();
        AmcacheRules.Extract("\u0000 sem exe nenhum aqui \u001f??", emptyJunk);
        t.Eq(emptyJunk.Count, 0, "string sem .exe nao entra");
        var aliased = new List<AmcacheFile>();
        AmcacheRules.Extract("Ā죦⸠匀琀爀椀猀\u0000 Ħ죦", aliased);
        t.Eq(aliased.Count, 0, "lixo do alinhamento trocado nao vira achado");

        var amcacheFiles = new[]
        {
            new AmcacheFile("CheatEngine.exe", @"C:\Users\x\Downloads\CheatEngine.exe"),
            new AmcacheFile("CheatEngine.exe", @"C:\Users\x\Old\CheatEngine.exe"),
            new AmcacheFile("Aimbot.exe", @"C:\Tools\Aimbot.exe"),
        };
        var amcache = AmcacheCheck.Evaluate(amcacheFiles, policy, Now, raw => raw.Contains("Old", StringComparison.Ordinal) ? null : false).ToList();
        t.Eq(amcache.Count, 2, "um achado por NOME (o hive repete o mesmo executavel)");
        var grouped = amcache.Single(f => f.Data!["nome"]!.ToString() == "CheatEngine.exe");
        t.Eq(grouped.Data!["ocorrencias"]!.ToString(), "2", "quantas vezes o hive registrou");
        t.Eq(grouped.Data!["apagado"]!.ToString(), "sim", "caminho sumido = apagado");
        t.Eq(grouped.Data!["caminho_amcache"]!.ToString(), @"C:\Users\x\Downloads\CheatEngine.exe", "usa a amostra mais longa");
        t.Eq(grouped.Severity, Severity.High, "nota da politica (match 'cheat')");
        t.Eq(AmcacheCheck.Evaluate(amcacheFiles, policy, Now, _ => true)
            .Single(f => f.Data!["nome"]!.ToString() == "CheatEngine.exe").Data!["apagado"]!.ToString(), "nao", "aind existe = apagado 'nao'");

        t.Eq(AmcacheRules.Pretty(@"\Device\HarddiskVolume3\Users\x\a.exe"), @"Users\x\a.exe", "prefixo de disco sai do caminho");
        t.Eq(AmcacheRules.Pretty(@"C:\Users\x\a.exe"), @"C:\Users\x\a.exe", "caminho normal nao se perde");
        t.Eq(AmcacheRules.Pretty(null), "", "nulo vira vazio");

        // caminho de dispositivo ("\\Device\...") nao permite dizer se sumiu: a chave nem aparece
        var device = AmcacheCheck.Evaluate(
            new[] { new AmcacheFile("CheatEngine.exe", @"\Device\HarddiskVolume3\Cheat Engine.exe") }, policy, Now, _ => null).Single();
        t.True(!device.Data!.ContainsKey("apagado"), "sem como conferir o caminho, nada de dizer que apagou");
        t.Eq(device.Data!["caminho_amcache"]!.ToString(), "Cheat Engine.exe", "pretty tira o prefixo de disco inteiro");

        // ------------------------------------------------------------- 3. EMULATOR_REG_CHANGED ("mouse falso")
        t.Group("R19: registro do ponteiro (EMULATOR_REG_CHANGED)");
        var before = Snap(("HKCU\\Control Panel\\Mouse!MouseSpeed", "0"), ("HKCU\\Control Panel\\Mouse!MouseS1Delay", "1"));
        var after = Snap(("HKCU\\Control Panel\\Mouse!MouseSpeed", "2"), ("HKCU\\Control Panel\\Mouse!MouseS1Delay", "1"),
            (@"HKCU\Software\BlueStacks\MultiInstance!Pointer", "emulado"));
        var changes = EmulatorRegRules.Diff(before, after);
        t.Eq(changes.Count, 2, "uma mudanca + uma chave nova de emulador");
        t.Eq(changes[0].Key, @"HKCU\Control Panel\Mouse!MouseSpeed", "ordem fixa por chave (dedupe estavel)");
        t.Eq(changes[0].Before, "0", "valor antigo sai");
        t.Eq(changes[0].After, "2", "valor novo sai");
        t.Eq(changes[1].Key, @"HKCU\Software\BlueStacks\MultiInstance!Pointer", "a chave do emulador vem depois (ordem)");
        t.True(EmulatorRegRules.LooksLikeEmulator(@"HKCU\Software\BlueStacks\MultiInstance!Pointer"), "BlueStacks eh emulador");
        t.True(EmulatorRegRules.LooksLikeEmulator("LDPlayer"), "LDPlayer tambem");
        t.True(EmulatorRegRules.LooksLikeEmulator("MSI App Player"), "name composed tambem");
        t.False(EmulatorRegRules.LooksLikeEmulator(@"HKCU\Control Panel\Mouse!MouseSpeed"), "ponteiro normal nao eh emulador");
        t.False(EmulatorRegRules.LooksLikeEmulator(""), "vazio nao");

        var regFindings = MouseRegCheck.Evaluate(before, after, Now, regeditRecent: false);
        t.Eq(regFindings.Count, 1, "um achado por corrida de mudancas");
        t.Eq(regFindings[0].Code, FindingCodes.EmulatorRegChanged, "codigo EMULATOR_REG_CHANGED");
        t.Eq(regFindings[0].Severity, Severity.Medium, "medium");
        t.Eq(regFindings[0].Data!["valores_mudados"]!.ToString(), "2", "total no data");
        t.Eq(regFindings[0].Data!["chaves_emulador"]!.ToString(), "1", "e quantas sao de emulador");
        t.Eq(regFindings[0].Data!["regedit_recente"]!.ToString(), "nao", "corroboracao do regedit");
        t.True(regFindings[0].Label.Contains("emulador", StringComparison.OrdinalIgnoreCase), "label fala do emulador");
        t.True(regFindings[0].Detail.Contains("MouseSpeed"), "detail lista a chave que mudou");

        t.Eq(MouseRegCheck.Evaluate(RegSnapshot.Empty, after, Now, false).Count, 0, "primeira varredura so fotografa (sem alarme falso)");
        t.Eq(MouseRegCheck.Evaluate(before, new RegSnapshot(new Dictionary<string, string>(), "UnauthorizedAccessException"), Now, false).Count, 0,
            "foto com erro nao compara");
        var gone = MouseRegCheck.Evaluate(after, before, Now, true).Single();
        t.Eq(gone.Data!["valores_mudados"]!.ToString(), "2", "chave que sumiu conta como mudanca");
        t.Eq(gone.Data!["regedit_recente"]!.ToString(), "sim", "regedit aberto nas ultimas 2 h corrobora ajuste manual");

        var noisyBefore = Snap(Enumerable.Range(0, 12).Select(i => ($"HKCU\\Control Panel\\Mouse!V{i}", "0")).ToArray());
        var noisyAfter = Snap(Enumerable.Range(0, 12).Select(i => ($"HKCU\\Control Panel\\Mouse!V{i}", "1")).ToArray());
        var noisy = MouseRegCheck.Evaluate(noisyBefore, noisyAfter, Now, false).Single();
        t.Eq(noisy.Data!["valores_mudados"]!.ToString(), "12", "total completo vai no data");
        t.Eq(EmulatorRegRules.Describe(changes.Take(0)), "", "sem mudanca a descricao e vazia");
        t.Eq(EmulatorRegRules.Describe(changes), changes[0].ToString() + "; " + changes[1].ToString(), "6 ou menos: tudo listado");
        t.True(EmulatorRegRules.Describe(EmulatorRegRules.Diff(noisyBefore, noisyAfter)).Contains($"(+{12 - EmulatorRegRules.MaxReportedChanges})"),
            "detail mostra as primeiras 6 e diz quanto sobrou");
        t.True(noisy.Detail.Length <= Finding.MaxDetail, "detail respeita o teto de caracteres");

        // ------------------------------------------------------------- os checks ligados de verdade
        t.Group("R19: os tres checks rodando nesta maquina");
        using (var ctx = new ScanContext { Policy = CheatPolicy(72), IsAdmin = true, NowUtc = DateTime.UtcNow })
        {
            var pca = new PcaCheck();
            var first = pca.Run(ctx).ToList();
            t.Eq(first.Count(f => f.Code != FindingCodes.PcaMatch && f.Code != FindingCodes.PcaDriverBlocked
                && f.Code != FindingCodes.PcaDisabled), 0, "PcaCheck nao inventa codigo");
            t.True(ctx.Stats.ContainsKey("pca_entries") && ctx.Stats.ContainsKey("pca_driver_shims"),
                "stats trazem as entradas lidas e os shims");
            Console.WriteLine($"   (PCA: {ctx.Stats["pca_entries"]} entrada(s) na janela de 72 h, {first.Count} achado(s))");

            var amcacheRun = new AmcacheCheck().Run(ctx).ToList();
            Console.WriteLine($"   (Amcache: {ctx.Stats.GetValueOrDefault("amcache_files")} executavel(is) no hive, {amcacheRun.Count} achado(s))");
            var spaced = AmcacheReader.Scan().Where(f => f.Name.Contains(' ')).Select(f => f.Name).Distinct().Take(3).ToArray();
            if (spaced.Length > 0) Console.WriteLine("      exemplos do hive: " + string.Join(" | ", spaced));
            t.Eq(amcacheRun.Count(f => f.Code != FindingCodes.AmcacheMatch), 0, "AMCACHE_MATCH e o unico codigo daqui");

            var mouse = new MouseRegCheck();
            t.Eq(mouse.Run(ctx).Count(), 0, "primeira varredura do registro: referencia, nenhum alarme");
            t.True(Convert.ToInt32(ctx.Stats["mouse_reg_values"]) > 0, $"registro do ponteiro foi lido ({ctx.Stats["mouse_reg_values"]} valor(es))");
            t.True(mouse.Reference.Usable, "a foto virou a referencia da proxima varredura");
            t.Eq(Convert.ToInt32(ctx.Stats["mouse_reg_changes"]), 0, "nada mudou entre a referencia e agora");
            var changed = Snap((@"HKCU\Control Panel\Mouse!MouseSpeed", "fora-de-hora"));
            t.Eq(MouseRegCheck.Evaluate(mouse.Reference, changed, ctx.NowUtc, false).Count(f => f.Code == FindingCodes.EmulatorRegChanged), 1,
                "com a referencia velha, trocar o ponteiro acusa");
        }

        t.True(FindingCodes.PcaMatch == "PCA_MATCH" && FindingCodes.AmcacheMatch == "AMCACHE_MATCH"
               && FindingCodes.EmulatorRegChanged == "EMULATOR_REG_CHANGED"
               && FindingCodes.PcaDriverBlocked == "PCA_DRIVER_BLOCKED"
               && FindingCodes.PcaDisabled == "PCA_DISABLED",
            "os cinco codigos novos com nome de protocolo");
        t.Eq(Policy.BuiltIn().PcaWindowHours, 48, "a politica embutida ja traz a janela do PCA");
        t.True(Policy.BuiltInJson.Contains("\"pca_window_hours\""), "o json da politica embutida documenta o campo");
    }
}