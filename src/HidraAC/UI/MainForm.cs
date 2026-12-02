using System.Drawing;
using HidraAC.Core;
using HidraAC.Platform;

namespace HidraAC.UI;

/// <summary>Janela unica: tela de codigo ou tela de status. Fechar so esconde (continua na bandeja).</summary>
internal sealed class MainForm : Form
{
    private const int W = 440;
    private const int Pad = 24;
    private const int ContentW = W - 2 * Pad;

    private readonly Agent _agent;
    private bool _allowClose;
    private bool _hintShown;

    // tela de codigo
    private readonly Panel _codeScreen = new();
    private readonly TextBox _codeBox = new();
    private readonly Button _connectBtn = Theme.PrimaryButton("Conectar");
    private readonly Label _codeError = Theme.Label("", 9.5f, Theme.Danger);

    // tela de status
    private readonly Panel _statusScreen = new();
    private readonly Label _player = Theme.Label("", 10.5f, Theme.Muted);
    private readonly Label _statusBig = Theme.Label("", 22f, Theme.Gray, FontStyle.Bold);
    private readonly Label _game = Theme.Label("", 10.5f, Theme.Text);
    private readonly TableLayoutPanel _servicesGrid = new();
    private readonly Button _fixBtn = Theme.GhostButton("Ativar serviços obrigatórios", Theme.Accent);
    private readonly Label _fixResult = Theme.Label("", 8.5f, Theme.Muted);
    private readonly Label _autoFixLabel = Theme.Label("✓ Serviços ligados automaticamente", 10f, Theme.Ok);
    private readonly CheckBox _startWithWindows = new();
    private bool _applying;
    private readonly Label _message = Theme.Label("", 9.5f, Theme.Warn);
    private readonly Button _disconnectBtn = Theme.GhostButton("Desconectar este PC", Theme.PanelBorder);

    public event Action? HiddenToTray;

    public MainForm(Agent agent)
    {
        _agent = agent;
        SuspendLayout();
        Text = "Hidra AC";
        Icon = Theme.AppIcon();
        AutoScaleDimensions = new SizeF(96f, 96f);
        AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(W, 640);
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Theme.Background;
        ForeColor = Theme.Text;
        Font = Theme.Font(10f);

        var title = Theme.Label("HIDRA AC", 22f, Theme.Accent, FontStyle.Bold);
        title.SetBounds(Pad, 18, ContentW, 44);
        var sub = Theme.Label("Anti-cheat do campeonato BLACK HOLE", 9.5f, Theme.Muted);
        sub.SetBounds(Pad, 62, ContentW, 22);
        Controls.Add(title);
        Controls.Add(sub);

        BuildCodeScreen();
        BuildStatusScreen();
        Controls.Add(_codeScreen);
        Controls.Add(_statusScreen);

        // ResumeLayout aplica a escala de DPI (125%, 150%...) nas posicoes que foram dadas em 96 DPI.
        ResumeLayout(false);
        PerformLayout();
        ApplyStatus(_agent.Snapshot());
    }

    // ------------------------------------------------------------------ montagem

    private void BuildCodeScreen()
    {
        _codeScreen.SetBounds(0, 100, W, 540);
        _codeScreen.BackColor = Theme.Background;

        var lbl = Theme.Label("Digite o código que aparece no site", 10.5f, Theme.Text);
        lbl.SetBounds(Pad, 30, ContentW, 24);

        _codeBox.SetBounds(Pad, 62, ContentW, 50);
        _codeBox.Font = new Font("Consolas", 24f, FontStyle.Bold);
        _codeBox.TextAlign = HorizontalAlignment.Center;
        _codeBox.CharacterCasing = CharacterCasing.Upper;
        _codeBox.MaxLength = 16;
        _codeBox.PlaceholderText = "XXXX-XXXX";
        _codeBox.BackColor = Theme.Panel;
        _codeBox.ForeColor = Theme.Text;
        _codeBox.BorderStyle = BorderStyle.FixedSingle;
        _codeBox.KeyDown += (_, e) =>
        {
            if (e.KeyCode == Keys.Enter)
            {
                e.SuppressKeyPress = true;
                _connectBtn.PerformClick();
            }
        };

        _connectBtn.SetBounds(Pad, 128, ContentW, 46);
        _connectBtn.Click += async (_, _) => await ConnectAsync();

        var hint = Theme.Label("Gere o código no site em blackholecup.com.br/hidra", 9.5f, Theme.Muted);
        hint.SetBounds(Pad, 186, ContentW, 22);
        hint.TextAlign = ContentAlignment.MiddleCenter;

        _codeError.SetBounds(Pad, 220, ContentW, 70);
        _codeError.TextAlign = ContentAlignment.TopCenter;

        var notice = Theme.Label("Durante o campeonato o Hidra AC confere programas, serviços e aparelhos do PC e envia prints da tela para a organização.", 8.5f, Theme.Muted);
        notice.SetBounds(Pad, 460, ContentW, 48);
        notice.TextAlign = ContentAlignment.BottomCenter;

        _codeScreen.Controls.AddRange(new Control[] { lbl, _codeBox, _connectBtn, hint, _codeError, notice });
    }

