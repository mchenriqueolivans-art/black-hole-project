using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;

namespace HidraAC.UI;

/// <summary>Um quadro da abertura: transparencia geral, escala da logo, nivel dos olhos, onda e halo.</summary>
internal readonly record struct SplashFrame(float Alpha, float Scale, float Eyes, float Ring, float Aura);

/// <summary>
/// Linha do tempo da abertura (dono, 2026-12-04), 2,5 s: a logo surge com fade e leve zoom, os 4 olhos acendem com
/// um clarao e uma onda roxa, pulsam e tudo some com fade. Conta pura (testavel e usada nas previas).
/// </summary>
internal static class SplashTimeline
{
    public const double Duration = 2.5;
    /// <summary>Comeco da saida: e aqui que a janela do app aparece.</summary>
    public const double ExitStart = 1.95;
    public const double EyesStart = 0.42;
    public const double EyesPeak = 0.82;
    /// <summary>Teto de seguranca: passou disso a abertura fecha de qualquer jeito.</summary>
    public const double HardLimit = 4.0;

    /// <summary>Momentos usados nas previas: inicio, olhos acendendo, pico e saida.</summary>
    public static readonly (string Name, double T)[] Keyframes =
    {
        ("1-inicio", 0.22), ("2-olhos-acendendo", 0.6), ("3-pico", EyesPeak), ("4-saida", 2.25),
    };

    public static SplashFrame At(double t)
    {
        t = Math.Clamp(t, 0, Duration);
        var appear = EaseOutCubic(t / 0.5);
        var alpha = appear;
        var scale = 0.9f + 0.1f * EaseOutCubic(t / 0.65);
        if (t > ExitStart)
        {
            var u = (t - ExitStart) / (Duration - ExitStart);
            alpha *= 1 - EaseInCubic(u);
            scale += 0.05f * EaseInCubic(u);
        }

        float eyes;
        if (t < EyesStart) eyes = 0;
        else if (t < EyesPeak) eyes = 1.3f * EaseOutCubic((t - EyesStart) / (EyesPeak - EyesStart));
        else if (t < 1.15) eyes = 1.3f - 0.4f * EaseInOut((t - EyesPeak) / (1.15 - EyesPeak));
        else eyes = 0.9f + 0.18f * (float)Math.Sin((t - 1.15) / 0.7 * Math.PI * 2);

        var ring = t is >= 0.62 and <= 1.5 ? (float)((t - 0.62) / (1.5 - 0.62)) : 0f;
        var aura = 0.55f + 0.45f * Math.Clamp(eyes / 1.3f, 0f, 1f);
        return new SplashFrame((float)Math.Clamp(alpha, 0, 1), scale, eyes, ring, aura);
    }

    private static float EaseOutCubic(double u)
    {
        u = Math.Clamp(u, 0, 1);
        return (float)(1 - Math.Pow(1 - u, 3));
    }

    private static float EaseInCubic(double u)
    {
        u = Math.Clamp(u, 0, 1);
        return (float)(u * u * u);
    }

    private static float EaseInOut(double u)
    {
        u = Math.Clamp(u, 0, 1);
        return (float)(u < 0.5 ? 4 * u * u * u : 1 - Math.Pow(-2 * u + 2, 3) / 2);
    }
}

/// <summary>Quando a abertura pode aparecer. Conta pura: os dados do Windows vem de <see cref="SplashWindow"/>.</summary>
internal static class SplashGate
{
    // SHQueryUserNotificationState: 5 = aceita avisos, 6 = primeira hora do usuario; 0 = nao deu para ler.
    // 1 (tela bloqueada/protetor), 2 (app em tela cheia), 3 (jogo D3D em tela cheia), 4 (apresentacao), 7 (app da Store em tela cheia): nao mostra.
    public static bool ShouldShow(bool userLaunch, bool gameDetected, int notificationState, bool foregroundFullscreen)
        => userLaunch && !gameDetected && !foregroundFullscreen && notificationState is 0 or 5 or 6;
}

/// <summary>
/// Desenha os quadros da abertura num bitmap quadrado pre-multiplicado (o fundo fica transparente de verdade).
/// A transparencia geral (fade) NAO entra aqui: vai no SourceConstantAlpha da janela em camadas (ou na previa).
/// </summary>
internal sealed class SplashRenderer : IDisposable
{
    /// <summary>Tamanho da logo em pixels logicos (96 DPI).</summary>
    public const float LogoLogical = 440f;
    private const float MaxScale = 1.06f;

