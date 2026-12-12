using System.Drawing;
using System.Drawing.Imaging;
using HidraAC.UI;

/// <summary>Visual novo (2026-12-04): abertura com a logo, olhos acesos, icone do emblema. Sem abrir janela.</summary>
internal static class VisualTests
{
    public static void Run(T t)
    {
        t.Group("Visual novo: linha do tempo da abertura");
        t.True(SplashTimeline.At(0).Alpha < 0.01f, "comeca invisivel");
        t.True(SplashTimeline.At(SplashTimeline.Duration).Alpha < 0.01f, "termina invisivel");
        t.True(SplashTimeline.At(1.3).Alpha > 0.99f, "no meio aparece inteira");
        t.True(SplashTimeline.At(0.1).Scale < 1f && SplashTimeline.At(1.3).Scale > 0.99f, "leve zoom na entrada");
        t.Eq(SplashTimeline.At(SplashTimeline.EyesStart - 0.05).Eyes, 0f, "olhos apagados antes de acender");
        t.True(SplashTimeline.At(SplashTimeline.EyesPeak).Eyes > 1.1f, "clarao no pico");
        var pulse = Enumerable.Range(0, 40).Select(i => SplashTimeline.At(1.2 + i * 0.02).Eyes).ToList();
        t.True(pulse.Max() - pulse.Min() > 0.2f && pulse.Min() > 0.6f, "olhos pulsam acesos");
        var total = SplashTimeline.Duration;
        t.True(total >= 2.2 && total <= 2.8, "dura ~2,5 s");
        t.True(SplashTimeline.ExitStart < SplashTimeline.Duration && SplashTimeline.HardLimit > SplashTimeline.Duration, "saida antes do fim; teto depois");
        t.True(SplashTimeline.Keyframes.Select(k => k.T).SequenceEqual(SplashTimeline.Keyframes.Select(k => k.T).OrderBy(x => x))
               && SplashTimeline.Keyframes.All(k => k.T > 0 && k.T < SplashTimeline.Duration), "quadros da previa em ordem e dentro da abertura");
        var a = Enumerable.Range(0, 251).Select(i => SplashTimeline.At(i * 0.01).Alpha).ToList();
        t.True(a.All(x => x is >= 0 and <= 1), "alfa sempre entre 0 e 1");

        t.Group("Visual novo: quando a abertura aparece");
        t.True(SplashGate.ShouldShow(true, false, 5, false), "usuario abriu, nada em tela cheia");
        t.True(SplashGate.ShouldShow(true, false, 0, false), "nao deu para ler o estado: mostra");
        t.True(SplashGate.ShouldShow(true, false, 6, false), "primeira hora do usuario");
        t.False(SplashGate.ShouldShow(false, false, 5, false), "inicio com o Windows: nunca");
        t.False(SplashGate.ShouldShow(true, true, 5, false), "jogo aberto: nunca");
        t.False(SplashGate.ShouldShow(true, false, 3, false), "jogo D3D em tela cheia");
        t.False(SplashGate.ShouldShow(true, false, 2, false), "app em tela cheia");
        t.False(SplashGate.ShouldShow(true, false, 4, false), "apresentacao");
        t.False(SplashGate.ShouldShow(true, false, 1, false), "tela bloqueada");
        t.False(SplashGate.ShouldShow(true, false, 7, false), "app da Store em tela cheia");
        t.False(SplashGate.ShouldShow(true, false, 5, true), "janela da frente cobre o monitor");

        t.Group("Visual novo: olhos e arte");
        t.Eq(EyeGlow.LogoEyes.Length, 1, "1 olho no dragao da logo");
        t.Eq(EyeGlow.EmblemEyes.Length, 1, "1 olho no dragao do emblema");
        t.True(EyeGlow.LogoEyes.Concat(EyeGlow.EmblemEyes).All(p => p.X is > 0 and < 1 && p.Y is > 0 and < 1), "olhos dentro da arte");
        t.True(Math.Abs(EyeGlow.LogoEyes[0].X * 512 - 123) < 0.5 && Math.Abs(EyeGlow.LogoEyes[0].Y * 512 - 230) < 0.5, "olho do dragao medido na arte (123,230 em 512)");

        using (var bmp = new Bitmap(80, 80, PixelFormat.Format32bppPArgb))
        {
            using (var g = Graphics.FromImage(bmp)) g.Clear(Color.Transparent);
            EyeGlow.Apply(bmp, new[] { new PointF(40, 40) }, 4, 1f, GlowTint.Purple, streak: true);
            t.True(bmp.GetPixel(40, 40).A > 200, "brilho acende no centro do olho (fundo transparente ganha alfa)");
            t.True(bmp.GetPixel(2, 2).A < 4, "longe do olho continua (quase) transparente");
            t.True(Premultiplied(bmp), "pre-multiplicado: cor nunca passa do alfa");
        }
        using (var bmp = new Bitmap(40, 40, PixelFormat.Format32bppPArgb))
        {
            using (var g = Graphics.FromImage(bmp)) g.Clear(Color.FromArgb(255, 160, 100, 240));
            var before = bmp.GetPixel(20, 20);
            EyeGlow.Apply(bmp, new[] { new PointF(20, 20) }, 4, 0f, GlowTint.Purple, streak: false);
            var after = bmp.GetPixel(20, 20);
            t.True(after.R < before.R * 0.5 && after.A == 255, "nivel 0 apaga o olho (escurece a cor, forma fica)");
        }

        t.Group("Visual novo: quadro da abertura sem fundo");
        using (var s = Assets.Open("HidraAC.logo.png"))
        using (var logo = new Bitmap(s))
        using (var r = new SplashRenderer(logo, 1f, new Size(1920, 1080)))
        using (var frame = new Bitmap(r.Size, r.Size, PixelFormat.Format32bppPArgb))
        {
            t.True(logo.Width == 512 && logo.Height == 512, "logo roxa 512x512 embutida (2026-12-12)");
            r.Render(frame, SplashTimeline.At(SplashTimeline.EyesPeak));
            t.True(frame.GetPixel(0, 0).A == 0 && frame.GetPixel(r.Size - 1, r.Size - 1).A == 0 && frame.GetPixel(r.Size - 1, 0).A == 0, "cantos 100% transparentes (sem janela/borda)");
            var eye = r.Eyes(SplashTimeline.At(SplashTimeline.EyesPeak))[0];
            t.True(frame.GetPixel((int)eye.X, (int)eye.Y).A > 230, "olho aceso no pico");
            t.True(Premultiplied(frame), "quadro pre-multiplicado valido para UpdateLayeredWindow");
            using var small = new SplashRenderer(logo, 1f, new Size(800, 600));
            t.True(small.LogoRect(SplashTimeline.At(1.3)).Width <= 600 * 0.47f, "tela pequena: a logo encolhe");
            using var hi = new SplashRenderer(logo, 2f, new Size(3840, 2160));
            t.True(hi.Size > r.Size * 1.8, "DPI 200%: tamanho em dobro");
        }

        t.Group("Visual novo: icone do emblema");
        foreach (var sz in new[] { 16, 24, 32, 48, 64, 256 })
        {
            using var ic = IconFactory.Render(sz);
            var filled = 0;
            for (var y = 0; y < sz; y++)
                for (var x = 0; x < sz; x++)
                    if (ic.GetPixel(x, y).A > 128) filled++;
            t.True(ic.Width == sz && filled > sz * sz / 5, $"icone {sz}px desenhado");
            t.True(ic.GetPixel(0, 0).A == 0 || sz <= 32, $"icone {sz}px sem fundo");
        }
        using (var s = Assets.Open("HidraAC.hidra.ico"))
        {
            var head = new byte[6];
            s.ReadExactly(head);
            var count = BitConverter.ToUInt16(head, 4);
            var sizes = new List<int>();
            for (var i = 0; i < count; i++)
            {
                var e = new byte[16];
                s.ReadExactly(e);
                sizes.Add(e[0] == 0 ? 256 : e[0]);
            }
            t.Eq(sizes.OrderBy(x => x).ToList(), new List<int> { 16, 24, 32, 48, 64, 256 }, "hidra.ico com 16, 24, 32, 48, 64 e 256");
        }
        using (var icon = Assets.AppIcon(16)) t.Eq(icon.Width, 16, "icone da bandeja 16");
    }

    private static bool Premultiplied(Bitmap bmp)
    {
        var d = bmp.LockBits(new Rectangle(0, 0, bmp.Width, bmp.Height), ImageLockMode.ReadOnly, PixelFormat.Format32bppPArgb);
        try
        {
            var row = new byte[bmp.Width * 4];
            for (var y = 0; y < bmp.Height; y++)
            {
                System.Runtime.InteropServices.Marshal.Copy(d.Scan0 + y * d.Stride, row, 0, row.Length);
                for (var x = 0; x < bmp.Width; x++)
                {
                    var a = row[x * 4 + 3];
                    if (row[x * 4] > a || row[x * 4 + 1] > a || row[x * 4 + 2] > a) return false;
                }
            }
            return true;
        }
        finally
        {
            bmp.UnlockBits(d);
        }
    }
}
