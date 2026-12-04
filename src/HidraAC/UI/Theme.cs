using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.Reflection;

namespace HidraAC.UI;

/// <summary>Cores e fontes da Hidra (preto, roxo e prata — o roxo do site; vermelho so na tela de banido).</summary>
internal static class Theme
{
    // Identidade Hidra 1.8.0 (dono, 2026-12-02): preto, paineis roxo-escuro, acento roxo (#7C3AED do site) e prata.
    // A tela de banido continua vermelha (arte propria em BanScreen); Danger segue vermelho para o estado "banido".
    public static readonly Color Background = ColorTranslator.FromHtml("#07060B");
    public static readonly Color Card = ColorTranslator.FromHtml("#100B1A");
    public static readonly Color CardBorder = Color.FromArgb(90, 124, 58, 237);
    public static readonly Color Accent = ColorTranslator.FromHtml("#7C3AED");
    public static readonly Color Accent2 = ColorTranslator.FromHtml("#A78BFA");
    public static readonly Color AccentDeep = ColorTranslator.FromHtml("#4C1D95");
    public static readonly Color Silver = ColorTranslator.FromHtml("#C9CDD6");
    public static readonly Color SilverLight = ColorTranslator.FromHtml("#F4F5F8");
    public static readonly Color Text = ColorTranslator.FromHtml("#F1F2F5");
    public static readonly Color Muted = ColorTranslator.FromHtml("#A3A8B4");
    public static readonly Color Faint = ColorTranslator.FromHtml("#6C707C");
    public static readonly Color Ok = ColorTranslator.FromHtml("#22C55E");
    public static readonly Color Danger = ColorTranslator.FromHtml("#FF3344");
    public static readonly Color Warn = ColorTranslator.FromHtml("#F59E0B");
    public static readonly Color Gray = ColorTranslator.FromHtml("#9CA3AF");
    public static readonly Color SwitchOff = ColorTranslator.FromHtml("#211A30");

    private static readonly Lazy<HashSet<string>> Installed = new(() =>
    {
        using var fonts = new InstalledFontCollection();
        return fonts.Families.Select(f => f.Name).ToHashSet(StringComparer.OrdinalIgnoreCase);
    });

    private static string Pick(params string[] names) => names.FirstOrDefault(n => Installed.Value.Contains(n)) ?? "Segoe UI";

    public static readonly string DisplayFamily = Pick("Segoe UI Variable Display", "Segoe UI Semibold", "Segoe UI");
    public static readonly string TextFamily = Pick("Segoe UI Variable Text", "Segoe UI");
    public static readonly string MonoFamily = Pick("Cascadia Mono", "Consolas");

    /// <summary>Fontes em pixels (o tamanho ja vem multiplicado pela escala de DPI).</summary>
    /// <summary>Fontes de DESENHO (cache estatico, nunca descartadas). Nao atribua a Control.Font: use FontCache.Owned.</summary>
    public static Font Display(float px, bool bold = true)
        => FontCache.Get(DisplayFamily, px, bold ? FontStyle.Bold : FontStyle.Regular);

    public static Font Body(float px, FontStyle style = FontStyle.Regular) => FontCache.Get(TextFamily, px, style);

    public static Font Mono(float px) => FontCache.Get(MonoFamily, px, FontStyle.Bold);

    public static void HighQuality(Graphics g)
    {
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.InterpolationMode = InterpolationMode.HighQualityBicubic;
        g.PixelOffsetMode = PixelOffsetMode.HighQuality;
        g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
        g.CompositingQuality = CompositingQuality.HighQuality;
    }

    public static Color WithAlpha(Color c, int a) => Color.FromArgb(Math.Clamp(a, 0, 255), c.R, c.G, c.B);
}

/// <summary>Imagens embutidas no exe.</summary>
internal static class Assets
{
    private static readonly Lazy<Bitmap> LogoImage = new(() =>
    {
        using var s = Open("HidraAC.logo.png");
        using var raw = new Bitmap(s);
        return Feather(raw);
    });

