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
            Icon = Theme.AppIcon(),
            Text = "Hidra AC",
            ContextMenuStrip = menu,
            Visible = true,
        };
        _tray.DoubleClick += (_, _) => _form.ShowAndFocus();
        _tray.BalloonTipClicked += (_, _) => _form.ShowAndFocus();

        _form.HiddenToTray += () => _tray.ShowBalloonTip(4000, "Hidra AC continua ligado",
            "Ele fica aqui perto do relógio. Para fechar de vez, clique com o botão direito e escolha Sair.", ToolTipIcon.Info);

        _agent.StatusChanged += OnStatus;

        // Segunda abertura do app pede para esta janela aparecer.
        _showEvent = new EventWaitHandle(false, EventResetMode.AutoReset, Program.ShowEventName);
        _showWait = ThreadPool.RegisterWaitForSingleObject(_showEvent, (_, _) =>
        {
            if (_form.IsHandleCreated) _form.BeginInvoke(_form.ShowAndFocus);
        }, null, Timeout.Infinite, false);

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
        var text = s.Phase switch
        {
            AgentPhase.NeedCode => "Hidra AC - digite o código",
            AgentPhase.Banned => "Hidra AC - banido",
            AgentPhase.Outdated => "Hidra AC - atualize o app",
            _ when !s.Connected => "Hidra AC - sem conexão",
            _ when s.State == AgentStates.Alert => "Hidra AC - atenção",
            _ => "Hidra AC - protegido",
        };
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
            _showWait.Unregister(null);
            _showEvent.Dispose();
            _tray.Visible = false;
            _tray.Dispose();
            _form.Dispose();
        }
        base.Dispose(disposing);
    }
}
