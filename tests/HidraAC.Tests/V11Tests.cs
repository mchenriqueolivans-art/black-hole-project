using HidraAC;
using System.Diagnostics;
using System.Text;
using HidraAC.Checks;
using HidraAC.Core;
using HidraAC.Platform;

/// <summary>Testes da rodada 2: protocolo v1.1, prints de varios monitores e agendamento.</summary>
internal static class V11Tests
{
    private static readonly DateTime Now = new(2026, 12, 2, 3, 0, 0, DateTimeKind.Utc);

    public static void Run(T t)
    {
        PolicyV11(t);
        ServiceSeverity(t);
        Modules(t);
        Mice(t);
        Threads(t);
        Injection(t);
        Usn(t);
        Events(t);
        Posture(t);
        Layout(t);
        Black(t);
        Scheduler(t);
        AutoFix(t);
        Startup(t);
        Round4(t);
    }

    private static void Round4(T t)
    {
        t.Group("Tela do jogador (nunca mostra alerta)");
        var ok = ServiceDefaults.RequiredNames.Select(n => new ServiceState(n, n, true, true, "auto")).ToList();
        AgentStatus S(AgentPhase ph = AgentPhase.Running, bool conn = true, bool ever = true, string? game = null, bool admin = true, string? msg = null, string state = "alerta")
            => new(ph, "x", conn, ever, state, game, ok, msg, admin);
        t.Eq(HidraAC.PlayerView.From(S(state: "alerta")).Title, "Protegido", "estado 'alerta' do servidor NAO aparece para o jogador");
        t.Eq(HidraAC.PlayerView.From(S(game: "VALORANT")).Context, "VALORANT detectado", "jogo detectado");
        t.Eq(HidraAC.PlayerView.From(S()).Context, "Aguardando o jogo do campeonato", "sem jogo");
        t.Eq(HidraAC.PlayerView.From(S(conn: false, ever: false)).Kind, HidraAC.PlayerStateKind.Connecting, "conectando");
        t.Eq(HidraAC.PlayerView.From(S(conn: false)).Kind, HidraAC.PlayerStateKind.Offline, "sem conexao");
        t.Eq(HidraAC.PlayerView.From(S(admin: false)).Title, "Precisa de administrador", "sem admin");
        var ban = HidraAC.PlayerView.From(S(AgentPhase.Banned, msg: "Motivo: HACKER."));
        t.Eq((ban.Title, ban.Context), ("Banido", "Motivo: HACKER."), "banido com motivo");
        t.Eq(HidraAC.PlayerView.From(S(AgentPhase.Banned, admin: false)).Kind, HidraAC.PlayerStateKind.Banned, "banido vence sem admin");
        t.Eq(HidraAC.PlayerView.From(S()).Connection, "online", "conexao online");
        t.Eq(HidraAC.PlayerView.CleanName("!ㅤㅤㅤ\t\t  DEFEAT 嘿"), "! DEFEAT 嘿", "nome limpo (espacos invisiveis do Discord)");
        t.Eq(HidraAC.PlayerView.CleanName("a\u0000b​c"), "ab c", "tira controle; zero-width vira espaco");
        t.Eq(HidraAC.PlayerView.CleanName("   "), "Jogador", "vazio = Jogador");
        t.Eq(HidraAC.PlayerView.Initial("! DEFEAT"), "D", "inicial pula pontuacao");
        t.Eq(HidraAC.PlayerView.Initial("élan"), "É", "inicial com acento");
        t.Eq(HidraAC.PlayerView.Initial("!!!"), "?", "sem letra");
        t.Eq(HidraAC.PlayerView.Ago(TimeSpan.FromSeconds(1)), "agora", "agora");
        t.Eq(HidraAC.PlayerView.Ago(TimeSpan.FromSeconds(12.7)), "há 12 s", "segundos");
        t.Eq(HidraAC.PlayerView.Ago(TimeSpan.FromMinutes(3.2)), "há 3 min", "minutos");
        t.Eq(HidraAC.PlayerView.Ago(TimeSpan.FromHours(2.5)), "há 2 h", "horas");
        t.Eq(PairCode.FormatPartial("abcd2"), "ABCD-2", "traco automatico");
        t.Eq(PairCode.FormatPartial("ab cd-23 45xx"), "ABCD-2345", "limita a 8");
        t.Eq(PairCode.FormatPartial("abc"), "ABC", "sem traco ate 4");
        t.Eq(PairCode.FormatPartial("ABCD-"), "ABCD", "traco sozinho some");

        t.Group("Banimento: trava de 40 s");
        var err = Json.Deserialize<ErrorResponse>("""{"ok":false,"error":"banned","message":"Banido.","ban":{"id":12,"reason":"HACKER","since":"2026-12-02T03:30:00.000Z"}}""")!;
        t.Eq((err.Ban?.Id, err.Ban?.Reason, err.Ban?.Since), ((long?)12, "HACKER", "2026-12-02T03:30:00.000Z"), "403 banned com ban{}");
        t.True(BanMemory.ShouldShow(err.Ban, new List<long>()), "id novo = mostra");
        t.False(BanMemory.ShouldShow(err.Ban, new List<long> { 12 }), "id ja mostrado = nao trava de novo");
        t.False(BanMemory.ShouldShow(new BanInfo { Reason = "x" }, new List<long>()), "sem id = nao trava");
        t.False(BanMemory.ShouldShow(null, new List<long>()), "sem ban = nao trava");
        t.Eq(BanMemory.Parse("[3,12]"), new List<long> { 3, 12 }, "bans.json lido");
        t.Eq(BanMemory.Parse("lixo").Count, 0, "bans.json ruim = vazio");
        t.Eq(BanMemory.Parse(BanMemory.Serialize(new long[] { 1, 1, 2 })), new List<long> { 1, 2 }, "grava sem repetir");
        var tmp = Path.Combine(Path.GetTempPath(), "hidra-bans-" + Guid.NewGuid() + ".json");
        var old = BanStore.FilePath;
        BanStore.FilePath = tmp;
        try
        {
            t.True(BanStore.TryMarkShown(new BanInfo { Id = 77 }), "1a vez: trava");
            t.False(BanStore.TryMarkShown(new BanInfo { Id = 77 }), "2a vez (mesmo depois de reiniciar): nao");
            t.True(BanStore.TryMarkShown(new BanInfo { Id = 78 }), "outro id: trava");
        }
        finally
        {
            BanStore.FilePath = old;
            File.Delete(tmp);
        }
        t.Eq(BanArt.Format(40), "00:40", "00:40");
        t.Eq(BanArt.Format(7.2), "00:08", "arredonda para cima (nao mostra 00:00 antes da hora)");
        t.Eq(BanArt.Format(0), "00:00", "fim");
        t.Eq(BanArt.Format(-3), "00:00", "negativo");
        t.Eq(BanArt.Format(65), "01:05", "minuto");
        t.Eq(BanArt.Footer("HACKER"), "Motivo: HACKER · Para contestar, fale com a organização.", "rodape com motivo");
        t.Eq(BanArt.Footer(null), "Para contestar, fale com a organização.", "rodape sem motivo");
        var img = new System.Drawing.SizeF(BanArt.ImageSize.Width, BanArt.ImageSize.Height);
        var c169 = BanArt.Contain(img, new System.Drawing.SizeF(1920, 1080));
        t.True(Math.Abs(c169.Scale - 1080f / img.Height) < 1e-4 && Math.Abs(c169.OffsetY) < 0.01, "16:9: altura manda");
        var c219 = BanArt.Contain(img, new System.Drawing.SizeF(2560, 1080));
        t.True(c219.OffsetX > 300 && Math.Abs(c219.OffsetY) < 0.01, "21:9: faixas pretas nas laterais");
        var c43 = BanArt.Contain(img, new System.Drawing.SizeF(1600, 1200));
        t.True(Math.Abs(c43.OffsetX) < 0.01 && c43.OffsetY > 140, "4:3: faixas em cima e embaixo");
        var d = BanArt.Map(BanArt.Digits, c43);
        var s = 1600f / img.Width;
        t.True(Math.Abs(d.X - BanArt.Digits.X * s) < 0.01 && Math.Abs(d.Y - (c43.OffsetY + BanArt.Digits.Y * s)) < 0.01 && Math.Abs(d.Width - BanArt.Digits.Width * s) < 0.01, "cronometro mapeado pela escala do contain");
        t.True(BanArt.Digits.X == 796 && BanArt.Digits.Y > 715 && BanArt.Digits.Bottom < 900 - 40, "cronometro na coluna do texto, abaixo de \"Conta e PC bloqueados\" (arte 2026-12-12)");
        t.True(BanArt.SafetySeconds > BanArt.LockSeconds && BanArt.SafetySeconds <= 130, "liberacao garantida ate 130 s (v1.13: trava de 2 min)");
    }

