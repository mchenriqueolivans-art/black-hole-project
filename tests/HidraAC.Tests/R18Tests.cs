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
        bool outsideTrust = true)
        => new(proc, path, sig, listedSigned, outsideTrust, coverage, inGameFamily, reopened, scansSeen)
        {
            Styles = new WindowStyles(exStyle, alpha, cloaked),
            WindowClass = cls,
            Title = title,
            Bounds = new System.Drawing.Rectangle(0, 0, 1920, 1080),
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
                t.True(!achados.Any(f => f.Code == FindingCodes.InputRegularity), "sem WM_INPUT nao ha cadencia: nada de INPUT_REGULARITY");
                mon.Dispose();
            }
        }
        t.True(FindingCodes.InputSecondDevice == "INPUT_SECOND_DEVICE" && FindingCodes.InputRegularity == "INPUT_REGULARITY",
            "codigos novos com nome de sempre");
    }
}