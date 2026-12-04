using System.Drawing;
using HidraAC.UI;

/// <summary>1.7.1: janela principal 20% menor, no canto inferior direito, cabendo em qualquer tela.</summary>
internal static class WindowPlacementTests
{
    private const float LW = 400, LH = 510; // visual novo (2026-12-04)

    public static void Run(T t)
    {
        t.Group("1.7.1: tamanho da janela");
        foreach (var (w, h, dpi) in new[] { (1920, 1040, 1.0f), (1920, 1032, 1.25f), (3840, 2100, 2.0f), (2560, 1400, 1.5f) })
        {
            var s = WindowPlacement.Scale(dpi, new Rectangle(0, 0, w, h), LW, LH, (int)(31 * dpi));
            t.True(Math.Abs(s - dpi * 0.8f) < 0.001f, $"{w}x{h} a {dpi * 100}%: 20% menor ({s})");
        }
        foreach (var (w, h, dpi) in new[] { (1366, 728, 1.0f), (1280, 680, 1.25f), (1536, 824, 1.5f) })
        {
            var chrome = (int)(31 * dpi);
            var s = WindowPlacement.Scale(dpi, new Rectangle(0, 0, w, h), LW, LH, chrome);
            t.True(LH * s + chrome <= h, $"{w}x{h} a {dpi * 100}%: cabe na altura ({LH * s + chrome})");
            t.True(LW * s <= w / 2f, $"{w}x{h}: no maximo metade da largura");
            t.True(s >= WindowPlacement.MinScale, $"{w}x{h}: nao fica ilegivel");
        }
        t.True(Math.Abs(WindowPlacement.Scale(1f, new Rectangle(0, 0, 800, 300), LW, LH, 31) - WindowPlacement.MinScale) < 0.001f,
            "tela minuscula: para no minimo legivel");

        t.Group("1.7.1: canto inferior direito");
        var p = WindowPlacement.Corner(new Rectangle(0, 0, 1920, 1032), new Size(350, 530), Padding.Empty, 1.25f);
        t.Eq(p.X, 1920 - 15 - 350, "barra embaixo: x colado na direita com folga");
        t.Eq(p.Y, 1032 - 15 - 530, "barra embaixo: y acima da barra de tarefas");

        var inset = new Padding(7, 0, 7, 7);
        var q = WindowPlacement.Corner(new Rectangle(0, 0, 1920, 1040), new Size(350, 530), inset, 1f);
        t.Eq(q.X + 350 - inset.Right, 1920 - 12, "borda invisivel: parte visivel a 12 px da direita");
        t.Eq(q.Y + 530 - inset.Bottom, 1040 - 12, "borda invisivel: parte visivel a 12 px de baixo");

        var m = WindowPlacement.Corner(new Rectangle(-1920, 48, 1920, 1032), new Size(336, 527), Padding.Empty, 1f);
        t.Eq(m.X, -12 - 336, "monitor com origem negativa: x certo");
        t.Eq(m.Y, 48 + 1032 - 12 - 527, "barra no topo: y certo");

        var big = WindowPlacement.Corner(new Rectangle(0, 40, 800, 300), new Size(300, 420), Padding.Empty, 1f);
        t.Eq(big.Y, 40, "janela maior que a tela: barra de titulo continua visivel");
    }
}
