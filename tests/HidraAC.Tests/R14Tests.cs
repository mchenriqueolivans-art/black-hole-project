using System.Drawing;
using System.Text.Json;
using HidraAC.Core;
using HidraAC.UI;

/// <summary>Rodada 14 (1.8.0, protocolo v1.10): tema roxo, banido em tela cheia e aviso de banimento para os outros.</summary>
internal static class R14Tests
{
    public static void Run(T t)
    {
        t.Group("R14: aviso de banimento (v1.10)");
        var shown = new HashSet<long>();
        var n = new BanNotice { Id = 5, Name = "Caio", Reason = "Aimbot", Message = "Todos os jogadores: voltem ao Discord para a análise." };
        t.True(BanNoticeRules.ShouldShow(n, shown), "aviso novo: mostra");
        shown.Add(5);
        t.False(BanNoticeRules.ShouldShow(n, shown), "mesmo id: nao repete a cada sinal");
        t.False(BanNoticeRules.ShouldShow(null, shown), "sem aviso: nada");
        t.False(BanNoticeRules.ShouldShow(new BanNotice { Id = 0, Name = "X" }, shown), "id invalido: nada");
        t.False(BanNoticeRules.ShouldShow(new BanNotice { Id = 6, Name = " " }, shown), "sem nome: nada");
        t.Eq(BanNoticeRules.ShowSeconds, 10, "fica 10 s");
        t.Eq(BanNoticeRules.Reason(n), "Motivo: Aimbot", "motivo");
        t.Eq(BanNoticeRules.Reason(new BanNotice { Id = 1, Name = "a" }), "Motivo: não informado", "sem motivo");
        t.True(BanNoticeRules.Call(new BanNotice { Id = 1, Name = "a" }).Contains("Discord"), "sem mensagem: pede para voltar ao Discord");
        t.True(BanNoticeRules.Title(new BanNotice { Id = 1, Name = new string('x', 90) }).Length <= 40, "nome longo e cortado");
        t.False(BanNoticeRules.Reason(new BanNotice { Id = 1, Name = "a", Reason = "linha1\nlinha2" }).Contains('\n'), "quebra de linha vira espaco");

        var json = "{\"ok\":true,\"next_seconds\":10,\"command\":null,\"ban_notice\":{\"id\":7,\"name\":\"Caio\",\"reason\":\"Aimbot\",\"at\":\"2026-12-02T13:00:00.000Z\",\"message\":\"voltem ao Discord\"}}";
        var resp = JsonSerializer.Deserialize<HeartbeatResponse>(json, Json.Options);
        t.Eq(resp?.BanNotice?.Id ?? 0, 7L, "JSON do servidor: ban_notice.id");
        t.Eq(resp?.BanNotice?.Name, "Caio", "JSON do servidor: ban_notice.name");
        var old = JsonSerializer.Deserialize<HeartbeatResponse>("{\"ok\":true,\"next_seconds\":10}", Json.Options);
        t.True(old?.BanNotice is null, "servidor antigo: sem aviso");

        var wav = Chime.Build();
        t.True(wav.Length > 20000 && wav[0] == (byte)'R' && wav[8] == (byte)'W', "som do aviso: WAV valido");

        t.Group("R14: tela de banido em tela cheia");
        var img = new SizeF(BanArt.ImageSize.Width, BanArt.ImageSize.Height);
        foreach (var screen in new[] { new SizeF(1920, 1080), new SizeF(2560, 1080), new SizeF(1920, 1200), new SizeF(1600, 1200), new SizeF(3840, 2160) })
        {
            var c = BanArt.CoverFit(img, screen);
            var r = BanArt.Map(new RectangleF(0, 0, img.Width, img.Height), c);
            t.True(r.Left <= 0.5f && r.Top <= 0.5f && r.Right >= screen.Width - 0.5f && r.Bottom >= screen.Height - 0.5f,
                $"cover {screen.Width}x{screen.Height}: enche a tela inteira");
            var k = BanArt.Contain(img, screen);
            t.True(c.Scale >= k.Scale - 1e-4f, $"cover >= contain em {screen.Width}x{screen.Height}");
        }
        t.Eq(BanArt.CoverFit(img, new SizeF(0, 100)).Scale, 0f, "tela zerada: nao quebra");

        t.Group("R14: tema roxo");
        t.Eq(ColorTranslator.ToHtml(Theme.Accent), "#7C3AED", "acento = roxo do site");
        t.True(Theme.Danger.R > 200 && Theme.Danger.B < 100, "estado banido continua vermelho");
    }
}
