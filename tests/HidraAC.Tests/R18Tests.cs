using System.Diagnostics;
using HidraAC.Checks;
using HidraAC.Core;
using HidraAC.Platform;

/// <summary>
/// Rodada 18 (2026-12-04, app 1.10.0 / protocolo v1.12): detecao mais precisa de PAINEL e de HACKER EXTERNO que
/// controla o jogo. O leitor pediu Precisao: menos alarme falso em Discord/Steam/NVIDIA, nota com motivo legivel
/// no lugar de "Olha ai uma janela" (CHEAT_PANEL) e aparelho fisico no cabo (KMBox/Cronus/Teensy/DMA) contado
/// por VID/PID com Raw Input (INPUT_SECOND_DEVICE) + ponteiro em metrônomo (INPUT_REGULARITY).
/// </summary>
internal static class R18Tests
{
    private static PanelEvidence Evidence(
        string proc = "cheat.exe", string path = @"C:\Users\x\Downloads\CheatPanel.exe", string sig = "nenhuma",
        bool listedSigned = false, double coverage = 0, bool inGameFamily = false, bool reopened = false, int scansSeen = 1,
        uint exStyle = 0, int? alpha = null, bool cloaked = false, string cls = "Panel", string title = "Menu",
        bool outsideTrust = true, bool windowsComponent = false, bool aboveGame = true, string clickSource = "")
        => new(proc, path, sig, listedSigned, outsideTrust, coverage, inGameFamily, reopened, scansSeen)
        {
            Styles = new WindowStyles(exStyle, alpha, cloaked),
            WindowClass = cls,
            Title = title,
            Bounds = new System.Drawing.Rectangle(0, 0, 1920, 1080),
            WindowsComponent = windowsComponent,
            AboveGame = aboveGame,
            ClickThroughSource = clickSource,
        };

