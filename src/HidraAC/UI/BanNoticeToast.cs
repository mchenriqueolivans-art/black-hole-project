using System.Drawing;
using System.Drawing.Drawing2D;
using System.Media;
using System.Runtime.InteropServices;
using HidraAC.Core;

namespace HidraAC.UI;

/// <summary>
/// Aviso pequeno de banimento de OUTRO jogador (v1.10, app 1.8.0; dono, 2026-12-02): canto inferior direito do
/// monitor principal, por cima do jogo sem roubar o foco, com som, nome, motivo e o pedido para todos voltarem ao
/// Discord. Fecha sozinho em 10 s (ou no clique). Fica fora dos prints (afinidade de captura), como a cobertura.
/// Vermelho como a tela de banido.
/// </summary>
internal sealed class BanNoticeToast : Form
{
    private const int WS_EX_NOACTIVATE = 0x08000000, WS_EX_TOPMOST = 0x8, WS_EX_TOOLWINDOW = 0x80;
    private const int WM_MOUSEACTIVATE = 0x21, MA_NOACTIVATE = 3;
    private const uint SWP_NOSIZE = 0x1, SWP_NOMOVE = 0x2, SWP_NOACTIVATE = 0x10, SWP_SHOWWINDOW = 0x40;
    private static readonly IntPtr HWND_TOPMOST = new(-1);

