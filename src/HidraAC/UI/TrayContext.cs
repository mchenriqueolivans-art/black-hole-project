using HidraAC.Core;

namespace HidraAC.UI;

/// <summary>Icone na bandeja + janela. "Sair" avisa o servidor (POST /api/ac/sair) e fecha.</summary>
internal sealed class TrayContext : ApplicationContext
{
    private readonly Agent _agent;
    private readonly MainForm _form;
    private readonly NotifyIcon _tray;
    private readonly EventWaitHandle _showEvent;
    private readonly RegisteredWaitHandle _showWait;
    private bool _exiting;
    private AgentPhase? _lastPhase;
    private readonly Platform.UsbWatcher? _usb;

    private void OnSessionEnding(object? sender, Microsoft.Win32.SessionEndingEventArgs e)
    {
        Log.Info($"Windows encerrando a sessao ({e.Reason})");
        try { _agent.MarkWindowsClosing(); }
        catch (Exception ex) { Log.Warn("marcar fim da sessao falhou", ex); }
    }

    /// <summary>Para testes: a janela principal.</summary>
    internal MainForm Window => _form;

    public TrayContext(Agent agent)
    {
        _agent = agent;
        _form = new MainForm(agent);
        // Sem "MainForm = _form": o Application.Run mostraria a janela sozinho ao iniciar.

        var menu = new ContextMenuStrip();
        menu.Items.Add("Abrir Hidra AC", null, (_, _) => _form.ShowAndFocus());
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Sair", null, async (_, _) => await ExitAsync());

        _tray = new NotifyIcon
        {
            Icon = Assets.AppIcon(SystemInformation.SmallIconSize.Width),
            Text = "Hidra AC",
            ContextMenuStrip = menu,
            Visible = true,
        };
        _tray.DoubleClick += (_, _) => _form.ShowAndFocus();
        _tray.BalloonTipClicked += (_, _) => _form.ShowAndFocus();

        _form.HiddenToTray += () => _tray.ShowBalloonTip(4000, "Hidra AC continua ligado",
            "Ele fica aqui perto do relógio. Para fechar de vez, clique com o botão direito e escolha Sair.", ToolTipIcon.Info);

        _agent.StatusChanged += OnStatus;
        _agent.BanLockRequested += ban =>
        {
            void Lock()
            {
                _agent.MinimizeGame();
                BanLock.Start(ban, preview: false, onDone: () => _form.ShowAndFocus());
            }
            if (_form.IsHandleCreated) _form.BeginInvoke(Lock);
        };

        // Outro jogador banido (v1.10): aviso pequeno no canto com som, 10 s.
        _agent.BanNoticeReceived += notice =>
        {
            try
            {
                if (_form.IsHandleCreated) _form.BeginInvoke(() => BanNoticeToast.Show(notice));
            }
            catch
            {
                // fechando
            }
        };

        // Segunda abertura do app pede para esta janela aparecer.
        _showEvent = new EventWaitHandle(false, EventResetMode.AutoReset, Program.ShowEventName);
        _showWait = ThreadPool.RegisterWaitForSingleObject(_showEvent, (_, _) =>
        {
            if (_form.IsHandleCreated) _form.BeginInvoke(_form.ShowAndFocus);
        }, null, Timeout.Infinite, false);

        // v1.11: aparelho USB saindo (cabo de panico) e Windows encerrando a sessao vao para o diario na hora.
        try { _usb = new Platform.UsbWatcher(_agent.OnUsbRemoved); }
        catch (Exception ex) { Log.Warn("vigia de USB nao iniciou", ex); }
        Microsoft.Win32.SystemEvents.SessionEnding += OnSessionEnding;

        if (_agent.HasToken)
        {
            // Ja pareado: nao abre janela na frente do jogo; fica so o icone na bandeja.
            _ = _form.Handle; // cria a janela escondida para receber as atualizacoes
            _agent.Start();
        }
        else
        {
            _form.Show(); // sem token: mostra a tela do codigo
        }
    }

    private void OnStatus(AgentStatus s)
    {
        var lostToken = s.Phase == AgentPhase.NeedCode && _lastPhase is not null && _lastPhase != AgentPhase.NeedCode;
        _lastPhase = s.Phase;
        if (lostToken)
        {
            // Desconectado no meio (token revogado): avisa pela bandeja em vez de abrir janela por cima do jogo.
            try
            {
                if (_form.IsHandleCreated) _form.BeginInvoke(() =>
                {
                    if (!_form.Visible)
                        _tray.ShowBalloonTip(6000, "Hidra AC desconectado",
                            "Este PC foi desconectado. Clique aqui para digitar um código novo.", ToolTipIcon.Warning);
                });
            }
            catch
            {
                // fechando
            }
        }
        _form.ApplyStatus(s);
        // O jogador nunca ve "atencao": o texto segue o estado de protecao.
        var text = s.Phase == AgentPhase.NeedCode ? "Hidra AC — digite o código" : "Hidra AC — " + PlayerView.From(s).Title;
        try
        {
            if (_form.IsHandleCreated) _form.BeginInvoke(() => _tray.Text = text);
        }
        catch
        {
            // fechando
        }
    }

    private async Task ExitAsync()
    {
        if (_exiting) return;
        _exiting = true;
        _tray.Text = "Hidra AC - fechando...";
        Log.Info("saindo pelo menu da bandeja");
        await _agent.SendExitAsync();
        _agent.Stop();
        _tray.Visible = false;
        _form.CloseForReal();
        ExitThread();
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _agent.StatusChanged -= OnStatus;
            Microsoft.Win32.SystemEvents.SessionEnding -= OnSessionEnding;
            _usb?.Dispose();
            _showWait.Unregister(null);
            _showEvent.Dispose();
            _tray.Visible = false;
            _tray.Dispose();
            _form.Dispose();
        }
        base.Dispose(disposing);
    }
}
