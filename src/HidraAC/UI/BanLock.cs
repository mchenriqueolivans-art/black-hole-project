using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.Runtime.InteropServices;
using HidraAC.Core;
using HidraAC.Platform;

namespace HidraAC.UI;

/// <summary>Desenho da tela de banimento: arte em "contain", cronometro ao vivo por cima do "00:40" da arte.</summary>
internal static class BanScreen
{
    private static readonly Lazy<Image> Art = new(() => Image.FromStream(Assets.Open("HidraAC.ban.jpg")));

    private static readonly Lazy<string> DigitFamily = new(() =>
    {
        using var fonts = new InstalledFontCollection();
        var names = fonts.Families.Select(f => f.Name).ToHashSet(StringComparer.OrdinalIgnoreCase);
        foreach (var n in new[] { "Bahnschrift", "Segoe UI Black", "Segoe UI" })
            if (names.Contains(n)) return n;
        return "Segoe UI";
    });

    public static (float Scale, float OffsetX, float OffsetY) Fit(Size size)
        => BanArt.Contain(new SizeF(BanArt.ImageSize.Width, BanArt.ImageSize.Height), new SizeF(size.Width, size.Height));

    /// <summary>Fundo: arte + area dos digitos apagada + rodape com o motivo (se couber).</summary>
    public static void PaintBackground(Graphics g, Size size, string? reason)
    {
        Theme.HighQuality(g);
        g.Clear(Color.Black);
        var c = Fit(size);
        var dest = BanArt.Map(new RectangleF(0, 0, BanArt.ImageSize.Width, BanArt.ImageSize.Height), c);
        g.DrawImage(Art.Value, dest);

        // Apaga o "00:40" da arte com o fundo escuro da caixa (mais vermelho embaixo, como o brilho original).
        var cover = BanArt.Map(BanArt.Cover, c);
        using (var brush = new LinearGradientBrush(cover, Color.Black, Color.Black, LinearGradientMode.Vertical))
        {
            brush.InterpolationColors = new ColorBlend
            {
                Colors = new[] { Color.FromArgb(10, 0, 0), Color.FromArgb(18, 1, 1), Color.FromArgb(24, 1, 1), Color.FromArgb(46, 0, 0) },
                Positions = new[] { 0f, 0.35f, 0.7f, 1f },
            };
            g.FillRectangle(brush, cover);
        }

        // Rodape: no espaco preto embaixo se couber; senao sobre a faixa escura do fim da arte.
        var text = BanArt.Footer(reason);
        var px = Math.Max(12f, dest.Height * 0.019f);
        using var font = new Font(Theme.TextFamily, px, FontStyle.Regular, GraphicsUnit.Pixel);
        var th = font.GetHeight(g);
        var letterbox = size.Height - dest.Bottom;
        RectangleF line;
        if (letterbox >= th + 12)
        {
            line = new RectangleF(dest.X, dest.Bottom + (letterbox - th) / 2, dest.Width, th + 2);
        }
        else
        {
            line = new RectangleF(dest.X, dest.Bottom - th - dest.Height * 0.014f, dest.Width, th + 2);
            using var back = new SolidBrush(Color.FromArgb(150, 0, 0, 0));
            var w = g.MeasureString(text, font).Width + px;
            g.FillRectangle(back, dest.X + (dest.Width - w) / 2, line.Y - 2, w, th + 6);
        }
        Draw.Text(g, text, font, ColorTranslator.FromHtml("#C9CDD6"), line, StringAlignment.Center);
    }

    /// <summary>Area (na tela) onde o cronometro e desenhado.</summary>
    public static RectangleF DigitsRect(Size size) => BanArt.Map(BanArt.Digits, Fit(size));

