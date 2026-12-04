using System.Drawing;
using System.Drawing.Imaging;

namespace HidraAC.UI;

/// <summary>Cores do brilho dos olhos: miolo quase branco, meio lilas e halo na cor do estado.</summary>
internal readonly record struct GlowTint(Color Core, Color Mid, Color Outer)
{
    public static readonly GlowTint Purple = new(Color.FromArgb(250, 244, 255), Color.FromArgb(196, 160, 255), Color.FromArgb(124, 58, 237));
    public static readonly GlowTint Red = new(Color.FromArgb(255, 238, 238), Color.FromArgb(255, 120, 130), Color.FromArgb(220, 30, 50));
    public static readonly GlowTint Amber = new(Color.FromArgb(255, 248, 230), Color.FromArgb(253, 200, 110), Color.FromArgb(245, 158, 11));
}

/// <summary>Halo suave (gaussiano) pre-desenhado, sem borda: no fundo claro nao aparece quadrado nenhum.</summary>
internal static class GlowArt
{
    /// <summary>Halo redondo de <paramref name="size"/> px na cor dada (pre-multiplicado, Format32bppPArgb).</summary>
    public static unsafe Bitmap Aura(int size, Color color, float wide, float core)
    {
        size = Math.Max(2, size);
        var bmp = new Bitmap(size, size, PixelFormat.Format32bppPArgb);
        var d = bmp.LockBits(new Rectangle(0, 0, size, size), ImageLockMode.WriteOnly, PixelFormat.Format32bppPArgb);
        try
        {
            var c = size / 2f;
            var sigma = size * 0.27f;
            var inv = 1f / (sigma * sigma);
            for (var y = 0; y < size; y++)
            {
                var row = (byte*)d.Scan0 + y * d.Stride;
                for (var x = 0; x < size; x++)
                {
                    float dx = x + 0.5f - c, dy = y + 0.5f - c;
                    var d2 = dx * dx + dy * dy;
                    var a = wide * MathF.Exp(-d2 * inv) + core * MathF.Exp(-d2 * inv * 4f);
                    var edge = Math.Clamp((c - MathF.Sqrt(d2)) / (size * 0.06f), 0f, 1f);
                    a = Math.Clamp(a * edge, 0f, 1f);
                    row[x * 4 + 0] = (byte)(color.B * a);
                    row[x * 4 + 1] = (byte)(color.G * a);
                    row[x * 4 + 2] = (byte)(color.R * a);
                    row[x * 4 + 3] = (byte)(255 * a);
                }
            }
        }
        finally
        {
            bmp.UnlockBits(d);
        }
        return bmp;
    }
}

/// <summary>
/// Olhos da Hidra acesos: brilho ADITIVO (soma luz) direto nos pixels de um bitmap 32 bits pre-multiplicado
/// (Format32bppPArgb), com miolo, halo e um risco horizontal fino de lente. Nivel 0 = olhos apagados (escurece o
/// roxo da arte), 1 = aceso, acima de 1 = clarao. Usado na abertura (janela em camadas) e no emblema do painel.
/// </summary>
internal static class EyeGlow
{
    /// <summary>Olhos na arte de 1254x1254 (hidra-logo-sem-fundo.png), em fracao da largura/altura.</summary>
    public static readonly PointF[] LogoEyes =
    {
        new(580f / 1254, 277f / 1254), new(674f / 1254, 277f / 1254),
        new(287f / 1254, 365f / 1254), new(959f / 1254, 354f / 1254),
    };

    /// <summary>Raio do olho na logo (12 px em 1254), em fracao da largura.</summary>
    public const float LogoEyeRadius = 12f / 1254;

    /// <summary>Olhos no emblema sem texto (hidra-emblema.png, 880x700), medidos na arte.</summary>
    public static readonly PointF[] EmblemEyes =
    {
        new(395f / 880, 224f / 700), new(481f / 880, 228f / 700),
        new(104f / 880, 320f / 700), new(769f / 880, 322f / 700),
    };

    public const float EmblemEyeRadius = 11.5f / 880;