    /// <summary>Logo da Hidra (escudo + 3 cabecas + "HIDRA SECURITY").</summary>
    public static Image Logo => LogoImage.Value;

    private static readonly Lazy<Bitmap> EmblemImage = new(() =>
    {
        try
        {
            using var s = Open("HidraAC.emblem.png");
            using var raw = new Bitmap(s);
            return Feather(raw);
        }
        catch
        {
            return new Bitmap(LogoImage.Value);
        }
    });

    /// <summary>Emblema sem texto (escudo + 3 cabecas, 880x700): o desenho grande do painel.</summary>
    public static Image Emblem => EmblemImage.Value;

    /// <summary>O emblema embutido e o novo (com os olhos medidos em <see cref="EyeGlow.EmblemEyes"/>)?</summary>
    public static bool EmblemHasEyes => Emblem.Width == 880 && Emblem.Height == 700;

    private static readonly Lazy<Bitmap?> Icon256Image = new(() =>
    {
        try
        {
            using var s = Open("HidraAC.icon256.png");
            using var raw = new Bitmap(s);
            return new Bitmap(raw);
        }
        catch
        {
            return null;
        }
    });

    /// <summary>Arte do icone (emblema 256x256, fundo transparente); null se nao veio no exe.</summary>
    public static Image? Icon256 => Icon256Image.Value;

    /// <summary>
    /// Arte com fundo opaco (canto sem transparencia) ganha bordas que somem no preto, para nao aparecer um
    /// retangulo no fundo da janela. Arte ja transparente fica como esta.
    /// </summary>
    public static Bitmap Feather(Bitmap src)
    {
        var bmp = new Bitmap(src.Width, src.Height, PixelFormat.Format32bppArgb);
        using (var g = Graphics.FromImage(bmp)) g.DrawImage(src, 0, 0, src.Width, src.Height);
        if (bmp.GetPixel(0, 0).A < 250 && bmp.GetPixel(bmp.Width - 1, bmp.Height - 1).A < 250) return bmp;
        var band = Math.Max(1f, Math.Min(bmp.Width, bmp.Height) * 0.12f);
        var data = bmp.LockBits(new Rectangle(0, 0, bmp.Width, bmp.Height), ImageLockMode.ReadWrite, PixelFormat.Format32bppArgb);
        try
        {
            var row = new byte[bmp.Width * 4];
            for (var y = 0; y < bmp.Height; y++)
            {
                var ptr = data.Scan0 + y * data.Stride;
                System.Runtime.InteropServices.Marshal.Copy(ptr, row, 0, row.Length);
                var dy = Math.Min(y, bmp.Height - 1 - y);
                for (var x = 0; x < bmp.Width; x++)
                {
                    var d = Math.Min(dy, Math.Min(x, bmp.Width - 1 - x));
                    // fundo quase preto da arte vira transparente (o brilho vermelho fica, mais suave)
                    var bright = Math.Max(row[x * 4], Math.Max(row[x * 4 + 1], row[x * 4 + 2]));
                    var key = Math.Clamp((bright - 10) / 35f, 0f, 1f);
                    var f = d >= band ? 1f : d / band;
                    row[x * 4 + 3] = (byte)(row[x * 4 + 3] * key * f * f);
                }
                System.Runtime.InteropServices.Marshal.Copy(row, 0, ptr, row.Length);
            }
        }
        finally
        {
            bmp.UnlockBits(data);
        }
        return bmp;
    }

    public static Stream Open(string name)
        => Assembly.GetExecutingAssembly().GetManifestResourceStream(name)
           ?? throw new InvalidOperationException("recurso ausente: " + name);

    /// <summary>Icone do app no tamanho pedido (do hidra.ico embutido; se faltar, desenha na hora).</summary>
    public static Icon AppIcon(int size)
    {
        try
        {
            using var s = Open("HidraAC.hidra.ico");
            return new Icon(s, size, size);
        }
        catch
        {
            using var bmp = IconFactory.Render(size);
            return Icon.FromHandle(bmp.GetHicon());
        }
    }
}

