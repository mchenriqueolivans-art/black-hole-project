using System.Drawing;
using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;
using HidraAC.Core;

namespace HidraAC.UI;

/// <summary>
/// Tela "Conectando o computador ao sistema..." que cobre o monitor do jogo durante o teste de menu (v1.9).
/// Nunca rouba o foco (WS_EX_NOACTIVATE, mostrada com SW_SHOWNOACTIVATE/SWP_NOACTIVATE: as teclas continuam indo
/// para o jogo) e fica FORA dos prints (WDA_EXCLUDEFROMCAPTURE): o print e a comparacao enxergam o que esta embaixo.
/// </summary>
internal sealed class ProbeCoverWindow : Form
{
    public const string Title = "Conectando o computador ao sistema...";
    public const string Subtitle = "Aguarde, isso leva só alguns segundos.";

    private const int WS_EX_NOACTIVATE = 0x08000000, WS_EX_TOPMOST = 0x8, WS_EX_TOOLWINDOW = 0x80;
    private const int WM_MOUSEACTIVATE = 0x21, MA_NOACTIVATE = 3, WM_DPICHANGED = 0x02E0;
    private const uint SWP_NOSIZE = 0x1, SWP_NOMOVE = 0x2, SWP_NOACTIVATE = 0x10, SWP_SHOWWINDOW = 0x40;
    private static readonly IntPtr HWND_TOPMOST = new(-1);