    public static void Run(T t)
    {
        var toolWindow = WindowStyles.ToolWindow;
        var topmost = WindowStyles.Topmost;
        var transparent = WindowStyles.Transparent;
        var layered = WindowStyles.Layered;

        // ------------------------------------------------------------- CHEAT_PANEL: nota e motivos
        t.Group("R18: painel flutuante (CHEAT_PANEL)");
        t.True(WindowRulesV2.IsImGuiClass("ImGui Platform Window"), "classe ImGui continua de menu");
        t.True(PanelRules.MenuLikeClass("GLFW30"), "GLFW30 é menu de cheat");
        t.True(PanelRules.MenuLikeClass("SDL_app"), "SDL_app também (Windows.GetMessage em app de jogo/cheat)");
        t.False(PanelRules.MenuLikeClass("Cabinet Class Wnd"), "janela normal nao é menu");
        t.False(PanelRules.MenuLikeClass(""), "vazio nao é menu");

        // Menu clássico: classe de menu + sem assinatura + pasta suspeita + flutuante = high.
        var menu = Evidence(cls: "ImGui Platform Window", exStyle: topmost | toolWindow);
        t.Eq(PanelRules.Score(menu), 9, "menu ImGui sem assinatura em Downloads: nota alta");
        t.Eq(PanelRules.Severity(menu), Severity.High, "menu de cheat: high");
        var motivos = PanelRules.Reasons(menu);
        t.True(motivos.Any(m => m.Contains("classe")), "motivo: classe do menu");
        t.True(motivos.Any(m => m.Contains("assinatura nenhuma")), "motivo: sem assinatura valida");
        t.True(motivos.Any(m => m.Contains("fora das pastas")), "motivo: exe em pasta de usuario");
        t.True(motivos.Any(m => m.Contains("flutuante")), "motivo: topmost/toolwindow fora da barra de tarefas");
        t.Eq(motivos.Count, 4, "um motivo por pista (nada repetido)");

        // ESP de hardware externo: janela click-through cobrindo o monitor inteiro.
        var esp = Evidence(proc: "esp.exe", sig: "valida", path: @"C:\Tools\Esp\esp.exe", exStyle: transparent, coverage: 0.72, cls: "Qt5QWindowIcon");
        t.True(PanelRules.Severity(esp) is { } espSev && espSev == Severity.Medium, $"ESP assinado mas click-through e cobrindo a tela ainda acusa ({PanelRules.Score(esp)}/10)");
        t.True(PanelRules.Reasons(esp).Any(m => m.Contains("sem receber o mouse")), "motivo: clique atravessa");
        t.True(PanelRules.Reasons(esp).Any(m => m.Contains("cobre")), "motivo: cobertura do monitor");
        t.Eq(PanelRules.WhatCovers(esp), "72%", "cobertura em texto");
        t.Eq(PanelRules.WhatCovers(Evidence()), "fora_do_monitor", "janela fora do monitor do jogo nao fala em %");

        // Alarme falso: overlay conhecido, assinado, da propria familia do jogo.
        var discord = Evidence(proc: "Discord.exe", sig: "valida", listedSigned: true, exStyle: transparent,
            coverage: 0.9, inGameFamily: false, cls: "Chrome_RenderWidgetHostHWND", title: "Discord");
        t.Eq(PanelRules.Score(discord), 0, "overlay da lista com assinatura nao pontua");
        t.True(PanelRules.Severity(discord) is null, "Discord em cima do jogo nao é achado");

        var launcher = Evidence(proc: "SuperHero.exe", path: @"C:\Games\SuperHero\SuperHero.exe", sig: "valida",
            inGameFamily: true, exStyle: topmost, coverage: 0.4);
        t.True(PanelRules.Severity(launcher) is null, "processo da familia do jogo passa batido");

        // Sem sinal nenhum de painel: nada acima de LowAt.
        var fraco = Evidence(proc: "PowerToys.exe", sig: "invalida", path: @"C:\Program Files\PowerToys\PowerToys.exe",
            outsideTrust: false, cls: "WindowsForms10.Window");
        t.Eq(PanelRules.Score(fraco), 2, "so a assinatura invalida: low no maximo");
        t.Eq(PanelRules.Severity(fraco), Severity.Low, "nota 2 = low");
        var nada = Evidence(sig: "valida", path: @"C:\Program Files\Ferramenta\ferramenta.exe", outsideTrust: false);
        t.True(PanelRules.Severity(nada) is null, "assinado, na pasta certa, janela comum: nada");

        // Abriu e fechou durante a partida sobe a nota (Insert abre o menu).
        var antes = Evidence(exStyle: topmost | toolWindow, reopened: false);
        var depois = Evidence(exStyle: topmost | toolWindow, reopened: true);
        t.Eq(PanelRules.Score(depois), PanelRules.Score(antes) + 1, "abrir e fechar durante a partida soma 1");
        t.True(PanelRules.Reasons(depois).Contains("abre e fecha durante a partida"), "motivo: abriu e fechou");

        // Semitransparente conta quando e layered com alpha; chave de cor nao conta como opacidade.
        var layeredFrac = Evidence(exStyle: layered, alpha: 180);
        t.True(layeredFrac.Styles.SemiTransparent, "layered com alpha 180 é semitransparente");
        t.Eq(layeredFrac.Styles.AlphaText(), "70%", "alpha em porcento (180/255)");
        t.False(Evidence(exStyle: layered, alpha: 255).Styles.SemiTransparent, "opaca nao é semitransparente");
        t.False(Evidence(exStyle: layered, alpha: null).Styles.SemiTransparent, "chave de cor nao tem alpha");
        t.Eq(Evidence(exStyle: layered, alpha: null).Styles.AlphaText(), "chave_de_cor", "texto da chave de cor");

        t.True(PanelRules.Detail(menu, "cheat.exe", "Mod Menu VIP").Contains("nota 9/10"), "detail traz a nota");

        // ------------------------------------------------------------- abrir/fechar entre varreduras
        t.Group("R18: mesma janela volta a aparecer (PanelTracker)");
        var tracker = new PanelTracker();
        t.Eq(tracker.State(4242, "Menu"), (false, 0, 0), "janela nunca vista");
        tracker.Update(new[] { (4242, "Menu", "Aba 1") });
        t.Eq(tracker.State(4242, "Menu"), (false, 1, 1), "primeira vez: 1 aparencia");
        tracker.Update(new[] { (4242, "Menu", "Aba 2") });
        t.Eq(tracker.State(4242, "Menu"), (false, 1, 2), "titulo mudou e o mesmo processo = mesma janela");
        tracker.Update(Array.Empty<(int, string, string)>());
        t.Eq(tracker.State(4242, "Menu"), (false, 1, 2), "sumiu: aparencias congelam");
        tracker.Update(new[] { (4242, "Menu", "Voltou") });
        t.Eq(tracker.State(4242, "Menu").Reopened, true, "voltou a aparecer: abriu de novo");
        t.Eq(tracker.State(4242, "Menu").Appearances, 2, "duas vezes na tela");
        tracker.Update(new[] { (9999, "Menu", "Outro processo") });
        t.Eq(tracker.State(9999, "Menu").Reopened, false, "outro pid = outra janela");
        t.Eq(tracker.State(4242, "Menu"), (true, 2, 3), "estado do primeiro intacto");

        // ------------------------------------------------------------- cadencia do ponteiro
        t.Group("R18: ponteiro regular demais (INPUT_REGULARITY)");
        t.Eq(CadenceRules.MinSamples, 150, "piso de amostras");
        var metro = Enumerable.Range(0, 300).Select(i => i * 6000L).ToArray(); // 6 ms exatos entre movimentos
        var mRep = CadenceStats.Analyze(metro, 1_000_000);
        t.Eq(mRep.Samples, 300, "amostras contadas");
        t.True(Math.Abs(mRep.MeanMs - 6) < 0.01, $"media 6 ms ({mRep.MeanMs})");
        t.Eq(mRep.CvPercent, 0d, "metrônomo perfeito: desvio zero");
        t.Eq(CadenceRules.Severity(mRep), Severity.High, "intervalo identico: high");
        t.True(CadenceRules.Detail(mRep).Contains("ms"), "detail explica o intervalo");

        var quaseStamps = new List<long>();
        var acc = 0L;
        for (var i = 0; i < 300; i++) { acc += i % 2 == 0 ? 6000 : 7000; quaseStamps.Add(acc); } // 6 e 7 ms alternados
        var qRep = CadenceStats.Analyze(quaseStamps.ToArray(), 1_000_000);
        t.Eq(qRep.CvPercent, qRep.StdevMs * 100 / qRep.MeanMs, "cv é desvio sobre a media");
        t.Eq(CadenceRules.Severity(qRep), Severity.Medium, "regular mas com variacao: medium");

        // Mao humana: intervalos bem irregulares (1..30 ms).
        var seed = 12345;
        long humano = 0;
        var stamps = new List<long>();
        for (var i = 0; i < 400; i++)
        {
            seed = (seed * 1103515245 + 12345) & 0x7fffffff;
            humano += 1 + seed % 30;
            stamps.Add(humano);
        }
        var hRep = CadenceStats.Analyze(stamps.ToArray(), 1000);
        t.True(hRep.CvPercent > CadenceRules.RegularCvPercent, $"mao humana tem desvio alto ({hRep.CvPercent:F0}%)");
        t.True(CadenceRules.Severity(hRep) is null, "mao humana nao é acusada");

        t.True(CadenceRules.Severity(CadenceStats.Analyze(new long[5], 1000)) is null, "poucos movimentos: nada confiavel");
        t.True(CadenceRules.Severity(CadenceStats.Analyze(Array.Empty<long>(), 1000)) is null, "sem amostra: nada");
        t.True(CadenceRules.Severity(CadenceStats.Analyze(metro, 0)) is null, "frequencia 0: nada");
        var lento = Enumerable.Range(0, 300).Select(i => i * 500_000L).ToArray(); // 500 ms entre movimentos
        t.True(CadenceRules.Severity(CadenceStats.Analyze(lento, 1000)) is null, "movimento lento (pausa) nao é metrônomo");
        var neg = new long[] { 100, 50, 300 };
        t.Eq(CadenceStats.Analyze(neg, 1000).Samples, 3, "amostra fora de ordem não se perde (pausa negativa ignorada)");

        var live = new CadenceStats();
        foreach (var s in metro.Take(200)) live.Record(s);
        t.Eq(live.Drain(() => 1_000_000).Samples, 200, "drain entrega a janela");
        t.Eq(live.Drain(() => 1_000_000).Samples, 0, "drain zera a janela (cada varredura olha o trecho novo)");
        var wrap = new CadenceStats();
        for (var i = 0; i < CadenceStats.Capacity + 137; i++) wrap.Record(i * 10L);
        var wRep = wrap.Drain(() => 1000);
        t.Eq(wRep.Samples, CadenceStats.Capacity, "buffer circular nao passa da capacidade");
        t.True(Math.Abs(wRep.MeanMs - 10) < 0.01, "continua medindo o periodo certo depois de virar o anel");

        // ------------------------------------------------------------- hardware externo (INPUT_SECOND_DEVICE)
        t.Group("R18: aparelho no cabo (INPUT_SECOND_DEVICE)");
        var pol = Policy.BuiltIn().Signatures.Devices;
        Signature? Match(string key) => SignatureMatcher.BestMatch(new[] { key }, pol);
        t.Eq(Match(@"\\?\hid#vid_1209&pid_2100#8&2be4b4ec&0&0000#{...}")?.Severity, Severity.High, "KMBox-like (pid.codes) e high");
        t.Eq(Match(@"USB\VID_1A86&PID_55D3\1234")?.Severity, Severity.Medium, "CH340/CH9102 e medium");
        t.Eq(Match(@"USB\VID_239A&PID_0026")?.Severity, Severity.Low, "Adafruit pode ser so sensor: low");
        t.Eq(Match(@"USB\VID_16C0&PID_0482\1")?.Label, "Teensy com firmware de mouse/teclado (controle externo)", "Teensy 0482 tem nome proprio");
        t.Eq(Match(@"\\?\USB#VID_2508&PID_0032#5&1b3f")?.Label, "Titan Two se passando por controle", "PID 0032 vence o VID genérico");
        t.True(Match(@"HID\VID_045E&PID_00B5") is null, "mouse logitech comum nao bate em nenhuma assinatura");

        DeviceTraffic Mouse(string key, long n = 5, string path = "") => new(key, path, n, 0);
        DeviceTraffic Teclado(string key, long n = 5) => new(key, "", 0, n);

        t.True(HardwareInputRules.Severity(new List<DeviceTraffic>(), Match) is null, "ninguem se mexeu");
        t.True(HardwareInputRules.Severity(new List<DeviceTraffic> { Mouse("VID_258A&PID_002A") }, Match) is null,
            "um aparelho só é o jogador");
        t.Eq(HardwareInputRules.Severity(new List<DeviceTraffic> { Mouse("VID_258A&PID_002A"), Mouse("VID_2508&PID_0032") }, Match),
            Severity.High, "conversor conhecido no meio: vale a assinatura alta");
        t.Eq(HardwareInputRules.Severity(new List<DeviceTraffic> { Mouse("VID_046D&PID_C52B"), Mouse("VID_1A86&PID_7523") }, Match),
            Severity.Medium, "dois mouses desconhecidos, um deles CH340: medium pela assinatura média");
        t.Eq(HardwareInputRules.Severity(new List<DeviceTraffic>
            { Mouse("VID_046D&PID_C52B"), Mouse("VID_045E&PID_00B5"), Mouse("VID_04F3&PID_4008") }, Match),
            Severity.Medium, "tres mouses sem assinatura: medium");
        t.Eq(HardwareInputRules.Severity(new List<DeviceTraffic> { Teclado("VID_046D&PID_C52B") }, Match), null, "so teclado parado não muda nada");
        t.Eq(HardwareInputRules.MovingOnly(new List<DeviceTraffic> { Mouse("A"), Teclado("B"), Mouse("C") }).Count, 2,
            "MovingOnly fica so com quem mexeu o ponteiro");
        var quem = HardwareInputRules.Describe(new List<DeviceTraffic> { Mouse("VID_258A&PID_002A"), Mouse("VID_2508&PID_0032"), Teclado("X") }, Match);
        t.True(quem.Contains("Titan Two") && !quem.Contains("VID_046D"), $"descreve os que se mexeram ({quem})");

        var log = new InputActivityLog();
        log.Record("VID_258A&PID_002A", @"\\?\hid#vid_258a", true, 1);
        log.Record("VID_258A&PID_002A", @"\\?\hid#vid_258a", true, 1);
        log.Record("VID_2508&PID_0032", @"\\?\usb#vid_2508", true, 1);
        log.Record("VID_046D&PID_C52B", @"\\?\usb#vid_046d", false, 1);
        t.Eq(log.Traffic().Count, 3, "um aparelho por chave VID/PID");
        t.Eq(log.Traffic()[0].MouseEvents, 2L, "eventos somados por aparelho");
        t.Eq(log.Drain().Count, 3, "drain devolve a foto");
        t.Eq(log.Traffic().Count, 0, "e zera: a proxima varredura olha o trecho novo");
        log.Record("VID_1", "", true, 1);
        t.Eq(log.Traffic()[0].DevPath, "", "caminho opcional");

        // ------------------------------------------------------------- o check liga tudo
        t.Group("R18: InputCheck (os tres codigos)");
        using (var ctx = new ScanContext { Policy = Policy.BuiltIn(), IsAdmin = true, NowUtc = DateTime.UtcNow })
        {
            t.Eq(new InputCheck(null).Run(ctx).Count(), 0, "sem monitor: nenhum achado e nenhum erro");
            using var mon = new InputMonitor();
            t.Eq(new InputCheck(mon).Run(ctx).Count(), 0, "monitor desligado: nada");
            if (mon.Start())
            {
                Console.WriteLine("   (hook e raw input ligados nesta maquina: bloco abaixo rodou)");
                t.True(mon.RawInputActive, "raw input ligado junto com os hooks");
                mon.PauseRealRaw = true; // alguem mexendo o mouse durante o teste nao muda o resultado
                var fg = MenuProber.ForegroundPid();
                mon.GamePid = fg;
                mon.Activity.Record("VID_258A&PID_002A", @"\\?\hid#vid_258a", true, Environment.TickCount64 / 60000);
                mon.Activity.Record("VID_2508&PID_0032", @"\\?\usb#vid_2508", true, Environment.TickCount64 / 60000);
                var achados = new InputCheck(mon).Run(ctx).ToList();
                var segundo = achados.FirstOrDefault(f => f.Code == FindingCodes.InputSecondDevice);
                t.True(segundo is not null, $"segundo aparelho acusa ({string.Join(",", achados.Select(f => f.Code))})");
                t.Eq(segundo!.Severity, Severity.High, "com o conversor conhecido, a nota vem da politica");
                t.Eq(Convert.ToInt32(ctx.Stats["aparelhos_entrada"]), 2, "stats trazem quantos aparelhos se mexeram");
                t.True(segundo.Data!["quantidade"]!.ToString() == "2", "data.quantidade = aparelhos que moveram o ponteiro");
                t.True(new[] { "quantidade", "aparelhos", "chaves", "janelas_com_movimento", "janelas_simultaneas", "eventos", "tipos" }
                    .All(segundo.Data.ContainsKey), "data antiga inteira + campos novos (janelas, eventos, tipos)");
                t.Eq(segundo.Data["tipos"]!.ToString(), "usb,usb", "tipos na ordem das chaves");
                t.True(ctx.Stats.ContainsKey("raw_eventos") && ctx.Stats.ContainsKey("raw_registrado") && ctx.Stats.ContainsKey("raw_descartados_fila"),
                    "counters de saude do raw input");
                t.Eq(ctx.Stats["raw_registrado"], (object)true, "raw_registrado = registro aceito");
                t.True(!achados.Any(f => f.Code == FindingCodes.InputRegularity), "sem WM_INPUT nao ha cadencia: nada de INPUT_REGULARITY");

                // Aprimoramento: o laco despacha de verdade e um WM_INPUT com lParam lixo nao derruba o processo.
                t.True(mon.RawWindow != IntPtr.Zero, "janela do raw input existe");
                mon.GamePid = fg;
                var sent = Native.SendMessageTimeoutW(mon.RawWindow, Native.WM_INPUT, IntPtr.Zero, new IntPtr(0x12345678),
                    Native.SMTO_ABORTIFHUNG, 1000, out _);
                t.True(sent != IntPtr.Zero, "WM_INPUT com handle lixo foi atendido (GetRawInputData devolve -1, nada anotado)");
                Thread.Sleep(300); // um tique do timer (250 ms) drena a fila na propria thread de entrada
                t.Eq(mon.Activity.Traffic().Count, 0, "handle lixo: Activity continua vazia");
                var chamadas0 = mon.WndProcCalls;
                Native.PostMessageW(mon.RawWindow, Native.WM_APP + 1, IntPtr.Zero, IntPtr.Zero);
                var sw = Stopwatch.StartNew();
                while (mon.WndProcCalls <= chamadas0 && sw.ElapsedMilliseconds < 1000) Thread.Sleep(10);
                t.True(mon.WndProcCalls >= chamadas0 + 1, $"DispatchMessageW entrega ao WndProc ({mon.WndProcCalls})");
                t.True(mon.RawRegistered, "registro do raw input aceito");
                mon.Dispose();
                t.False(mon.RawInputActive, "depois do Dispose o raw input nao diz que esta ligado");
            }
        }
        t.True(FindingCodes.InputSecondDevice == "INPUT_SECOND_DEVICE" && FindingCodes.InputRegularity == "INPUT_REGULARITY",
            "codigos novos com nome de sempre");

        Aprimoramentos(t);
    }

