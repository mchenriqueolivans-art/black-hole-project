using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using HidraAC.Core;

namespace HidraAC.UI;

/// <summary>
/// Abertura (dono, 2026-12-04): a logo sem fundo no meio da tela, sem janela nem borda (janela em camadas com alfa
/// por pixel, UpdateLayeredWindow), os olhos acendendo e tudo sumindo em ~2,5 s. Nunca rouba o foco
/// (WS_EX_NOACTIVATE), clique ou Esc pulam, e fecha sozinha no teto de 4 s aconteca o que acontecer. So aparece
/// quando o usuario abre o app (nunca no inicio com o Windows) e nunca com jogo aberto ou algo em tela cheia.
/// A protecao nao espera por ela: o agente ja esta rodando; a abertura so atrasa a janela do app.
/// </summary>
internal sealed class SplashWindow : Form
{
    private const int WS_EX_LAYERED = 0x80000, WS_EX_TOOLWINDOW = 0x80, WS_EX_NOACTIVATE = 0x08000000, WS_EX_TOPMOST = 0x8;
    private const int WM_MOUSEACTIVATE = 0x21, MA_NOACTIVATE = 3;
    private const int ULW_ALPHA = 2;
    private const int VK_ESCAPE = 0x1B;

    private readonly Action _reveal;
    private readonly Stopwatch _clock = new();
    private readonly System.Windows.Forms.Timer _timer = new() { Interval = 15 };
    private SplashRenderer? _renderer;
    private Bitmap? _canvas;       // embrulha os bits da DIB (o que vai para a tela)
    private IntPtr _memDc, _dib, _oldBmp;
    private Point _origin;
    private bool _revealed, _finished;
    private double _skipAt = -1;
    private float _skipAlpha;

    /// <summary>Quantos quadros chegaram a tela (para o teste de fumaca).</summary>
    internal static int FramesShown;

    /// <summary>
    /// Toca a abertura se puder; <paramref name="reveal"/> (mostrar a janela do app) e chamado UMA vez: no comeco
    /// da saida, ao pular, ou na hora se a abertura nao puder aparecer ou der qualquer erro.
    /// </summary>
    public static void Play(bool userLaunch, bool gameDetected, Action reveal)
    {
        var once = Once(reveal);
        try
        {
            if (!SplashGate.ShouldShow(userLaunch, gameDetected, NotificationState(), ForegroundIsFullscreen()))
            {
                once();
                return;
            }
            var w = new SplashWindow(once);
            w.Start();
        }
        catch (Exception ex)
        {
            Log.Warn("abertura nao abriu", ex);
            once();
        }
    }

    private static Action Once(Action a)
    {
        var done = 0;
        return () =>
        {
            if (Interlocked.Exchange(ref done, 1) == 0) a();
        };
    }

    private SplashWindow(Action reveal)
    {
        _reveal = reveal;
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.Manual;
        Text = "Hidra AC";
        Cursor = Cursors.Hand;
        _timer.Tick += (_, _) => Frame();
    }

    protected override bool ShowWithoutActivation => true;

