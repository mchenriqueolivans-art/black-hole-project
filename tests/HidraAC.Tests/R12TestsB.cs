using System.Drawing;
using System.Text.Json;
using HidraAC;
using HidraAC.Core;

/// <summary>Rodada 12, grupo B: teste de menu (foco, teclas, comparacao) e GAME_HANDLE_ACCESS.</summary>
internal static partial class R12Tests
{
    private static WindowSnap Snap(long h, int pid, string path, bool visible = true, uint aff = 0, string sig = "nenhuma")
        => new(h, pid, Path.GetFileName(path), "janela " + h, "X", visible, 0, aff, new Rectangle(0, 0, 400, 300), sig, path);

    private static void GroupB(T t)
    {
        t.Group("B11: menu_probe_keys so aceita teclas que nao escrevem");
        foreach (var k in new[] { "Insert", "Home", "End", "Delete", "PageUp", "PageDown", "F1", "F12", "RightShift", "RightCtrl", "RightAlt", "Pause", "ScrollLock" })
            t.True(MenuProbeRules.VirtualKey(k) is not null, $"{k} aceita");
        foreach (var k in new[] { "m", "W", "1", "0", "Tab", "CapsLock", "Numpad0", "LeftShift", "LeftCtrl", "Enter", "Space", "F13", "F24", "F1a", "Escape" })
            t.Eq(MenuProbeRules.VirtualKey(k), (ushort?)null, $"{k} recusada");
        t.Eq(MenuProbeRules.VirtualKey("pause"), (ushort?)0x13, "Pause = VK 0x13");
        t.Eq(MenuProbeRules.VirtualKey("ScrollLock"), (ushort?)0x91, "ScrollLock = VK 0x91");
        t.True(MenuProbeRules.IsExtended(0xA3) && MenuProbeRules.IsExtended(0xA5), "Ctrl/Alt da direita sao estendidas");
        var mixed = Policy.Parse("""{"menu_probe_keys":["m","1","Insert","t","F5","Enter"]}""");
        t.Eq(string.Join(",", mixed.MenuProbeKeys), "Insert,F5", "letras/numeros vindos do servidor sao descartados");
        t.Eq(string.Join(",", Policy.Parse("""{"menu_probe_keys":["a","b"]}""").MenuProbeKeys), string.Join(",", MenuProbeRules.DefaultKeys), "so letras = padrao seguro");

        t.Group("B11: tecla sem foco nao e apertada e vira info");
        var skip = KeyProbe.Skipped("Insert");
        t.True(skip.NoFocus && skip.NewWindows.Count == 0, "registro 'sem foco'");
        var allSkipped = MenuProbeRules.BuildFinding(new[] { KeyProbe.Skipped("Insert"), KeyProbe.Skipped("Home") }, "Jogo", DateTime.UtcNow);
        t.Eq(allSkipped.Severity, Severity.Info, "todas sem foco = MENU_PROBE info");
        t.True(allSkipped.Detail.Contains("sem foco"), "detail diz sem foco");
        var withSkip = MenuProbeRules.BuildFinding(new[] { KeyProbe.Skipped("Insert"), new KeyProbe("Home", new(), new(), 0, 0) }, null, DateTime.UtcNow);
        t.True(withSkip.Severity == Severity.Info && withSkip.Detail.Contains("sem foco: Insert"), "uma sem foco e outra sem nada = info com a lista");
        using (var doc = JsonDocument.Parse(JsonSerializer.Serialize(withSkip, Json.Options)))
        {
            var ks = doc.RootElement.GetProperty("data").GetProperty("keys");
            t.True(ks[0].GetProperty("sem_foco").GetBoolean() && !ks[1].GetProperty("sem_foco").GetBoolean(), "data.keys[].sem_foco");
        }
        var skippedWithWindow = new KeyProbe("Insert", new() { Snap(9, 900, @"C:\x\cheat.exe") }, new(), 50, 0, true);
        t.Eq(MenuProbeRules.Severity(new[] { skippedWithWindow }), Severity.Info, "tecla nao apertada nunca acusa");

        t.Group("B12: comparacao sem o jogo, o pai e a pasta do jogo");
        var fam = new GameFamily(100, 50, @"D:\Jogos\SuperHero");
        t.True(fam.Contains(100, @"D:\Jogos\SuperHero\game.exe"), "o jogo");
        t.True(fam.Contains(50, @"C:\Program Files\Steam\steam.exe"), "o pai confiavel");
        t.True(fam.Contains(77, @"D:\Jogos\SuperHero\bin\CrashReporter.exe"), "exe da pasta do jogo");
        t.False(fam.Contains(77, @"D:\Jogos\SuperHero2\menu.exe"), "pasta vizinha com nome parecido nao conta");
        t.False(fam.Contains(78, @"C:\Users\a\Downloads\loader.exe"), "outro processo conta");
        t.False(new GameFamily(100, 0, "").Contains(0, ""), "familia vazia nao engole pid 0");
        t.False(GameFamily.InDir(@"C:\x.exe", @"C:\"), "pasta raiz do disco nao vira 'pasta do jogo'");

        var before = new List<WindowSnap> { Snap(1, 100, @"D:\Jogos\SuperHero\game.exe", sig: "valida"), Snap(2, 300, @"C:\Apps\discord.exe", sig: "valida") };
        var after = new List<WindowSnap>
        {
            Snap(1, 100, @"D:\Jogos\SuperHero\game.exe", aff: 0x11),     // o jogo mudou (menu do proprio jogo)
            Snap(2, 300, @"C:\Apps\discord.exe", sig: "valida"),
            Snap(3, 100, @"D:\Jogos\SuperHero\game.exe"),                 // janela nova do jogo
            Snap(4, 50, @"C:\Program Files\Steam\steam.exe"),             // overlay do launcher
            Snap(5, 77, @"D:\Jogos\SuperHero\bin\helper.exe"),            // helper da pasta do jogo
        };
        var (a1, c1) = MenuProbeRules.Compare(MenuProbeRules.Foreign(before, fam), MenuProbeRules.Foreign(after, fam));
        t.True(a1.Count == 0 && c1.Count == 0, "so o jogo/pai/pasta mudaram: nada a comparar");
        t.Eq(MenuProbeRules.Severity(new[] { new KeyProbe("Insert", a1, c1, 0, 0) }), Severity.Info, "menu do proprio jogo nao e high");
        after.Add(Snap(6, 900, @"C:\Users\a\AppData\Local\Temp\x.exe"));
        var (a2, _) = MenuProbeRules.Compare(MenuProbeRules.Foreign(before, fam), MenuProbeRules.Foreign(after, fam));
        t.Eq(a2.Single().Pid, 900, "janela nova de OUTRO processo aparece");
        t.Eq(MenuProbeRules.Severity(new[] { new KeyProbe("Insert", a2, new(), 0, 0) }), Severity.High, "outro processo sem assinatura = high");
        t.Eq(MenuProbeRules.Severity(new[] { new KeyProbe("Insert", new(), new(), 12, 0.3) }), Severity.Medium, "so a imagem mudou e voltou = medium (nunca high)");

        t.Group("B12: pai do jogo so e familia com assinatura valida ou na pasta do jogo");
        var gs = new DateTime(2026, 12, 2, 10, 0, 0, DateTimeKind.Utc);
        t.Eq(GameFamily.TrustParent(50, @"C:\Program Files\Steam\steam.exe", "valida", @"D:\Jogos\X", gs.AddMinutes(-5), gs), 50, "Steam assinado = pai");
        t.Eq(GameFamily.TrustParent(51, @"D:\Jogos\X\Launcher.exe", "nenhuma", @"D:\Jogos\X", gs.AddMinutes(-1), gs), 51, "launcher da pasta do jogo = pai");
        t.Eq(GameFamily.TrustParent(52, @"C:\Users\a\Downloads\loader.exe", "nenhuma", @"D:\Jogos\X", gs.AddMinutes(-1), gs), 0, "loader sem assinatura que abriu o jogo continua sendo olhado");
        t.Eq(GameFamily.TrustParent(53, @"C:\Program Files\Steam\steam.exe", "valida", @"D:\Jogos\X", gs.AddMinutes(1), gs), 0, "pid reaproveitado (nasceu depois do jogo) nao e o pai");
        t.Eq(GameFamily.TrustParent(4, @"System", "valida", @"D:\Jogos\X"), 0, "System nao vira pai");
    }
}
