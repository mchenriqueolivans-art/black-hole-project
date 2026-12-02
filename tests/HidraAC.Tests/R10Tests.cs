using System.Drawing;
using System.Drawing.Imaging;
using System.Text.Json;
using HidraAC;
using HidraAC.Core;
using HidraAC.Platform;

/// <summary>Rodada 10: teste de menu (MENU_PROBE) e reforcos de janela.</summary>
internal static class R10Tests
{
    private static WindowSnap W(long h, bool visible = true, uint ex = 0, uint aff = 0, int w = 400, int hgt = 300, string sig = "valida", string cls = "X")
        => new(h, 100 + (int)h, "p" + h + ".exe", "janela " + h, cls, visible, ex, aff, new Rectangle(10, 10, w, hgt), sig);

    public static void Run(T t)
    {
        t.Group("Teste de menu: teclas");
        t.Eq(MenuProbeRules.VirtualKey("Insert"), (ushort?)0x2D, "Insert");
        t.Eq(MenuProbeRules.VirtualKey(" home "), (ushort?)0x24, "Home com espacos");
        t.Eq(MenuProbeRules.VirtualKey("END"), (ushort?)0x23, "END maiusculo");
        t.Eq(MenuProbeRules.VirtualKey("Delete"), (ushort?)0x2E, "Delete");
        t.Eq(MenuProbeRules.VirtualKey("F8"), (ushort?)0x77, "F8");
        t.Eq(MenuProbeRules.VirtualKey("f12"), (ushort?)0x7B, "f12");
        t.Eq(MenuProbeRules.VirtualKey("F25"), (ushort?)null, "F25 nao existe");
        t.Eq(MenuProbeRules.VirtualKey("RightShift"), (ushort?)0xA1, "RightShift");
        t.Eq(MenuProbeRules.VirtualKey("m"), (ushort?)null, "letra nao (rodada 12: escreveria no chat)");
        t.Eq(MenuProbeRules.VirtualKey("Ctrl+Alt+Del"), (ushort?)null, "combinacao nao e aceita");
        t.True(MenuProbeRules.IsExtended(0x2D) && MenuProbeRules.IsExtended(0x2E), "Insert/Delete sao estendidas");
        t.False(MenuProbeRules.IsExtended(0x77) || MenuProbeRules.IsExtended(0xA1), "F8/RightShift nao sao estendidas");

        t.Group("Teste de menu: politica menu_probe_keys");
        var def = Policy.Parse("{}");
        t.Eq(string.Join(",", def.MenuProbeKeys), "Insert,Home,End,Delete,F8,RightShift", "ausente = padrao");
        var custom = Policy.Parse("""{"menu_probe_keys":["F1","xyz","f1","Insert",""]}""");
        t.Eq(string.Join(",", custom.MenuProbeKeys), "F1,Insert", "so conhecidas e sem repetir");
        var bad = Policy.Parse("""{"menu_probe_keys":["???"]}""");
        t.Eq(bad.MenuProbeKeys.Count, 6, "so desconhecidas = padrao");
        var many = Policy.Parse("{\"menu_probe_keys\":[" + string.Join(",", Enumerable.Range(1, 20).Select(i => $"\"F{i}\"")) + "]}");
        t.Eq(many.MenuProbeKeys.Count, MenuProbeRules.MaxKeys, "no maximo 10 teclas");

        t.Group("Teste de menu: nota do print (X-AC-Note)");
        t.Eq(MenuProbeRules.Note("Insert"), "teste-menu: Insert", "nota com a tecla");
        t.Eq(PrintNote.Clean("teste-menu: <x>\r\n"), "teste-menu: -x-", "caracteres fora de [A-Za-z0-9_ :.-] viram -");
        t.Eq(PrintNote.Clean(new string('a', 60)).Length, 40, "no maximo 40");
        t.Eq(PrintNote.Clean("tela-preta"), "tela-preta", "nota antiga continua igual");

        t.Group("Teste de menu: comparar janelas");
        var before = new List<WindowSnap> { W(1), W(2), W(3, visible: false), W(4), W(5) };
        var after = new List<WindowSnap>
        {
            W(1),                                // igual
            W(2, w: 1200, hgt: 900),             // cresceu
            W(3, visible: true),                 // ficou visivel
            W(4, aff: 0x11),                     // escondeu da captura
            W(5, ex: 0x80000),                   // virou layered
            W(6, sig: "nenhuma", cls: "ImGui Platform"), // nova visivel
            W(7, visible: false),                // nova invisivel: ignora
        };
        var (added, changed) = MenuProbeRules.Compare(before, after);
        t.Eq(added.Count, 1, "uma janela nova visivel");
        t.Eq(added[0].Handle, 6L, "a nova e a 6");
        t.Eq(string.Join(",", changed.Select(c => c.Handle)), "2,3,4,5", "mudaram: tamanho, visivel, afinidade, layered");
        var (a2, c2) = MenuProbeRules.Compare(before, before);
        t.True(a2.Count == 0 && c2.Count == 0, "mesma lista = nada");
        var (a3, c3) = MenuProbeRules.Compare(before, new List<WindowSnap> { W(2, w: 405) });
        t.True(a3.Count == 0 && c3.Count == 0, "mudanca de ate 10 px nao conta; janela que sumiu nao conta");

        t.Group("Teste de menu: diferenca de imagem");
        var black = new byte[160 * 90 * 3];
        var same = (byte[])black.Clone();
        t.Eq(MenuProbeRules.DiffPercent(black, same), 0.0, "iguais = 0%");
        var tenPct = (byte[])black.Clone();
        for (var i = 0; i < 160 * 9; i++) tenPct[i * 3] = 200; // 10% dos pixels
        t.Eq(MenuProbeRules.DiffPercent(black, tenPct), 10.0, "10% dos pixels mudou");
        var noise = (byte[])black.Clone();
        for (var i = 0; i < noise.Length; i++) noise[i] = 20; // ruido abaixo da tolerancia (32)
        t.Eq(MenuProbeRules.DiffPercent(black, noise), 0.0, "ruido de compressao nao conta");
        t.Eq(MenuProbeRules.DiffPercent(black, new byte[3]), 0.0, "tamanhos diferentes = 0");

        // Miniatura de JPEG de verdade: quadrado claro em 25% da imagem aparece como ~25%
        byte[] Jpeg(bool box)
        {
            using var bmp = new Bitmap(320, 180);
            using (var g = Graphics.FromImage(bmp))
            {
                g.Clear(Color.Black);
                if (box) g.FillRectangle(Brushes.White, 0, 0, 160, 90);
            }
            using var ms = new MemoryStream();
            bmp.Save(ms, ImageFormat.Jpeg);
            return ms.ToArray();
        }
        var ta = MenuProber.Thumbnail(Jpeg(false));
        var tb = MenuProber.Thumbnail(Jpeg(true));
        t.Eq(ta.Length, 160 * 90 * 3, "miniatura 160 px de largura, altura proporcional");
        var pct = MenuProbeRules.DiffPercent(ta, tb);
        t.True(pct is > 22 and < 28, $"quadrado em 1/4 da tela ~25% ({pct}%)");
        var crop = MenuProber.Thumbnail(Jpeg(true), (0, 0, 0.5, 0.5));
        t.Eq(MenuProbeRules.DiffPercent(MenuProber.Thumbnail(Jpeg(false), (0, 0, 0.5, 0.5)), crop) > 90, true, "recorte do monitor do jogo: o quadrado vira quase tudo");

        t.Group("Teste de menu: area do jogo no print composto");
        var mons = new List<MonitorRect> { new(0, 0, 1920, 1080), new(1920, 0, 1920, 1080) };
        var area = MenuProbeRules.GameArea(mons, new MonitorRect(1920, 0, 1920, 1080));
        t.True(area is { } ar && Math.Abs(ar.X - 0.5) < 1e-9 && Math.Abs(ar.W - 0.5) < 1e-9 && ar.H == 1, "jogo no 2o monitor = metade direita");
        t.Eq(MenuProbeRules.GameArea(mons, new MonitorRect(5, 5, 10, 10)), null, "monitor desconhecido = imagem toda");

        t.Group("Teste de menu: severidade e dados");
        KeyProbe K(string k, List<WindowSnap>? n = null, List<WindowSnap>? c = null, double d = 0, double cd = 0) => new(k, n ?? new(), c ?? new(), d, cd);
        t.Eq(MenuProbeRules.Severity(new[] { K("Insert"), K("Home") }), Severity.Info, "nada apareceu = info");
        t.Eq(MenuProbeRules.Severity(new[] { K("Insert", n: new() { W(9, sig: "nenhuma") }) }), Severity.High, "janela nova sem assinatura = high");
        t.Eq(MenuProbeRules.Severity(new[] { K("Insert", n: new() { W(9) }) }), Severity.Info, "janela nova assinada = info");
        t.Eq(MenuProbeRules.Severity(new[] { K("Home", c: new() { W(9, aff: 0x11) }) }), Severity.High, "janela que escondeu da captura = high");
        t.Eq(MenuProbeRules.Severity(new[] { K("F8", d: 12, cd: 0.5) }), Severity.Medium, "tela mudou e voltou ao fechar = medium (rodada 12: pode ser menu do proprio jogo)");
        t.Eq(MenuProbeRules.Severity(new[] { K("F8", d: 12, cd: 11) }), Severity.Info, "tela mudou e nao voltou (cena do jogo) = info");
        t.Eq(MenuProbeRules.Severity(new[] { K("F8", d: 2, cd: 0) }), Severity.Info, "mudanca abaixo de 3% = info");

        var f = MenuProbeRules.BuildFinding(new[] { K("Insert", n: new() { W(9, sig: "nenhuma", cls: "ImGui Platform") }, d: 8, cd: 0.2), K("Home") }, "Super Hero", new DateTime(2026, 12, 2, 10, 0, 0, DateTimeKind.Utc));
        t.Eq(f.Code, "MENU_PROBE", "codigo MENU_PROBE");
        t.Eq(f.Severity, Severity.High, "achado high");
        t.True(f.Detail.Contains("Insert") && !f.Detail.Contains("Home"), "detail cita so a tecla que mostrou algo");
        var json = JsonSerializer.Serialize(f, Json.Options);
        using (var doc = JsonDocument.Parse(json))
        {
            var keys = doc.RootElement.GetProperty("data").GetProperty("keys");
            t.Eq(keys.GetArrayLength(), 2, "data.keys com as 2 teclas");
            var k0 = keys[0];
            t.Eq(k0.GetProperty("key").GetString(), "Insert", "data.keys[0].key");
            t.Eq(k0.GetProperty("new_windows")[0].GetProperty("classe").GetString(), "ImGui Platform", "new_windows com a classe");
            t.Eq(k0.GetProperty("new_windows")[0].GetProperty("assinatura").GetString(), "nenhuma", "new_windows com a assinatura");
            t.Eq(k0.GetProperty("diff_pct").GetDouble(), 8.0, "diff_pct");
            t.True(k0.TryGetProperty("changed_windows", out _), "changed_windows presente");
        }
        var nothing = MenuProbeRules.BuildFinding(new[] { K("Insert"), K("Home") }, null, DateTime.UtcNow);
        t.True(nothing.Severity == Severity.Info && nothing.Detail.StartsWith("nada apareceu"), "info \"nada apareceu\"");

        t.Group("Janelas: reforcos (OVERLAY_WINDOW / WINDOW_HIDDEN_FROM_CAPTURE)");
        t.True(WindowRulesV2.IsImGuiClass("ImGui Platform") && WindowRulesV2.IsImGuiClass("Dear ImGui Window") && WindowRulesV2.IsImGuiClass("GLFW30"), "classes ImGui/GLFW");
        t.False(WindowRulesV2.IsImGuiClass("Chrome_WidgetWin_1"), "Chrome nao e ImGui");
        t.True(WindowRulesV2.IsCefClass("CEF-OSC-WIDGET"), "CEF offscreen");
        t.Eq(WindowRulesV2.HiddenSeverity("valida", @"C:\Program Files\1Password\1Password.exe"), Severity.Medium, "assinado fora de Temp = medium");
        t.Eq(WindowRulesV2.HiddenSeverity("nenhuma", @"C:\Jogos\x.exe"), Severity.High, "sem assinatura = high");
        t.Eq(WindowRulesV2.HiddenSeverity("valida", @"C:\Users\a\AppData\Local\Temp\x.exe"), Severity.High, "em Temp = high");
        t.Eq(WindowRulesV2.HiddenSeverity("valida", @"C:\Users\a\Downloads\x.exe"), Severity.High, "em Downloads = high");

        t.Group("Janelas: um aviso por processo+classe a cada 30 min");
        var th = new WindowRulesV2.Throttle();
        var t0 = new DateTime(2026, 12, 2, 10, 0, 0, DateTimeKind.Utc);
        var made = 0;
        Finding Make() { made++; return Finding.Create("OVERLAY_WINDOW", "high", "x", "n" + made, t0); }
        var f1 = th.Gate("overlay", "a.exe", "GLFW30", t0, Make);
        var f2 = th.Gate("overlay", "a.exe", "GLFW30", t0.AddMinutes(10), Make);
        t.True(ReferenceEquals(f1, f2) && made == 1, "dentro de 30 min: o mesmo achado (nao reenvia, estado nao pisca)");
        th.Gate("overlay", "b.exe", "GLFW30", t0.AddMinutes(10), Make);
        t.Eq(made, 2, "outro processo = achado novo");
        th.Gate("hidden", "a.exe", "GLFW30", t0.AddMinutes(10), Make);
        t.Eq(made, 3, "outro codigo = achado novo");
        var f3 = th.Gate("overlay", "a.exe", "GLFW30", t0.AddMinutes(31), Make);
        t.True(!ReferenceEquals(f1, f3) && made == 4, "depois de 30 min: achado novo");
    }
}