    private static void Startup(T t)
    {
        t.Group("Autoelevacao");
        t.Eq(Elevation.Decide(isAdmin: true, selfTest: false, testManifestBuild: false, alreadyTried: false), ElevationDecision.Continue, "ja admin: segue");
        t.Eq(Elevation.Decide(false, false, false, false), ElevationDecision.Relaunch, "sem admin: relanca com UAC");
        t.Eq(Elevation.Decide(false, false, false, true), ElevationDecision.ContinueWithoutAdmin, "ja tentou (--elevado): nao entra em laco");
        t.Eq(Elevation.Decide(false, true, false, false), ElevationDecision.Continue, "--selftest nao eleva");
        t.Eq(Elevation.Decide(false, false, true, false), ElevationDecision.Continue, "build de teste nao eleva");
        t.Eq(Elevation.RelaunchArgs(new[] { "--server", "http://127.0.0.1:8911" }), new[] { "--server", "http://127.0.0.1:8911", "--elevado" }, "repassa args + --elevado");
        t.Eq(Elevation.RelaunchArgs(new[] { "--elevado" }), new[] { "--elevado" }, "--elevado so uma vez");
        t.True(CliOptions.Parse(new[] { "--elevado" }).Elevated, "--elevado lido");
        t.Eq(Elevation.JoinCommandLine(new[] { "--server", "https://x.com", "--elevado" }), "--server https://x.com --elevado", "sem aspas quando nao precisa");
        t.Eq(Elevation.Quote(@"C:\Program Files\Hidra AC\"), "\"C:\\Program Files\\Hidra AC\\\\\"", "espaco + barra no fim");
        t.Eq(Elevation.Quote("a\"b"), "\"a\\\"b\"", "aspas dentro");
        t.Eq(Elevation.Quote(""), "\"\"", "vazio");

        t.Group("Tarefa agendada (so montagem; nada e criado)");
        t.Eq(AutostartTask.ActionArguments(new Uri("https://blackholecup.com.br/")), "", "servidor padrao: sem argumentos");
        t.Eq(AutostartTask.ActionArguments(new Uri("http://127.0.0.1:8911/")), "--server http://127.0.0.1:8911", "servidor local");
        t.Eq(AutostartTask.CreateArgs(@"C:\t\x.xml"), new[] { "/Create", "/TN", "Hidra AC", "/XML", @"C:\t\x.xml", "/F" }, "schtasks /Create");
        t.Eq(AutostartTask.DeleteArgs(), new[] { "/Delete", "/TN", "Hidra AC", "/F" }, "schtasks /Delete");
        t.Eq(AutostartTask.QueryArgs(), new[] { "/Query", "/TN", "Hidra AC", "/XML" }, "schtasks /Query");
        var exe = @"C:\Jogos\Hidra AC\HidraAC.exe";
        var xml = AutostartTask.BuildXml(exe, "--server http://127.0.0.1:8911", @"PC\Jogador & Cia");
        var doc = System.Xml.Linq.XDocument.Parse(xml);
        System.Xml.Linq.XNamespace ns = "http://schemas.microsoft.com/windows/2004/02/mit/task";
        string V(string n) => doc.Descendants(ns + n).First().Value;
        t.True(xml.StartsWith("<?xml version=\"1.0\" encoding=\"UTF-16\"?>"), "cabecalho UTF-16");
        t.Eq(V("RunLevel"), "HighestAvailable", "privilegios mais altos");
        t.Eq(V("LogonType"), "InteractiveToken", "na sessao do jogador");
        t.True(doc.Descendants(ns + "LogonTrigger").Any() && V("UserId") == @"PC\Jogador & Cia", "gatilho no logon do usuario (com & escapado)");
        t.Eq(V("ExecutionTimeLimit"), "PT0S", "sem limite de tempo");
        t.Eq((V("DisallowStartIfOnBatteries"), V("StopIfGoingOnBatteries")), ("false", "false"), "nao para na bateria");
        t.Eq((V("Command"), V("Arguments")), ("\"" + exe + "\"", "--server http://127.0.0.1:8911"), "acao = exe atual (entre aspas) + --server");
        t.False(System.Xml.Linq.XDocument.Parse(AutostartTask.BuildXml(exe, "", "u")).Descendants(ns + "Arguments").Any(), "sem argumentos: sem <Arguments>");
        t.False(AutostartTask.NeedsUpdate(xml, exe, "--server http://127.0.0.1:8911"), "mesma tarefa: nao recria");
        t.True(AutostartTask.NeedsUpdate(xml, @"D:\Novo\HidraAC.exe", "--server http://127.0.0.1:8911"), "exe mudou de lugar: recria");
        t.True(AutostartTask.NeedsUpdate(xml, exe, ""), "argumentos mudaram: recria");
        t.True(AutostartTask.NeedsUpdate(null, exe, ""), "tarefa nao existe: cria");
        t.True(AutostartTask.NeedsUpdate("lixo", exe, ""), "XML ilegivel: recria");
    }

    private static void AutoFix(T t)
    {
        t.Group("Religamento automatico");
        t.True(Policy.Parse("""{"auto_fix_services":true}""").AutoFixServices, "auto_fix_services lido");
        t.False(Policy.Parse("""{}""").AutoFixServices, "ausente = false");
        t.Eq(ServiceDefaults.ShortName("DusmSvc"), "Data Usage", "DusmSvc vira Data Usage");
        t.Eq(ServiceDefaults.ShortName("sysmain"), "SysMain", "grafia das ligas");
        t.Eq(ServiceDefaults.RequiredNames.Select(ServiceDefaults.ShortName),
            new[] { "PcaSvc", "DPS", "Data Usage", "EventLog", "SysMain", "SSDPSRV", "CDPSvc", "DiagTrack" }, "8 nomes curtos");
        t.Eq(ServiceDefaults.ShortName("Outro"), "Outro", "desconhecido fica igual");

        static ServiceSnapshot S(string n, bool ok, bool exists = true, string? sev = null) => new(n, n, exists, ok, sev);
        var w = new ServiceWatch();
        var p1 = w.Evaluate(new[] { S("SysMain", false, sev: "high"), S("DPS", true), S("Fantasma", false, exists: false) }, true, true, null, Now);
        t.Eq(p1.ToFix.Select(x => x.Name), new[] { "SysMain" }, "religa o parado; nao o inexistente");
        t.Eq(p1.TurnedOff.Count, 0, "1a vez desligado nao e 'durante a execucao'");
        w.MarkOn("SysMain");

        var p2a = w.Evaluate(new[] { S("SysMain", true), S("DPS", false) }, true, true, "Super Hero", Now);
        t.Eq((p2a.ToFix.Count, p2a.TurnedOff.Count), (0, 0), "1a amostra desligada de quem estava ligado: espera (1.6.0)");
        var p2 = w.Evaluate(new[] { S("SysMain", true), S("DPS", false) }, true, true, "Super Hero", Now);
        t.Eq(p2.ToFix.Select(x => x.Name).ToArray(), new[] { "DPS" }, "DPS desligou depois (2 amostras): religa");
        var off = p2.TurnedOff.Single();
        t.Eq((off.Code, off.Severity, off.Detail), ("SERVICE_TURNED_OFF_DURING_RUN", "high", "DPS: desligado durante a execução (jogo aberto: Super Hero)"), "desligado durante a execucao, high, com jogo");

        w.Evaluate(new[] { S("SysMain", false, sev: "high") }, true, true, null, Now);
        var p3 = w.Evaluate(new[] { S("SysMain", false, sev: "high") }, true, true, null, Now);
        t.Eq(p3.TurnedOff.Single().Detail, "SysMain: desligado durante a execução (sem jogo aberto)", "religado e desligado de novo = acusa");
        var p4 = w.Evaluate(new[] { S("SysMain", false, sev: "high") }, true, true, null, Now);
        t.Eq(p4.TurnedOff.Count, 0, "religamento falhou e segue desligado: nao repete o achado");
        t.Eq(p4.ToFix.Count, 1, "mas tenta religar de novo");

        var noAdmin = new ServiceWatch();
        noAdmin.Evaluate(new[] { S("EventLog", true) }, true, false, null, Now);
        noAdmin.Evaluate(new[] { S("EventLog", false) }, true, false, null, Now);
        var p5 = noAdmin.Evaluate(new[] { S("EventLog", false) }, true, false, null, Now);
        t.Eq((p5.ToFix.Count, p5.TurnedOff.Count), (0, 1), "sem admin: nao religa, mas acusa que desligaram");
        var disabled = new ServiceWatch();
        t.Eq(disabled.Evaluate(new[] { S("EventLog", false) }, false, true, null, Now).ToFix.Count, 0, "auto_fix desligado: nao religa");
        var low = new ServiceWatch();
        low.Evaluate(new[] { S("SSDPSRV", true, sev: "low") }, true, true, null, Now);
        low.Evaluate(new[] { S("SSDPSRV", false, sev: "low") }, true, true, null, Now);
        t.Eq(low.Evaluate(new[] { S("SSDPSRV", false, sev: "low") }, true, true, null, Now).TurnedOff.Single().Severity, "low", "SSDPSRV (low na politica) nao vira high");

        var ok = ServiceWatch.Restored("SysMain", "SysMain", true, "religado", Now);
        t.Eq((ok.Code, ok.Severity, ok.Detail), ("SERVICE_RESTORED", "info", "SysMain: religado pelo Hidra AC"), "SERVICE_RESTORED ok = info");
        var bad = ServiceWatch.Restored("DPS", "DPS", false, "não ligou em 10 s", Now);
        t.Eq((bad.Severity, bad.Detail), ("medium", "DPS: não deu para religar: não ligou em 10 s"), "SERVICE_RESTORED falhou = medium");
    }

    private static void PolicyV11(T t)
    {
        t.Group("Politica v1.1");
        var p = Policy.Parse("""
        { "version":"v11",
          "required_services":[{"name":"PcaSvc","label":"PcaSvc","severity":"HIGH"},{"name":"SSDPSRV","label":"SSDPSRV","severity":"low"},{"name":"DPS"}],
          "watch_services":[{"name":"bam","label":"BAM","severity":"high"},{"name":"PcaSvc","label":"dup"},{"name":"CDPUserSvc_*"}],
          "module_allowlist":["gameoverlayrenderer"," discordhook ",""],
          "print_only_in_game":true, "print_minutes_in_game":1.5 }
        """);
        t.Eq(p.RequiredServices[0].Severity, "high", "severity normalizada");
        t.Eq(p.RequiredServices[2].Severity, null, "sem severity = null (regra v1)");
        t.Eq(p.WatchServices.Select(w => w.Name), new[] { "bam", "CDPUserSvc_*" }, "watch_services sem repetir obrigatorio");
        t.Eq<IEnumerable<string>>(p.ModuleAllowlist, new[] { "gameoverlayrenderer", "discordhook" }, "module_allowlist limpa");
        t.True(p.PrintOnlyInGame, "print_only_in_game");
        t.Eq(p.PrintMinutesInGame, (double?)1.5, "print_minutes_in_game");
        var old = Policy.Parse("""{"version":"v1"}""");
        t.False(old.PrintOnlyInGame, "print_only_in_game ausente = false");
        t.Eq(old.PrintMinutesInGame, (double?)null, "print_minutes_in_game ausente = null");
        t.Eq(old.WatchServices.Count, 0, "sem watch_services");
        t.Eq(Policy.Parse("""{"print_minutes_in_game":0}""").PrintMinutesInGame, (double?)null, "0 = ausente");
        var b = Policy.BuiltIn();
        t.Eq(b.RequiredServices.Single(s => s.Name == "SSDPSRV").Severity, "low", "embutida: SSDPSRV low");
        t.Eq(b.RequiredServices.Single(s => s.Name == "DiagTrack").Severity, "medium", "embutida: DiagTrack medium");
        t.Eq(b.WatchServices.Select(w => w.Name), new[] { "bam", "Schedule", "DcomLaunch", "CDPUserSvc_*" }, "embutida: vigiados");
        t.True(ServiceDefaults.IsSafeName("CDPUserSvc_*"), "curinga no fim e nome seguro");
        t.False(ServiceDefaults.IsSafeName("CDP*Svc"), "curinga no meio nao");
    }

    private static void ServiceSeverity(T t)
    {
        t.Group("Severidade de servicos");
        t.Eq(ServiceRules.OneBelow("high"), "medium", "high -> medium");
        t.Eq(ServiceRules.OneBelow("medium"), "low", "medium -> low");
        t.Eq(ServiceRules.OneBelow("low"), "info", "low -> info");
        t.Eq(ServiceRules.OneBelow("info"), "info", "info fica info");
        var v1 = new RequiredService { Name = "X" };
        t.Eq((ServiceRules.ForDisabled(v1), ServiceRules.ForStopped(v1)), ("high", "medium"), "sem severity: v1 (high/medium)");
        var low = new RequiredService { Name = "SSDPSRV", Severity = "low" };
        t.Eq((ServiceRules.ForDisabled(low), ServiceRules.ForStopped(low)), ("low", "info"), "SSDPSRV low: desativado low, parado info");
        t.True(ServiceRules.NameMatches("CDPUserSvc_*", "CDPUserSvc_4b679"), "curinga casa instancia por usuario");
        t.False(ServiceRules.NameMatches("CDPUserSvc_*", "CDPUserSvc"), "curinga nao casa o modelo");
        t.True(ServiceRules.NameMatches("sysmain", "SysMain"), "nome sem maiusculas");
        t.True(ServiceRules.IsCritical("eventlog") && !ServiceRules.IsCritical("DiagTrack"), "criticos");

        var states = new List<ServiceState>
        {
            new("SysMain", "SysMain", true, false, "disabled") { Severity = "high" },
            new("DiagTrack", "DiagTrack", true, false, "auto") { Severity = "medium" },
            new("SSDPSRV", "SSDPSRV", true, false, "manual") { Severity = "low" },
            new("bam", "BAM", false, false, "unknown") { Severity = "high" },
            new("DPS", "DPS", true, false, "auto"),
            new("EventLog", "EventLog", true, true, "auto") { Severity = "high" },
        };
        var f = ServicesCheck.Evaluate(states, Now);
        t.Eq(f.Count, 5, "rodando nao gera achado");
        t.True(f.Any(x => x.Code == "SERVICE_DISABLED" && x.Label == "SysMain" && x.Severity == "high"), "desativado = severity");
        t.True(f.Any(x => x.Code == "SERVICE_STOPPED" && x.Label == "DiagTrack" && x.Severity == "low"), "parado = um abaixo");
        t.True(f.Any(x => x.Code == "SERVICE_STOPPED" && x.Label == "SSDPSRV" && x.Severity == "info"), "SSDPSRV parado = info");
        t.True(f.Any(x => x.Code == "SERVICE_DISABLED" && x.Label == "BAM" && x.Detail.Contains("não existe")), "inexistente = desativado");
        t.True(f.Any(x => x.Code == "SERVICE_STOPPED" && x.Label == "DPS" && x.Severity == "medium"), "sem severity: parado medium");
    }

    private static void Modules(T t)
    {
        t.Group("module_allowlist / melhor assinatura");
        var allow = new[] { "gameoverlayrenderer", "discordhook", "graphics-hook", "rtsshooks" };
        t.True(SignatureMatcher.IsAllowlisted("GameOverlayRenderer64.dll", allow), "Steam");
        t.True(SignatureMatcher.IsAllowlisted("DiscordHook64.dll", allow), "Discord");
        t.True(SignatureMatcher.IsAllowlisted("graphics-hook64.dll", allow), "OBS");
        t.False(SignatureMatcher.IsAllowlisted("speedhack-x86_64.dll", allow), "speedhack nao");
        t.False(SignatureMatcher.IsAllowlisted("x.dll", new[] { "", " " }), "trecho vazio ignorado");
        var sigs = new[]
        {
            new Signature { Match = "VID_2508", Label = "familia", Severity = "high" },
            new Signature { Match = "VID_2508&PID_0032", Label = "Titan Two", Severity = "high" },
        };
        t.Eq(SignatureMatcher.BestMatch(new[] { @"USB\VID_2508&PID_0032\1" }, sigs)?.Label, "Titan Two", "mais especifica ganha");
        t.Eq(SignatureMatcher.BestMatch(new[] { @"USB\VID_2508&PID_9999\1" }, sigs)?.Label, "familia", "so a generica");
        var dev = DeviceCheck.Evaluate(new[] { new PnpDevice(@"USB\VID_2508&PID_0032\1", "x", Guid.Empty) },
            new Policy { Signatures = new Signatures { Devices = sigs.ToList() } }.Normalize(), new DeviceTracker(), Now);
        t.Eq(dev.Count(f => f.Code == "DEVICE_MATCH"), 1, "um DEVICE_MATCH por aparelho");
    }

    private static void Mice(T t)
    {
        t.Group("Mouses externos (sem touchpad e sem teclado)");
        var m = DeviceClasses.Mouse;
        var k = DeviceClasses.Keyboard;
        // Esta maquina: touchpad I2C (VEN_), teclado com colecao de mouse na mesma interface, mouse USB.
        var thisPc = new List<PnpDevice>
        {
            new(@"HID\VEN_04F3&COL01\5&4B13DEE&0&0000", "Mouse compatível com HID", m),
            new(@"HID\VID_258A&PID_002A&MI_01&COL08\7&F76102C&0&0007", "Mouse compatível com HID", m),
            new(@"HID\VID_1D57&PID_FA60&MI_01\7&1C0ED69D&0&0000", "Mouse compatível com HID", m),
            new(@"HID\VID_1D57&PID_FA60&MI_03\7&6D44512&0&0000", "Dispositivo de teclado HID", k),
            new(@"HID\VID_258A&PID_002A&MI_00\7&22A62C6A&0&0000", "Dispositivo de teclado HID", k),
            new(@"HID\VID_258A&PID_002A&MI_01&COL04\7&F76102C&0&0003", "Dispositivo de teclado HID", k),
            new(@"ACPI\DLLK0B92\4&6F7F8E&0", "Teclado Padrão PS/2", k),
        };
        t.Eq<IEnumerable<string>>(DeviceClasses.ExternalMice(thisPc), new[] { "VID_1D57&PID_FA60" }, "notebook daqui: so 1 mouse externo");
        t.False(DeviceClasses.IsExternalMouseCandidate(new PnpDevice(@"HID\VID_06CB&PID_0001\1", "Precision Touchpad HID", m)), "touchpad pelo nome");
        t.False(DeviceClasses.IsExternalMouseCandidate(new PnpDevice(@"HID\VID_06CB&PID_0001\1", "I2C HID Device", m)), "I2C HID pelo nome");
        t.False(DeviceClasses.IsExternalMouseCandidate(new PnpDevice(@"ACPI\PNP0F13\4&1", "PS/2", m)), "ACPI nao");
        t.True(DeviceClasses.IsExternalMouseCandidate(new PnpDevice(
            @"HID\{00001124-0000-1000-8000-00805f9b34fb}_VID&0002046d_PID&b02b\9&1", "Mouse Bluetooth", m)), "Bluetooth conta");
        var cronus = thisPc.Concat(new[]
        {
            new PnpDevice(@"HID\VID_2508&PID_0001\1", "Mouse compatível com HID", m),
            new PnpDevice(@"HID\VID_1A86&PID_E026&MI_00\1", "Mouse compatível com HID", m),
        }).ToList();
        t.Eq(DeviceClasses.CountMice(cronus), 3, "3 mouses externos");
        t.True(DeviceCheck.Evaluate(cronus, Policy.BuiltIn(), new DeviceTracker(), Now).Any(f => f.Code == "DEVICE_MULTIPLE_MICE"), "dispara com 3");
        t.False(DeviceCheck.Evaluate(thisPc, Policy.BuiltIn(), new DeviceTracker(), Now).Any(f => f.Code == "DEVICE_MULTIPLE_MICE"), "nao dispara no notebook");
    }

    private static void Threads(T t)
    {
        t.Group("Threads suspensas");
        var items = new (System.Diagnostics.ThreadState, ThreadWaitReason?)[]
        {
            (System.Diagnostics.ThreadState.Wait, ThreadWaitReason.Suspended),
            (System.Diagnostics.ThreadState.Wait, ThreadWaitReason.UserRequest),
            (System.Diagnostics.ThreadState.Running, null),
            (System.Diagnostics.ThreadState.Wait, ThreadWaitReason.Suspended),
        };
        t.Eq(ThreadRules.Count(items), (2, 4), "2 suspensas de 4");
        t.Eq(ThreadRules.Count(Array.Empty<(System.Diagnostics.ThreadState, ThreadWaitReason?)>()), (0, 0), "vazio");
    }

    private static void Injection(T t)
    {
        t.Group("Entrada injetada");
        var s = new InjectionStats();
        for (var i = 0; i < 10; i++) s.Record(true, 100);
        s.Record(false, 101);
        var r = s.Drain();
        t.Eq((r.Mouse, r.Keyboard, r.Total, r.PeakPerMinute), (10L, 1L, 11L, 10), "contagem e pico");
        t.Eq(r.Severity, "low", "esporadico = low");
        t.Eq(s.Drain().Total, 0L, "Drain zera");
        for (var i = 0; i < 301; i++) { s.Record(true, 200); s.Record(true, 201); }
        t.Eq(s.Drain().Severity, "medium", "2 minutos seguidos > 300 = medium");
        for (var i = 0; i < 301; i++) { s.Record(true, 300); s.Record(true, 302); }
        t.Eq(s.Drain().Severity, "low", "minutos altos nao seguidos = low");
        for (var i = 0; i < 1000; i++) s.Record(true, 400);
        t.Eq(s.Drain().Severity, "low", "um minuto so = low");
    }

    private static void Usn(T t)
    {
        t.Group("Journal USN");
        var u = new UsnTracker();
        t.Eq(u.Update("C:", 0x01D9AAAAUL), null, "1a leitura so guarda");
        t.Eq(u.Update("C:", 0x01D9AAAAUL), null, "igual = nada");
        t.True(u.Update("C:", 0x01DABBBBUL)?.Contains("recriado") == true, "id mudou = recriado");
        t.True(u.Update("C:", null)?.Contains("sumiu") == true, "journal sumiu");
        t.Eq(u.Update("C:", 0x01DACCCCUL), null, "criado depois de sumir ja foi avisado");
        t.Eq(u.Update("D:", null), null, "volume sem journal desde o inicio");
        t.Eq(u.Update("D:", 5UL), null, "journal criado num volume que nao tinha: nao acusa");
    }

    private static string Ev(string provider, int id, string time, string data)
        => $"<Event xmlns='http://schemas.microsoft.com/win/2004/08/events/event'><System><Provider Name='{provider}'/><EventID Qualifiers='16384'>{id}</EventID><TimeCreated SystemTime='{time}'/><Channel>System</Channel></System><EventData>{data}</EventData></Event>";

    private static string Hex(string s) => Convert.ToHexString(Encoding.Unicode.GetBytes(s));

    private static void Events(T t)
    {
        t.Group("Eventos (7036 / 4616 / 7045 / 3079)");
        var parsed = EventInfo.Parse(Ev("Service Control Manager", 7036, "2026-12-02T01:00:00.1234567Z",
            $"<Data Name='param1'>Log de Eventos do Windows</Data><Data Name='param2'>parado</Data><Binary>{Hex("EventLog/1\0")}</Binary>"));
        t.Eq((parsed.Provider, parsed.Id, parsed.Get("param2")), ("Service Control Manager", 7036, "parado"), "XML lido");
        t.Eq(parsed.Utc, new DateTime(2026, 12, 2, 1, 0, 0, DateTimeKind.Utc).AddTicks(1234567), "hora UTC");
        t.Eq(EventRules.ParseServiceStateBinary(Hex("SysMain/4\0")), ("SysMain", 4), "binario 7036");
        t.Eq(EventRules.ParseServiceStateBinary("zz"), null, "binario ruim");
        var noName = EventInfo.Parse(Ev("VfpExt", 7036, "2026-12-02T01:00:00Z", "<Data></Data><Data>Filter restart complete</Data>"));
        t.Eq(noName.Unnamed.Count, 2, "Data sem Name");

        var watched = Policy.BuiltIn().RequiredServices.Concat(Policy.BuiltIn().WatchServices).ToList();
        var stops = new List<EventInfo>
        {
            parsed,
            EventInfo.Parse(Ev("Service Control Manager", 7036, "2026-12-02T01:05:00Z", $"<Data Name='param1'>a</Data><Binary>{Hex("SysMain/1\0")}</Binary>")),
            EventInfo.Parse(Ev("Service Control Manager", 7036, "2026-12-02T01:06:00Z", $"<Data Name='param1'>a</Data><Binary>{Hex("SysMain/1\0")}</Binary>")),
            EventInfo.Parse(Ev("Service Control Manager", 7036, "2026-12-02T01:07:00Z", $"<Data Name='param1'>a</Data><Binary>{Hex("SysMain/4\0")}</Binary>")),
            EventInfo.Parse(Ev("Service Control Manager", 7036, "2026-12-02T01:08:00Z", $"<Data Name='param1'>a</Data><Binary>{Hex("SSDPSRV/1\0")}</Binary>")),
            EventInfo.Parse(Ev("Service Control Manager", 7036, "2026-12-02T01:09:00Z", $"<Data Name='param1'>a</Data><Binary>{Hex("Spooler/1\0")}</Binary>")),
            EventInfo.Parse(Ev("VfpExt", 7036, "2026-12-02T01:10:00Z", $"<Data>x</Data><Binary>{Hex("EventLog/1\0")}</Binary>")),
        };
        var sf = EventRules.ServiceStops(stops, watched, Now);
        t.Eq(sf.Count, 3, "EventLog, SysMain e SSDPSRV (Spooler e outro provedor fora)");
        t.True(sf.Any(f => f.Label == "EventLog" && f.Severity == "high"), "EventLog parando = high");
        t.True(sf.Any(f => f.Label == "SysMain" && f.Severity == "medium" && f.Detail.Contains("2x") && f.Detail.Contains("01:06Z")), "SysMain 2x agrupado, ultima hora");
        t.True(sf.Any(f => f.Label == "SSDPSRV" && f.Severity == "low"), "SSDPSRV fica low (politica)");

        string T4616(string proc, string time) => Ev("Microsoft-Windows-Security-Auditing", 4616, time,
            $"<Data Name='PreviousTime'>2026-12-02T00:00:00.000Z</Data><Data Name='NewTime'>2026-12-01T20:00:00.000Z</Data><Data Name='ProcessName'>{proc}</Data>");
        var times = new[]
        {
            EventInfo.Parse(T4616(@"C:\Windows\System32\svchost.exe", "2026-12-02T00:00:00Z")),
            EventInfo.Parse(T4616(@"C:\Windows\System32\cmd.exe", "2026-12-02T00:01:00Z")),
            EventInfo.Parse(T4616(@"C:\Windows\System32\cmd.exe", "2026-12-02T00:02:00Z")),
            EventInfo.Parse(T4616(@"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe", "2026-12-02T00:03:00Z")),
        };
        var tf = EventRules.TimeChanges(times, Now);
        t.Eq(tf.Count, 2, "svchost ignorado; cmd e powershell");
        t.True(tf.All(f => f.Severity == "high" && f.Code == "TIME_CHANGED"), "TIME_CHANGED high");
        t.True(tf.Any(f => f.Detail.StartsWith("2x por") && f.Detail.Contains("cmd.exe")), "cmd agrupado 2x");

        string T7045(string name, string path, string type) => Ev("Service Control Manager", 7045, "2026-12-02T00:30:00Z",
            $"<Data Name='ServiceName'>{name}</Data><Data Name='ImagePath'>{path}</Data><Data Name='ServiceType'>{type}</Data>");
        var installs = new[]
        {
            EventInfo.Parse(T7045("dbk64", @"\??\C:\Users\x\Downloads\dbk64.sys", "driver de modo kernel")),
            EventInfo.Parse(T7045("nvlddmkm", @"\SystemRoot\System32\DriverStore\nvlddmkm.sys", "kernel mode driver")),
            EventInfo.Parse(T7045("MeuServico", @"C:\Program Files\X\svc.exe", "serviço de modo usuário")),
            EventInfo.Parse(T7045("evil", @"C:\Users\x\AppData\Local\Temp\a.sys", "")),
        };
        var df = EventRules.DriverInstalls(installs, p => p.Contains("nvlddmkm") ? ("valida", "NVIDIA Corporation") : ("nenhuma", ""), Now);
        t.Eq(df.Count, 3, "3 drivers (servico comum fora)");
        t.True(df.Any(f => f.Detail.StartsWith("dbk64") && f.Severity == "high"), "driver sem assinatura em Downloads = high");
        t.True(df.Any(f => f.Detail.StartsWith("nvlddmkm") && f.Severity == "medium"), "driver assinado = medium");
        t.True(df.Any(f => f.Detail.StartsWith("evil") && f.Severity == "high"), "driver sem assinatura em Temp = high");

        var usn = new[]
        {
            EventInfo.Parse(Ev("Ntfs", 3079, "2026-12-02T00:40:10Z", "<Data>C:</Data>")),
            EventInfo.Parse(Ev("Microsoft-Windows-Ntfs", 3079, "2026-12-02T00:40:30Z", "<Data Name='DriveName'>D:</Data>")),
            EventInfo.Parse(Ev("OutroApp", 3079, "2026-12-02T00:40:30Z", "<Data>x</Data>")),
        };
        var uf = EventRules.UsnDeleted(usn, Now);
        t.Eq(uf.Count, 1, "3079 agrupado por minuto (outro provedor fora)");
        t.True(uf[0].Severity == "high" && uf[0].Detail.Contains("C:") && uf[0].Detail.Contains("D:"), "USN_JOURNAL_RESET high com volumes");
    }

    private static void Posture(T t)
    {
        t.Group("SECURITY_POSTURE");
        var (v, h, d) = SecurityPosture.FromDeviceGuard(2, new uint[] { 1, 2 }, new uint[] { 1, 2, 3, 5 });
        t.Eq(SecurityPosture.Format(v, h, d, true), "vbs=on hvci=on dma=on secureboot=on", "tudo ligado");
        var (v2, h2, d2) = SecurityPosture.FromDeviceGuard(0, new uint[] { 1 }, new uint[] { 1 });
        t.Eq(SecurityPosture.Format(v2, h2, d2, false), "vbs=off hvci=off dma=off secureboot=off", "tudo desligado");
        t.Eq(SecurityPosture.Format(null, null, null, null), "vbs=? hvci=? dma=? secureboot=?", "ilegivel = ?");
    }

    private static void Layout(T t)
    {
        t.Group("Layout de varios monitores");
        var one = PrintLayoutCalc.Compute(new[] { new MonitorRect(0, 0, 1920, 1080) });
        t.Eq((one.Width, one.Height), (1600, 900), "1 monitor 1080p -> 1600x900");
        t.Eq(one.Placements.Single(), new MonitorPlacement(0, 1, 0, 0, 1600, 900), "posicao do unico");

        var two = PrintLayoutCalc.Compute(new[] { new MonitorRect(0, 0, 1920, 1080), new MonitorRect(1920, 0, 1920, 1080) });
        t.Eq((two.Width, two.Height), (3200, 900), "2 lado a lado -> 3200x900");
        t.Eq(two.Placements[1].X, 1600, "2o comeca em 1600");
        t.Eq(two.Placements.Select(p => p.Number), new[] { 1, 2 }, "numerados da esquerda p/ direita");

        // 3 monitores, o do meio em pe (1080x1920), mais alto que os outros
        var three = PrintLayoutCalc.Compute(new[]
        {
            new MonitorRect(0, 420, 1920, 1080),
            new MonitorRect(1920, 0, 1080, 1920),
            new MonitorRect(3000, 420, 1920, 1080),
        });
        t.True(three.Width <= 3840, "3 monitores cabem em 3840");
        t.Eq(three.Width, 3840, "largura limitada a 3840");
        t.Eq(three.Height, (int)Math.Round(1920 * 3840 / 4920.0), "altura = mais alto, na mesma escala");
        t.Eq(three.Placements[1].Y, 0, "vertical comeca no topo");
        t.Eq(three.Placements[0].Y, (int)Math.Round(420 * 3840 / 4920.0), "laterais descem na escala");
        t.True(three.Placements.All(p => p.Width <= 1600), "nenhum pedaco passa de 1600");

        // monitor a esquerda do principal (X negativo) e alturas diferentes
        var left = PrintLayoutCalc.Compute(new[] { new MonitorRect(0, 0, 2560, 1440), new MonitorRect(-1920, 360, 1920, 1080) });
        t.Eq(left.Placements[1].X, 0, "X negativo vai para a esquerda");
        t.Eq(left.Placements[1].Number, 1, "o da esquerda e o numero 1");
        t.Eq(left.Placements[0].Number, 2, "o principal (direita) e o 2");
        t.Eq(left.Placements[0].X, (int)Math.Round(1920 * 1600 / 2560.0), "principal depois do da esquerda");
        t.Eq(left.Placements[0].Width, 1600, "2560 vira 1600");
        t.Eq(left.Height, (int)Math.Round(1440 * 1600 / 2560.0), "altura do mais alto");
        t.Eq(PrintLayoutCalc.Compute(Array.Empty<MonitorRect>()).Width, 0, "sem monitor");
    }

    private static void Black(T t)
    {
        t.Group("Imagem preta / marca d'agua");
        t.True(BlackDetector.IsBlack(Enumerable.Repeat(((byte)0, (byte)0, (byte)0), 1000)), "tudo preto");
        t.True(BlackDetector.IsBlack(Enumerable.Repeat(((byte)10, (byte)12, (byte)8), 1000)), "quase preto (ruido) conta como preto");
        var some = Enumerable.Repeat(((byte)0, (byte)0, (byte)0), 990).Concat(Enumerable.Repeat(((byte)200, (byte)200, (byte)200), 10));
        t.False(BlackDetector.IsBlack(some), "1% claro = nao e preto");
        t.True(BlackDetector.IsBlack(Array.Empty<(byte, byte, byte)>()), "sem amostra = preto");
        using (var bmp = new System.Drawing.Bitmap(64, 64))
        {
            t.True(ScreenCapture.IsBlack(bmp), "bitmap vazio e preto");
            using (var g = System.Drawing.Graphics.FromImage(bmp)) g.Clear(System.Drawing.Color.White);
            t.False(ScreenCapture.IsBlack(bmp), "bitmap branco nao");
        }
        t.Eq(Watermark.Text("Fulano", new DateTime(2026, 12, 2, 21, 5, 9), "Super Hero"),
            "Hidra AC · Fulano · 02/12 21:05:09 · Super Hero aberto", "marca d'agua com jogo");
        t.Eq(Watermark.Text(null, new DateTime(2026, 1, 5, 7, 0, 0), null),
            "Hidra AC · jogador · 05/01 07:00:00 · nenhum jogo aberto", "marca d'agua sem nome/jogo");
    }

    private static void Scheduler(T t)
    {
        t.Group("Agendamento de prints");
        var p = Policy.Parse("""{"print_minutes":3}""");
        var s = new PrintScheduler();
        var t0 = new DateTime(2026, 12, 2, 20, 0, 0, DateTimeKind.Utc);
        t.False(s.Tick(t0, false, p, out _), "sem jogo, so_no_jogo=false: comeca a contar");
        t.False(s.Tick(t0.AddMinutes(2), false, p, out _), "2 min: ainda nao");
        t.True(s.Tick(t0.AddMinutes(3), false, p, out _), "3 min: print mesmo sem jogo (compatibilidade)");

        var only = Policy.Parse("""{"print_minutes":3,"print_only_in_game":true,"print_minutes_in_game":1}""");
        var s2 = new PrintScheduler();
        t.False(s2.Tick(t0, false, only, out _), "so no jogo: sem jogo nao tira");
        t.False(s2.Tick(t0.AddMinutes(10), false, only, out _), "10 min sem jogo: nada");
        t.True(s2.Tick(t0.AddMinutes(11), true, only, out var why), "jogo abriu: print na hora");
        t.Eq(why, "jogo abriu", "motivo");
        t.False(s2.Tick(t0.AddMinutes(11.5), true, only, out _), "30 s depois: nao");
        t.True(s2.Tick(t0.AddMinutes(12), true, only, out _), "1 min com jogo (print_minutes_in_game)");
        t.False(s2.Tick(t0.AddMinutes(12.5), false, only, out _), "jogo fechou: para");
        t.True(s2.Tick(t0.AddMinutes(20), true, only, out _), "reabriu: print na hora de novo");

        var noInGame = Policy.Parse("""{"print_minutes":2,"print_only_in_game":true}""");
        var s3 = new PrintScheduler();
        t.True(s3.Tick(t0, true, noInGame, out _), "jogo ja aberto ao ligar = print");
        t.False(s3.Tick(t0.AddMinutes(1), true, noInGame, out _), "1 min: nao");
        t.True(s3.Tick(t0.AddMinutes(2), true, noInGame, out _), "sem print_minutes_in_game usa print_minutes");

        t.Group("Agendamento de varreduras");
        var sp = Policy.Parse("""{"scan_seconds":60,"scan_seconds_in_game":30}""");
        t.Eq(ScanScheduler.IntervalSeconds(sp, false), 60, "sem jogo: scan_seconds");
        t.Eq(ScanScheduler.IntervalSeconds(sp, true), 30, "com jogo: scan_seconds_in_game");
        var legacy = Policy.Parse("""{"scan_seconds":60}""");
        t.Eq((legacy.ScanSecondsInGame, ScanScheduler.IntervalSeconds(legacy, true)), ((int?)null, 60), "campo ausente: igual a antes");
        t.Eq(Policy.Parse("""{"scan_seconds_in_game":2}""").ScanSecondsInGame, (int?)10, "minimo 10 s");
        var ss = new ScanScheduler();
        t.True(ss.Due(t0, false, sp, out var w1) && w1 == "inicio", "varre ao ligar");
        ss.Done(t0);
        t.False(ss.Due(t0.AddSeconds(59), false, sp, out _), "59 s sem jogo: nao");
        t.True(ss.Due(t0.AddSeconds(60), false, sp, out _), "60 s sem jogo: sim");
        ss.Done(t0.AddSeconds(60));
        t.True(ss.Due(t0.AddSeconds(65), true, sp, out var w2) && w2 == "jogo abriu", "jogo abriu: varre na hora");
        ss.Done(t0.AddSeconds(65));
        t.False(ss.Due(t0.AddSeconds(94), true, sp, out _), "29 s com jogo: nao");
        t.True(ss.Due(t0.AddSeconds(95), true, sp, out _), "30 s com jogo: sim");
        ss.Done(t0.AddSeconds(95));
        t.False(ss.Due(t0.AddSeconds(100), true, sp, out _), "jogo continua aberto: sem nova transicao");
        var sl = new ScanScheduler();
        sl.Due(t0, true, legacy, out _);
        sl.Done(t0);
        t.False(sl.Due(t0.AddSeconds(30), true, legacy, out _), "sem campo: com jogo continua 60 s");
        t.True(sl.Due(t0.AddSeconds(60), true, legacy, out _), "sem campo: 60 s");

        var mixed = Policy.Parse("""{"print_minutes":5,"print_minutes_in_game":1}""");
        var s4 = new PrintScheduler();
        t.False(s4.Tick(t0, false, mixed, out _), "so_no_jogo=false, sem jogo: conta 5 min");
        t.False(s4.Tick(t0.AddMinutes(4), false, mixed, out _), "4 min sem jogo: nao");
        t.True(s4.Tick(t0.AddMinutes(5), false, mixed, out _), "5 min sem jogo");
    }
}
