using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;

namespace HidraAC.UI;

/// <summary>
/// Efeito de vidro (dono, 2026-12-04): fundo escuro com manchas de luz roxa bem desfocadas e placas de vidro
/// fosco por cima (o fundo desfocado atras, um veu claro, brilho no topo e borda de luz). E so pintura:
/// a janela nao fica transparente. Tudo pre-renderizado por tamanho; nada pesado a cada quadro.
/// </summary>
internal static class Glass
{
    /// <summary>Fundo: base quase preta + manchas de luz (coordenadas na grade logica 400x510).</summary>
    public static Bitmap Backdrop(Size size, float s)
    {
        var bmp = new Bitmap(size.Width, size.Height, PixelFormat.Format32bppPArgb);
        using (var g = Graphics.FromImage(bmp))
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.Clear(Theme.Background);
            Blob(g, s, 40, 110, 230, Color.FromArgb(150, 124, 58, 237));   // violeta (esquerda, alto)
            Blob(g, s, 370, 70, 190, Color.FromArgb(95, 79, 70, 229));     // indigo (direita, topo)
            Blob(g, s, 360, 440, 260, Color.FromArgb(170, 76, 29, 149));   // roxo fundo (direita, baixo)
            Blob(g, s, 30, 500, 170, Color.FromArgb(70, 162, 28, 175));    // magenta leve (canto)
            Blob(g, s, 200, 270, 150, Color.FromArgb(40, 167, 139, 250));  // lilas suave (centro)
        }
        var soft = Blur(bmp, Math.Max(2, (int)Math.Round(26 * s)));
        bmp.Dispose();
        Grain(soft, 5, 7);
        return soft;
    }

    private static void Blob(Graphics g, float s, float x, float y, float r, Color c)
    {
        var rect = new RectangleF((x - r) * s, (y - r) * s, r * 2 * s, r * 2 * s);
        using var path = new GraphicsPath();
        path.AddEllipse(rect);
        using var br = new PathGradientBrush(path)
        {
            CenterColor = c,
            SurroundColors = new[] { Color.FromArgb(0, c.R, c.G, c.B) },
            // queda suave (quase gaussiana) em vez de linear
            Blend = new Blend
            {
                Factors = new[] { 0f, 0.08f, 0.25f, 0.5f, 0.78f, 0.94f, 1f },
                Positions = new[] { 0f, 0.15f, 0.32f, 0.5f, 0.7f, 0.86f, 1f },
            },
        };
        g.FillPath(br, path);
    }

    /// <summary>
    /// Desfoque de verdade (3 passadas de caixa = quase gaussiano), em memoria: sem as faixas que o GDI+
    /// deixa ao ampliar imagem pequena. Feito uma vez por tamanho de janela.
    /// </summary>
    public static Bitmap Blur(Bitmap src, int radius)
    {
        radius = Math.Max(1, radius);
        var outBmp = new Bitmap(src.Width, src.Height, PixelFormat.Format32bppPArgb);
        using (var g = Graphics.FromImage(outBmp)) g.DrawImageUnscaled(src, 0, 0);
        var rect = new Rectangle(0, 0, outBmp.Width, outBmp.Height);
        var data = outBmp.LockBits(rect, ImageLockMode.ReadWrite, PixelFormat.Format32bppPArgb);
        try
        {
            int w = data.Width, h = data.Height, stride = data.Stride;
            var px = new byte[stride * h];
            System.Runtime.InteropServices.Marshal.Copy(data.Scan0, px, 0, px.Length);
            var tmp = new byte[px.Length];
            for (var pass = 0; pass < 3; pass++)
            {
                BoxH(px, tmp, w, h, stride, radius);
                BoxV(tmp, px, w, h, stride, radius);
            }
            System.Runtime.InteropServices.Marshal.Copy(px, 0, data.Scan0, px.Length);
        }
        finally { outBmp.UnlockBits(data); }
        return outBmp;
    }

    private static void BoxH(byte[] src, byte[] dst, int w, int h, int stride, int r)
    {
        var span = r * 2 + 1;
        for (var y = 0; y < h; y++)
        {
            var row = y * stride;
            for (var c = 0; c < 4; c++)
            {
                var sum = 0;
                for (var i = -r; i <= r; i++) sum += src[row + Math.Clamp(i, 0, w - 1) * 4 + c];
                for (var x = 0; x < w; x++)
                {
                    dst[row + x * 4 + c] = (byte)((sum + span / 2) / span);
                    sum += src[row + Math.Min(x + r + 1, w - 1) * 4 + c] - src[row + Math.Max(x - r, 0) * 4 + c];
                }
            }
        }
    }

    private static void BoxV(byte[] src, byte[] dst, int w, int h, int stride, int r)
    {
        var span = r * 2 + 1;
        for (var x = 0; x < w; x++)
        {
            for (var c = 0; c < 4; c++)
            {
                var col = x * 4 + c;
                var sum = 0;
                for (var i = -r; i <= r; i++) sum += src[Math.Clamp(i, 0, h - 1) * stride + col];
                for (var y = 0; y < h; y++)
                {
                    dst[y * stride + col] = (byte)((sum + span / 2) / span);
                    sum += src[Math.Min(y + r + 1, h - 1) * stride + col] - src[Math.Max(y - r, 0) * stride + col];
                }
            }
        }
    }

    /// <summary>Ruido fino (semente fixa): tira as faixas do degrade e da a textura fosca.</summary>
    private static void Grain(Bitmap bmp, int amount, int seed)
    {
        var rect = new Rectangle(0, 0, bmp.Width, bmp.Height);
        var data = bmp.LockBits(rect, ImageLockMode.ReadWrite, PixelFormat.Format32bppPArgb);
        try
        {
            var bytes = new byte[data.Stride * data.Height];
            System.Runtime.InteropServices.Marshal.Copy(data.Scan0, bytes, 0, bytes.Length);
            var rnd = new Random(seed);
            for (var y = 0; y < data.Height; y++)
            {
                var row = y * data.Stride;
                for (var x = 0; x < data.Width; x++)
                {
                    var i = row + x * 4;
                    var n = rnd.Next(-amount, amount + 1);
                    bytes[i] = (byte)Math.Clamp(bytes[i] + n, 0, 255);
                    bytes[i + 1] = (byte)Math.Clamp(bytes[i + 1] + n, 0, 255);
                    bytes[i + 2] = (byte)Math.Clamp(bytes[i + 2] + n, 0, 255);
                }
            }
            System.Runtime.InteropServices.Marshal.Copy(bytes, 0, data.Scan0, bytes.Length);
        }
        finally { bmp.UnlockBits(data); }
    }

    /// <summary>
    /// Placa de vidro fosco: sombra suave, o fundo bem desfocado por dentro, veu claro, brilho no topo
    /// e borda de luz (mais forte em cima).
    /// </summary>
    public static void Panel(Graphics g, Bitmap frosted, RectangleF r, float radius, float s, int veil = 16, Color? edge = null, bool shadow = true)
    {
        if (shadow)
        {
            for (var i = 3; i >= 1; i--)
            {
                using var sp = Draw.RoundRect(RectangleF.Inflate(new RectangleF(r.X, r.Y + 6 * s, r.Width, r.Height), i * 3 * s, i * 3 * s), radius + i * 3 * s);
                using var sb = new SolidBrush(Color.FromArgb(22, 0, 0, 0));
                g.FillPath(sb, sp);
            }
        }

        using var path = Draw.RoundRect(r, radius);
        var state = g.Save();
        g.SetClip(path, CombineMode.Intersect);
        g.DrawImageUnscaled(frosted, 0, 0);
        // vidro fume: escurece e puxa para o roxo (no tema escuro, vidro claro demais vira cinza leitoso)
        using (var smoke = new SolidBrush(Color.FromArgb(135, 12, 8, 24))) g.FillPath(smoke, path);
        using (var v = new SolidBrush(Color.FromArgb(veil, 255, 255, 255))) g.FillPath(v, path);
        // brilho do topo (luz batendo no vidro)
        var sheenH = Math.Min(r.Height * 0.5f, 10 * s); // faixa curta: degrade longo e fraco vira listras de 8 bits
        using (var sheen = new LinearGradientBrush(new RectangleF(r.X, r.Y - 1, r.Width, sheenH + 2), Color.FromArgb(18, 255, 255, 255), Color.FromArgb(0, 255, 255, 255), LinearGradientMode.Vertical))
            g.FillRectangle(sheen, r.X, r.Y, r.Width, sheenH);
        g.Restore(state);

        // borda: luz forte em cima, sumindo para baixo (a cor do estado entra embaixo, se tiver)
        var bottom = edge ?? Color.FromArgb(255, 167, 139, 250);
        using var eb = new LinearGradientBrush(new RectangleF(r.X, r.Y - 1, r.Width, r.Height + 2), Color.FromArgb(90, 255, 255, 255), Theme.WithAlpha(bottom, edge is null ? 30 : 110), LinearGradientMode.Vertical);
        using var pen = new Pen(eb, Math.Max(1f, s));
        g.DrawPath(pen, path);
    }
}