    private readonly Bitmap _logo;      // logo ja reduzida (no tamanho maximo da animacao), PArgb
    private readonly Bitmap _aura;      // halo roxo, PArgb
    private readonly float _logoPx;
    private readonly bool _hasEyes;

    public int Size { get; }

    /// <param name="logo">Arte da logo (fica com quem chamou).</param>
    /// <param name="dpiScale">Escala do monitor (1 = 100%).</param>
    /// <param name="screen">Area do monitor, para a logo nunca passar de ~46% da menor medida.</param>
    public SplashRenderer(Image logo, float dpiScale, Size screen)
    {
        _logoPx = Math.Min(LogoLogical * Math.Max(0.5f, dpiScale), Math.Min(screen.Width, screen.Height) * 0.46f);
        _logoPx = Math.Max(64, _logoPx);
        Size = (int)Math.Ceiling(_logoPx * 1.55f);
        _hasEyes = logo.Width > 0 && Math.Abs(logo.Width - logo.Height) <= 2; // so a logo quadrada nova tem os olhos medidos

        var big = (int)Math.Ceiling(_logoPx * MaxScale);
        _logo = new Bitmap(big, big, PixelFormat.Format32bppPArgb);
        using (var g = Graphics.FromImage(_logo))
        {
            Theme.HighQuality(g);
            g.Clear(Color.Transparent);
            var s = Math.Min((float)big / logo.Width, (float)big / logo.Height);
            var w = logo.Width * s;
            var h = logo.Height * s;
            g.DrawImage(logo, (big - w) / 2, (big - h) / 2, w, h);
        }
        _aura = GlowArt.Aura(Size, Theme.Accent, 0.42f, 0.18f);
    }

    /// <summary>Desenha o quadro em <paramref name="target"/> (Size x Size, Format32bppPArgb).</summary>
    public void Render(Bitmap target, SplashFrame f)
    {
        using (var g = Graphics.FromImage(target))
        {
            g.CompositingMode = CompositingMode.SourceCopy;
            g.Clear(Color.Transparent);
            g.CompositingMode = CompositingMode.SourceOver;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            g.CompositingQuality = CompositingQuality.HighSpeed;

            // halo (com o nivel dos olhos)
            using (var ia = new ImageAttributes())
            {
                ia.SetColorMatrix(new ColorMatrix { Matrix33 = Math.Clamp(f.Aura, 0f, 1f) });
                g.DrawImage(_aura, new Rectangle(0, 0, Size, Size), 0, 0, _aura.Width, _aura.Height, GraphicsUnit.Pixel, ia);
            }

            // onda roxa saindo da logo quando os olhos acendem
            if (f.Ring > 0 && f.Ring < 1)
            {
                var c = Size / 2f;
                var rr = _logoPx * (0.3f + 0.42f * f.Ring);
                var a = (1 - f.Ring) * (1 - f.Ring);
                using var wide = new Pen(Color.FromArgb((int)(70 * a), 124, 58, 237), _logoPx * 0.035f);
                using var thin = new Pen(Color.FromArgb((int)(190 * a), 196, 160, 255), Math.Max(1.2f, _logoPx * 0.006f));
                g.DrawEllipse(wide, c - rr, c - rr, rr * 2, rr * 2);
                g.DrawEllipse(thin, c - rr, c - rr, rr * 2, rr * 2);
            }

            g.InterpolationMode = InterpolationMode.HighQualityBilinear;
            g.DrawImage(_logo, LogoRect(f));
        }
        if (_hasEyes) EyeGlow.Apply(target, Eyes(f), EyeGlow.LogoEyeRadius * LogoRect(f).Width, f.Eyes, GlowTint.Purple, streak: true);
    }

    public RectangleF LogoRect(SplashFrame f)
    {
        var w = _logoPx * f.Scale;
        return new RectangleF((Size - w) / 2, (Size - w) / 2, w, w);
    }

    public PointF[] Eyes(SplashFrame f)
    {
        var r = LogoRect(f);
        return EyeGlow.LogoEyes.Select(e => new PointF(r.X + e.X * r.Width, r.Y + e.Y * r.Height)).ToArray();
    }

    public void Dispose()
    {
        _logo.Dispose();
        _aura.Dispose();
    }
}