/// <summary>Formas desenhadas com GDI+ (antialias).</summary>
internal static class Draw
{
    public static GraphicsPath RoundRect(RectangleF r, float radius)
    {
        var p = new GraphicsPath();
        var d = Math.Min(radius * 2, Math.Min(r.Width, r.Height));
        if (d <= 0.5f)
        {
            p.AddRectangle(r);
            return p;
        }
        p.AddArc(r.X, r.Y, d, d, 180, 90);
        p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
        p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
        p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
        p.CloseFigure();
        return p;
    }

    /// <summary>Escudo: topo levemente curvo, laterais retas e ponta embaixo.</summary>
    public static GraphicsPath Shield(RectangleF r)
    {
        float x = r.X, y = r.Y, w = r.Width, h = r.Height;
        var p = new GraphicsPath();
        p.AddBezier(x + w * 0.5f, y, x + w * 0.68f, y + h * 0.08f, x + w * 0.86f, y + h * 0.10f, x + w, y + h * 0.12f);
        p.AddLine(x + w, y + h * 0.12f, x + w, y + h * 0.50f);
        p.AddBezier(x + w, y + h * 0.50f, x + w, y + h * 0.78f, x + w * 0.72f, y + h * 0.92f, x + w * 0.5f, y + h);
        p.AddBezier(x + w * 0.5f, y + h, x + w * 0.28f, y + h * 0.92f, x, y + h * 0.78f, x, y + h * 0.50f);
        p.AddLine(x, y + h * 0.50f, x, y + h * 0.12f);
        p.AddBezier(x, y + h * 0.12f, x + w * 0.14f, y + h * 0.10f, x + w * 0.32f, y + h * 0.08f, x + w * 0.5f, y);
        p.CloseFigure();
        return p;
    }

    public static void Text(Graphics g, string text, Font font, Color color, RectangleF r,
        StringAlignment h = StringAlignment.Near, StringAlignment v = StringAlignment.Center, bool wrap = false)
    {
        using var fmt = new StringFormat
        {
            Alignment = h,
            LineAlignment = v,
            Trimming = StringTrimming.EllipsisCharacter,
            FormatFlags = wrap ? 0 : StringFormatFlags.NoWrap,
        };
        using var b = new SolidBrush(color);
        g.DrawString(text, font, b, r, fmt);
    }

    /// <summary>Texto com letras espacadas e gradiente horizontal (titulo "HIDRA AC").</summary>
    public static void SpacedGradientText(Graphics g, string text, Font font, PointF origin, float spacing, Color from, Color to)
    {
        using var fmt = (StringFormat)StringFormat.GenericTypographic.Clone();
        fmt.FormatFlags |= StringFormatFlags.MeasureTrailingSpaces;
        var widths = text.Select(c => g.MeasureString(c.ToString(), font, PointF.Empty, fmt).Width).ToArray();
        var total = widths.Sum() + spacing * (text.Length - 1);
        var height = font.GetHeight(g);
        using var brush = new LinearGradientBrush(new RectangleF(origin.X, origin.Y, Math.Max(1, total), height), from, to, LinearGradientMode.Horizontal);
        var x = origin.X;
        for (var i = 0; i < text.Length; i++)
        {
            g.DrawString(text[i].ToString(), font, brush, x, origin.Y, fmt);
            x += widths[i] + spacing;
        }
    }

    /// <summary>Brilho circular suave (centro colorido -> transparente).</summary>
    public static void Glow(Graphics g, PointF c, float radius, Color color, int alpha)
    {
        if (radius <= 1) return;
        using var path = new GraphicsPath();
        path.AddEllipse(c.X - radius, c.Y - radius, radius * 2, radius * 2);
        using var brush = new PathGradientBrush(path)
        {
            CenterColor = Theme.WithAlpha(color, alpha),
            SurroundColors = new[] { Theme.WithAlpha(color, 0) },
            CenterPoint = c,
        };
        g.FillPath(brush, path);
    }
}

