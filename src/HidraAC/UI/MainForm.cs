using System.Drawing;
using System.Drawing.Drawing2D;
using HidraAC.Core;
using HidraAC.Platform;

namespace HidraAC.UI;

/// <summary>
/// Janela unica, toda desenhada (owner-draw): cabecalho com a logo, emblema de escudo com pulso, estado do
/// jogador, cartoes de informacao e rodape. O jogador nunca ve achados/alertas: so o estado de protecao.
/// Medidas em pixels logicos (96 DPI) multiplicadas pela escala da tela.
/// </summary>
internal sealed class MainForm : Form
{
    private const float LW = 420, LH = 620;
    private const float RowH = 38, CellH = 22;

    private readonly Agent _agent;
    private AgentStatus _status;
    private PlayerView _view;
    private float _s = 1f;
    private readonly Dictionary<string, RectangleF> _hit = new();
    private readonly System.Windows.Forms.Timer _timer = new() { Interval = 50 };
    private long _lastFull;

    // tela de codigo
    private readonly TextBox _code = new();
    private readonly GradientButton _connect = new();
    private string _codeError = "";
    private bool _codeFromClipboard;   // o campo foi preenchido com o codigo copiado na sala
    private string _lastClipboardCode = "";

    // tela de status
    private bool _servicesExpanded;
    private string _servicesNote = "";
    private bool _fixing;
    private long _confirmDisconnectUntil;
    private string? _hover;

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

