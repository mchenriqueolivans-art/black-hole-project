using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using HidraAC.Core;
using HidraAC.Platform;

namespace HidraAC.UI;

/// <summary>
/// Janela unica, toda desenhada (owner-draw). Visual novo (dono, 2026-12-04): so o essencial — conta do jogador
/// compacta com o ponto de online, o emblema grande da Hidra com os olhos acesos e o estado embaixo, um cartao de
/// aviso SO quando ha problema (servicos desligados) e a linha discreta dos prints. "Abrir junto com o Windows",
/// versao e "Desconectar este PC" ficam no menu da engrenagem. O jogador nunca ve achados/alertas.
/// Medidas em pixels logicos (96 DPI) multiplicadas pela escala da tela.
/// </summary>
internal sealed class MainForm : Form
{
    private const float LW = 400, LH = 510;
    private const float EmblemW = 236, CodeEmblemW = 206;
    private const string PrintsNotice = "Prints da tela vão para a organização durante o campeonato";
    private const string PrintsDetail = "Durante o campeonato o Hidra AC confere programas, serviços e aparelhos do PC e envia prints da tela para a organização.";

    private readonly Agent _agent;
    private AgentStatus _status;
    private PlayerView _view;
    private float _s = 1f;
    private readonly Dictionary<string, RectangleF> _hit = new();
    private readonly System.Windows.Forms.Timer _timer = new() { Interval = 33 };
    private readonly ToolTip _tip = new() { InitialDelay = 250, ReshowDelay = 100, AutoPopDelay = 12000 };
    private long _lastFull;
    private RectangleF _emblemArea;   // area redesenhada a cada quadro (emblema + halo)

    // tela de codigo
    private readonly TextBox _code = new();
    private readonly GradientButton _connect = new();
    private string _codeError = "";
    private bool _codeFromClipboard;   // o campo foi preenchido com o codigo copiado na sala
    private string _lastClipboardCode = "";

    // tela de status
    private string _servicesNote = "";
    private bool _servicesNoteOk;
    private long _servicesNoteUntil;
    private bool _fixing;
    private bool _menuOpen;
    private long _confirmDisconnectUntil;
    private string? _hover;
    private bool _tipShown;

    // emblema pre-reduzido + camada dos olhos
    private Bitmap? _emblemBase, _emblemWork, _aura;
    private Size _emblemSize;
    private int _emblemPad, _auraSize;
    private Color _auraColor;
    private float _auraStrength;

    private bool _allowClose;
    private bool _hintShown;

    public event Action? HiddenToTray;

    /// <summary>So para as previas em PNG: forca a escala (1 = 100%, 2 = 200%).</summary>
    internal float? PreviewScale { get; set; }

    public MainForm(Agent agent)
    {
        _agent = agent;
        _status = agent.Snapshot();
        _view = PlayerView.From(_status);

        SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.ResizeRedraw, true);
        AutoScaleMode = AutoScaleMode.None;
        Text = "Hidra AC";
        try
        {
            using var s = Assets.Open("HidraAC.hidra.ico");
            Icon = new Icon(s);
        }
        catch
        {
            Icon = Assets.AppIcon(32);
        }
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = false;
        KeyPreview = true;
        StartPosition = FormStartPosition.Manual; // sempre no canto inferior direito (PlaceInCorner)
        BackColor = Theme.Background;
        ForeColor = Theme.Text;

        _code.BorderStyle = BorderStyle.None;
        _code.BackColor = Theme.Card;
        _code.ForeColor = Theme.Text;
        _code.TextAlign = HorizontalAlignment.Center;
        _code.MaxLength = 9;
        _code.PlaceholderText = "XXXX-XXXX";
        _code.ShortcutsEnabled = true;
        _code.TextChanged += (_, _) =>
        {
            if (!_fillingFromClipboard && _codeFromClipboard)
            {
                _codeFromClipboard = false;
                if (_connect.Enabled) _connect.Text = "Conectar";
                Invalidate();
            }
            var f = PairCode.FormatPartial(_code.Text);
            if (f != _code.Text)
            {
                _code.Text = f;
                _code.SelectionStart = f.Length;
            }
        };
        _code.KeyDown += async (_, e) =>
        {
            if (e.KeyCode != Keys.Enter) return;
            e.SuppressKeyPress = true;
            await ConnectAsync();
        };
        _code.GotFocus += (_, _) => Invalidate();
        _code.LostFocus += (_, _) => Invalidate();

        _connect.Text = "Conectar";
        _connect.Click += async (_, _) => await ConnectAsync();

        Controls.Add(_code);
        Controls.Add(_connect);