    /// <summary>Ate onde o brilho de um olho de raio r chega (para limitar o laco e as margens).</summary>
    public static float Reach(float r, bool streak) => Math.Max(r * 6.5f * 2.2f, streak ? r * 11f * 2.2f : 0f);

    public static void Apply(Bitmap pargb, IReadOnlyList<PointF> eyes, float r, float level, GlowTint tint, bool streak)
    {
        if (pargb.PixelFormat != PixelFormat.Format32bppPArgb) throw new ArgumentException("bitmap precisa ser 32bppPArgb");
        var data = pargb.LockBits(new Rectangle(0, 0, pargb.Width, pargb.Height), ImageLockMode.ReadWrite, PixelFormat.Format32bppPArgb);
        try
        {
            Apply(data, eyes, r, level, tint, streak);
        }
        finally
        {
            pargb.UnlockBits(data);
        }
    }

    public static unsafe void Apply(BitmapData d, IReadOnlyList<PointF> eyes, float r, float level, GlowTint tint, bool streak)
    {
        if (r <= 0.2f || eyes.Count == 0) return;
        level = Math.Clamp(level, 0f, 1.6f);
        var lit = Math.Clamp(level, 0f, 1f);
        float rc = r * 0.95f, rm = r * 2.4f, ro = r * 6.5f, rsx = r * 11f, rsy = Math.Max(0.6f, r * 0.42f), rd = r * 1.9f;
        float ic = 1f / (rc * rc), im = 1f / (rm * rm), io = 1f / (ro * ro), isx = 1f / (rsx * rsx), isy = 1f / (rsy * rsy), id = 1f / (rd * rd);
        var reach = Reach(r, streak);
        var dim = (1f - lit) * 0.85f;
        var stride = d.Stride;
        var bits = (byte*)d.Scan0;

        foreach (var e in eyes)
        {
            int x0 = Math.Max(0, (int)(e.X - reach)), x1 = Math.Min(d.Width - 1, (int)(e.X + reach) + 1);
            int y0 = Math.Max(0, (int)(e.Y - reach)), y1 = Math.Min(d.Height - 1, (int)(e.Y + reach) + 1);
            for (var y = y0; y <= y1; y++)
            {
                var dy = y + 0.5f - e.Y;
                var row = bits + y * stride;
                for (var x = x0; x <= x1; x++)
                {
                    var dx = x + 0.5f - e.X;
                    var d2 = dx * dx + dy * dy;
                    var p = row + x * 4;

                    // olho "apagado": escurece o roxo pintado na arte (so cor; a forma continua)
                    if (dim > 0)
                    {
                        var k = 1f - dim * MathF.Exp(-d2 * id);
                        p[0] = (byte)(p[0] * k);
                        p[1] = (byte)(p[1] * k);
                        p[2] = (byte)(p[2] * k);
                    }
                    if (level <= 0.001f) continue;

                    var fc = level * MathF.Exp(-d2 * ic);
                    var fm = level * 0.85f * MathF.Exp(-d2 * im);
                    var fo = level * 0.42f * MathF.Exp(-d2 * io);
                    var fs = streak ? level * 0.5f * MathF.Exp(-dx * dx * isx - dy * dy * isy) : 0f;
                    if (fc + fm + fo + fs < 0.002f) continue;

                    var addR = tint.Core.R * fc + tint.Mid.R * (fm + fs) + tint.Outer.R * fo;
                    var addG = tint.Core.G * fc + tint.Mid.G * (fm + fs) + tint.Outer.G * fo;
                    var addB = tint.Core.B * fc + tint.Mid.B * (fm + fs) + tint.Outer.B * fo;
                    var addA = 255f * (fc + fm * 0.9f + fo * 0.8f + fs * 0.85f);

                    var nb = Math.Min(255f, p[0] + addB);
                    var ng = Math.Min(255f, p[1] + addG);
                    var nr = Math.Min(255f, p[2] + addR);
                    var na = Math.Min(255f, p[3] + addA);
                    na = Math.Max(na, Math.Max(nr, Math.Max(ng, nb))); // pre-multiplicado: cor nunca passa do alfa
                    p[0] = (byte)nb;
                    p[1] = (byte)ng;
                    p[2] = (byte)nr;
                    p[3] = (byte)na;
                }
            }
        }
    }
}