    [DllImport("user32.dll")]
    private static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);

    [DllImport("user32.dll")]
    private static extern bool ShowWindow(IntPtr h, int cmd);

    [DllImport("user32.dll")]
    private static extern bool SetWindowDisplayAffinity(IntPtr h, uint affinity);

    internal const float LW = 380, LH = 176;
    private static readonly Color Red = ColorTranslator.FromHtml("#FF3344");
    private static readonly Color RedDeep = ColorTranslator.FromHtml("#7A0A14");
    private static readonly Color Panel = ColorTranslator.FromHtml("#0E0608");

    private static BanNoticeToast? _current;

    private readonly BanNotice _notice;
    private readonly float _s;
    private readonly long _start = Environment.TickCount64;
    private readonly long _durationMs;
    private readonly System.Windows.Forms.Timer _timer = new() { Interval = 33 };
    private readonly bool _preview;

    /// <summary>Mostra o aviso (chamar na thread da tela). Um novo substitui o anterior.</summary>
    public static void Show(BanNotice notice)
    {
        if (BanLock.Active) return; // este PC esta na propria tela de banido
        try
        {
            _current?.CloseNow();
            var t = new BanNoticeToast(notice, preview: false);
            _current = t;
            t.ShowNoActivate();
            Chime.Play();
        }
        catch (Exception ex)
        {
            UiErrors.Report("BanNoticeToast.Show", ex);
        }
    }

    internal BanNoticeToast(BanNotice notice, bool preview, float? scale = null, int seconds = BanNoticeRules.ShowSeconds)
    {
        _notice = notice;
        _preview = preview;
        _durationMs = seconds * 1000L;
        SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint, true);
        AutoScaleMode = AutoScaleMode.None;
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.Manual;
        ShowInTaskbar = false;
        BackColor = Color.Black;
        Text = "Hidra AC";
        var work = (Screen.PrimaryScreen ?? Screen.AllScreens[0]).WorkingArea;
        var dpi = scale ?? Math.Max(1f, DpiOf(work) / 96f);
        // nunca mais largo que 40% da tela (notebook pequeno)
        _s = Math.Min(dpi, work.Width * 0.4f / LW);
        var size = new Size((int)Math.Round(LW * _s), (int)Math.Round(LH * _s));
        var margin = (int)Math.Round(16 * _s);
        Bounds = new Rectangle(work.Right - margin - size.Width, work.Bottom - margin - size.Height, size.Width, size.Height);
        Region = RoundRegion(size, 14 * _s);
        _timer.Tick += (_, _) => OnTick();
        Click += (_, _) => CloseNow();
    }

    private static int DpiOf(Rectangle work)
    {
        try
        {
            using var g = Graphics.FromHwnd(IntPtr.Zero);
            return (int)g.DpiX;
        }
        catch
        {
            return 96;
        }
    }

    private static Region RoundRegion(Size size, float r)
    {
        using var p = Draw.RoundRect(new RectangleF(0, 0, size.Width, size.Height), r);
        return new Region(p);
    }

    protected override bool ShowWithoutActivation => true;

    protected override CreateParams CreateParams
    {
        get
        {
            var cp = base.CreateParams;
            cp.ExStyle |= WS_EX_NOACTIVATE | WS_EX_TOPMOST | WS_EX_TOOLWINDOW;
            return cp;
        }
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == WM_MOUSEACTIVATE)
        {
            m.Result = (IntPtr)MA_NOACTIVATE; // clicar no aviso nao tira o foco do jogo
            return;
        }
        base.WndProc(ref m);
    }

    private void ShowNoActivate()
    {
        Opacity = 0;
        _ = Handle;
        // fora dos prints e das gravacoes de tela (Windows 10 2004+); se falhar, segue normal
        try { SetWindowDisplayAffinity(Handle, ProbeShield.WdaExcludeFromCapture); } catch { /* ignora */ }
        ShowWindow(Handle, 4 /* SW_SHOWNOACTIVATE */);
        SetWindowPos(Handle, HWND_TOPMOST, Left, Top, Width, Height, SWP_NOACTIVATE | SWP_SHOWWINDOW);
        _timer.Start();
    }

    private void OnTick()
    {
        var t = Environment.TickCount64 - _start;
        if (t >= _durationMs)
        {
            CloseNow();
            return;
        }
        // entra em 220 ms, sai nos ultimos 300 ms
        var fadeIn = Math.Clamp(t / 220.0, 0, 1);
        var fadeOut = Math.Clamp((_durationMs - t) / 300.0, 0, 1);
        Opacity = Math.Min(fadeIn, fadeOut) * 0.97;
        if (t % 1000 < 40) SetWindowPos(Handle, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
        Invalidate(Rectangle.Round(BarRect()));
    }

    private RectangleF BarRect() => new(16 * _s, (LH - 12) * _s, (LW - 32) * _s, 4 * _s);

    private void CloseNow()
    {
        _timer.Stop();
        if (ReferenceEquals(_current, this)) _current = null;
        if (!IsDisposed)
        {
            Close();
            Dispose();
        }
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        try
        {
            PaintToast(e.Graphics, _preview ? 0.35 : (Environment.TickCount64 - _start) / (double)_durationMs);
        }
        catch (Exception ex)
        {
            UiErrors.Report("BanNoticeToast.OnPaint", ex);
        }
    }

    internal void PaintToast(Graphics g, double elapsed)
    {
        float D(float v) => v * _s;
        Theme.HighQuality(g);
        var w = D(LW);
        var h = D(LH);
        var all = new RectangleF(0, 0, w, h);

        // fundo: quase preto com brilho vermelho vindo da esquerda
        using (var bg = new SolidBrush(Panel)) g.FillRectangle(bg, all);
        Draw.Glow(g, new PointF(D(30), D(40)), D(170), Red, 70);
        Draw.Glow(g, new PointF(w, h), D(160), RedDeep, 90);
        using (var edge = Draw.RoundRect(new RectangleF(D(0.75f), D(0.75f), w - D(1.5f), h - D(1.5f)), D(14)))
        using (var pen = new Pen(Theme.WithAlpha(Red, 170), Math.Max(1f, D(1.5f))))
            g.DrawPath(pen, edge);
        // faixa vermelha na esquerda
        using (var bar = new LinearGradientBrush(new RectangleF(0, 0, D(5), h), Red, RedDeep, LinearGradientMode.Vertical))
            g.FillRectangle(bar, 0, D(14), D(5), h - D(28));

        // selo com ✕
        var badge = new RectangleF(D(20), D(18), D(34), D(34));
        using (var b = new LinearGradientBrush(badge, Red, RedDeep, LinearGradientMode.ForwardDiagonal)) g.FillEllipse(b, badge);
        Draw.Text(g, "✕", Theme.Display(D(17)), Color.White, badge, StringAlignment.Center);

        Draw.Text(g, "HIDRA AC  ·  JOGADOR BANIDO", Theme.Display(D(11)), Theme.WithAlpha(Red, 255), new RectangleF(D(64), D(16), D(300), D(16)));
        Draw.Text(g, BanNoticeRules.Title(_notice), Theme.Display(D(19)), Color.White, new RectangleF(D(64), D(32), D(300), D(26)));
        Draw.Text(g, BanNoticeRules.Reason(_notice), Theme.Body(D(12.5f)), ColorTranslator.FromHtml("#D6D8DE"),
            new RectangleF(D(20), D(66), D(340), D(38)), StringAlignment.Near, StringAlignment.Near, wrap: true);

        // chamada para o Discord, em destaque
        var call = new RectangleF(D(16), D(108), D(348), D(42));
        using (var cp = Draw.RoundRect(call, D(10)))
        {
            using var cb = new SolidBrush(Theme.WithAlpha(Red, 34));
            g.FillPath(cb, cp);
            using var cpen = new Pen(Theme.WithAlpha(Red, 90), Math.Max(1f, D(1)));
            g.DrawPath(cpen, cp);
        }
        Draw.Text(g, BanNoticeRules.Call(_notice), Theme.Body(D(13), FontStyle.Bold), ColorTranslator.FromHtml("#FFD1D5"),
            RectangleF.Inflate(call, -D(10), 0), StringAlignment.Center, StringAlignment.Center, wrap: true);

        // tempo restante (barra que encolhe em 10 s)
        var track = BarRect();
        using (var tb = new SolidBrush(Theme.WithAlpha(Color.White, 22))) g.FillRectangle(tb, track);
        var left = (float)Math.Clamp(1 - elapsed, 0, 1);
        if (left > 0)
        {
            var fill = new RectangleF(track.X, track.Y, track.Width * left, track.Height);
            using var fb = new LinearGradientBrush(new RectangleF(track.X, track.Y, Math.Max(1, track.Width), track.Height), Red, ColorTranslator.FromHtml("#FF8A94"), LinearGradientMode.Horizontal);
            g.FillRectangle(fb, fill);
        }
    }

    /// <summary>So para previa em PNG.</summary>
    internal Bitmap RenderPreview()
    {
        var bmp = new Bitmap(Width, Height);
        using var g = Graphics.FromImage(bmp);
        PaintToast(g, 0.35);
        return bmp;
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) _timer.Dispose();
        base.Dispose(disposing);
    }
}