    /// <summary>Contagem ao vivo em vermelho com brilho, encaixada exatamente na caixa dos digitos da arte.</summary>
    public static void PaintDigits(Graphics g, Size size, double secondsLeft)
    {
        Theme.HighQuality(g);
        var box = DigitsRect(size);
        if (box.Width < 4 || box.Height < 4) return;
        using var path = new GraphicsPath();
        using (var family = new FontFamily(DigitFamily.Value))
            path.AddString(BanArt.Format(secondsLeft), family, (int)FontStyle.Bold, 100f, PointF.Empty, StringFormat.GenericTypographic);
        var b = path.GetBounds();
        if (b.Width <= 0 || b.Height <= 0) return;
        // Ocupa a mesma caixa dos digitos da arte (largura e altura) e inclina como o "00:40" original.
        const float shear = -0.14f;
        var slantW = b.Width + b.Height * Math.Abs(shear);
        var sx = box.Width / slantW;
        var sy = box.Height / b.Height;
        using (var m = new Matrix())
        {
            m.Translate(box.X, box.Y);
            m.Scale(sx, sy);
            m.Shear(shear, 0);
            m.Translate(-b.X, -b.Y);
            path.Transform(m);
        }
        var nb = path.GetBounds();
        using (var fix = new Matrix())
        {
            fix.Translate(box.X + (box.Width - nb.Width) / 2 - nb.X, box.Y + (box.Height - nb.Height) / 2 - nb.Y);
            path.Transform(fix);
        }
        var glow = Color.FromArgb(255, 40, 40);
        for (var i = 4; i >= 1; i--)
        {
            using var pen = new Pen(Color.FromArgb(22, glow), box.Height * 0.03f * i) { LineJoin = LineJoin.Round };
            g.DrawPath(pen, path);
        }
        using (var fill = new LinearGradientBrush(box, Color.FromArgb(255, 70, 70), Color.FromArgb(225, 18, 30), LinearGradientMode.Vertical))
            g.FillPath(fill, path);
    }

    public static void Paint(Graphics g, Size size, double secondsLeft, string? reason)
    {
        PaintBackground(g, size, reason);
        PaintDigits(g, size, secondsLeft);
    }
}

/// <summary>Uma janela preta, sem borda e por cima de tudo, cobrindo um monitor.</summary>
internal sealed class BanLockWindow : Form
{
    private readonly Func<double> _secondsLeft;
    private readonly string? _reason;
    private Bitmap? _background;
    private string _lastText = "";
    internal bool AllowClose;

    public BanLockWindow(Rectangle bounds, Func<double> secondsLeft, string? reason)
    {
        _secondsLeft = secondsLeft;
        _reason = reason;
        SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint, true);
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.Manual;
        Bounds = bounds;
        BackColor = Color.Black;
        ShowInTaskbar = false;
        TopMost = true;
        KeyPreview = true;
        Text = "Hidra AC";
    }

    protected override CreateParams CreateParams
    {
        get
        {
            var cp = base.CreateParams;
            cp.ExStyle |= 0x00000080 | 0x00000008; // WS_EX_TOOLWINDOW (fora do Alt+Tab) | WS_EX_TOPMOST
            return cp;
        }
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        try
        {
            PaintLock(e);
        }
        catch (Exception ex)
        {
            UiErrors.Report("BanLockWindow.OnPaint", ex);
            try { e.Graphics.Clear(Color.Black); } catch { /* ignora */ }
        }
    }

    private void PaintLock(PaintEventArgs e)
    {
        if (_background is null || _background.Size != ClientSize)
        {
            _background?.Dispose();
            _background = new Bitmap(Math.Max(1, ClientSize.Width), Math.Max(1, ClientSize.Height));
            using var bg = Graphics.FromImage(_background);
            BanScreen.PaintBackground(bg, ClientSize, _reason);
        }
        e.Graphics.DrawImageUnscaled(_background, 0, 0);
        BanScreen.PaintDigits(e.Graphics, ClientSize, _secondsLeft());
    }

    /// <summary>Redesenha so o cronometro quando o texto muda.</summary>
    public void TickRepaint()
    {
        var t = BanArt.Format(_secondsLeft());
        if (t == _lastText) return;
        _lastText = t;
        var r = BanScreen.DigitsRect(ClientSize);
        r.Inflate(r.Height * 0.4f, r.Height * 0.4f);
        Invalidate(Rectangle.Round(r));
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (!AllowClose && e.CloseReason == CloseReason.UserClosing) e.Cancel = true; // Alt+F4 nao fecha
        base.OnFormClosing(e);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) _background?.Dispose();
        base.Dispose(disposing);
    }
}