        _timer.Tick += (_, _) => Tick();
        Microsoft.Win32.SystemEvents.DisplaySettingsChanged += OnDisplayChanged;
        UpdateScale();
        ApplyStatus(_status);
    }

    // ------------------------------------------------------------------ escala

    private float D(float v) => v * _s;
    private RectangleF R(float x, float y, float w, float h) => new(D(x), D(y), D(w), D(h));

    private void UpdateScale()
    {
        // Nada de Dispose em fonte aqui: as de desenho sao do cache estatico e as dos controles sao trocadas
        // por instancias novas (a antiga fica com o GC), entao nenhum controle fica com fonte descartada.
        _s = PreviewScale ?? WindowPlacement.Scale(DeviceDpi / 96f, WorkArea, LW, LH, SizeFromClientSize(Size.Empty).Height);
        ClientSize = new Size((int)Math.Round(LW * _s), (int)Math.Round(LH * _s));
        LayoutChildren();
        Invalidate();
    }

    /// <summary>Area de trabalho do monitor principal (sem a barra de tarefas): e onde o jogo roda.</summary>
    private Rectangle WorkArea => (Screen.PrimaryScreen ?? Screen.FromControl(this)).WorkingArea;

    private bool _placing;

    /// <summary>Cola a janela no canto inferior direito do monitor principal, acima da barra de tarefas.</summary>
    private void PlaceInCorner()
    {
        if (PreviewScale is not null || _placing || !IsHandleCreated || WindowState != FormWindowState.Normal) return;
        _placing = true;
        try
        {
            var inset = Padding.Empty;
            var b = Bounds;
            if (Native.DwmGetWindowAttribute(Handle, 9, out var r, System.Runtime.InteropServices.Marshal.SizeOf<Native.RECT>()) == 0
                && r.Right > r.Left && r.Bottom > r.Top)
                inset = new Padding(Math.Max(0, r.Left - b.Left), Math.Max(0, r.Top - b.Top), Math.Max(0, b.Right - r.Right), Math.Max(0, b.Bottom - r.Bottom));
            Location = WindowPlacement.Corner(WorkArea, Size, inset, DeviceDpi / 96f);
        }
        catch (Exception ex)
        {
            UiErrors.Report("MainForm.PlaceInCorner", ex);
        }
        finally
        {
            _placing = false;
        }
    }

    private void OnDisplayChanged(object? sender, EventArgs e)
    {
        // resolucao/escala mudou (ex.: o jogo trocou a resolucao): refaz tamanho e volta para o canto
        if (!IsHandleCreated || IsDisposed) return;
        BeginInvoke(() =>
        {
            if (IsDisposed || PreviewScale is not null) return;
            UpdateScale();
            if (Visible) PlaceInCorner();
        });
    }

    /// <summary>Previa em PNG em qualquer escala (mesmo maior que a tela): pinta o fundo e copia os controles.</summary>
    internal Bitmap RenderPreview()
    {
        var size = new Size((int)Math.Round(LW * _s), (int)Math.Round(LH * _s));
        var bmp = new Bitmap(size.Width, size.Height, PixelFormat.Format24bppRgb); // opaco: o texto GDI (nome) sai certo
        using (var g = Graphics.FromImage(bmp)) OnPaint(new PaintEventArgs(g, new Rectangle(Point.Empty, size)));
        foreach (Control c in Controls)
            if (c.Visible) c.DrawToBitmap(bmp, c.Bounds);
        return bmp;
    }

    /// <summary>Previa: abre o menu da engrenagem.</summary>
    internal void OpenMenuForPreview(bool open = true)
    {
        _menuOpen = open;
        Invalidate();
    }

    /// <summary>Previa: resultado do botao Corrigir.</summary>
    internal void SetServicesNoteForPreview(string note, bool ok)
    {
        _servicesNote = note;
        _servicesNoteOk = ok;
        _servicesNoteUntil = ok ? Environment.TickCount64 + 60_000 : 0;
        Invalidate();
    }

    internal void ApplyPreviewScale(float scale)
    {
        PreviewScale = scale;
        UpdateScale();
    }

    private RectangleF FieldBox => R(40, 306, 320, 56);

    private void LayoutChildren()
    {
        var monoPx = D(27);
        if (_code.Font is null || Math.Abs(_code.Font.Size - monoPx) > 0.05f || _code.Font.Unit != GraphicsUnit.Pixel)
            _code.Font = FontCache.Owned(Theme.MonoFamily, monoPx, FontStyle.Bold);
        var box = FieldBox;
        _code.Width = (int)(box.Width - D(24));
        _code.Location = new Point((int)(box.X + D(12)), (int)(box.Y + (box.Height - _code.Height) / 2));
        var btn = R(40, 374, 320, 46);
        _connect.Bounds = Rectangle.Round(btn);
        var btnPx = D(15.5f);
        if (_connect.Font is null || Math.Abs(_connect.Font.Size - btnPx) > 0.05f || _connect.Font.Unit != GraphicsUnit.Pixel)
            _connect.Font = FontCache.Owned(Theme.DisplayFamily, btnPx, FontStyle.Bold);
        _connect.Radius = D(12);
    }

    protected override void OnDpiChanged(DpiChangedEventArgs e)
    {
        base.OnDpiChanged(e);
        if (PreviewScale is null)
        {
            UpdateScale();
            if (Visible) PlaceInCorner();
        }
    }

    // ------------------------------------------------------------------ estado

    public void ApplyStatus(AgentStatus s)
    {
        if (InvokeRequired)
        {
            if (IsHandleCreated && !IsDisposed) BeginInvoke(() => ApplyStatus(s));
            return;
        }
        _status = s;
        _view = PlayerView.From(s);
        var code = s.Phase == AgentPhase.NeedCode;
        _code.Visible = _connect.Visible = code;
        if (code)
        {
            _menuOpen = false;
            if (!string.IsNullOrEmpty(s.Message)) _codeError = s.Message!;
        }
        if (!code && s.AutoFixActive && !_servicesNoteOk) _servicesNote = "";
        Invalidate();
    }

    /// <summary>Como o estado aparece: titulo, linha de baixo, brilho e olhos.</summary>
    private readonly record struct Look(string Title, string Context, Color TitleColor, Color Glow, float GlowStrength,
        float Eyes, float EyePulse, double Period, GlowTint EyeTint, char Badge, Color BadgeColor);

    private Look CurrentLook()
    {
        var v = _view;
        return v.Kind switch
        {
            PlayerStateKind.Protected when !string.IsNullOrWhiteSpace(_status.GameName)
                => new(v.Title, v.Context, Theme.SilverLight, Theme.Accent, 1f, 1.05f, 0.18f, 2.6, GlowTint.Purple, '✓', Theme.Ok),
            PlayerStateKind.Protected
                => new("Aguardando o jogo", "Proteção ligada. Abra o jogo do campeonato.", Theme.SilverLight, Theme.Accent, 0.72f, 0.62f, 0.22f, 3.6, GlowTint.Purple, ' ', Theme.Ok),
            PlayerStateKind.Connecting
                => new(v.Title, v.Context, Theme.SilverLight, Theme.Accent, 0.5f, 0.35f, 0.3f, 1.4, GlowTint.Purple, ' ', Theme.Gray),
            PlayerStateKind.Offline
                => new(v.Title, v.Context, Theme.Silver, Theme.AccentDeep, 0.45f, 0.12f, 0.1f, 3.0, GlowTint.Purple, ' ', Theme.Gray),
            PlayerStateKind.Banned
                => new(v.Title, v.Context, Theme.Danger, Theme.Danger, 0.6f, 0.95f, 0.15f, 2.2, GlowTint.Red, '✕', Theme.Danger),
            _ // precisa de admin / desatualizado
                => new(v.Title, v.Context, Theme.Warn, Theme.Accent, 0.5f, 0.35f, 0.15f, 3.0, GlowTint.Purple, '!', Theme.Warn),
        };
    }

    // ------------------------------------------------------------------ desenho

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        try
        {
            Theme.HighQuality(g);
            g.Clear(Theme.Background);
            _hit.Clear();
            PaintBackdrop(g);
            if (_status.Phase == AgentPhase.NeedCode) PaintCode(g);
            else PaintStatus(g);
        }
        catch (Exception ex)
        {
            // Desenho nunca derruba o app nem abre a caixa de erro do .NET: loga e mostra o fundo.
            UiErrors.Report("MainForm.OnPaint", ex);
            try { g.Clear(Theme.Background); } catch { /* ignora */ }
        }
    }

    /// <summary>Fundo: preto (o roxo vem do halo do emblema) e uma linha de luz no topo.</summary>
    private void PaintBackdrop(Graphics g)
    {
        using var line = new LinearGradientBrush(new RectangleF(0, 0, D(LW), D(1.5f)), Color.FromArgb(0, 167, 139, 250), Color.FromArgb(0, 167, 139, 250), LinearGradientMode.Horizontal)
        {
            InterpolationColors = new ColorBlend
            {
                Colors = new[] { Color.FromArgb(0, 167, 139, 250), Color.FromArgb(150, 167, 139, 250), Color.FromArgb(0, 167, 139, 250) },
                Positions = new[] { 0f, 0.5f, 1f },
            },
        };
        g.FillRectangle(line, 0, 0, D(LW), Math.Max(1f, D(1.2f)));
    }

    /// <summary>Fase do pulso 0..1 (fixa nas previas para sair sempre igual).</summary>
    private float Pulse(double period)
    {
        if (PreviewScale is not null) return 0.65f;
        var t = Environment.TickCount64 % (long)(period * 1000) / (period * 1000);
        return (float)(0.5 + 0.5 * Math.Sin(t * Math.PI * 2));
    }

    /// <summary>Emblema grande: halo, a arte com os olhos acesos (brilho aditivo) e o selo do estado.</summary>
    private void PaintEmblem(Graphics g, RectangleF r, Look look)
    {
        var p = Pulse(look.Period);
        var c = new PointF(r.X + r.Width / 2, r.Y + r.Height * 0.48f);

        // halo gaussiano pre-desenhado (cacheado por tamanho/cor/forca) e copiado sem escala: barato a cada quadro;
        // o que pulsa sao os olhos
        var auraSize = (int)Math.Round(r.Width * 1.75f);
        if (_aura is null || _auraSize != auraSize || _auraColor != look.Glow || Math.Abs(_auraStrength - look.GlowStrength) > 0.001f)
        {
            _aura?.Dispose();
            var k = look.GlowStrength * 0.92f;
            _aura = GlowArt.Aura(auraSize, look.Glow, 0.36f * k, 0.2f * k);
            _auraSize = auraSize;
            _auraColor = look.Glow;
            _auraStrength = look.GlowStrength;
        }
        g.DrawImageUnscaled(_aura, (int)Math.Round(c.X - auraSize / 2f), (int)Math.Round(c.Y - auraSize / 2f));

        // arte + olhos
        var size = new Size((int)Math.Round(r.Width), (int)Math.Round(r.Height));
        EnsureEmblem(size);
        using (var wg = Graphics.FromImage(_emblemWork!))
        {
            wg.CompositingMode = CompositingMode.SourceCopy;
            wg.DrawImageUnscaled(_emblemBase!, 0, 0);
        }
        if (Assets.EmblemHasEyes)
        {
            var eyes = EyeGlow.EmblemEyes.Select(e => new PointF(_emblemPad + e.X * size.Width, _emblemPad + e.Y * size.Height)).ToArray();
            var level = look.Eyes * (1f - look.EyePulse + look.EyePulse * p);
            EyeGlow.Apply(_emblemWork!, eyes, EyeGlow.EmblemEyeRadius * size.Width, level, look.EyeTint, streak: level > 0.8f);
        }
        g.DrawImageUnscaled(_emblemWork!, (int)Math.Round(r.X) - _emblemPad, (int)Math.Round(r.Y) - _emblemPad);

        if (look.Badge != ' ') PaintBadge(g, new PointF(c.X, r.Bottom - D(4)), look.Badge, look.BadgeColor);
    }

    private void EnsureEmblem(Size size)
    {
        if (_emblemBase is not null && _emblemSize == size) return;
        _emblemBase?.Dispose();
        _emblemWork?.Dispose();
        _emblemSize = size;
        _emblemPad = (int)Math.Ceiling(EyeGlow.Reach(EyeGlow.EmblemEyeRadius * size.Width, true) * 0.5f) + 2;
        var full = new Size(size.Width + _emblemPad * 2, size.Height + _emblemPad * 2);
        _emblemBase = new Bitmap(full.Width, full.Height, PixelFormat.Format32bppPArgb);
        using (var g = Graphics.FromImage(_emblemBase))
        {
            Theme.HighQuality(g);
            g.Clear(Color.Transparent);
            var art = Assets.Emblem;
            var s = Math.Min((float)size.Width / art.Width, (float)size.Height / art.Height);
            var w = art.Width * s;
            var h = art.Height * s;
            g.DrawImage(art, _emblemPad + (size.Width - w) / 2, _emblemPad + (size.Height - h) / 2, w, h);
        }
        _emblemWork = new Bitmap(full.Width, full.Height, PixelFormat.Format32bppPArgb);
    }

    private void PaintBadge(Graphics g, PointF bc, char badge, Color color)
    {
        var br = D(12.5f);
        using (var halo = new SolidBrush(Theme.WithAlpha(color, 60))) g.FillEllipse(halo, bc.X - br - D(4), bc.Y - br - D(4), (br + D(4)) * 2, (br + D(4)) * 2);
        using (var b = new SolidBrush(color)) g.FillEllipse(b, bc.X - br, bc.Y - br, br * 2, br * 2);
        using (var outline = new Pen(Theme.Background, D(2.5f))) g.DrawEllipse(outline, bc.X - br, bc.Y - br, br * 2, br * 2);
        using var pen = new Pen(Color.White, D(2.4f)) { StartCap = LineCap.Round, EndCap = LineCap.Round, LineJoin = LineJoin.Round };
        switch (badge)
        {
            case '✓':
                g.DrawLines(pen, new[] { new PointF(bc.X - D(5), bc.Y + D(0.5f)), new PointF(bc.X - D(1.5f), bc.Y + D(4)), new PointF(bc.X + D(5.5f), bc.Y - D(4)) });
                break;
            case '✕':
                g.DrawLine(pen, bc.X - D(4.5f), bc.Y - D(4.5f), bc.X + D(4.5f), bc.Y + D(4.5f));
                g.DrawLine(pen, bc.X + D(4.5f), bc.Y - D(4.5f), bc.X - D(4.5f), bc.Y + D(4.5f));
                break;
            default:
                g.DrawLine(pen, bc.X, bc.Y - D(5.5f), bc.X, bc.Y + D(1.5f));
                using (var dot = new SolidBrush(Color.White)) g.FillEllipse(dot, bc.X - D(1.4f), bc.Y + D(3.6f), D(2.8f), D(2.8f));
                break;
        }
    }

    private void PaintCode(Graphics g)
    {
        var eh = CodeEmblemW * 700f / 880f;
        var emblem = R((LW - CodeEmblemW) / 2, 44, CodeEmblemW, eh);
        _emblemArea = RectangleF.Inflate(emblem, D(70), D(40));
        PaintEmblem(g, emblem, new Look("", "", Theme.Text, Theme.Accent, 0.8f, 0.75f, 0.2f, 3.0, GlowTint.Purple, ' ', Theme.Ok));

        Draw.Text(g, "Conecte este PC", Theme.Display(D(26)), Theme.SilverLight, R(20, 226, LW - 40, 36), StringAlignment.Center);
        Draw.Text(g, "Cole o código da sala do campeonato", Theme.Body(D(13)), Theme.Muted, R(20, 262, LW - 40, 22), StringAlignment.Center);

        var box = FieldBox;
        using (var path = Draw.RoundRect(box, D(14)))
        {
            using var fill = new SolidBrush(Theme.Card);
            g.FillPath(fill, path);
            using var pen = new Pen(_code.Focused ? Theme.Accent : Theme.CardBorder, _code.Focused ? D(1.6f) : Math.Max(1f, D(1)));
            g.DrawPath(pen, path);
        }

        if (!string.IsNullOrEmpty(_codeError))
        {
            Draw.Text(g, _codeError, Theme.Body(D(12.5f)), Theme.Danger, R(36, 428, LW - 72, 38), StringAlignment.Center, StringAlignment.Near, wrap: true);
        }
        else if (_codeFromClipboard)
        {
            // Codigo veio do "Copiar codigo" da sala: selo verde.
            Draw.Text(g, "✓  Código copiado na sala detectado", Theme.Body(D(12), FontStyle.Bold), Theme.Ok, R(20, 430, LW - 40, 20), StringAlignment.Center);
        }
        else
        {
            // Dica de onde pegar o codigo (o botao da sala em roxo).
            var hintFont = Theme.Body(D(12));
            const string a = "Na sala do campeonato, clique em ", b = "Copiar código";
            using var fmt = (StringFormat)StringFormat.GenericTypographic.Clone();
            fmt.FormatFlags |= StringFormatFlags.MeasureTrailingSpaces;
            var wa = g.MeasureString(a, hintFont, PointF.Empty, fmt).Width;
            var wb = g.MeasureString(b, hintFont, PointF.Empty, fmt).Width;
            var x = D(LW / 2) - (wa + wb) / 2;
            var y = D(433);
            using var muted = new SolidBrush(Theme.Muted);
            using var accent = new SolidBrush(Theme.Accent2);
            g.DrawString(a, hintFont, muted, x, y, fmt);
            g.DrawString(b, hintFont, accent, x + wa, y, fmt);
        }

        Draw.Text(g, PrintsDetail, Theme.Body(D(10.5f)), Theme.Faint, R(34, 470, LW - 68, 32), StringAlignment.Center, StringAlignment.Center, wrap: true);
    }

    /// <summary>Cartao de aviso: so existe quando ha problema (ou logo depois do Corrigir).</summary>
    private (string Title, string Sub, string? Button, bool Ok)? Problem()
    {
        if (_view.Kind is PlayerStateKind.Banned or PlayerStateKind.Outdated) return null;
        if (!string.IsNullOrEmpty(_servicesNote))
        {
            if (_servicesNoteOk && Environment.TickCount64 > _servicesNoteUntil) _servicesNote = "";
            else if (_servicesNoteOk) return ("Serviços ligados", "Tudo certo de novo.", null, true);
        }
        var off = _status.Services.Where(s => !s.Ok).ToList();
        if (off.Count == 0) return null;
        if (_status.AutoFixActive && string.IsNullOrEmpty(_servicesNote)) return null; // o Hidra liga sozinho
        var title = off.Count == 1 ? "1 serviço desligado" : $"{off.Count} serviços desligados";
        if (!_status.IsAdmin) return (title, "Abra o Hidra AC como administrador para corrigir.", null, false);
        if (_fixing) return (title, "Ligando os serviços…", "Ligando…", false);
        var sub = !string.IsNullOrEmpty(_servicesNote) ? _servicesNote : "Do Windows: " + string.Join(", ", off.Select(s => ServiceDefaults.ShortName(s.Name)));
        return (title, sub, string.IsNullOrEmpty(_servicesNote) ? "Corrigir" : "Tentar de novo", false);
    }

    private void PaintStatus(Graphics g)
    {
        var look = CurrentLook();
        var problem = Problem();

        PaintTopBar(g);

        // bloco central (emblema + estado + aviso), centrado no espaco entre o topo e o rodape
        var eh = EmblemW * 700f / 880f;
        const float top = 74, bottom = LH - 46;
        var hero = eh + 16 + 36 + 2 + 22 + (problem is null ? 0 : 22 + 58);
        var y0 = top + (bottom - top - hero) / 2;
        var emblem = R((LW - EmblemW) / 2, y0, EmblemW, eh);
        _emblemArea = RectangleF.Inflate(emblem, D(80), D(50));
        PaintEmblem(g, emblem, look);

        var ty = y0 + eh + 16;
        Draw.Text(g, look.Title, Theme.Display(D(27)), look.TitleColor, R(20, ty, LW - 40, 36), StringAlignment.Center);
        Draw.Text(g, look.Context, Theme.Body(D(13)), Theme.Muted, R(28, ty + 38, LW - 56, problem is null ? 40 : 22), StringAlignment.Center, StringAlignment.Near, wrap: problem is null);

        if (problem is { } pb) PaintProblem(g, R(24, ty + 38 + 22 + 22, LW - 48, 58), pb);

        PaintFooter(g);
        if (_menuOpen) PaintMenu(g);
    }

    private void PaintTopBar(Graphics g)
    {
        // avatar com a inicial e o ponto de conexao (como no Discord)
        var avatar = R(22, 22, 36, 36);
        using (var av = new LinearGradientBrush(avatar, Theme.Accent2, Theme.AccentDeep, LinearGradientMode.ForwardDiagonal)) g.FillEllipse(av, avatar);
        using (var ring = new Pen(Theme.WithAlpha(Theme.Accent2, 90), Math.Max(1f, D(1)))) g.DrawEllipse(ring, avatar);
        Draw.Text(g, PlayerView.Initial(_status.PlayerName), Theme.Display(D(16)), Color.White, avatar, StringAlignment.Center);

        var (dotColor, connText, connColor) = _view.Connection switch
        {
            "online" => (Theme.Ok, "Online", Theme.Ok),
            "sem conexão" => (Theme.Danger, "Sem conexão", Theme.Muted),
            _ => (Theme.Gray, "Conectando…", Theme.Muted),
        };
        var dr = D(6);
        var dc = new PointF(avatar.Right - D(4), avatar.Bottom - D(4));
        using (var bg = new SolidBrush(Theme.Background)) g.FillEllipse(bg, dc.X - dr - D(2.5f), dc.Y - dr - D(2.5f), (dr + D(2.5f)) * 2, (dr + D(2.5f)) * 2);
        using (var dot = new SolidBrush(dotColor)) g.FillEllipse(dot, dc.X - dr, dc.Y - dr, dr * 2, dr * 2);

        var name = PlayerView.CleanName(_status.PlayerName);
        // TextRenderer (GDI) troca de fonte sozinho para letras que a Segoe nao tem (ex.: chines no nome do Discord)
        TextRenderer.DrawText(g, name, Theme.Body(D(14.5f), FontStyle.Bold), Rectangle.Round(R(70, 20, 260, 22)), Theme.Text,
            TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix | TextFormatFlags.SingleLine | TextFormatFlags.NoPadding);
        Draw.Text(g, connText, Theme.Body(D(11.5f)), connColor, R(70, 41, 200, 16));

        // engrenagem (menu)
        var gear = R(340, 23, 36, 36);
        _hit["gear"] = gear;
        if (_hover == "gear" || _menuOpen)
            using (var hb = new SolidBrush(_menuOpen ? Theme.WithAlpha(Theme.Accent, 60) : Theme.Card)) g.FillEllipse(hb, gear);
        PaintGearIcon(g, new PointF(gear.X + gear.Width / 2, gear.Y + gear.Height / 2), _hover == "gear" || _menuOpen ? Theme.Text : Theme.Muted);
    }

    private void PaintGearIcon(Graphics g, PointF c, Color color)
    {
        using var teeth = new Pen(color, D(2.6f)) { StartCap = LineCap.Flat, EndCap = LineCap.Flat };
        for (var i = 0; i < 8; i++)
        {
            var a = i * Math.PI / 4;
            float cos = (float)Math.Cos(a), sin = (float)Math.Sin(a);
            g.DrawLine(teeth, c.X + cos * D(5.6f), c.Y + sin * D(5.6f), c.X + cos * D(8.6f), c.Y + sin * D(8.6f));
        }
        using var ring = new Pen(color, D(2.2f));
        var rr = D(5.4f);
        g.DrawEllipse(ring, c.X - rr, c.Y - rr, rr * 2, rr * 2);
    }

    private void PaintProblem(Graphics g, RectangleF card, (string Title, string Sub, string? Button, bool Ok) p)
    {
        var accent = p.Ok ? Theme.Ok : Theme.Warn;
        using (var path = Draw.RoundRect(card, D(14)))
        {
            using var fill = new SolidBrush(Theme.Card);
            g.FillPath(fill, path);
            using var pen = new Pen(Theme.WithAlpha(accent, 110), Math.Max(1f, D(1)));
            g.DrawPath(pen, path);
        }
        // icone
        var ic = new PointF(card.X + D(26), card.Y + card.Height / 2);
        var ir = D(11);
        using (var b = new SolidBrush(Theme.WithAlpha(accent, 40))) g.FillEllipse(b, ic.X - ir, ic.Y - ir, ir * 2, ir * 2);
        using (var pen = new Pen(accent, D(2.2f)) { StartCap = LineCap.Round, EndCap = LineCap.Round, LineJoin = LineJoin.Round })
        {
            if (p.Ok)
                g.DrawLines(pen, new[] { new PointF(ic.X - D(4.5f), ic.Y + D(0.5f)), new PointF(ic.X - D(1.2f), ic.Y + D(3.6f)), new PointF(ic.X + D(4.8f), ic.Y - D(3.6f)) });
            else
            {
                g.DrawLine(pen, ic.X, ic.Y - D(5), ic.X, ic.Y + D(1));
                using var dot = new SolidBrush(accent);
                g.FillEllipse(dot, ic.X - D(1.4f), ic.Y + D(3.4f), D(2.8f), D(2.8f));
            }
        }

        var btnW = p.Button is null ? 0 : D(p.Button.Length > 8 ? 112 : 92);
        var textX = card.X + D(48);
        var textW = card.Right - textX - D(14) - (btnW > 0 ? btnW + D(8) : 0);
        Draw.Text(g, p.Title, Theme.Body(D(12.5f), FontStyle.Bold), Theme.Text, new RectangleF(textX, card.Y + D(10), textW, D(19)));
        Draw.Text(g, p.Sub, Theme.Body(D(11)), Theme.Muted, new RectangleF(textX, card.Y + D(29), textW, D(18)));

        if (p.Button is null) return;
        var btn = new RectangleF(card.Right - D(12) - btnW, card.Y + (card.Height - D(32)) / 2, btnW, D(32));
        if (!_fixing) _hit["fix"] = btn;
        using (var path = Draw.RoundRect(btn, D(16)))
        {
            var hover = _hover == "fix" && !_fixing;
            using var fill = new LinearGradientBrush(btn, hover ? ControlPaint.Light(Theme.Accent, 0.15f) : Theme.Accent,
                hover ? ControlPaint.Light(Theme.Accent2, 0.1f) : Theme.Accent2, LinearGradientMode.Horizontal);
            g.FillPath(fill, path);
        }
        Draw.Text(g, p.Button, Theme.Display(D(12.5f)), Color.White, btn, StringAlignment.Center);
    }

    private void PaintFooter(Graphics g)
    {
        // aviso obrigatorio dos prints: uma linha discreta; o texto completo aparece ao passar o mouse
        var font = Theme.Body(D(10.5f));
        var tw = g.MeasureString(PrintsNotice, font).Width;
        var iconW = D(16);
        var total = iconW + tw;
        var x = D(LW / 2) - total / 2;
        var y = D(LH - 34);
        var color = _hover == "info" ? Theme.Muted : Theme.Faint;
        var ic = new PointF(x + D(6), y + D(9));
        var ir = D(5.5f);
        using (var pen = new Pen(color, Math.Max(1f, D(1.1f)))) g.DrawEllipse(pen, ic.X - ir, ic.Y - ir, ir * 2, ir * 2);
        using (var b = new SolidBrush(color))
        {
            g.FillEllipse(b, ic.X - D(0.8f), ic.Y - D(3.3f), D(1.6f), D(1.6f));
            g.FillRectangle(b, ic.X - D(0.7f), ic.Y - D(0.8f), D(1.4f), D(4));
        }
        var rect = new RectangleF(x + iconW, y, tw + D(4), D(18));
        Draw.Text(g, PrintsNotice, font, color, rect);
        _hit["info"] = new RectangleF(x, y - D(2), total + D(4), D(22));
    }

    private RectangleF MenuRect => R(LW - 24 - 252, 66, 252, 140);

    private void PaintMenu(Graphics g)
    {
        var m = MenuRect;
        // sombra
        for (var i = 4; i >= 1; i--)
        {
            using var sp = Draw.RoundRect(RectangleF.Inflate(new RectangleF(m.X, m.Y + D(4), m.Width, m.Height), D(i * 3), D(i * 3)), D(14 + i * 3));
            using var sb = new SolidBrush(Color.FromArgb(28, 0, 0, 0));
            g.FillPath(sb, sp);
        }
        using (var path = Draw.RoundRect(m, D(14)))
        {
            using var fill = new SolidBrush(ColorTranslator.FromHtml("#140E22"));
            g.FillPath(fill, path);
            using var pen = new Pen(Theme.WithAlpha(Theme.Accent, 120), Math.Max(1f, D(1)));
            g.DrawPath(pen, path);
        }

        // cabecalho: nome + versao
        var head = new RectangleF(m.X + D(16), m.Y + D(10), m.Width - D(32), D(24));
        Draw.Text(g, "Hidra AC", Theme.Display(D(13)), Theme.Text, head);
        Draw.Text(g, "versão " + _agent.AppVersion, Theme.Body(D(11)), Theme.Faint, head, StringAlignment.Far);
        Sep(g, m, m.Y + D(42));

        // abrir junto com o Windows
        var row1 = new RectangleF(m.X + D(4), m.Y + D(46), m.Width - D(8), D(44));
        var enabled = _status.IsAdmin;
        if (enabled)
        {
            _hit["menu.switch"] = row1;
            if (_hover == "menu.switch") using (var hb = new SolidBrush(Theme.WithAlpha(Theme.Accent, 30))) using (var hp = Draw.RoundRect(row1, D(10))) g.FillPath(hb, hp);
        }
        Draw.Text(g, "Abrir junto com o Windows", Theme.Body(D(12.5f)), enabled ? Theme.Text : Theme.Faint, new RectangleF(row1.X + D(12), row1.Y, row1.Width - D(70), row1.Height));
        PaintSwitch(g, new RectangleF(row1.Right - D(12) - D(38), row1.Y + (row1.Height - D(22)) / 2, D(38), D(22)), _status.StartWithWindows, enabled);
        Sep(g, m, row1.Bottom + D(2));

        // desconectar
        var row2 = new RectangleF(m.X + D(4), row1.Bottom + D(6), m.Width - D(8), D(42));
        _hit["menu.disconnect"] = row2;
        var confirming = Environment.TickCount64 < _confirmDisconnectUntil;
        if (_hover == "menu.disconnect") using (var hb = new SolidBrush(Theme.WithAlpha(Theme.Danger, 26))) using (var hp = Draw.RoundRect(row2, D(10))) g.FillPath(hb, hp);
        Draw.Text(g, confirming ? "Clique de novo para desconectar" : "Desconectar este PC", Theme.Body(D(12.5f), confirming ? FontStyle.Bold : FontStyle.Regular),
            confirming ? Theme.Danger : ControlPaint.Light(Theme.Danger, 0.35f), new RectangleF(row2.X + D(12), row2.Y, row2.Width - D(24), row2.Height));
    }

    private void Sep(Graphics g, RectangleF m, float y)
    {
        using var pen = new Pen(Theme.WithAlpha(Theme.Accent, 40), Math.Max(1f, D(1)));
        g.DrawLine(pen, m.X + D(14), y, m.Right - D(14), y);
    }

    private void PaintSwitch(Graphics g, RectangleF sw, bool on, bool enabled)
    {
        using (var path = Draw.RoundRect(sw, sw.Height / 2))
        {
            if (on)
            {
                using var fill = new LinearGradientBrush(sw, Theme.WithAlpha(Theme.Accent, enabled ? 255 : 110), Theme.WithAlpha(Theme.Accent2, enabled ? 255 : 110), LinearGradientMode.Horizontal);
                g.FillPath(fill, path);
            }
            else
            {
                using var fill = new SolidBrush(Theme.SwitchOff);
                g.FillPath(fill, path);
            }
        }
        var knob = sw.Height - D(6);
        var kx = on ? sw.Right - D(3) - knob : sw.X + D(3);
        using var k = new SolidBrush(enabled ? Color.White : Theme.Muted);
        g.FillEllipse(k, kx, sw.Y + D(3), knob, knob);
    }

    // ------------------------------------------------------------------ mouse e teclado

    private string? HitAt(Point p)
    {
        // com o menu aberto, so o menu e a engrenagem respondem (o resto fica embaixo dele)
        if (_menuOpen)
        {
            foreach (var key in new[] { "menu.switch", "menu.disconnect", "gear" })
                if (_hit.TryGetValue(key, out var r) && r.Contains(p)) return key;
            return MenuRect.Contains(p) ? "menu" : null;
        }
        return _hit.FirstOrDefault(kv => kv.Value.Contains(p)).Key;
    }

    protected override void OnMouseMove(MouseEventArgs e)
    {
        base.OnMouseMove(e);
        var hit = HitAt(e.Location);
        if (hit == "menu") hit = null;
        if (hit != _hover)
        {
            _hover = hit;
            Cursor = hit is null || hit == "info" ? Cursors.Default : Cursors.Hand;
            UpdateTip();
            Invalidate();
        }
    }

    private void UpdateTip()
    {
        try
        {
            if (_hover == "info" && !_tipShown && _hit.TryGetValue("info", out var r))
            {
                _tipShown = true;
                _tip.Show(PrintsDetail, this, (int)r.X, (int)(r.Y - D(46)), 8000);
            }
            else if (_hover != "info" && _tipShown)
            {
                _tipShown = false;
                _tip.Hide(this);
            }
        }
        catch (Exception ex)
        {
            UiErrors.Report("MainForm.UpdateTip", ex);
        }
    }

    protected override void OnMouseLeave(EventArgs e)
    {
        base.OnMouseLeave(e);
        if (_hover is null) return;
        _hover = null;
        Cursor = Cursors.Default;
        UpdateTip();
        Invalidate();
    }

    protected override void OnKeyDown(KeyEventArgs e)
    {
        base.OnKeyDown(e);
        if (e.KeyCode == Keys.Escape && _menuOpen)
        {
            _menuOpen = false;
            e.Handled = true;
            Invalidate();
        }
    }

    protected override async void OnMouseClick(MouseEventArgs e)
    {
        base.OnMouseClick(e);
        if (e.Button != MouseButtons.Left) return;
        var hit = HitAt(e.Location);
        try
        {
            switch (hit)
            {
                case "gear":
                    _menuOpen = !_menuOpen;
                    _confirmDisconnectUntil = 0;
                    Invalidate();
                    break;
                case "menu":
                    break; // clique no meio do menu: nada
                case "fix":
                    await FixServicesAsync();
                    break;
                case "menu.switch":
                    await ToggleStartWithWindowsAsync();
                    break;
                case "menu.disconnect":
                    if (Environment.TickCount64 < _confirmDisconnectUntil)
                    {
                        _confirmDisconnectUntil = 0;
                        _menuOpen = false;
                        await _agent.ForgetDeviceAsync();
                    }
                    else
                    {
                        _confirmDisconnectUntil = Environment.TickCount64 + 4000;
                        Invalidate();
                    }
                    break;
                default:
                    if (_menuOpen)
                    {
                        _menuOpen = false; // clique fora fecha o menu
                        Invalidate();
                    }
                    break;
            }
        }
        catch (Exception ex)
        {
            Log.Error("clique na tela falhou", ex);
        }
    }

    // ------------------------------------------------------------------ codigo copiado na sala

    private bool _fillingFromClipboard;

    /// <summary>
    /// O jogador clica em "Copiar codigo" na sala do campeonato e abre o app: se a area de transferencia tem so
    /// um codigo valido, o campo ja vem preenchido e o botao vira "Conectar com o código copiado". Nunca conecta
    /// sozinho (o jogador confirma com um clique) e so le a area de transferencia com a janela em primeiro plano
    /// na tela do codigo, com o campo vazio ou ja preenchido por ela.
    /// </summary>
    private void TryClipboardCode()
    {
        if (_status.Phase != AgentPhase.NeedCode || !Visible || PreviewScale is not null || ActiveForm != this) return;
        if (_code.Text.Length > 0 && !_codeFromClipboard) return; // o jogador esta digitando: nao mexe
        try
        {
            if (!Clipboard.ContainsText()) return;
            if (!PairCode.TryFromClipboard(Clipboard.GetText(), out var code) || code == _lastClipboardCode) return;
            _lastClipboardCode = code;
            _fillingFromClipboard = true;
            try { _code.Text = code; } finally { _fillingFromClipboard = false; }
            _code.SelectionStart = _code.Text.Length;
            _codeFromClipboard = true;
            _codeError = "";
            _connect.Text = "Conectar com o código copiado";
            _connect.Focus();
            Invalidate();
        }
        catch (Exception ex)
        {
            // area de transferencia ocupada por outro programa: tenta de novo no proximo segundo
            Log.Warn("ler codigo copiado: " + ex.Message);
        }
    }

    protected override void OnActivated(EventArgs e)
    {
        base.OnActivated(e);
        TryClipboardCode();
    }

    // ------------------------------------------------------------------ acoes

    private async Task ConnectAsync()
    {
        if (!_connect.Enabled) return;
        _codeError = "";
        if (!PairCode.TryNormalize(_code.Text, out var code))
        {
            _codeError = "Código inválido. Ele tem 8 letras e números, tipo ABCD-2345.";
            Invalidate();
            return;
        }
        _connect.Enabled = false;
        _connect.Text = "Conectando…";
        Invalidate();
        try
        {
            var error = await _agent.PairAsync(code);
            if (error is null)
            {
                _code.Text = "";
                _agent.Start();
                ApplyStatus(_agent.Snapshot());
            }
            else
            {
                _codeError = error;
            }
        }
        catch (Exception ex)
        {
            Log.Error("parear (tela) falhou", ex);
            _codeError = "Algo deu errado. Tente de novo.";
        }
        finally
        {
            _connect.Enabled = true;
            _connect.Text = _codeFromClipboard && _code.Text.Length > 0 ? "Conectar com o código copiado" : "Conectar";
            Invalidate();
        }
    }

    private async Task FixServicesAsync()
    {
        if (_fixing) return;
        _fixing = true;
        _servicesNote = "";
        Invalidate();
        try
        {
            var lines = await _agent.FixServicesAsync();
            var failed = lines.Where(l => l.StartsWith("✗", StringComparison.Ordinal))
                .Select(l => l[2..].Split(':')[0]).ToList();
            _servicesNoteOk = failed.Count == 0;
            _servicesNote = failed.Count == 0 ? "Serviços ligados." : "Não deu para ligar: " + string.Join(", ", failed.Select(ServiceDefaults.ShortName));
            _servicesNoteUntil = Environment.TickCount64 + 5000;
        }
        catch (Exception ex)
        {
            Log.Error("ativar servicos (tela) falhou", ex);
            _servicesNoteOk = false;
            _servicesNote = "Não deu para ligar os serviços.";
        }
        finally
        {
            _fixing = false;
            Invalidate();
        }
    }

    private async Task ToggleStartWithWindowsAsync()
    {
        var err = await _agent.SetStartWithWindowsAsync(!_status.StartWithWindows);
        if (err is not null) Log.Warn("abrir com o Windows: " + err);
        ApplyStatus(_agent.Snapshot());
    }

    // ------------------------------------------------------------------ animacao

    private void Tick()
    {
        var now = Environment.TickCount64;
        if (now - _lastFull >= 1000)
        {
            _lastFull = now;
            TryClipboardCode(); // copiou o codigo na sala com o app ja aberto: aparece em ate 1 s
            Invalidate(); // confirmacao de desconectar, aviso "servicos ligados" sumindo
            return;
        }
        if (_menuOpen) return; // o menu fica por cima do emblema: sem pulso enquanto aberto
        Invalidate(Rectangle.Round(_emblemArea));
    }

    private void UpdateTimer()
    {
        var run = Visible && WindowState != FormWindowState.Minimized;
        if (run != _timer.Enabled) _timer.Enabled = run;
    }

    protected override void OnVisibleChanged(EventArgs e)
    {
        base.OnVisibleChanged(e);
        if (Visible) PlaceInCorner(); // toda vez que abre (inicio, bandeja, alerta) volta para o canto
        else _menuOpen = false;
        UpdateTimer();
    }

    protected override void OnResize(EventArgs e)
    {
        base.OnResize(e);
        UpdateTimer();
    }

    // ------------------------------------------------------------------ janela

    public void ShowAndFocus()
    {
        if (!Visible) Show();
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        PlaceInCorner();
        Activate();
        BringToFront();
        if (_status.Phase != AgentPhase.NeedCode) _ = _agent.RefreshServicesAsync();
    }

    public void CloseForReal()
    {
        _allowClose = true;
        Close();
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        try
        {
            var on = 1;
            Native.DwmSetWindowAttribute(Handle, 20, ref on, sizeof(int));        // DWMWA_USE_IMMERSIVE_DARK_MODE
            var round = 2;
            Native.DwmSetWindowAttribute(Handle, 33, ref round, sizeof(int));     // DWMWA_WINDOW_CORNER_PREFERENCE = arredondado
            var caption = 0x000B0607;                                             // #07060B em COLORREF (0x00BBGGRR)
            Native.DwmSetWindowAttribute(Handle, 35, ref caption, sizeof(int));   // DWMWA_CAPTION_COLOR
            var border = 0x0040212A;                                              // #2A2140
            Native.DwmSetWindowAttribute(Handle, 34, ref border, sizeof(int));    // DWMWA_BORDER_COLOR
            var text = 0x00FEE9ED;                                                // #EDE9FE
            Native.DwmSetWindowAttribute(Handle, 36, ref text, sizeof(int));      // DWMWA_TEXT_COLOR
        }
        catch
        {
            // Windows antigo: barra padrao
        }
        if (PreviewScale is null) UpdateScale();
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (!_allowClose && e.CloseReason == CloseReason.UserClosing)
        {
            e.Cancel = true;
            Hide();
            if (!_hintShown)
            {
                _hintShown = true;
                HiddenToTray?.Invoke();
            }
            return;
        }
        base.OnFormClosing(e);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            Microsoft.Win32.SystemEvents.DisplaySettingsChanged -= OnDisplayChanged;
            _timer.Dispose(); // fontes: nenhuma e descartada aqui (cache estatico / fontes dos controles ficam com eles)
            _tip.Dispose();
            _emblemBase?.Dispose();
            _emblemWork?.Dispose();
            _aura?.Dispose();
        }
        base.Dispose(disposing);
    }
}