    [DllImport("user32.dll")]
    private static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);

    [DllImport("user32.dll")]
    private static extern bool ShowWindow(IntPtr h, int cmd);

    private readonly Rectangle _target;
    private readonly System.Windows.Forms.Timer _anim = new() { Interval = 33 };
    private readonly long _startTick = Environment.TickCount64;
    private readonly long _maxMs;
    private Bitmap? _background;
    private Bitmap? _logo;
    private int _ticks;

    /// <summary>Bateu o teto e saiu sozinha.</summary>
    public volatile bool TimedOut;

    public ProbeCoverWindow(Rectangle bounds, TimeSpan? max = null)
    {
        _target = bounds;
        _maxMs = (long)(max ?? ProbeShield.Max).TotalMilliseconds;
        SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint, true);
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.Manual;
        Bounds = bounds; // criada ja no monitor do jogo (DPI certo desde o inicio)
        BackColor = Theme.Background;
        ShowInTaskbar = false;
        Text = "Hidra AC";
        // Quase opaca: janela "layered" nao conta como oclusao total para o DWM (o jogo continua desenhando embaixo).
        Opacity = 0.98;
        _anim.Tick += (_, _) => OnTick();
        try
        {
            // Copia propria da logo: o Image da tela principal e de outra thread (GDI+ nao divide entre threads).
            using var s = Assets.Open("HidraAC.logo.png");
            using var raw = new Bitmap(s);
            _logo = Assets.Feather(raw);
        }
        catch (Exception ex)
        {
            Log.Warn("logo da cobertura", ex);
        }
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
            m.Result = (IntPtr)MA_NOACTIVATE; // clique na cobertura nao tira o foco do jogo
            return;
        }
        if (m.Msg == WM_DPICHANGED)
        {
            Place(); // mantem o tamanho exato do monitor
            return;
        }
        base.WndProc(ref m);
    }

    private void Place(bool show = false)
        => SetWindowPos(Handle, HWND_TOPMOST, _target.X, _target.Y, _target.Width, _target.Height, SWP_NOACTIVATE | (show ? SWP_SHOWWINDOW : 0));

    /// <summary>Mostra sem ativar e por cima de tudo (chamar na thread da cobertura, depois da afinidade).</summary>
    public void ShowNoActivate()
    {
        ShowWindow(Handle, 4 /* SW_SHOWNOACTIVATE */);
        Place(show: true);
        _anim.Start();
    }

    public void HideNow()
    {
        _anim.Stop();
        if (IsHandleCreated) ShowWindow(Handle, 0 /* SW_HIDE */);
    }

    private void OnTick()
    {
        if (Environment.TickCount64 - _startTick >= _maxMs)
        {
            TimedOut = true;
            Log.Warn("teste-menu: cobertura bateu o teto, saindo");
            HideNow();
            Application.ExitThread();
            return;
        }
        _ticks++;
        if (_ticks % 30 == 0) SetWindowPos(Handle, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
        Invalidate(Rectangle.Round(SpinnerBox(ClientSize)));
    }

    private static RectangleF SpinnerBox(Size s)
    {
        var r = Math.Max(14f, s.Height * 0.026f);
        var cy = s.Height * 0.645f;
        return new RectangleF(s.Width / 2f - r * 1.6f, cy - r * 1.6f, r * 3.2f, r * 3.2f);
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        try
        {
            if (_background is null || _background.Size != ClientSize)
            {
                _background?.Dispose();
                _background = new Bitmap(Math.Max(1, ClientSize.Width), Math.Max(1, ClientSize.Height));
                using var g = Graphics.FromImage(_background);
                PaintBackground(g, ClientSize, _logo);
            }
            e.Graphics.DrawImageUnscaled(_background, 0, 0);
            PaintSpinner(e.Graphics, ClientSize, _ticks);
        }
        catch (Exception ex)
        {
            UiErrors.Report("ProbeCoverWindow.OnPaint", ex);
            try { e.Graphics.Clear(Theme.Background); } catch { /* ignora */ }
        }
    }

    /// <summary>Fundo preto com brilho vermelho, logo da Hidra e o texto.</summary>
    internal static void PaintBackground(Graphics g, Size size, Image? logo)
    {
        Theme.HighQuality(g);
        float w = size.Width, h = size.Height;
        using (var bg = new LinearGradientBrush(new RectangleF(0, 0, w, h), ColorTranslator.FromHtml("#0B0709"), Theme.Background, LinearGradientMode.Vertical))
            g.FillRectangle(bg, 0, 0, w, h);
        Draw.Glow(g, new PointF(w / 2, h * 0.40f), Math.Min(w, h) * 0.55f, Theme.AccentDeep, 70);

        var textTop = h * 0.50f;
        if (logo is not null && logo.Width > 0 && logo.Height > 0)
        {
            var lh = h * 0.30f;
            var lw = lh * logo.Width / logo.Height;
            if (lw > w * 0.6f)
            {
                lw = w * 0.6f;
                lh = lw * logo.Height / logo.Width;
            }
            var dest = new RectangleF((w - lw) / 2, h * 0.44f - lh, lw, lh);
            g.DrawImage(logo, dest);
            textTop = dest.Bottom + h * 0.035f;
        }

        using var title = new Font(Theme.DisplayFamily, Math.Max(16f, h * 0.032f), FontStyle.Bold, GraphicsUnit.Pixel);
        using var sub = new Font(Theme.TextFamily, Math.Max(12f, h * 0.018f), FontStyle.Regular, GraphicsUnit.Pixel);
        var th = title.GetHeight(g);
        Draw.Text(g, Title, title, Theme.Text, new RectangleF(0, textTop, w, th + 4), StringAlignment.Center);
        var sh = sub.GetHeight(g);
        Draw.Text(g, Subtitle, sub, Theme.Muted, new RectangleF(0, textTop + th + h * 0.012f, w, sh + 4), StringAlignment.Center);
    }

    /// <summary>Anel girando (vermelho) sobre um trilho apagado.</summary>
    internal static void PaintSpinner(Graphics g, Size size, int ticks)
    {
        Theme.HighQuality(g);
        var box = SpinnerBox(size);
        var r = box.Width / 3.2f;
        var c = new PointF(box.X + box.Width / 2, box.Y + box.Height / 2);
        var ring = new RectangleF(c.X - r, c.Y - r, r * 2, r * 2);
        var stroke = Math.Max(3f, r * 0.2f);
        using (var track = new Pen(Theme.WithAlpha(Theme.Accent, 45), stroke))
            g.DrawEllipse(track, ring);
        var start = ticks * 11 % 360;
        var sweep = 70 + (float)(50 * (1 + Math.Sin(ticks * 0.09)));
        using var arc = new Pen(Theme.Accent2, stroke) { StartCap = LineCap.Round, EndCap = LineCap.Round };
        g.DrawArc(arc, ring, start, sweep);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _anim.Dispose();
            _background?.Dispose();
            _logo?.Dispose();
        }
        base.Dispose(disposing);
    }
}