/// <summary>Icone do app gerado da logo da Hidra.</summary>
internal static class IconFactory
{
    /// <summary>
    /// Icone a partir da logo da Hidra: em 48 px ou mais, a logo inteira; em 16-32 px, so o centro do escudo
    /// (cabecas + cadeado), porque o texto "HIDRA ANT CHEATER" fica ilegivel. Fundo escuro arredondado.
    /// </summary>
    public static Bitmap Render(int size)
    {
        if (Assets.Icon256 is { } art) return RenderEmblem(art, size);
        var bmp = new Bitmap(size, size, PixelFormat.Format32bppArgb);
        using var g = Graphics.FromImage(bmp);
        Theme.HighQuality(g);
        g.Clear(Color.Transparent);
        using (var tile = Draw.RoundRect(new RectangleF(0, 0, size, size), size * 0.2f))
        using (var fill = new SolidBrush(ColorTranslator.FromHtml("#0C0814")))
            g.FillPath(fill, tile);

        var logo = Assets.Logo;
        var src = SourceRect(logo.Size, size);
        var pad = size <= 32 ? 0f : size * 0.03f;
        var box = size - pad * 2;
        var s = Math.Min(box / src.Width, box / src.Height);
        var dest = new RectangleF((size - src.Width * s) / 2, (size - src.Height * s) / 2, src.Width * s, src.Height * s);
        g.DrawImage(logo, dest, src, GraphicsUnit.Pixel);
        return bmp;
    }

    /// <summary>
    /// Icone novo (dono, 2026-12-04): o emblema sem texto (assets/hidra-icon-256.png), sem fundo, aparado nas bordas
    /// vazias e reduzido em etapas de metade (fica nitido em 16/24 px).
    /// </summary>
    private static Bitmap RenderEmblem(Image art, int size)
    {
        var src = ContentBounds(art);
        if (size <= 32 && src.Width > src.Height)
        {
            // pequeno: quadrado do meio (cabeca central + escudo grandes; as pontas das cabecas laterais saem)
            var side = Math.Max(src.Height, src.Width * 0.82f);
            src = new RectangleF(src.X + (src.Width - side) / 2, src.Y, side, src.Height);
        }
        var pad = size <= 32 ? 0f : size * 0.02f;
        var box = size - pad * 2;
        var s = Math.Min(box / src.Width, box / src.Height);
        var w = src.Width * s;
        var h = src.Height * s;

        // reduz pela metade ate ficar perto do tamanho final (o bicubico do GDI+ borra muito em 256 -> 16 direto)
        Image cur = art;
        var curSrc = src;
        var owned = new List<Bitmap>();
        try
        {
            while (curSrc.Width * 0.5f > w * 1.05f && curSrc.Width > 8)
            {
                var nw = (int)Math.Ceiling(curSrc.Width / 2);
                var nh = (int)Math.Ceiling(curSrc.Height / 2);
                var half = new Bitmap(nw, nh, PixelFormat.Format32bppPArgb);
                using (var g = Graphics.FromImage(half))
                {
                    Theme.HighQuality(g);
                    g.Clear(Color.Transparent);
                    g.DrawImage(cur, new RectangleF(0, 0, nw, nh), curSrc, GraphicsUnit.Pixel);
                }
                owned.Add(half);
                cur = half;
                curSrc = new RectangleF(0, 0, nw, nh);
            }
            var bmp = new Bitmap(size, size, PixelFormat.Format32bppArgb);
            using (var g = Graphics.FromImage(bmp))
            {
                Theme.HighQuality(g);
                g.Clear(Color.Transparent);
                g.DrawImage(cur, new RectangleF((size - w) / 2, (size - h) / 2, w, h), curSrc, GraphicsUnit.Pixel);
            }
            return bmp;
        }
        finally
        {
            foreach (var b in owned) b.Dispose();
        }
    }

