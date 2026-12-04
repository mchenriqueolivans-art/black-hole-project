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

    /// <summary>
    /// Aprimoramento (robustez da trava): prepara a arte, a arte com bordas suaves e a fonte dos digitos antes da
    /// primeira pintura, para a parte pesada acontecer num ponto conhecido (logo seguido de hooks novos). Nenhuma
    /// linha de desenho muda; falha aqui so e anotada (a pintura tenta de novo como antes).
    /// </summary>
    internal static void Warm()
    {
        try { _ = Art.Value; } catch (Exception ex) { Log.Warn("arte da trava nao carregou", ex); }
        try { _ = Feathered.Value; } catch (Exception ex) { Log.Warn("arte suave da trava nao carregou", ex); }
        try { _ = DigitFamily.Value; } catch (Exception ex) { Log.Warn("fonte dos digitos da trava", ex); }
    }

    public static (float Scale, float OffsetX, float OffsetY) Fit(Size size)
        => BanArt.Contain(new SizeF(BanArt.ImageSize.Width, BanArt.ImageSize.Height), new SizeF(size.Width, size.Height));

    /// <summary>A arte com as bordas sumindo no transparente (8%): emenda sem linha no fundo desfocado.</summary>
    private static readonly Lazy<Bitmap> Feathered = new(() =>
    {
        var art = Art.Value;
        var bmp = new Bitmap(art.Width, art.Height, System.Drawing.Imaging.PixelFormat.Format32bppPArgb);
        using (var g = Graphics.FromImage(bmp)) g.DrawImage(art, 0, 0, art.Width, art.Height);
        var band = Math.Max(2, (int)(Math.Min(art.Width, art.Height) * 0.12f));
        // bordas com gradiente de transparencia (PArgb: escalar os 4 canais = mesmo pixel mais transparente)
        var data = bmp.LockBits(new Rectangle(0, 0, bmp.Width, bmp.Height), System.Drawing.Imaging.ImageLockMode.ReadWrite, System.Drawing.Imaging.PixelFormat.Format32bppPArgb);
        try
        {
            var row = new byte[bmp.Width * 4];
            for (var y = 0; y < bmp.Height; y++)
            {
                var ptr = data.Scan0 + y * data.Stride;
                Marshal.Copy(ptr, row, 0, row.Length);
                var dy = Math.Min(y, bmp.Height - 1 - y);
                for (var x = 0; x < bmp.Width; x++)
                {
                    var d = Math.Min(dy, Math.Min(x, bmp.Width - 1 - x));
                    if (d >= band) continue;
                    var f = d / (float)band;
                    f = f * f * (3 - 2 * f); // suave
                    for (var k = 0; k < 4; k++) row[x * 4 + k] = (byte)(row[x * 4 + k] * f); // PArgb: escala tudo
                }
                Marshal.Copy(row, 0, ptr, row.Length);
            }
        }
        finally
        {
            bmp.UnlockBits(data);
        }
        return bmp;
    });

    /// <summary>
    /// Fundo em TELA CHEIA (dono, 2026-12-02): a propria arte ampliada para cobrir a tela inteira, desfocada e
    /// escurecida (sem faixa preta em monitor 16:10, ultrawide ou retrato), e a arte nitida (2x, embutida em alta)
    /// inteira por cima, com as bordas sumindo nesse fundo. Depois: area dos digitos apagada e rodape com o motivo.
    /// </summary>
    public static void PaintBackground(Graphics g, Size size, string? reason)
    {
        Theme.HighQuality(g);
        g.Clear(Color.Black);
        var c = Fit(size);
        var dest = BanArt.Map(new RectangleF(0, 0, BanArt.ImageSize.Width, BanArt.ImageSize.Height), c);
        var fill = BanArt.CoverFit(new SizeF(BanArt.ImageSize.Width, BanArt.ImageSize.Height), new SizeF(size.Width, size.Height));
        var exact = Math.Abs(fill.Scale - c.Scale) < 0.002f; // 16:9: a arte ja enche a tela, sem borda suave
        if (!exact) PaintBackdrop(g, size, dest);
        g.DrawImage(exact ? Art.Value : Feathered.Value, dest);

        // Apaga o "00:40" da arte com uma fatia do proprio fundo da caixa (logo a esquerda dos digitos) esticada:
        // mesmo degrade e mesma textura, sem retangulo preto aparecendo.
        if (!BanArt.Cover.IsEmpty) EraseCover(g, c);
        PaintFooter(g, size, dest, reason);
    }

    private static void EraseCover(Graphics g, (float Scale, float OffsetX, float OffsetY) c)
    {
        var cover = BanArt.Map(BanArt.Cover, c);
        var k = Art.Value.Width / (float)BanArt.ImageSize.Width; // arte embutida em 2x
        var slice = new RectangleF((BanArt.Cover.X - 14) * k, BanArt.Cover.Y * k, 6 * k, BanArt.Cover.Height * k);
        var oldMode = g.InterpolationMode;
        g.InterpolationMode = InterpolationMode.HighQualityBilinear;
        using (var attrs = new System.Drawing.Imaging.ImageAttributes())
        {
            attrs.SetWrapMode(WrapMode.TileFlipXY);
            g.DrawImage(Art.Value, Rectangle.Round(cover), slice.X, slice.Y, slice.Width, slice.Height, GraphicsUnit.Pixel, attrs);
        }
        g.InterpolationMode = oldMode;
    }

    private static void PaintFooter(Graphics g, Size size, RectangleF dest, string? reason)
    {
        // Rodape: no espaco preto embaixo se couber; senao sobre a faixa escura do fim da arte.
        var text = BanArt.Footer(reason);
        var px = Math.Max(13f, dest.Height * 0.022f);
        using var font = new Font(Theme.TextFamily, px, FontStyle.Bold, GraphicsUnit.Pixel);
        var th = font.GetHeight(g);
        var letterbox = size.Height - dest.Bottom;
        var line = letterbox >= th * 2
            ? new RectangleF(0, dest.Bottom + (letterbox - th) / 2, size.Width, th + 2)
            : new RectangleF(0, dest.Bottom - th - dest.Height * 0.016f, size.Width, th + 2);
        // pilula escura com borda vermelha atras do texto: legivel em cima da arte
        var w = Math.Min(size.Width - px * 2, g.MeasureString(text, font).Width + px * 2);
        var pill = new RectangleF((size.Width - w) / 2, line.Y - px * 0.35f, w, th + px * 0.7f);
        using (var path = Draw.RoundRect(pill, pill.Height / 2))
        {
            using var back = new SolidBrush(Color.FromArgb(190, 8, 4, 16));
            g.FillPath(back, path);
            using var edge = new Pen(Color.FromArgb(130, 168, 85, 247), Math.Max(1f, px * 0.08f)); // roxo da arte nova
            g.DrawPath(edge, path);
        }
        Draw.Text(g, text, font, ColorTranslator.FromHtml("#F1F2F5"), line, StringAlignment.Center);
    }

    /// <summary>
    /// Fora da arte (monitor que nao e 16:9): as cores da BORDA da arte esticadas ate a beira da tela, desfocadas e
    /// escurecendo para fora. Continua a fumaca vermelha sem repetir nada da arte (nada de "00:40" fantasma).
    /// </summary>
    private static void PaintBackdrop(Graphics g, Size size, RectangleF dest)
    {
        var sw = Math.Max(8, BanArt.ImageSize.Width / 48);
        var sh = Math.Max(5, BanArt.ImageSize.Height / 48);
        using var small = new Bitmap(sw, sh);
        using (var sg = Graphics.FromImage(small))
        {
            sg.InterpolationMode = InterpolationMode.HighQualityBilinear;
            sg.DrawImage(Art.Value, 0, 0, sw, sh);
        }
        var old = g.InterpolationMode;
        g.InterpolationMode = InterpolationMode.HighQualityBilinear;
        using var attrs = new System.Drawing.Imaging.ImageAttributes();
        attrs.SetWrapMode(WrapMode.TileFlipXY);
        var L = dest.Left; var T = dest.Top; var R = dest.Right; var B = dest.Bottom;
        // faixa de 2 px da borda da miniatura, esticada (esquerda, direita, cima, baixo e cantos)
        void Strip(RectangleF to, RectangleF from)
        {
            if (to.Width < 1 || to.Height < 1) return;
            g.DrawImage(small, Rectangle.Round(to), from.X, from.Y, from.Width, from.Height, GraphicsUnit.Pixel, attrs);
        }
        Strip(new RectangleF(0, T, L + 2, dest.Height), new RectangleF(0, 0, 2, sh));
        Strip(new RectangleF(R - 2, T, size.Width - R + 2, dest.Height), new RectangleF(sw - 2, 0, 2, sh));
        Strip(new RectangleF(L, 0, dest.Width, T + 2), new RectangleF(0, 0, sw, 2));
        Strip(new RectangleF(L, B - 2, dest.Width, size.Height - B + 2), new RectangleF(0, sh - 2, sw, 2));
        Strip(new RectangleF(0, 0, L + 2, T + 2), new RectangleF(0, 0, 2, 2));
        Strip(new RectangleF(R - 2, 0, size.Width - R + 2, T + 2), new RectangleF(sw - 2, 0, 2, 2));
        Strip(new RectangleF(0, B - 2, L + 2, size.Height - B + 2), new RectangleF(0, sh - 2, 2, 2));
        Strip(new RectangleF(R - 2, B - 2, size.Width - R + 2, size.Height - B + 2), new RectangleF(sw - 2, sh - 2, 2, 2));
        g.InterpolationMode = old;
        // a miniatura clareia a borda (media do vermelho): escurece para casar com a borda da arte
        using (var dim = new SolidBrush(Color.FromArgb(150, 0, 0, 0))) g.FillRectangle(dim, 0, 0, size.Width, size.Height);
        // escurece para as beiradas da tela (vinheta): o centro com a arte fica em destaque
        using var path = new GraphicsPath();
        var pad = Math.Max(size.Width, size.Height) * 0.25f;
        path.AddEllipse(-pad, -pad, size.Width + pad * 2, size.Height + pad * 2);
        using var vignette = new PathGradientBrush(path)
        {
            CenterColor = Color.FromArgb(0, 0, 0, 0),
            SurroundColors = new[] { Color.FromArgb(230, 0, 0, 0) },
            CenterPoint = new PointF(size.Width / 2f, size.Height / 2f),
        };
        vignette.FocusScales = new PointF(0.55f, 0.55f);
        g.FillRectangle(vignette, 0, 0, size.Width, size.Height);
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
        // Arte nova: digitos retos, proporcao do proprio texto (sem esticar), cabendo na caixa e centralizados.
        var k = Math.Min(box.Width / b.Width, box.Height / b.Height);
        using (var m = new Matrix())
        {
            m.Scale(k, k);
            m.Translate(-b.X, -b.Y);
            path.Transform(m);
        }
        var nb = path.GetBounds();
        using (var fix = new Matrix())
        {
            fix.Translate(box.X + (box.Width - nb.Width) / 2 - nb.X, box.Y + (box.Height - nb.Height) / 2 - nb.Y);
            path.Transform(fix);
        }
        // branco com brilho roxo, como as letras e as linhas da arte nova
        var glow = Color.FromArgb(168, 85, 247);
        for (var i = 5; i >= 1; i--)
        {
            using var pen = new Pen(Color.FromArgb(26, glow), box.Height * 0.035f * i) { LineJoin = LineJoin.Round };
            g.DrawPath(pen, path);
        }
        var fb = path.GetBounds();
        using (var fill = new LinearGradientBrush(RectangleF.Inflate(fb, 0, 1), Color.FromArgb(255, 255, 255), Color.FromArgb(216, 196, 255), LinearGradientMode.Vertical))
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
/// Trava de banimento: 2 min (dono, 2026-12-04) com um jogo de janelas em TODOS os monitores, BlockInput, hook de
/// teclado E de mouse que engolem tudo, cursor escondido/preso e o ponteiro reduzido a 1 pixel. O jogador nao mexe
/// em nada do PC: nem teclado, nem mouse, nem botao de iniciar/desligar (Ctrl+Alt+Del continua funcionando: eh do
/// Windows). A LIBERACAO E GARANTIDA: fim normal, timer independente de 130 s, finally e saida do processo.
/// BlockInput(false) so funciona na thread que bloqueou (a da tela): de outra thread o Release pede para a tela
/// soltar e, se a trava ainda existir 2 s depois, o processo e encerrado (o Windows solta tudo).
/// </summary>
internal sealed class BanLock
{
    private static BanLock? _current;
    private static bool _exitHooked;

    /// <summary>Encerrar o processo (trocavel so para teste).</summary>
    internal static Action KillProcess = () =>
    {
        Log.Error("trava de banimento nao soltou em 2 s: encerrando o Hidra para devolver mouse/teclado");
        try { Platform.SessionStore.Current?.MarkClosed("hidra"); } catch { /* ignora */ } // nao e "morto por fora"
        System.Diagnostics.Process.GetCurrentProcess().Kill();
    };

    private uint _blockThreadId;
    private readonly bool _preview;
    private readonly long _endTick;
    private readonly List<BanLockWindow> _windows = new();
    private readonly System.Windows.Forms.Timer _ui = new() { Interval = 200 };
    private System.Threading.Timer? _safety;
    private readonly Native.LowLevelProc _hookProc;
    private readonly Native.LowLevelProc _mouseProc;
    private IntPtr _hook;
    private IntPtr _mouseHook;
    private long _lastReassert;
    private long _lastRehook;
    private int _released;
    private bool _cursorHidden;
    private bool _blockedInitially;
    private int _hidesAtRelease;
    private readonly BanLockRules.CursorLedger _ledger = new();
    private readonly Action? _onDone;

    /// <summary>Vezes em que o reforco de BlockInput teve que religar o bloqueio (outro programa soltou).</summary>
    public int Reblocks { get; private set; }

    /// <summary>
    /// Aprimoramento: reforcos em que o BlockInput falhou de verdade (o bloqueio inicial tambem tinha falhado, ex.:
    /// sem admin). "Ja estava bloqueado" nao conta mais como reforco.
    /// </summary>
    public int ReblockFailures { get; private set; }

    /// <summary>Aprimoramento: vezes que os hooks LL foram reinstalados (o Windows pode tira-los em silencio).</summary>
    public int Rehooks { get; private set; }

    public static bool Active => _current is not null;

    private BanLock(bool preview, int seconds, Action? onDone)
    {
        _preview = preview;
        _onDone = onDone;
        _endTick = Environment.TickCount64 + seconds * 1000L;
        _hookProc = (n, w, l) => n >= 0 ? (IntPtr)1 : Native.CallNextHookEx(IntPtr.Zero, n, w, l); // engole todas as teclas
        // Se algum programa der BlockInput(FALSE) no meio dos 2 min, o mouse LL segura o ponteiro mesmo assim.
        _mouseProc = (n, w, l) => n >= 0 ? (IntPtr)1 : Native.CallNextHookEx(IntPtr.Zero, n, w, l);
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
        // Rede de seguranca independente da tela: em 130 s solta tudo, aconteca o que acontecer.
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
            _mouseHook = Native.SetWindowsHookExW(Native.WH_MOUSE_LL, _mouseProc, Native.GetModuleHandleW(null), 0);
            _blockedInitially = Native.BlockInput(true);
            if (!_blockedInitially) Log.Warn("BlockInput falhou (sem admin?) - segue com os hooks de teclado/mouse");
            HideCursorCounted();
            _cursorHidden = true;
            ClipToFirstWindow();
            _lastReassert = Environment.TickCount64;
        }

        // Aprimoramento: a primeira pintura (arte suave + fundo por monitor) e pesada e roda na thread dos hooks LL;
        // faz agora, com o bloqueio ja ligado, e logo depois instala hooks novos (o Windows pode ter tirado os de
        // cima em silencio por demora). Mesmo desenho de sempre, so antecipado.
        try
        {
            BanScreen.Warm();
            foreach (var w in _windows)
                if (!w.IsDisposed) w.Update();
        }
        catch (Exception ex)
        {
            Log.Warn("pintura antecipada da trava", ex);
        }
        if (!_preview)
        {
            Rehook();
            _lastRehook = Environment.TickCount64;
        }
        Log.Info($"trava de banimento ligada ({(_preview ? "previa" : "real")}, {_windows.Count} monitor(es), {Math.Max(1, Math.Round(SecondsLeft))} s)");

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
            ReassertBlock();
        }
    }

    /// <summary>
    /// Reforca o bloqueio a cada segundo: BlockInput e estado global, qualquer outro programa (TeamViewer, AnyDesk,
    /// software de mouse) pode solta-lo no meio dos 2 min. Sem isso o jogador voltaria a mexer antes da hora.
    /// </summary>
    private void ReassertBlock()
    {
        var now = Environment.TickCount64;
        if (now - _lastReassert < BanLockRules.ReassertEveryMs) return;
        _lastReassert = now;
        try
        {
            var ok = Native.BlockInput(true);
            switch (BanLockRules.Classify(ok, _blockedInitially))
            {
                case ReblockOutcome.Reblocked:
                    Reblocks++;
                    break;
                case ReblockOutcome.Failed:
                    ReblockFailures++;
                    break;
            }
        }
        catch { /* ignora */ }
        if (_cursorHidden) HideCursorCounted();
        if (BanLockRules.ShouldRehook(_lastRehook, now))
        {
            _lastRehook = now;
            Rehook();
        }
    }

    /// <summary>ShowCursor(FALSE) contado pelo ledger; hide que so empilharia (ja escondido) e desfeito na hora.</summary>
    private void HideCursorCounted()
    {
        try
        {
            var counter = Native.ShowCursor(false);
            if (_ledger.OnHide(counter)) Native.ShowCursor(true);
        }
        catch { /* ignora */ }
    }

    /// <summary>
    /// Reinstala os hooks LL (so trava real, so na thread da tela, so antes de liberar): instala o novo e so entao
    /// solta o velho — nunca fica sem hook. Se a instalacao falhar, mantem o antigo. Se a liberacao chegou no meio,
    /// solta o que acabou de instalar (NativeRelease e o finally de CloseWindows cobrem o resto; o vigia KillAfter
    /// continua sendo a garantia final).
    /// </summary>
    private void Rehook()
    {
        if (_preview || Volatile.Read(ref _released) != 0) return;
        if (_blockThreadId == 0 || Native.GetCurrentThreadId() != _blockThreadId) return;
        var swapped = false;
        try
        {
            var module = Native.GetModuleHandleW(null);
            var kb = Native.SetWindowsHookExW(Native.WH_KEYBOARD_LL, _hookProc, module, 0);
            if (kb != IntPtr.Zero)
            {
                var old = Interlocked.Exchange(ref _hook, kb);
                if (old != IntPtr.Zero) Native.UnhookWindowsHookEx(old);
                swapped = true;
            }
            var mouse = Native.SetWindowsHookExW(Native.WH_MOUSE_LL, _mouseProc, module, 0);
            if (mouse != IntPtr.Zero)
            {
                var old = Interlocked.Exchange(ref _mouseHook, mouse);
                if (old != IntPtr.Zero) Native.UnhookWindowsHookEx(old);
                swapped = true;
            }
        }
        catch { /* ignora: hooks antigos continuam */ }
        if (Volatile.Read(ref _released) != 0)
        {
            var h = Interlocked.Exchange(ref _hook, IntPtr.Zero);
            if (h != IntPtr.Zero) { try { Native.UnhookWindowsHookEx(h); } catch { /* ignora */ } }
            var mh = Interlocked.Exchange(ref _mouseHook, IntPtr.Zero);
            if (mh != IntPtr.Zero) { try { Native.UnhookWindowsHookEx(mh); } catch { /* ignora */ } }
        }
        if (swapped) Rehooks++;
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
        var mh = Interlocked.Exchange(ref _mouseHook, IntPtr.Zero);
        if (mh != IntPtr.Zero)
        {
            try { Native.UnhookWindowsHookEx(mh); } catch { /* ignora */ }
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
                // devolve exatamente os hides que ficaram valendo (antes era um Show so para N hides)
                _hidesAtRelease = _ledger.Hides;
                try
                {
                    var shows = _ledger.ShowsToRestore;
                    for (var i = 0; i < shows; i++) Native.ShowCursor(true);
                }
                catch { /* ignora */ }
                _ledger.Reset();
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
            Log.Info($"trava de banimento liberada (reblocks={Reblocks} falhas={ReblockFailures} hides={_hidesAtRelease} rehooks={Rehooks})");
            try { _onDone?.Invoke(); } catch (Exception ex) { Log.Warn("depois da trava", ex); }
        }
    }
}