/// <summary>Som curto do aviso (dois toques subindo), gerado em memoria: nada de arquivo extra no exe.</summary>
internal static class Chime
{
    private static readonly Lazy<byte[]> Wav = new(() => Build());

    public static void Play()
    {
        try
        {
            var ms = new MemoryStream(Wav.Value, writable: false);
            var p = new SoundPlayer(ms);
            p.Play(); // assincrono; o stream fica com o player
        }
        catch (Exception ex)
        {
            Log.Warn("som do aviso", ex);
            try { SystemSounds.Exclamation.Play(); } catch { /* sem som */ }
        }
    }

    /// <summary>WAV 16 bits mono 44,1 kHz: 740 Hz e 1110 Hz (quinta acima), 150 ms cada, com envelope suave.</summary>
    internal static byte[] Build()
    {
        const int rate = 44100;
        var tones = new[] { (740.0, 0.15), (1110.0, 0.22) };
        var samples = new List<short>();
        foreach (var (freq, secs) in tones)
        {
            var n = (int)(rate * secs);
            for (var i = 0; i < n; i++)
            {
                var t = i / (double)rate;
                var attack = Math.Min(1, i / (rate * 0.008));
                var decay = Math.Exp(-t * 9);
                var v = (Math.Sin(2 * Math.PI * freq * t) + 0.25 * Math.Sin(4 * Math.PI * freq * t)) * attack * decay * 0.33;
                samples.Add((short)(Math.Clamp(v, -1, 1) * short.MaxValue));
            }
        }
        using var ms = new MemoryStream();
        using var w = new BinaryWriter(ms);
        var dataLen = samples.Count * 2;
        w.Write("RIFF"u8.ToArray());
        w.Write(36 + dataLen);
        w.Write("WAVE"u8.ToArray());
        w.Write("fmt "u8.ToArray());
        w.Write(16);
        w.Write((short)1);
        w.Write((short)1);
        w.Write(rate);
        w.Write(rate * 2);
        w.Write((short)2);
        w.Write((short)16);
        w.Write("data"u8.ToArray());
        w.Write(dataLen);
        foreach (var s in samples) w.Write(s);
        w.Flush();
        return ms.ToArray();
    }
}