    /// <summary>
    /// Aprimoramentos aditivos do CHEAT_PANEL (ramo aprimora-drael): escondida sai junto do painel, piso de classe,
    /// barra de tarefas/cloaked, z-order, assinante esperado, anti-spam por severidade, data.painel e PanelTracker.
    /// Nada existente mudou de nome, tipo ou severidade.
    /// </summary>
    private static void Aprimoramentos(T t)
    {
        var toolWindow = WindowStyles.ToolWindow;
        var topmost = WindowStyles.Topmost;
        var transparent = WindowStyles.Transparent;
        var layered = WindowStyles.Layered;
        var menu = Evidence(cls: "ImGui Platform Window", exStyle: topmost | toolWindow);
        var esp = Evidence(proc: "esp.exe", sig: "valida", path: @"C:\Tools\Esp\esp.exe", exStyle: transparent, coverage: 0.72, cls: "Qt5QWindowIcon");

        // ------------------------------------------------------------- (B) escondida + painel
        t.Group("R18+: janela escondida continua saindo junto do painel");
        var nl = AllowState.NotListed;
        var d1 = PanelRules.Decide(Severity.Medium, null, true, Severity.High, false, false, nl);
        t.True(d1.Contains((FindingCodes.CheatPanel, Severity.Medium)), "painel medium sai");
        t.True(d1.Contains((FindingCodes.WindowHiddenFromCapture, Severity.High)), "e a escondida high sai junto");
        t.Eq(d1.Count, 2, "so os dois (nada de OVERLAY_WINDOW)");
        var d2 = PanelRules.Decide(Severity.Medium, null, false, Severity.High, false, false, nl);
        t.True(d2.Count == 1 && d2[0] == (FindingCodes.CheatPanel, Severity.Medium), "sem escondida: so CHEAT_PANEL");
        var d3 = PanelRules.Decide(null, null, true, Severity.High, false, false, nl);
        t.True(d3.Count == 1 && d3[0] == (FindingCodes.WindowHiddenFromCapture, Severity.High), "sem painel: so a escondida");
        t.Eq(PanelRules.Decide(null, Severity.High, false, "", true, false, AllowState.ListedSigned).Count, 0,
            "lista assinada continua descontando o caminho antigo");
        var d5 = PanelRules.Decide(null, null, true, Severity.Medium, false, false, AllowState.ListedSigned);
        t.True(d5.Count == 1 && d5[0] == (FindingCodes.WindowHiddenFromCapture, Severity.Medium), "escondida sai mesmo na lista assinada (como antes da 1.10)");
        var d6 = PanelRules.Decide(null, Severity.High, false, "", true, true, nl);
        t.True(d6.SequenceEqual(new[] { (FindingCodes.OverlayWindow, Severity.High), (FindingCodes.OverlayWindow, Severity.Low) }),
            "sem painel: OVERLAY_WINDOW por classe e generico como antes");
        t.Eq(PanelRules.Decide(null, null, false, "", false, false, nl).Count, 0, "janela comum: nada");

        // ------------------------------------------------------------- (C) piso de classe
        t.Group("R18+: CHEAT_PANEL nunca abaixo do OVERLAY_WINDOW por classe");
        var imguiFerramentas = Evidence(cls: "ImGui Platform Window", sig: "nenhuma", outsideTrust: false, coverage: 0.3,
            path: @"D:\Ferramentas\menu.exe");
        t.Eq(PanelRules.Score(imguiFerramentas), 5, "ImGui sem assinatura fora de pasta suspeita: nota 5");
        t.Eq(PanelRules.Severity(imguiFerramentas), Severity.Medium, "a nota sozinha dava medium");
        t.Eq(PanelRules.WithFloor(PanelRules.Severity(imguiFerramentas), PanelRules.LegacyFloor(imguiFerramentas)), Severity.High,
            "com o piso volta a high (o que OVERLAY_WINDOW por classe dava)");
        var imguiAssinado = Evidence(cls: "ImGui Platform Window", sig: "valida", outsideTrust: false, coverage: 0.3);
        t.True(PanelRules.LegacyFloor(imguiAssinado) is null, "ImGui assinado: sem piso");
        var cef = Evidence(cls: "CEF-OSC-WIDGET", sig: "valida");
        t.Eq(PanelRules.LegacyFloor(cef), Severity.Low, "CEF assinado: piso low");
        t.Eq(PanelRules.WithFloor(PanelRules.Severity(cef), PanelRules.LegacyFloor(cef)), PanelRules.Severity(cef), "nota acima do piso nao desce");
        t.True(PanelRules.LegacyFloor(Evidence(cls: "ImGui Platform Window", listedSigned: true)) is null, "lista assinada: sem piso");
        t.Eq(PanelRules.WithFloor(Severity.High, Severity.Low), Severity.High, "piso menor nao rebaixa");
        t.Eq(PanelRules.WithFloor(Severity.Low, null), Severity.Low, "sem piso fica a nota");
        t.Eq(PanelRules.WithFloor(null, Severity.High), Severity.High, "null conta como a mais baixa");
        t.True(PanelRules.WithFloor(null, null) is null, "nada com nada = nada");

        // ------------------------------------------------------------- (D) barra de tarefas e cloaked
        t.Group("R18+: barra de tarefas e janela cloaked");
        var tray = Evidence(proc: "explorer.exe", path: @"C:\Windows\explorer.exe", sig: "valida", outsideTrust: false,
            exStyle: 0x88, cls: "Shell_TrayWnd", windowsComponent: true);
        t.Eq(PanelRules.Score(tray), 0, "Shell_TrayWnd do explorer: nota 0");
        t.True(PanelRules.Severity(tray) is null, "barra de tarefas nao vira CHEAT_PANEL");
        t.True(PanelRules.Reasons(tray).Contains("componente do Windows assinado pela Microsoft"), "motivo do desconto");
        var trayAntigo = tray with { WindowsComponent = false };
        t.Eq(PanelRules.Score(trayAntigo), 2, "sem o campo novo continua 2");
        t.Eq(PanelRules.Severity(trayAntigo), Severity.Low, "e low (so o campo novo muda)");
        var cloaked = Evidence(cls: "ImGui Platform Window", sig: "nenhuma", cloaked: true, exStyle: topmost | toolWindow);
        // Fechamento do ramo (1.14.0): cloaked volta a valer como no main 9b2e949 (a nota decide); vai so como dado.
        t.Eq(PanelRules.Severity(cloaked), PanelRules.Severity(menu), "cloaked: mesma severidade da nota (como no main)");
        t.Eq(PanelRules.Severity(cloaked), Severity.High, "menu ImGui cloaked continua high");
        t.Eq(PanelRules.Score(cloaked), PanelRules.Score(menu), "nota de cloaked nao muda");
        t.Eq(PanelRules.PanelData(cloaked, null)["cloaked"], (object?)true, "data.painel.cloaked = true para a staff");
        t.False(PanelRules.PanelData(menu, null).ContainsKey("cloaked"), "sem cloaked: sem a chave");

        t.Group("Fechamento 1.14.0: desconto do Windows so para o shell (lista fechada)");
        const string winDir = @"C:\Windows";
        t.True(PanelRules.IsShellHost("explorer.exe", @"C:\Windows\explorer.exe", winDir), "explorer.exe na pasta do Windows");
        t.False(PanelRules.IsShellHost("explorer.exe", @"C:\Windows\System32\explorer.exe", winDir), "explorer fora do lugar: nao");
        t.True(PanelRules.IsShellHost("ShellExperienceHost.exe",
            @"C:\Windows\SystemApps\ShellExperienceHost_cw5n1h2txyewy\ShellExperienceHost.exe", winDir), "ShellExperienceHost em SystemApps");
        t.True(PanelRules.IsShellHost("TextInputHost.exe",
            @"C:\Windows\SystemApps\MicrosoftWindows.Client.CBS_cw5n1h2txyewy\TextInputHost.exe", winDir), "TextInputHost");
        foreach (var host in new[] { "rundll32.exe", "powershell.exe", "pwsh.exe", "mshta.exe", "wscript.exe", "cscript.exe",
                     "dllhost.exe", "conhost.exe", "cmd.exe" })
            t.False(PanelRules.IsShellHost(host, @"C:\Windows\System32\" + host, winDir), host + ": nunca componente do Windows");
        t.False(PanelRules.IsShellHost("notepad.exe", @"C:\Windows\System32\notepad.exe", winDir), "fora da lista: nao");
        t.False(PanelRules.IsShellHost("explorer.exe", @"C:\Users\x\explorer.exe", winDir), "explorer falso fora do Windows");
        t.False(PanelRules.IsShellHost("explorer.exe", "", winDir), "caminho vazio: nao");
        // Painel em rundll32 (janela comum: flutuante +2, cobre +1, reabriu +1 = 4) volta a ser medium mesmo marcado.
        var rundll = Evidence(proc: "rundll32.exe", path: @"C:\Windows\System32\rundll32.exe", sig: "valida", outsideTrust: false,
            exStyle: topmost | toolWindow, coverage: 0.6, reopened: true, cls: "WindowsForms10.Window.8.app", windowsComponent: true);
        t.False(PanelRules.WindowsComponentDiscount(rundll), "host de script/DLL nunca ganha o desconto");
        t.Eq(PanelRules.Score(rundll), 4, "painel no rundll32: 4");
        t.Eq(PanelRules.Severity(rundll), Severity.Medium, "painel no rundll32: medium (sem burla pelo desconto)");
        var espExplorer = Evidence(proc: "explorer.exe", path: @"C:\Windows\explorer.exe", sig: "valida", outsideTrust: false,
            exStyle: topmost | toolWindow | transparent, coverage: 1.0, cls: "ImGui Platform Window", windowsComponent: true);
        t.Eq(PanelRules.Score(espExplorer), 7, "ImGui dentro do explorer: sem desconto, 3+2+1+1");
        t.Eq(PanelRules.Severity(espExplorer), Severity.High, "ImGui sequestrado no explorer continua high");
        var hijack = Evidence(proc: "explorer.exe", path: @"C:\Windows\explorer.exe", sig: "valida", outsideTrust: false,
            exStyle: layered | transparent | topmost, coverage: 1.0, cls: "Hijacked", windowsComponent: true);
        t.True(PanelRules.Score(hijack) >= 2, $"overlay layered/transparente no explorer nao ganha desconto ({PanelRules.Score(hijack)})");
        t.False(PanelRules.WindowsComponentDiscount(hijack), "desconto nao se aplica a janela com cara de overlay");
        t.Eq(PanelRules.Score(menu), 9, "menu continua 9");
        t.Eq(PanelRules.Severity(esp), Severity.Medium, "esp continua medium");

        // ------------------------------------------------------------- (E) z-order
        t.Group("R18+: cobertura e clique so acima do jogo (z-order)");
        t.False(PanelRules.IsAboveGame(false, 10, 5), "atras do jogo");
        t.True(PanelRules.IsAboveGame(true, 10, 5), "topmost fica acima");
        t.True(PanelRules.IsAboveGame(false, 3, 5), "indice menor = acima");
        t.True(PanelRules.IsAboveGame(false, -1, 5), "z da janela desconhecido: regra antiga");
        t.True(PanelRules.IsAboveGame(false, 10, -1), "z do jogo desconhecido: regra antiga");
        t.True(PanelRules.InferredClickThroughValid(2, 7, true), "atingida abaixo: clique atravessa");
        t.False(PanelRules.InferredClickThroughValid(7, 2, true), "atingida acima: a janela so esta tapada");
        t.False(PanelRules.InferredClickThroughValid(2, 7, false), "janela desabilitada: WindowFromPoint pula sozinho");
        t.True(PanelRules.InferredClickThroughValid(-1, -1, true), "sem z-order: regra antiga");
        // O Evidence() do check soma WS_EX_TRANSPARENT ao estilo quando o clique foi inferido: o teste monta igual.
        // Fechamento do ramo (1.14.0): o corte por z-order saiu da NOTA (enfraquecia o main sem decisao do dono);
        // acima_do_jogo e click_through_fonte ficam so como dado. Ver precisa_remover no relato.
        var chromeAtras = Evidence(proc: "chrome.exe", path: @"C:\Program Files\Google\Chrome\chrome.exe", sig: "valida",
            outsideTrust: false, coverage: 1.0, exStyle: transparent, aboveGame: false, clickSource: "inferido");
        t.Eq(PanelRules.Score(chromeAtras), 2, "Chrome maximizado atras do jogo: 2 (regra do main)");
        t.Eq(PanelRules.Severity(chromeAtras), Severity.Low, "low como no main");
        t.Eq(PanelRules.PanelData(chromeAtras, null)["acima_do_jogo"], (object?)false, "data.painel.acima_do_jogo = false para a staff");
        t.Eq(PanelRules.Score(chromeAtras with { AboveGame = true }), 2, "o mesmo acima do jogo: 2 como antes");
        var estiloAtras = chromeAtras with { ClickThroughSource = "estilo" };
        t.Eq(PanelRules.Score(estiloAtras), 2, "WS_EX_TRANSPARENT de verdade vale atras do jogo (+1) e cobre (+1)");
        t.True(PanelRules.Reasons(estiloAtras).Contains("desenhada por cima sem receber o mouse"), "motivo do estilo continua");
        t.True(PanelRules.Reasons(chromeAtras).Any(m => m.Contains("cobre")), "cobre conta como no main");

        t.Group("Fechamento 1.14.0: clique por janela desabilitada e z do jogo");
        t.Eq(PanelRules.InferredClickThroughKind(2, 7, true), "inferido", "atingida abaixo: inferido");
        t.Eq(PanelRules.InferredClickThroughKind(7, 2, true), "tapada", "atingida acima: tapada");
        t.Eq(PanelRules.InferredClickThroughKind(2, 7, false), "desabilitada", "WS_DISABLED: desabilitada (ESP topmost desabilitada)");
        t.Eq(PanelRules.InferredClickThroughKind(-1, -1, true), "inferido", "sem z-order: inferido");
        var espDesabilitada = Evidence(exStyle: topmost | transparent, coverage: 1.0, clickSource: "desabilitada");
        t.True(PanelRules.ClickThroughCounts(espDesabilitada), "janela desabilitada por cima: o clique atravessa conta (+1)");
        t.Eq(PanelRules.PanelData(espDesabilitada, null)["click_through_fonte"], (object?)"desabilitada", "fonte nova no data.painel");
        t.Eq(PanelRules.GameZ(new[] { 9, 4, 12 }, 9), 4, "z do jogo = janela visivel mais de cima do PID");
        t.Eq(PanelRules.GameZ(Array.Empty<int>(), 7), 7, "sem janela visivel: MainWindowHandle");
        t.Eq(PanelRules.GameZ(new[] { -1 }, -1), -1, "nada conhecido: -1 (regra antiga)");
        t.Eq(PanelRules.Score(Evidence(cls: "ImGui Platform Window", exStyle: topmost | toolWindow)), 9, "menu com os padroes: 9");
        t.True(new WindowInfo(IntPtr.Zero, 1, "", "", true, 0, 0, default).ZOrder == -1, "WindowInfo sem z-order = -1");

        // ------------------------------------------------------------- (F) assinante esperado
        t.Group("R18+: desconto de overlay conhecido so com o assinante esperado");
        t.True(FalseAlarmRules.PublisherMatches("Discord.exe", "Discord Inc."), "Discord assinado pela Discord");
        t.False(FalseAlarmRules.PublisherMatches("discord-helper.exe", "Shenzhen Foo Ltd"), "impostor com nome de Discord");
        t.True(FalseAlarmRules.PublisherMatches("NVIDIA Share.exe", "NVIDIA Corporation"), "NVIDIA Share");
        t.True(FalseAlarmRules.PublisherMatches("steamwebhelper.exe", "Valve Corp."), "Steam pela Valve");
        t.True(FalseAlarmRules.PublisherMatches("atieclxx.exe", FalseAlarmRules.CatalogSignerName), "catalogo do Windows vale");
        t.True(FalseAlarmRules.PublisherMatches("obs64.exe", "Qualquer"), "OBS sem mapeamento: regra de hoje");
        t.True(FalseAlarmRules.PublisherMatches("cheat.exe", "X"), "fora da lista: true");
        t.True(FalseAlarmRules.PublisherMatches("GameBar.exe", "Microsoft Corporation"), "Game Bar pela Microsoft");
        t.True(FalseAlarmRules.PublisherMatches("RadeonSoftware.exe", "Advanced Micro Devices, Inc."), "AMD");
        t.False(FalseAlarmRules.PublisherMatches("steam_menu.exe", "Evil Corp"), "steam_menu de outra empresa");
        t.True(FalseAlarmRules.PublisherMapped("Discord.exe") && !FalseAlarmRules.PublisherMapped("obs64.exe"), "mapeado so o que tem assinante conhecido");
        var impostor = Evidence(proc: "discord-helper.exe", sig: "valida", listedSigned: false, cls: "ImGui Platform Window",
            exStyle: topmost | toolWindow, outsideTrust: false);
        t.Eq(PanelRules.Score(impostor), 5, "impostor sem o desconto: nota 5");
        t.Eq(PanelRules.Severity(impostor), Severity.Medium, "impostor: medium");
        t.Eq(PanelRules.Score(impostor with { ListedSigned = true }), 1, "com o desconto seria 1");
        var discord = Evidence(proc: "Discord.exe", sig: "valida", listedSigned: true, exStyle: transparent,
            coverage: 0.9, cls: "Chrome_RenderWidgetHostHWND", title: "Discord");
        t.Eq(PanelRules.Score(discord), 0, "Discord de verdade continua 0");

        // ------------------------------------------------------------- (G) anti-spam por severidade
        t.Group("R18+: anti-spam do CHEAT_PANEL nao congela a severidade");
        var th = new WindowRulesV2.Throttle();
        var t0 = new DateTime(2026, 12, 4, 20, 0, 0, DateTimeKind.Utc);
        Finding Make() => Finding.Create(FindingCodes.CheatPanel, Severity.Medium, "x", "y", t0);
        var a = th.Gate("panel:medium", "x.exe", "C", t0, Make);
        var b = th.Gate("panel:high", "x.exe", "C", t0.AddMinutes(1), Make);
        t.False(ReferenceEquals(a, b), "subiu para high: achado novo na hora");
        t.True(ReferenceEquals(a, th.Gate("panel:medium", "x.exe", "C", t0.AddSeconds(30), Make)), "mesma severidade no mesmo minuto: mesmo objeto");
        t.False(ReferenceEquals(a, th.Gate("panel:medium", "x.exe", "C", t0.AddMinutes(31), Make)), "passou 30 min: objeto novo");
        t.Eq(WindowRulesV2.Throttle.Window, TimeSpan.FromMinutes(30), "janela do anti-spam continua 30 min");

        // ------------------------------------------------------------- (H) data.painel
        t.Group("R18+: data.painel (pontos, assinante, transparencia)");
        t.Eq(PanelRules.Points(menu).Sum(p => p.Pontos), 9, "soma dos pontos do menu = 9");
        t.Eq(PanelRules.Score(menu), 9, "= nota");
        var todos = new[] { menu, esp, discord, tray, trayAntigo, cloaked, espExplorer, hijack, chromeAtras, estiloAtras, impostor,
            imguiFerramentas, imguiAssinado, cef, Evidence(), Evidence(exStyle: layered, alpha: 180),
            Evidence(proc: "SuperHero.exe", sig: "valida", inGameFamily: true, exStyle: topmost, coverage: 0.4) };
        t.True(todos.All(e => Math.Clamp(PanelRules.Points(e).Sum(p => p.Pontos), 0, 10) == PanelRules.Score(e)), "soma dos pontos bate com a nota em todos");
        t.Eq(PanelRules.PointsText(menu), "classe_menu:+3,sem_assinatura:+2,fora_pastas:+2,flutuante:+2", "texto dos pontos");
        t.True(PanelRules.PointsText(discord).Contains("lista_assinada:-4"), "desconto com sinal");
        t.True(PanelRules.PointsText(tray).Contains("componente_windows:-3"), "desconto do Windows com chave propria");
        var cultura = System.Globalization.CultureInfo.CurrentCulture;
        try
        {
            System.Globalization.CultureInfo.CurrentCulture = new System.Globalization.CultureInfo("tr-TR");
            t.Eq(PanelRules.CoverageText(0.72), "72%", "cobertura em tr-TR");
            System.Globalization.CultureInfo.CurrentCulture = new System.Globalization.CultureInfo("fr-FR");
            t.Eq(PanelRules.CoverageText(0.72), "72%", "cobertura em fr-FR (sem espaco)");
        }
        finally
        {
            System.Globalization.CultureInfo.CurrentCulture = cultura;
        }
        t.Eq(PanelRules.CoverageText(0.72), "72%", "cobertura na cultura do PC");
        t.Eq(PanelRules.CoverageText(1.0), "100%", "cheio");

        t.Eq(WindowStyles.KindFrom(0, true, WindowStyles.LwaAlpha), "nenhuma", "sem layered: nenhuma");
        t.Eq(WindowStyles.KindFrom(layered, false, 0), "por_pixel", "layered sem atributo legivel: por_pixel");
        t.Eq(WindowStyles.KindFrom(layered, true, WindowStyles.LwaAlpha), "alpha", "LWA_ALPHA");
        t.Eq(WindowStyles.KindFrom(layered, true, WindowStyles.LwaAlpha | WindowStyles.LwaColorKey), "alpha", "alpha vence");
        t.Eq(WindowStyles.KindFrom(layered, true, WindowStyles.LwaColorKey), "chave_de_cor", "so LWA_COLORKEY");
        t.Eq(new WindowStyles(0, null, false).LayerKind, "", "sem leitura: vazio (nao vai no data)");
        t.Eq(new WindowStyles(layered, 180, false) { LayerKind = WindowStyles.KindFrom(layered, true, 2) }.AlphaText(), "70%", "AlphaText nao muda");

        var win = new WindowInfo(new IntPtr(0x1234), 4242, "Mod Menu VIP", "ImGui Platform Window", true, topmost | toolWindow, 0x11,
            new System.Drawing.Rectangle(0, 0, 1920, 1080));
        var evFull = Evidence(cls: "ImGui Platform Window", exStyle: topmost | toolWindow, coverage: 1.0, title: "Mod Menu VIP", reopened: true) with
        {
            Styles = new WindowStyles(topmost | toolWindow | layered, 180, false) { LayerKind = "alpha" },
            Signer = "Foo Ltd",
            ListedUnsigned = true,
            ClickThroughSource = "nao",
            SignerMatches = false,
        };
        using (var ctx = new ScanContext { Policy = Policy.BuiltIn(), NowUtc = t0 })
        {
            var f = WindowCaptureCheck.PanelFinding(ctx, win, evFull, Severity.High, "classe");
            t.Eq(f.Code, FindingCodes.CheatPanel, "codigo de sempre");
            t.Eq(f.Data!.Count, 16, "15 chaves de antes + painel");
            foreach (var k in new[] { "processo", "pid", "caminho", "assinatura", "titulo", "classe", "captura", "nota", "cobertura_janela",
                         "motivos", "reabriu", "varreduras", "retangulo", "transparencia", "click_through" })
                t.True(f.Data.ContainsKey(k), $"chave antiga {k} continua");
            var snap = new GameSnapshot(GamePhases.EmPartida, "superhero", "SuperHero.exe", 100, true, 30, 600, 700, 3, t0);
            Scanner.StampGamePhase(f, snap);
            t.True(f.Data.Count <= Finding.MaxDataKeys, $"cabe nas 20 chaves ({f.Data.Count})");
            t.True(new[] { "fase", "em_jogo", "jogo_segundos", "alt_tabs" }.All(f.Data.ContainsKey), "fase da partida continua inteira");
            t.True(f.Data["painel"] is System.Collections.IDictionary, "data.painel e objeto");
            var painel = (Dictionary<string, object?>)f.Data["painel"];
            t.Eq(painel["piso"], (object?)"classe", "piso gravado");
            t.Eq(painel["transparencia_tipo"], (object?)"alpha", "tipo da transparencia");
            t.Eq(painel["assinante"], (object?)"Foo Ltd", "assinante");
            t.Eq(painel["lista"], (object?)FalseAlarmRules.ListedUnsignedText, "lista sem assinatura");
            t.Eq(painel["assinante_confere"], (object?)false, "assinante nao confere");
            t.Eq(painel["acima_do_jogo"], (object?)true, "acima do jogo");
            t.Eq(painel["click_through_fonte"], (object?)"nao", "fonte do clique");
            t.True(((string)painel["pontos"]!).StartsWith("classe_menu:+3"), "pontos no painel");
            t.Eq(f.Data["nota"], (object)$"{PanelRules.Score(evFull)}/10", "nota de antes");
            var json = System.Text.Json.JsonSerializer.Serialize(f);
            t.True(json.Contains("\"painel\":{") && json.Contains("\"piso\":\"classe\""), "painel vira objeto no JSON");
            var semPiso = PanelRules.PanelData(esp, null);
            t.False(semPiso.ContainsKey("piso") || semPiso.ContainsKey("lista") || semPiso.ContainsKey("assinante_confere"), "nulos nao vao");
        }

        // ------------------------------------------------------------- (I) PanelTracker
        t.Group("R18+: PanelTracker com pid reaproveitado e poda");
        var now = new DateTime(2026, 12, 4, 22, 0, 0, DateTimeKind.Utc);
        var tr = new PanelTracker();
        long t1 = 638_000_000_000_000_000, t2 = 638_000_000_100_000_000;
        tr.Update(new[] { (4242, t1, "Menu", "a") }, now);
        tr.Update(Array.Empty<(int, long, string, string)>(), now.AddSeconds(30));
        tr.Update(new[] { (4242, t2, "Menu", "b") }, now.AddSeconds(60));
        t.Eq(tr.State(4242, t2, "Menu"), (false, 1, 1), "pid reaproveitado por outro processo: janela nova");
        var tr2 = new PanelTracker();
        tr2.Update(new[] { (4242, t1, "Menu", "a") }, now);
        tr2.Update(Array.Empty<(int, long, string, string)>(), now.AddSeconds(30));
        tr2.Update(new[] { (4242, t1, "Menu", "b") }, now.AddSeconds(60));
        t.Eq(tr2.State(4242, t1, "Menu").Reopened, true, "mesmo processo voltou: reabriu");
        t.Eq(PanelTracker.Key(7, "C"), PanelTracker.Key(7, 0, "C"), "chave antiga = inicio 0");

        var tp = new PanelTracker();
        tp.Update(new[] { (1, 0L, "Velha", "") }, now.AddHours(-7));
        tp.Update(new[] { (2, 0L, "Recente", "") }, now.AddHours(-5));
        tp.Update(new[] { (3, 0L, "Presente", "") }, now.AddHours(-8));
        tp.Update(new[] { (3, 0L, "Presente", "") }, now);
        t.Eq(tp.State(1, 0, "Velha"), (false, 0, 0), "ausente ha 7 h: saiu da memoria");
        t.Eq(tp.State(2, 0, "Recente").Appearances, 1, "ausente ha 5 h: fica (reabriu de partida longa nao se perde)");
        t.Eq(tp.State(3, 0, "Presente").ScansSeen, 2, "presente nunca sai");

        var tl = new PanelTracker();
        tl.Update(Enumerable.Range(1, 2100).Select(i => (i, 0L, "C", "")), now);
        tl.Update(new[] { (99999, 0L, "Viva", "") }, now.AddMinutes(1));
        t.True(tl.Count <= PanelTracker.MaxEntries, $"teto de {PanelTracker.MaxEntries} entradas ({tl.Count})");
        t.Eq(tl.State(99999, 0, "Viva").Appearances, 1, "a presente continua la mesmo acima do teto");
        t.Eq(PanelTracker.MaxEntries, 2000, "teto 2000");
        t.Eq(PanelTracker.PruneAfter, TimeSpan.FromHours(6), "poda em 6 h");
    }
}