/// <summary>
/// Trava de 40 s depois de um banimento novo: janela em todos os monitores, BlockInput, hook de teclado que engole
/// tudo e cursor escondido/preso. A LIBERACAO E GARANTIDA: fim normal, timer independente de 45 s, finally e
/// saida do processo. BlockInput(false) so funciona na thread que bloqueou (a da tela): de outra thread o Release
/// pede para a tela soltar e, se a trava ainda existir 2 s depois, o processo e encerrado (o Windows solta tudo).
/// </summary>
internal sealed class BanLock
{
    private static BanLock? _current;
    private static bool _exitHooked;

    /// <summary>Encerrar o processo (trocavel so para teste).</summary>
    internal static Action KillProcess = () =>
    {
        Log.Error("trava de banimento nao soltou em 2 s: encerrando o Hidra para devolver mouse/teclado");
        System.Diagnostics.Process.GetCurrentProcess().Kill();
    };

    private uint _blockThreadId;
    private readonly bool _preview;
    private readonly long _endTick;
    private readonly List<BanLockWindow> _windows = new();
    private readonly System.Windows.Forms.Timer _ui = new() { Interval = 200 };
    private System.Threading.Timer? _safety;
    private readonly Native.LowLevelProc _hookProc;
    private IntPtr _hook;
    private int _released;
    private bool _cursorHidden;
    private readonly Action? _onDone;

    public static bool Active => _current is not null;

    private BanLock(bool preview, int seconds, Action? onDone)
    {
        _preview = preview;
        _onDone = onDone;
        _endTick = Environment.TickCount64 + seconds * 1000L;
        _hookProc = (n, w, l) => n >= 0 ? (IntPtr)1 : Native.CallNextHookEx(IntPtr.Zero, n, w, l); // engole todas as teclas
    }

    public double SecondsLeft => Math.Max(0, (_endTick - Environment.TickCount64) / 1000.0);

    /// <summary>Mostra a trava (chamar na thread da tela). preview = sem BlockInput/ClipCursor/hook.</summary>
    public static void Start(BanInfo ban, bool preview, int seconds = BanArt.LockSeconds, Action? onDone = null, Rectangle[]? boundsForTest = null)
    {
        if (_current is not null) return;
        seconds = Math.Min(seconds, BanArt.SafetySeconds - 1);
        var lk = new BanLock(preview, seconds, onDone);
        _current = lk;
        if (!_exitHooked)
        {
            _exitHooked = true;
            AppDomain.CurrentDomain.ProcessExit += (_, _) => _current?.NativeRelease();
            AppDomain.CurrentDomain.UnhandledException += (_, _) => _current?.NativeRelease();
        }
        try
        {
            lk.Begin(ban, boundsForTest);
        }
        catch (Exception ex)
        {
            Log.Error("trava de banimento falhou; liberando", ex);
            lk.Release();
        }
    }