    /// <summary>Retangulo com conteudo (alfa &gt; 8) da arte, para o icone nao gastar pixels com borda vazia.</summary>
    internal static RectangleF ContentBounds(Image art)
    {
        using var bmp = new Bitmap(art);
        int minX = bmp.Width, minY = bmp.Height, maxX = -1, maxY = -1;
        var d = bmp.LockBits(new Rectangle(0, 0, bmp.Width, bmp.Height), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
        try
        {
            var row = new byte[bmp.Width * 4];
            for (var y = 0; y < bmp.Height; y++)
            {
                System.Runtime.InteropServices.Marshal.Copy(d.Scan0 + y * d.Stride, row, 0, row.Length);
                for (var x = 0; x < bmp.Width; x++)
                {
                    if (row[x * 4 + 3] <= 8) continue;
                    minX = Math.Min(minX, x);
                    maxX = Math.Max(maxX, x);
                    minY = Math.Min(minY, y);
                    maxY = Math.Max(maxY, y);
                }
            }
        }
        finally
        {
            bmp.UnlockBits(d);
        }
        return maxX < 0 ? new RectangleF(0, 0, art.Width, art.Height) : new RectangleF(minX, minY, maxX - minX + 1, maxY - minY + 1);
    }

    /// <summary>Parte da logo usada em cada tamanho (fracoes, servem para a logo nova em alta tambem).</summary>
    public static RectangleF SourceRect(Size logo, int iconSize)
    {
        if (iconSize > 32) return new RectangleF(0, 0, logo.Width, logo.Height);
        var side = Math.Min(logo.Width * 0.56f, logo.Height * 0.62f);
        return new RectangleF((logo.Width - side) / 2, logo.Height * 0.03f, side, side);
    }

    /// <summary>Grava um .ico com varios tamanhos (DIB 32 bits; 256 em PNG).</summary>
    public static void WriteIco(Stream output, IEnumerable<int> sizes)
    {
        var frames = new List<(int Size, byte[] Data)>();
        foreach (var size in sizes)
        {
            using var bmp = Render(size);
            frames.Add((size, size >= 256 ? Png(bmp) : Dib(bmp)));
        }
        using var w = new BinaryWriter(output, System.Text.Encoding.UTF8, leaveOpen: true);
        w.Write((ushort)0);
        w.Write((ushort)1);
        w.Write((ushort)frames.Count);
        var offset = 6 + 16 * frames.Count;
        foreach (var (size, data) in frames)
        {
            w.Write((byte)(size >= 256 ? 0 : size));
            w.Write((byte)(size >= 256 ? 0 : size));
            w.Write((byte)0);
            w.Write((byte)0);
            w.Write((ushort)1);
            w.Write((ushort)32);
            w.Write(data.Length);
            w.Write(offset);
            offset += data.Length;
        }
        foreach (var (_, data) in frames) w.Write(data);
    }

    private static byte[] Png(Bitmap bmp)
    {
        using var ms = new MemoryStream();
        bmp.Save(ms, ImageFormat.Png);
        return ms.ToArray();
    }

    private static byte[] Dib(Bitmap bmp)
    {
        int w = bmp.Width, h = bmp.Height;
        var maskStride = (w + 31) / 32 * 4;
        using var ms = new MemoryStream();
        using var bw = new BinaryWriter(ms);
        bw.Write(40);
        bw.Write(w);
        bw.Write(h * 2);
        bw.Write((ushort)1);
        bw.Write((ushort)32);
        bw.Write(0);
        bw.Write(w * h * 4 + maskStride * h);
        bw.Write(0);
        bw.Write(0);
        bw.Write(0);
        bw.Write(0);
        var data = bmp.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
        try
        {
            var row = new byte[w * 4];
            var mask = new byte[maskStride * h];
            for (var y = h - 1; y >= 0; y--)
            {
                System.Runtime.InteropServices.Marshal.Copy(data.Scan0 + y * data.Stride, row, 0, row.Length);
                bw.Write(row);
                var my = h - 1 - y;
                for (var x = 0; x < w; x++)
                    if (row[x * 4 + 3] == 0) mask[my * maskStride + x / 8] |= (byte)(0x80 >> (x % 8));
            }
            bw.Write(mask);
        }
        finally
        {
            bmp.UnlockBits(data);
        }
        return ms.ToArray();
    }
}