/// <summary>
/// Controle da cobertura: roda numa thread de tela propria (nao depende da janela principal nem da bandeja).
/// So aparece se a afinidade WDA_EXCLUDEFROMCAPTURE pegou de verdade; senao TryShow devolve null e o teste segue
/// sem cobertura (nunca deixa a cobertura entrar no print).
/// </summary>
internal sealed class ProbeCover
{
    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool SetWindowDisplayAffinity(IntPtr h, uint affinity);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool GetWindowDisplayAffinity(IntPtr h, out uint affinity);

    private readonly Rectangle _bounds;
    private readonly TimeSpan? _max;
    private readonly Thread _thread;
    private readonly ManualResetEventSlim _ready = new(false);
    private volatile ProbeCoverWindow? _form;
    private volatile bool _shown;
    private volatile bool _ended;
    private string _why = "";

    /// <summary>Handle da janela (testes).</summary>
    public IntPtr Handle { get; private set; }

    /// <summary>Ainda na tela (nao foi fechada nem bateu o teto).</summary>
    public bool Visible => _shown && !_ended;

    /// <summary>Saiu sozinha pelo teto de 30 s.</summary>
    public bool TimedOut => _form?.TimedOut == true;

    private ProbeCover(Rectangle bounds, TimeSpan? max)
    {
        _bounds = bounds;
        _max = max;
        _thread = new Thread(Run) { IsBackground = true, Name = "hidra-cobertura" };
        _thread.SetApartmentState(ApartmentState.STA);
    }

    /// <summary>Abre a cobertura no retangulo (monitor do jogo). null = nao mostrada ('why' diz o motivo).</summary>
    public static ProbeCover? TryShow(Rectangle bounds, out string why, TimeSpan? max = null)
    {
        if (bounds.Width <= 0 || bounds.Height <= 0)
        {
            why = "monitor do jogo desconhecido";
            return null;
        }
        var c = new ProbeCover(bounds, max);
        c._thread.Start();
        if (!c._ready.Wait(TimeSpan.FromSeconds(3)))
        {
            why = "a cobertura nao abriu em 3 s";
            c.Close();
            return null;
        }
        if (!c._shown)
        {
            why = c._why;
            c.Close();
            return null;
        }
        why = "";
        return c;
    }

    private void Run()
    {
        ProbeCoverWindow? f = null;
        try
        {
            f = new ProbeCoverWindow(_bounds, _max);
            var h = f.Handle; // cria a janela SEM mostrar: a afinidade vem antes de qualquer pixel na tela
            Handle = h;
            var setOk = SetWindowDisplayAffinity(h, ProbeShield.WdaExcludeFromCapture);
            uint aff = 0;
            if (!GetWindowDisplayAffinity(h, out aff)) aff = 0;
            var build = Environment.OSVersion.Version.Build;
            if (!ProbeShield.CanExclude(build, setOk, aff))
            {
                _why = $"sem WDA_EXCLUDEFROMCAPTURE (build {build}, chamada {(setOk ? "ok" : "falhou")}, afinidade 0x{aff:X})";
                return;
            }
            _form = f;
            f.ShowNoActivate();
            _shown = true;
            _ready.Set();
            Application.Run(); // ate Close() ou o teto
        }
        catch (Exception ex)
        {
            _why = "erro ao abrir: " + ex.Message;
            Log.Warn("cobertura do teste de menu", ex);
        }
        finally
        {
            _ended = true;
            _ready.Set();
            try { f?.HideNow(); } catch { /* ignora */ }
            try { f?.Dispose(); } catch { /* ignora */ }
        }
    }

    /// <summary>Tira a cobertura e encerra a thread dela (pode chamar de qualquer thread, varias vezes).</summary>
    public void Close()
    {
        var f = _form;
        if (f is not null && !_ended)
        {
            try
            {
                f.BeginInvoke(() =>
                {
                    f.HideNow();
                    Application.ExitThread();
                });
            }
            catch
            {
                // ja fechando
            }
        }
        if (_thread.IsAlive && Thread.CurrentThread != _thread) _thread.Join(TimeSpan.FromSeconds(2));
    }
}