    private void Begin(BanInfo ban, Rectangle[]? boundsForTest)
    {
        // Rede de seguranca independente da tela: em 45 s solta tudo, aconteca o que acontecer.
        _safety = new System.Threading.Timer(_ => Release(), null, TimeSpan.FromSeconds(BanArt.SafetySeconds), Timeout.InfiniteTimeSpan);

        foreach (var bounds in boundsForTest ?? Screen.AllScreens.Select(s => s.Bounds).ToArray())
        {
            var w = new BanLockWindow(bounds, () => SecondsLeft, ban.Reason);
            if (_preview) w.KeyDown += (_, e) => { if (e.KeyCode == Keys.Escape) Release(); };
            _windows.Add(w);
            w.Show();
        }

        if (!_preview)
        {
            _blockThreadId = Native.GetCurrentThreadId(); // so esta thread consegue chamar BlockInput(false)
            _hook = Native.SetWindowsHookExW(Native.WH_KEYBOARD_LL, _hookProc, Native.GetModuleHandleW(null), 0);
            if (!Native.BlockInput(true)) Log.Warn("BlockInput falhou (sem admin?) - segue com o hook de teclado");
            Cursor.Hide();
            _cursorHidden = true;
            ClipToFirstWindow();
        }
        Log.Info($"trava de banimento ligada ({(_preview ? "previa" : "real")}, {_windows.Count} monitor(es))");

        _ui.Tick += (_, _) => Tick();
        _ui.Start();
        Tick();
    }

    private void ClipToFirstWindow()
    {
        if (_windows.Count == 0) return;
        var b = _windows[0].Bounds;
        var r = new Native.RECT { Left = b.Left + b.Width / 2, Top = b.Top + b.Height / 2 };
        r.Right = r.Left + 1;
        r.Bottom = r.Top + 1;
        Native.ClipCursor(ref r);
    }

    private void Tick()
    {
        if (Volatile.Read(ref _released) == 1) return;
        if (SecondsLeft <= 0)
        {
            Release();
            return;
        }
        foreach (var w in _windows)
        {
            if (w.IsDisposed) continue;
            w.TopMost = true;
            w.TickRepaint();
        }
        if (!_preview && _windows.Count > 0 && !_windows[0].IsDisposed)
        {
            _windows[0].Activate();
            Native.SetForegroundWindow(_windows[0].Handle);
            ClipToFirstWindow();
        }
    }

    /// <summary>
    /// Solta mouse/teclado. Pode ser chamado de qualquer thread, quantas vezes for; o BlockInput(false) so tem efeito
    /// na thread que bloqueou (fora dela o vigia de 2 s do Release cobre).
    /// </summary>
    private void NativeRelease()
    {
        if (_blockThreadId == 0 || Native.GetCurrentThreadId() == _blockThreadId)
        {
            try { Native.BlockInput(false); } catch { /* ignora */ }
        }
        try { Native.ClipCursorFree(IntPtr.Zero); } catch { /* ignora */ }
        var h = Interlocked.Exchange(ref _hook, IntPtr.Zero);
        if (h != IntPtr.Zero)
        {
            try { Native.UnhookWindowsHookEx(h); } catch { /* ignora */ }
        }
    }

    private void Release()
    {
        NativeRelease();
        if (Interlocked.Exchange(ref _released, 1) == 1) return;
        _safety?.Dispose();
        // Trava real: se em 2 s a tela nao fechou (thread da tela presa), encerra o processo.
        if (!_preview) BanLockRules.StartKillWatchdog(() => ReferenceEquals(_current, this), () => KillProcess(), BanLockRules.KillAfter);
        var first = _windows.FirstOrDefault(w => !w.IsDisposed && w.IsHandleCreated);
        if (first is not null && first.InvokeRequired)
        {
            // Na thread da tela: BlockInput(false) la funciona.
            try { first.BeginInvoke(() => { NativeRelease(); CloseWindows(); }); }
            catch { /* tela fechando */ }
        }
        else
        {
            CloseWindows();
        }
    }

    private void CloseWindows()
    {
        try
        {
            _ui.Stop();
            _ui.Dispose();
            if (_cursorHidden)
            {
                Cursor.Show();
                _cursorHidden = false;
            }
            foreach (var w in _windows)
            {
                if (w.IsDisposed) continue;
                w.AllowClose = true;
                w.Close();
                w.Dispose();
            }
        }
        finally
        {
            NativeRelease();
            _current = null;
            Log.Info("trava de banimento liberada");
            try { _onDone?.Invoke(); } catch (Exception ex) { Log.Warn("depois da trava", ex); }
        }
    }
}