    private void BuildStatusScreen()
    {
        _statusScreen.SetBounds(0, 96, W, 544);
        _statusScreen.BackColor = Theme.Background;

        _player.SetBounds(Pad, 0, ContentW, 24);

        var statusCard = new Card();
        statusCard.SetBounds(Pad, 30, ContentW, 96);
        _statusBig.SetBounds(16, 10, ContentW - 32, 44);
        _game.SetBounds(16, 58, ContentW - 32, 26);
        statusCard.Controls.Add(_statusBig);
        statusCard.Controls.Add(_game);

        var servicesCard = new Card();
        servicesCard.SetBounds(Pad, 136, ContentW, 150);
        var svcTitle = Theme.Label("Serviços obrigatórios", 10f, Theme.Muted, FontStyle.Bold);
        svcTitle.SetBounds(16, 10, ContentW - 32, 22);
        _servicesGrid.SetBounds(16, 36, ContentW - 32, 104);
        _servicesGrid.ColumnCount = 2;
        _servicesGrid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 50f));
        _servicesGrid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 50f));
        _servicesGrid.BackColor = Theme.Panel;
        servicesCard.Controls.Add(svcTitle);
        servicesCard.Controls.Add(_servicesGrid);

        _fixBtn.SetBounds(Pad, 296, ContentW, 40);
        _fixBtn.Click += async (_, _) => await FixServicesAsync();
        _autoFixLabel.SetBounds(Pad, 296, ContentW, 40);
        _autoFixLabel.TextAlign = ContentAlignment.MiddleCenter;
        _autoFixLabel.Visible = false;

        _fixResult.SetBounds(Pad, 340, ContentW, 42);

        _startWithWindows.Text = "Abrir junto com o Windows";
        _startWithWindows.SetBounds(Pad, 384, ContentW, 26);
        _startWithWindows.ForeColor = Theme.Text;
        _startWithWindows.BackColor = Theme.Background;
        _startWithWindows.FlatStyle = FlatStyle.Flat;
        _startWithWindows.Font = Theme.Font(9.5f);
        _startWithWindows.Cursor = Cursors.Hand;
        _startWithWindows.CheckedChanged += async (_, _) => await ToggleStartWithWindowsAsync();

        _message.SetBounds(Pad, 412, ContentW, 44);

        var notice = Theme.Label("Prints da tela são enviados para a organização durante o campeonato.", 9f, Theme.Muted);
        notice.SetBounds(Pad, 458, ContentW, 22);

        _disconnectBtn.SetBounds(Pad, 492, ContentW, 34);
        _disconnectBtn.ForeColor = Theme.Muted;
        _disconnectBtn.Click += (_, _) => Disconnect();

        _statusScreen.Controls.AddRange(new Control[]
            { _player, statusCard, servicesCard, _fixBtn, _autoFixLabel, _fixResult, _startWithWindows, _message, notice, _disconnectBtn });
    }

    // ------------------------------------------------------------------ acoes

    private async Task ConnectAsync()
    {
        _codeError.Text = "";
        if (!PairCode.TryNormalize(_codeBox.Text, out var code))
        {
            _codeError.Text = "Código inválido. Ele tem 8 letras e números, tipo ABCD-2345.";
            return;
        }
        _codeBox.Text = code;
        _connectBtn.Enabled = false;
        _connectBtn.Text = "Conectando...";
        try
        {
            var error = await _agent.PairAsync(code);
            if (error is null)
            {
                _codeBox.Text = "";
                _agent.Start();
                ApplyStatus(_agent.Snapshot());
            }
            else
            {
                _codeError.Text = error;
            }
        }
        catch (Exception ex)
        {
            Log.Error("parear (tela) falhou", ex);
            _codeError.Text = "Algo deu errado. Tente de novo.";
        }
        finally
        {
            _connectBtn.Enabled = true;
            _connectBtn.Text = "Conectar";
        }
    }

    private async Task FixServicesAsync()
    {
        if (!_agent.IsAdmin)
        {
            _fixResult.ForeColor = Theme.Warn;
            _fixResult.Text = "Para ativar os serviços, abra o Hidra AC como administrador.";
            return;
        }
        _fixBtn.Enabled = false;
        _fixResult.ForeColor = Theme.Muted;
        _fixResult.Text = "Ativando serviços...";
        try
        {
            var lines = await _agent.FixServicesAsync();
            _fixResult.ForeColor = lines.Any(l => l.StartsWith("✗")) ? Theme.Warn : Theme.Ok;
            _fixResult.Text = string.Join("   ", lines.Where(l => !l.Contains("já estava ligado")).DefaultIfEmpty("✓ Todos os serviços já estavam ligados."));
        }
        catch (Exception ex)
        {
            Log.Error("ativar servicos (tela) falhou", ex);
            _fixResult.ForeColor = Theme.Danger;
            _fixResult.Text = "Não deu para ativar os serviços.";
        }
        finally
        {
            _fixBtn.Enabled = true;
        }
    }

    private async Task ToggleStartWithWindowsAsync()
    {
        if (_applying) return;
        var on = _startWithWindows.Checked;
        _startWithWindows.Enabled = false;
        try
        {
            var err = await _agent.SetStartWithWindowsAsync(on);
            _fixResult.ForeColor = err is null ? Theme.Muted : Theme.Warn;
            _fixResult.Text = err is null
                ? (on ? "O Hidra AC vai abrir junto com o Windows." : "O Hidra AC não vai mais abrir com o Windows.")
                : "Não deu para mudar: " + err;
        }
        catch (Exception ex)
        {
            Log.Error("abrir com o Windows (tela) falhou", ex);
        }
        finally
        {
            _startWithWindows.Enabled = _agent.IsAdmin;
            ApplyStatus(_agent.Snapshot());
        }
    }

    private void Disconnect()
    {
        var ok = MessageBox.Show(this,
            "Desconectar este PC da sua conta? Você vai precisar gerar um código novo no site.",
            "Hidra AC", MessageBoxButtons.YesNo, MessageBoxIcon.Question);
        if (ok == DialogResult.Yes) _agent.ForgetDevice();
    }

    // ------------------------------------------------------------------ estado na tela

    public void ApplyStatus(AgentStatus s)
    {
        if (InvokeRequired)
        {
            if (IsHandleCreated && !IsDisposed) BeginInvoke(() => ApplyStatus(s));
            return;
        }

        var needCode = s.Phase == AgentPhase.NeedCode;
        _codeScreen.Visible = needCode;
        _statusScreen.Visible = !needCode;
        if (needCode)
        {
            if (!string.IsNullOrEmpty(s.Message)) _codeError.Text = s.Message;
            return;
        }

        _player.Text = string.IsNullOrWhiteSpace(s.PlayerName) ? "Jogador conectado" : "Jogador: " + s.PlayerName;

        (string text, Color color) big = s.Phase switch
        {
            AgentPhase.Banned => ("● Banido", Theme.Danger),
            AgentPhase.Outdated => ("● Atualize o app", Theme.Warn),
            _ when !s.Connected && s.EverConnected => ("● Sem conexão", Theme.Gray),
            _ when !s.Connected => ("● Conectando...", Theme.Gray),
            _ when s.State == AgentStates.Alert => ("● Atenção", Theme.Warn),
            _ when s.State == AgentStates.Stopped => ("● Verificando...", Theme.Gray),
            _ => ("● Protegido", Theme.Ok),
        };
        _statusBig.Text = big.text;
        _statusBig.ForeColor = big.color;

        _game.Text = s.GameName is null ? "Nenhum jogo do campeonato aberto" : $"{s.GameName} aberto";
        _game.ForeColor = s.GameName is null ? Theme.Muted : Theme.Text;

        RenderServices(s.Services);

        _message.Text = s.Phase switch
        {
            AgentPhase.Banned or AgentPhase.Outdated => s.Message ?? "",
            _ when !s.IsAdmin => "Aberto sem administrador: a verificação fica incompleta.",
            _ when s.State == AgentStates.Alert => "Algo no PC chamou atenção. A organização vai conferir.",
            _ => "",
        };
        _message.ForeColor = s.Phase == AgentPhase.Banned ? Theme.Danger : Theme.Warn;
        // Religamento automatico funcionando: o botao some e fica o aviso; volta se faltar admin ou se falhar.
        _fixBtn.Visible = s.Phase == AgentPhase.Running && !s.AutoFixActive;
        _autoFixLabel.Visible = s.Phase == AgentPhase.Running && s.AutoFixActive;
        _applying = true;
        _startWithWindows.Checked = s.StartWithWindows;
        _startWithWindows.Enabled = s.IsAdmin;
        _startWithWindows.Visible = s.Phase == AgentPhase.Running;
        _applying = false;
    }

    private void RenderServices(IReadOnlyList<ServiceState> services)
    {
        _servicesGrid.SuspendLayout();
        _servicesGrid.Controls.Clear();
        _servicesGrid.RowStyles.Clear();
        var rows = Math.Max(1, (services.Count + 1) / 2);
        _servicesGrid.RowCount = rows;
        for (var i = 0; i < rows; i++) _servicesGrid.RowStyles.Add(new RowStyle(SizeType.Percent, 100f / rows));
        foreach (var svc in services)
        {
            var ok = svc.Ok;
            var l = Theme.Label((ok ? "✓ " : "✗ ") + ServiceDefaults.ShortName(svc.Name), 10f, ok ? Theme.Ok : Theme.Danger);
            l.Dock = DockStyle.Fill;
            l.TextAlign = ContentAlignment.MiddleLeft;
            _servicesGrid.Controls.Add(l);
        }
        _servicesGrid.ResumeLayout();
    }

    // ------------------------------------------------------------------ janela

    public void ShowAndFocus()
    {
        if (!Visible) Show();
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Activate();
        BringToFront();
        if (_statusScreen.Visible) _agent.RefreshServices();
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
            Native.DwmSetWindowAttribute(Handle, 20 /* DWMWA_USE_IMMERSIVE_DARK_MODE */, ref on, sizeof(int));
        }
        catch
        {
            // Windows antigo: barra clara
        }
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
}