    /// <summary>Fonte de desenho: vem do cache estatico (FontCache), que nunca descarta. A chave so documenta o uso.</summary>
    private static Font F(string key, Func<Font> make) => make();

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
        var bmp = new Bitmap(size.Width, size.Height);
        using (var g = Graphics.FromImage(bmp)) OnPaint(new PaintEventArgs(g, new Rectangle(Point.Empty, size)));
        foreach (Control c in Controls)
            if (c.Visible) c.DrawToBitmap(bmp, c.Bounds);
        return bmp;
    }

    internal void ExpandServicesForPreview()
    {
        _servicesExpanded = true;
        Invalidate();
    }

    internal void ApplyPreviewScale(float scale)
    {
        PreviewScale = scale;
        UpdateScale();
    }

    private RectangleF FieldBox => R(40, 290, 340, 60);

    private void LayoutChildren()
    {
        var monoPx = D(28);
        if (_code.Font is null || Math.Abs(_code.Font.Size - monoPx) > 0.05f || _code.Font.Unit != GraphicsUnit.Pixel)
            _code.Font = FontCache.Owned(Theme.MonoFamily, monoPx, FontStyle.Bold);
        var box = FieldBox;
        _code.Width = (int)(box.Width - D(24));
        _code.Location = new Point((int)(box.X + D(12)), (int)(box.Y + (box.Height - _code.Height) / 2));
        var btn = R(40, 366, 340, 48);
        _connect.Bounds = Rectangle.Round(btn);
        var btnPx = D(16);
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
        if (code && !string.IsNullOrEmpty(s.Message)) _codeError = s.Message!;
        if (!code && s.AutoFixActive && _servicesNote.StartsWith("Não deu", StringComparison.Ordinal)) _servicesNote = "";
        Invalidate();
    }

    private (Color Main, Color Light, Color Title, char Badge) StateColors() => _view.Kind switch
    {
        PlayerStateKind.Protected => (Theme.Ok, ControlPaint.Light(Theme.Ok, 0.4f), Theme.Ok, '✓'),
        PlayerStateKind.Banned => (Theme.Danger, ControlPaint.Light(Theme.Danger, 0.3f), Theme.Danger, '✕'),
        PlayerStateKind.NeedsAdmin or PlayerStateKind.Outdated => (Theme.Warn, ControlPaint.Light(Theme.Warn, 0.3f), Theme.Warn, '!'),
        _ => (Theme.Gray, Theme.Muted, Theme.Gray, ' '),
    };

    // ------------------------------------------------------------------ desenho

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        try
        {
            Theme.HighQuality(g);
            g.Clear(Theme.Background);
            _hit.Clear();

            Draw.Glow(g, new PointF(D(210), D(150)), D(230), Theme.Accent, 22);
            PaintHeader(g);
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

    private void PaintHeader(Graphics g)
    {
        // logo da Hidra (390x360 -> mantem a proporcao) + "HIDRA AC" prateado com letras espacadas
        var logo = Assets.Logo;
        var lh = D(48);
        var lw = lh * logo.Width / logo.Height;
        g.DrawImage(logo, D(20), D(14), lw, lh);
        var tx = D(20) + lw + D(8);
        Draw.SpacedGradientText(g, "HIDRA AC", F("title", () => Theme.Display(D(22))), new PointF(tx, D(17)), D(3), Theme.SilverLight, Theme.Silver);
        Draw.Text(g, "Anti-cheat oficial · BLACK HOLE Esports", F("sub", () => Theme.Body(D(11.5f))), Theme.Muted, new RectangleF(tx + D(1), D(45), D(300), D(16)));
        Draw.Text(g, "v" + _agent.AppVersion, F("ver", () => Theme.Body(D(10.5f))), Theme.Faint, R(316, 24, 80, 14), StringAlignment.Far);
    }

    /// <summary>Emblema: a logo da Hidra grande com brilho/anel pulsando na cor do estado e um selo (✓ ✕ !).</summary>
    private void PaintEmblem(Graphics g, PointF c, Color main, Color light, char badge)
    {
        var t = Environment.TickCount64 % 2600 / 2600.0;
        var p = PreviewScale is null ? (float)(0.5 + 0.5 * Math.Sin(t * Math.PI * 2)) : 0.6f;

        Draw.Glow(g, c, D(86 + 8 * p), main, (int)(60 + 45 * p));
        using (var ring = new Pen(Theme.WithAlpha(main, (int)(70 + 60 * p)), D(1.6f)))
        {
            var rr = D(62 + 3 * p);
            g.DrawEllipse(ring, c.X - rr, c.Y - rr, rr * 2, rr * 2);
        }
        using (var ring2 = new Pen(Theme.WithAlpha(light, (int)(25 + 25 * p)), D(1)))
        {
            var rr = D(69 + 4 * p);
            g.DrawEllipse(ring2, c.X - rr, c.Y - rr, rr * 2, rr * 2);
        }

        // disco escuro atras da logo: o brilho do estado nao "vaza" pelas partes escuras da arte
        using (var disc = new SolidBrush(Theme.WithAlpha(Theme.Background, 215)))
        {
            var dr = D(57);
            g.FillEllipse(disc, c.X - dr, c.Y - dr, dr * 2, dr * 2);
        }
        var logo = Assets.Logo;
        var h = D(108);
        var w = h * logo.Width / logo.Height;
        var dest = new RectangleF(c.X - w / 2, c.Y - h / 2, w, h);
        g.DrawImage(logo, dest);

        if (badge == ' ') return;
        var br = D(12);
        var bc = new PointF(c.X, c.Y + D(55)); // embaixo, na ponta do escudo (nao cobre o texto da logo)
        var badgeColor = badge == '✓' ? Theme.Ok : main;
        using (var b = new SolidBrush(badgeColor)) g.FillEllipse(b, bc.X - br, bc.Y - br, br * 2, br * 2);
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
        PaintEmblem(g, new PointF(D(210), D(144)), Theme.Accent, Theme.Accent2, ' ');
        Draw.Text(g, "Conecte este PC", F("state", () => Theme.Display(D(26))), Theme.Text, R(24, 212, 372, 38), StringAlignment.Center);
        Draw.Text(g, "Cole o código da sala do campeonato", F("ctx", () => Theme.Body(D(13))), Theme.Muted, R(24, 250, 372, 20), StringAlignment.Center);

        var box = FieldBox;
        using (var path = Draw.RoundRect(box, D(14)))
        {
            using var fill = new SolidBrush(Theme.Card);
            g.FillPath(fill, path);
            using var pen = new Pen(_code.Focused ? Theme.Accent : Theme.CardBorder, _code.Focused ? D(1.6f) : D(1));
            g.DrawPath(pen, path);
        }

        // Codigo veio do "Copiar codigo" da sala: selo verde. Senao, a dica de onde pegar (botao da sala em roxo).
        var hintFont = F("hint", () => Theme.Body(D(12)));
        const string a = "Na sala do campeonato, clique em ", b = "Copiar código";
        if (_codeFromClipboard)
        {
            Draw.Text(g, "✓  Código copiado na sala detectado", F("hintok", () => Theme.Body(D(12), FontStyle.Bold)), Theme.Ok, R(24, 424, 372, 20), StringAlignment.Center);
        }
        else
        {
            using var fmt = (StringFormat)StringFormat.GenericTypographic.Clone();
            fmt.FormatFlags |= StringFormatFlags.MeasureTrailingSpaces;
            var wa = g.MeasureString(a, hintFont, PointF.Empty, fmt).Width;
            var wb = g.MeasureString(b, hintFont, PointF.Empty, fmt).Width;
            var x = D(210) - (wa + wb) / 2;
            var y = D(428);
            using var muted = new SolidBrush(Theme.Muted);
            using var accent = new SolidBrush(Theme.Accent2);
            g.DrawString(a, hintFont, muted, x, y, fmt);
            g.DrawString(b, hintFont, accent, x + wa, y, fmt);
        }

        if (!string.IsNullOrEmpty(_codeError))
            Draw.Text(g, _codeError, F("err", () => Theme.Body(D(12.5f))), Theme.Danger, R(40, 452, 340, 48), StringAlignment.Center, StringAlignment.Near, wrap: true);

        Draw.Text(g, "Durante o campeonato o Hidra AC confere programas, serviços e aparelhos do PC e envia prints da tela para a organização.",
            F("note", () => Theme.Body(D(11))), Theme.Faint, R(36, 562, 348, 40), StringAlignment.Center, StringAlignment.Center, wrap: true);
    }

    private void PaintStatus(Graphics g)
    {
        var (main, light, titleColor, badge) = StateColors();
        PaintEmblem(g, new PointF(D(210), D(144)), main, light, badge);
        Draw.Text(g, _view.Title, F("state", () => Theme.Display(D(26))), titleColor, R(24, 212, 372, 38), StringAlignment.Center);
        Draw.Text(g, _view.Context, F("ctx", () => Theme.Body(D(13))), Theme.Muted, R(24, 250, 372, 20), StringAlignment.Center);

        // cartao do jogador
        var card = R(24, 286, 372, 54);
        FillCard(g, card);
        var name = PlayerView.CleanName(_status.PlayerName);
        var avatar = new RectangleF(card.X + D(12), card.Y + D(10), D(34), D(34));
        using (var av = new LinearGradientBrush(avatar, Theme.Accent2, Theme.AccentDeep, LinearGradientMode.ForwardDiagonal)) g.FillEllipse(av, avatar);
        Draw.Text(g, PlayerView.Initial(_status.PlayerName), F("init", () => Theme.Display(D(16))), Color.White, avatar, StringAlignment.Center);
        Draw.Text(g, name, F("name", () => Theme.Body(D(14.5f), FontStyle.Bold)), Theme.Text, new RectangleF(card.X + D(58), card.Y, card.Width - D(140), card.Height));
        Draw.Text(g, "Jogador", F("small", () => Theme.Body(D(11))), Theme.Faint, new RectangleF(card.Right - D(90), card.Y, D(76), card.Height), StringAlignment.Far);

        // cartao de informacoes
        var (active, total) = PlayerView.CountServices(_status.Services);
        var expandedH = _servicesExpanded ? CellH * 2 + 10 + (ServicesNote() is null ? 0 : CellH) : 0;
        var info = R(24, 350, 372, RowH * 3 + expandedH);
        FillCard(g, info);
        var label = F("label", () => Theme.Body(D(12.5f)));
        var value = F("value", () => Theme.Body(D(12.5f), FontStyle.Bold));

        var row1 = new RectangleF(info.X, info.Y, info.Width, D(RowH));
        _hit["services"] = row1;
        if (_hover == "services") using (var hb = new SolidBrush(Theme.WithAlpha(Theme.Accent, 18))) using (var hp = Draw.RoundRect(row1, D(14))) g.FillPath(hb, hp);
        Draw.Text(g, "Serviços do Windows", label, Theme.Muted, Inset(row1, 16, 0));
        var allOk = total > 0 && active == total;
        Draw.Text(g, $"{active} de {total} ativos{(allOk ? "  ✓" : "")}", value, allOk ? Theme.Ok : Theme.Warn,
            new RectangleF(row1.X, row1.Y, row1.Width - D(34), row1.Height), StringAlignment.Far);
        Chevron(g, new PointF(row1.Right - D(20), row1.Y + row1.Height / 2), _servicesExpanded);

        var y = row1.Bottom;
        if (_servicesExpanded)
        {
            var cellW = (info.Width - D(32)) / 4;
            var cellFont = F("cell", () => Theme.Body(D(11.5f)));
            for (var i = 0; i < _status.Services.Count && i < 8; i++)
            {
                var svc = _status.Services[i];
                var cell = new RectangleF(info.X + D(16) + cellW * (i % 4), y + D(2) + D(CellH) * (i / 4), cellW, D(CellH));
                Draw.Text(g, (svc.Ok ? "✓ " : "✗ ") + ServiceDefaults.ShortName(svc.Name), cellFont, svc.Ok ? Theme.Ok : Theme.Danger, cell);
            }
            y += D(CellH * 2 + 10);
            var note = ServicesNote();
            if (note is not null)
            {
                var noteRect = new RectangleF(info.X + D(16), y - D(4), info.Width - D(32), D(CellH));
                var isLink = note == LinkFix;
                if (isLink)
                {
                    var nf = F(_hover == "fix" ? "linku" : "link", () => Theme.Body(D(12), _hover == "fix" ? FontStyle.Underline | FontStyle.Bold : FontStyle.Bold));
                    var size = g.MeasureString(note, nf);
                    _hit["fix"] = new RectangleF(noteRect.X, noteRect.Y, size.Width, noteRect.Height);
                    Draw.Text(g, note, nf, Theme.Accent2, noteRect);
                }
                else
                {
                    Draw.Text(g, note, F("cell", () => Theme.Body(D(11.5f))), Theme.Muted, noteRect);
                }
                y += D(CellH);
            }
        }

        Separator(g, info, y);
        var row2 = new RectangleF(info.X, y, info.Width, D(RowH));
        Draw.Text(g, "Última verificação", label, Theme.Muted, Inset(row2, 16, 0));
        var ago = _status.LastScanUtc is null ? "aguardando…" : PlayerView.Ago(DateTime.UtcNow - _status.LastScanUtc.Value);
        Draw.Text(g, ago, value, Theme.Text, Inset(row2, 16, 0), StringAlignment.Far);

        Separator(g, info, row2.Bottom);
        var row3 = new RectangleF(info.X, row2.Bottom, info.Width, D(RowH));
        Draw.Text(g, "Conexão", label, Theme.Muted, Inset(row3, 16, 0));
        var online = _view.Connection == "online";
        var connText = _view.Connection;
        var vw = g.MeasureString(connText, value).Width;
        var dotC = new PointF(row3.Right - D(16) - vw - D(8), row3.Y + row3.Height / 2);
        using (var dot = new SolidBrush(online ? Theme.Ok : Theme.Gray)) g.FillEllipse(dot, dotC.X - D(3.5f), dotC.Y - D(3.5f), D(7), D(7));
        Draw.Text(g, connText, value, online ? Theme.Text : Theme.Muted, Inset(row3, 16, 0), StringAlignment.Far);

        PaintFooter(g);
    }

    private const string LinkFix = "Ligar serviços agora";

    private string? ServicesNote()
    {
        if (!string.IsNullOrEmpty(_servicesNote)) return _servicesNote;
        var (active, total) = PlayerView.CountServices(_status.Services);
        if (_status.AutoFixActive) return "Ligados automaticamente pelo Hidra AC";
        if (active == total) return null;
        return _status.IsAdmin ? LinkFix : "Abra o Hidra AC como administrador para ligar";
    }

    private void PaintFooter(Graphics g)
    {
        // interruptor "Abrir junto com o Windows"
        var on = _status.StartWithWindows;
        var enabled = _status.IsAdmin;
        var sw = R(24, 548, 38, 22);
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
        using (var k = new SolidBrush(enabled ? Color.White : Theme.Muted)) g.FillEllipse(k, kx, sw.Y + D(3), knob, knob);
        var swLabel = R(72, 546, 320, 26);
        Draw.Text(g, "Abrir junto com o Windows", F("label", () => Theme.Body(D(12.5f))), enabled ? Theme.Text : Theme.Faint, swLabel);
        if (enabled) _hit["switch"] = RectangleF.Union(sw, new RectangleF(swLabel.X, swLabel.Y, D(180), swLabel.Height));

        Draw.Text(g, "Prints da tela são enviados para a organização durante o campeonato.", F("note", () => Theme.Body(D(11))),
            Theme.Faint, R(24, 578, 372, 16), StringAlignment.Center);

        var confirming = Environment.TickCount64 < _confirmDisconnectUntil;
        var text = confirming ? "Clique de novo para desconectar este PC" : "Desconectar este PC";
        var font = F(_hover == "disconnect" ? "dlu" : "dl", () => Theme.Body(D(11.5f), _hover == "disconnect" ? FontStyle.Underline : FontStyle.Regular));
        var tw = g.MeasureString(text, font).Width;
        var linkRect = new RectangleF(D(210) - tw / 2, D(596), tw, D(18));
        _hit["disconnect"] = linkRect;
        Draw.Text(g, text, font, confirming ? Theme.Danger : Theme.Muted, R(24, 596, 372, 18), StringAlignment.Center);
    }

    private void FillCard(Graphics g, RectangleF r)
    {
        using var path = Draw.RoundRect(r, D(14));
        using var fill = new SolidBrush(Theme.Card);
        g.FillPath(fill, path);
        using var pen = new Pen(Theme.CardBorder, Math.Max(1f, D(1)));
        g.DrawPath(pen, path);
    }

    private void Separator(Graphics g, RectangleF card, float y)
    {
        using var pen = new Pen(Theme.WithAlpha(Theme.Accent, 34), Math.Max(1f, D(1)));
        g.DrawLine(pen, card.X + D(16), y, card.Right - D(16), y);
    }

    private void Chevron(Graphics g, PointF c, bool up)
    {
        using var pen = new Pen(Theme.Muted, D(1.6f)) { StartCap = LineCap.Round, EndCap = LineCap.Round, LineJoin = LineJoin.Round };
        var dy = up ? -D(2) : D(2);
        g.DrawLines(pen, new[] { new PointF(c.X - D(4.5f), c.Y - dy), new PointF(c.X, c.Y + dy), new PointF(c.X + D(4.5f), c.Y - dy) });
    }

    private RectangleF Inset(RectangleF r, float dx, float dy) => RectangleF.Inflate(r, -D(dx), -D(dy));

    // ------------------------------------------------------------------ mouse

    protected override void OnMouseMove(MouseEventArgs e)
    {
        base.OnMouseMove(e);
        var hit = _hit.FirstOrDefault(kv => kv.Value.Contains(e.Location)).Key;
        if (hit != _hover)
        {
            _hover = hit;
            Cursor = hit is null ? Cursors.Default : Cursors.Hand;
            Invalidate();
        }
    }

    protected override void OnMouseLeave(EventArgs e)
    {
        base.OnMouseLeave(e);
        if (_hover is null) return;
        _hover = null;
        Cursor = Cursors.Default;
        Invalidate();
    }

    protected override async void OnMouseClick(MouseEventArgs e)
    {
        base.OnMouseClick(e);
        if (e.Button != MouseButtons.Left) return;
        var hit = _hit.FirstOrDefault(kv => kv.Value.Contains(e.Location)).Key;
        try
        {
            switch (hit)
            {
                case "services":
                    _servicesExpanded = !_servicesExpanded;
                    if (_servicesExpanded) _ = _agent.RefreshServicesAsync();
                    Invalidate();
                    break;
                case "fix":
                    await FixServicesAsync();
                    break;
                case "switch":
                    await ToggleStartWithWindowsAsync();
                    break;
                case "disconnect":
                    if (Environment.TickCount64 < _confirmDisconnectUntil)
                    {
                        _confirmDisconnectUntil = 0;
                        _servicesExpanded = false;
                        await _agent.ForgetDeviceAsync();
                    }
                    else
                    {
                        _confirmDisconnectUntil = Environment.TickCount64 + 4000;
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
        _servicesNote = "Ligando serviços…";
        Invalidate();
        try
        {
            var lines = await _agent.FixServicesAsync();
            var failed = lines.Where(l => l.StartsWith("✗", StringComparison.Ordinal))
                .Select(l => l[2..].Split(':')[0]).ToList();
            _servicesNote = failed.Count == 0 ? "Serviços ligados." : "Não deu para ligar: " + string.Join(", ", failed);
        }
        catch (Exception ex)
        {
            Log.Error("ativar servicos (tela) falhou", ex);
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
            Invalidate(); // "ha 12 s", confirmacao de desconectar
            return;
        }
        Invalidate(Rectangle.Round(new RectangleF(D(210 - 100), D(144 - 100), D(200), D(200))));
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
        }
        base.Dispose(disposing);
    }
}