    protected override CreateParams CreateParams
    {
        get
        {
            var cp = base.CreateParams;
            cp.ExStyle |= WS_EX_LAYERED | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_TOPMOST;
            return cp;
        }
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == WM_MOUSEACTIVATE)
        {
            m.Result = (IntPtr)MA_NOACTIVATE; // clicar nao ativa nada (so pula)
            return;
        }
        base.WndProc(ref m);
    }

    private void Start()
    {
        var screen = Screen.PrimaryScreen ?? Screen.AllScreens[0];
        var area = screen.Bounds;
        var dpi = MonitorDpi(new Point(area.X + area.Width / 2, area.Y + area.Height / 2));

        using (var s = Assets.Open("HidraAC.logo.png"))
        using (var logo = new Bitmap(s))
            _renderer = new SplashRenderer(logo, dpi / 96f, area.Size);

        var size = _renderer.Size;
        _origin = new Point(area.X + (area.Width - size) / 2, area.Y + (area.Height - size) / 2);
        Bounds = new Rectangle(_origin, new Size(size, size));

        // DIB de cima para baixo, 32 bits pre-multiplicado: o GDI+ desenha direto nela
        var bmi = new BITMAPINFOHEADER { biSize = Marshal.SizeOf<BITMAPINFOHEADER>(), biWidth = size, biHeight = -size, biPlanes = 1, biBitCount = 32 };
        _memDc = CreateCompatibleDC(IntPtr.Zero);
        _dib = CreateDIBSection(_memDc, ref bmi, 0, out var bits, IntPtr.Zero, 0);
        if (_memDc == IntPtr.Zero || _dib == IntPtr.Zero || bits == IntPtr.Zero) throw new InvalidOperationException("DIB da abertura");
        _oldBmp = SelectObject(_memDc, _dib);
        _canvas = new Bitmap(size, size, size * 4, PixelFormat.Format32bppPArgb, bits);

        CreateHandle();
        Present(SplashTimeline.At(0), 0f); // primeiro quadro (transparente) antes de mostrar: sem piscar
        Show(); // ShowWithoutActivation: SW_SHOWNOACTIVATE
        _clock.Start();
        _timer.Start();
    }

    private void Frame()
    {
        if (_finished) return;
        try
        {
            var t = _clock.Elapsed.TotalSeconds;
            if (t >= SplashTimeline.HardLimit)
            {
                Finish();
                return;
            }
            if (_skipAt < 0 && (GetAsyncKeyState(VK_ESCAPE) & 0x8000) != 0) Skip();

            var f = SplashTimeline.At(t);
            var alpha = f.Alpha;
            if (_skipAt >= 0)
            {
                var u = (t - _skipAt) / 0.18;
                alpha = (float)(_skipAlpha * (1 - Math.Clamp(u, 0, 1)));
                if (u >= 1)
                {
                    Finish();
                    return;
                }
            }
            else if (t >= SplashTimeline.ExitStart && !_revealed)
            {
                _revealed = true;
                _reveal(); // a janela do app aparece enquanto a logo some
            }
            if (t >= SplashTimeline.Duration)
            {
                Finish();
                return;
            }
            Present(f, alpha);
        }
        catch (Exception ex)
        {
            Log.Warn("abertura: quadro falhou", ex);
            Finish();
        }
    }

    private void Present(SplashFrame f, float alpha)
    {
        _renderer!.Render(_canvas!, f);
        var blend = new BLENDFUNCTION { BlendOp = 0, BlendFlags = 0, SourceConstantAlpha = (byte)Math.Clamp(alpha * 255, 0, 255), AlphaFormat = 1 };
        var size = new SIZE { cx = _renderer.Size, cy = _renderer.Size };
        var src = new POINT();
        var dst = new POINT { x = _origin.X, y = _origin.Y };
        var screenDc = GetDC(IntPtr.Zero);
        try
        {
            if (UpdateLayeredWindow(Handle, screenDc, ref dst, ref size, _memDc, ref src, 0, ref blend, ULW_ALPHA)) FramesShown++;
        }
        finally
        {
            ReleaseDC(IntPtr.Zero, screenDc);
        }
    }

    private void Skip()
    {
        if (_skipAt >= 0 || _finished) return;
        _skipAt = _clock.Elapsed.TotalSeconds;
        _skipAlpha = SplashTimeline.At(_skipAt).Alpha;
        if (!_revealed)
        {
            _revealed = true;
            _reveal();
        }
    }

    protected override void OnMouseDown(MouseEventArgs e)
    {
        base.OnMouseDown(e);
        Skip();
    }

    private void Finish()
    {
        if (_finished) return;
        _finished = true;
        _timer.Stop();
        if (!_revealed)
        {
            _revealed = true;
            try { _reveal(); } catch (Exception ex) { Log.Warn("abertura: mostrar janela", ex); }
        }
        try
        {
            Close();
            if (!IsDisposed) Dispose();
        }
        catch
        {
            // ja fechando
        }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _timer.Dispose();
            _canvas?.Dispose();
            _renderer?.Dispose();
        }
        if (_memDc != IntPtr.Zero)
        {
            if (_oldBmp != IntPtr.Zero) SelectObject(_memDc, _oldBmp);
            DeleteDC(_memDc);
            _memDc = IntPtr.Zero;
        }
        if (_dib != IntPtr.Zero)
        {
            DeleteObject(_dib);
            _dib = IntPtr.Zero;
        }
        base.Dispose(disposing);
    }

    // ------------------------------------------------------------------ Windows

    /// <summary>SHQueryUserNotificationState (0 = nao deu para ler).</summary>
    private static int NotificationState()
    {
        try { return SHQueryUserNotificationState(out var s) == 0 ? s : 0; }
        catch { return 0; }
    }

    /// <summary>A janela da frente cobre o monitor inteiro (jogo/video em tela cheia)? A area de trabalho nao conta.</summary>
    private static bool ForegroundIsFullscreen()
    {
        try
        {
            var fg = GetForegroundWindow();
            if (fg == IntPtr.Zero || fg == GetShellWindow() || fg == GetDesktopWindow()) return false;
            var cls = new System.Text.StringBuilder(64);
            GetClassName(fg, cls, cls.Capacity);
            if (cls.ToString() is "Progman" or "WorkerW" or "Shell_TrayWnd") return false;
            if (!GetWindowRect(fg, out var r)) return false;
            var mon = MonitorFromWindow(fg, 2 /* MONITOR_DEFAULTTONEAREST */);
            var mi = new MONITORINFO { cbSize = Marshal.SizeOf<MONITORINFO>() };
            if (!GetMonitorInfo(mon, ref mi)) return false;
            return r.Left <= mi.rcMonitor.Left && r.Top <= mi.rcMonitor.Top && r.Right >= mi.rcMonitor.Right && r.Bottom >= mi.rcMonitor.Bottom;
        }
        catch
        {
            return false;
        }
    }

    private static int MonitorDpi(Point p)
    {
        try
        {
            var mon = MonitorFromPoint(new POINT { x = p.X, y = p.Y }, 2);
            if (GetDpiForMonitor(mon, 0 /* MDT_EFFECTIVE_DPI */, out var x, out _) == 0 && x >= 48) return (int)x;
        }
        catch
        {
            // Windows antigo
        }
        using var g = Graphics.FromHwnd(IntPtr.Zero);
        return (int)Math.Max(96, g.DpiX);
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct POINT { public int x, y; }

    [StructLayout(LayoutKind.Sequential)]
    private struct SIZE { public int cx, cy; }

    [StructLayout(LayoutKind.Sequential)]
    private struct RECT { public int Left, Top, Right, Bottom; }

    [StructLayout(LayoutKind.Sequential)]
    private struct MONITORINFO { public int cbSize; public RECT rcMonitor, rcWork; public uint dwFlags; }

    [StructLayout(LayoutKind.Sequential, Pack = 1)]
    private struct BLENDFUNCTION { public byte BlendOp, BlendFlags, SourceConstantAlpha, AlphaFormat; }

    [StructLayout(LayoutKind.Sequential)]
    private struct BITMAPINFOHEADER
    {
        public int biSize, biWidth, biHeight;
        public short biPlanes, biBitCount;
        public int biCompression, biSizeImage, biXPelsPerMeter, biYPelsPerMeter, biClrUsed, biClrImportant;
    }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool UpdateLayeredWindow(IntPtr hwnd, IntPtr hdcDst, ref POINT pptDst, ref SIZE psize, IntPtr hdcSrc, ref POINT pptSrc, int crKey, ref BLENDFUNCTION pblend, int dwFlags);

    [DllImport("user32.dll")] private static extern IntPtr GetDC(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern int ReleaseDC(IntPtr hwnd, IntPtr hdc);
    [DllImport("user32.dll")] private static extern short GetAsyncKeyState(int vk);
    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] private static extern IntPtr GetShellWindow();
    [DllImport("user32.dll")] private static extern IntPtr GetDesktopWindow();
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassName(IntPtr h, System.Text.StringBuilder s, int max);
    [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] private static extern IntPtr MonitorFromWindow(IntPtr h, uint flags);
    [DllImport("user32.dll")] private static extern IntPtr MonitorFromPoint(POINT p, uint flags);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern bool GetMonitorInfo(IntPtr mon, ref MONITORINFO mi);
    [DllImport("shcore.dll")] private static extern int GetDpiForMonitor(IntPtr mon, int type, out uint x, out uint y);
    [DllImport("shell32.dll")] private static extern int SHQueryUserNotificationState(out int state);
    [DllImport("gdi32.dll")] private static extern IntPtr CreateCompatibleDC(IntPtr hdc);
    [DllImport("gdi32.dll")] private static extern bool DeleteDC(IntPtr hdc);
    [DllImport("gdi32.dll")] private static extern IntPtr SelectObject(IntPtr hdc, IntPtr obj);
    [DllImport("gdi32.dll")] private static extern bool DeleteObject(IntPtr obj);
    [DllImport("gdi32.dll")] private static extern IntPtr CreateDIBSection(IntPtr hdc, ref BITMAPINFOHEADER bmi, uint usage, out IntPtr bits, IntPtr section, uint offset);
}
