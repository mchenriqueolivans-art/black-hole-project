using System.Drawing;

namespace HidraAC.Core;

/// <summary>Estilos extraidos da janela (ver WindowScanner). So o que as regras de painel usam.</summary>
/// <param name="ExStyle">GWL_EXSTYLE completo (o codigo ja veio sem sinal).</param>
/// <param name="Alpha">Opacidade 0..255 quando a janela e layered com LWA_ALPHA; null = por cor/chave (ou nao layered).</param>
/// <param name="Cloaked">DWMWA_CLOAKED != 0: a janela existe mas o DWM nao pinta (minimizada/virtual).</param>
public sealed record WindowStyles(uint ExStyle, int? Alpha, bool Cloaked)
{
    public const uint ToolWindow = 0x80;        // WS_EX_TOOLWINDOW: fora da barra de tarefas
    public const uint NoActivate = 0x08000000;  // WS_EX_NOACTIVATE: nao rouba o foco
    public const uint Transparent = 0x20;       // WS_EX_TRANSPARENT: o clique atravessa para a janela de baixo
    public const uint Layered = 0x80000;        // WS_EX_LAYERED: opacidade/cor por software
    public const uint Topmost = WindowRules.WsExTopmost;

    /// <summary>Menu flutuante de cheat: topmost, sem barra de tarefas, nao ativa ao clicar.</summary>
    public bool IsFloatingMenu => (ExStyle & Topmost) != 0 && ((ExStyle & ToolWindow) != 0 || (ExStyle & NoActivate) != 0);

    /// <summary>Desenham por cima sem pegar o mouse (ESP, contador de FPS, overlay de Discord).</summary>
    public bool IsClickThrough => (ExStyle & Transparent) != 0;

    public string AlphaText() => Alpha is { } a ? $"{a * 100 / 255}%" : "chave_de_cor";

    /// <summary>Semitransparente por opacidade (alpha &lt;= 200): o jogo aparece atraves da janela.</summary>
    public bool SemiTransparent => (ExStyle & Layered) != 0 && Alpha is { } a && a <= 200;
}

/// <summary>O que a regra de painel precisa saber sobre UMA janela visivel de fora do Hidra e do jogo.</summary>
/// <param name="Proc">Nome do processo dono ("cheat.exe").</param>
/// <param name="Path">Caminho do exe do dono ("" quando nao deu para ler).</param>
/// <param name="SigStatus">valida|invalida|nenhuma.</param>
/// <param name="ListedSigned">Nome na overlay_allowlist/module_allowlist COM assinatura valida.</param>
/// <param name="OutsideTrustedRoots">Exe fora de Windows/Program Files/pasta do jogo.</param>
/// <param name="Coverage">Parte do monitor do jogo que a janela cobre (0..1).</param>
/// <param name="InGameFamily">O dono e o jogo, o launcher do jogo ou um exe da pasta do jogo.</param>
/// <param name="Reopened">A janela sumiu numa varredura e voltou: abriu e fechou durante a partida (menu do cheat).</param>
/// <param name="ScansSeen">Em quantas varreduras essa janela ja apareceu (informacao para a staff).</param>
public sealed record PanelEvidence(string Proc, string Path, string SigStatus, bool ListedSigned, bool OutsideTrustedRoots,
    double Coverage, bool InGameFamily, bool Reopened, int ScansSeen)
{
    public required WindowStyles Styles { get; init; }
    public required string WindowClass { get; init; }
    public required string Title { get; init; }
    public required Rectangle Bounds { get; init; }
}

/// <summary>
/// CHEAT_PANEL: nota (0..10) sobre a janela que fica por cima do jogo. As duas familias de cheat dao pistas
/// diferentes: MENU de software emulado (janela ImGui/GLFW/CEF, tool window, some do print) e ESP de hardware
/// externo (janela transparente ao clique cobrindo o monitor inteiro). Assinatura valida em lista de overlay
/// desconta tudo (Discord/Steam/NVIDIA nao podem virar high so por estarem na frente do jogo).
/// </summary>
public static class PanelRules
{
    /// <summary>Cortes da nota: >= High => high; >= Medium => medium; >= Low => low; abaixo disso nada.</summary>
    public const int HighAt = 6;
    public const int MediumAt = 4;
    public const int LowAt = 2;

    private const int MenuClassPoints = 3;
    private const int UnsignedPoints = 2;
    private const int OutsideTrustedPoints = 2;
    private const int FloatingMenuPoints = 2;
    private const int ClickThroughPoints = 1;
    private const int CoveringScreenPoints = 1;
    private const int SemiTransparentPoints = 1;
    private const int OpeningAndClosingPoints = 1;
    private const int SignedAndListedPenalty = -4;
    private const int InGameFamilyPenalty = -3;

    public static int Score(PanelEvidence e)
    {
        var s = 0;
        if (MenuLikeClass(e.WindowClass)) s += MenuClassPoints;
        if (e.SigStatus != "valida") s += UnsignedPoints;
        if (e.OutsideTrustedRoots) s += OutsideTrustedPoints;
        if (e.Styles.IsFloatingMenu) s += FloatingMenuPoints;
        if (e.Styles.IsClickThrough) s += ClickThroughPoints;
        if (e.Coverage >= 0.5) s += CoveringScreenPoints;
        if (e.Styles.SemiTransparent) s += SemiTransparentPoints;
        if (e.Reopened) s += OpeningAndClosingPoints;
        if (e.ListedSigned) s += SignedAndListedPenalty;
        if (e.InGameFamily) s += InGameFamilyPenalty;
        return Math.Clamp(s, 0, 10);
    }

    /// <summary>null = nao acusa (overlay assinado e conhecido, ou evidencias fracas).</summary>
    public static string? Severity(PanelEvidence e) => Score(e) switch
    {
        >= HighAt => HidraAC.Core.Severity.High,
        >= MediumAt => HidraAC.Core.Severity.Medium,
        >= LowAt => HidraAC.Core.Severity.Low,
        _ => null,
    };

    /// <summary>Motivos em portugues (vai em data.motivos, separados por "; ").</summary>
    public static List<string> Reasons(PanelEvidence e)
    {
        var r = new List<string>();
        if (MenuLikeClass(e.WindowClass)) r.Add($"classe {e.WindowClass}");
        if (e.SigStatus != "valida") r.Add($"assinatura {e.SigStatus}");
        if (e.OutsideTrustedRoots) r.Add("exe fora das pastas do sistema/jogo");
        if (e.Styles.IsFloatingMenu) r.Add("janela flutuante fora da barra de tarefas");
        if (e.Styles.IsClickThrough) r.Add("desenhada por cima sem receber o mouse");
        if (e.Coverage >= 0.5) r.Add($"cobre {CoverageText(e.Coverage)} do monitor do jogo");
        if (e.Styles.SemiTransparent) r.Add($"semitransparente ({e.Styles.AlphaText()})");
        if (e.Reopened) r.Add("abre e fecha durante a partida");
        if (e.ListedSigned) r.Add("na lista de overlays com assinatura valida");
        if (e.InGameFamily) r.Add("processo da familia do jogo");
        return r;
    }

    /// <summary>Classe de janela de menu/ImGui emulado (mesma lista de OVERLAY_WINDOW, mais GLFW explicito).</summary>
    public static bool MenuLikeClass(string cls)
        => WindowRulesV2.IsImGuiClass(cls) || WindowRulesV2.IsCefClass(cls)
           || cls.Contains("GLFW", StringComparison.OrdinalIgnoreCase) || cls.Contains("SDL_app", StringComparison.OrdinalIgnoreCase);

    public static string CoverageText(double coverage) => $"{coverage:P0}";

    /// <summary>data.cobertura_janela: quanto do monitor do jogo a janela cobre, em texto.</summary>
    public static string WhatCovers(PanelEvidence e)
        => e.Coverage <= 0 ? "fora_do_monitor" : CoverageText(e.Coverage);

    /// <summary>Data das pistas em texto curto para o campo detail do achado.</summary>
    public static string Detail(PanelEvidence e, string proc, string title)
        => $"\"{Text.Truncate(title, 90)}\" ({proc}): nota {Score(e)}/10, cobre {WhatCovers(e)}";
}

/// <summary>
/// Acompanha janelas entre varreduras para contar quantas vezes um painel abriu/fechou durante a partida
/// (o menu de cheat aparece na hora do Insert e some; o overlay do Discord fica o dia inteiro).
/// A chave e processo+classe: o titulo muda o tempo todo (aba, pontuacao) e nao identifica a janela.
/// </summary>
public sealed class PanelTracker
{
    private sealed class Entry
    {
        public required string Key;
        public DateTime FirstSeenUtc;
        public DateTime LastSeenUtc;
        public bool Present;
        public int Appearances;
        public int ScansSeen;
        /// <summary>Janela que ja esteve ausente numa varredura e voltou: o painel abre e fecha durante a partida.</summary>
        public bool Reopened => Appearances > 1;
    }

    private readonly Dictionary<string, Entry> _entries = new(StringComparer.OrdinalIgnoreCase);
    private readonly object _lock = new();

    public static string Key(int pid, string windowClass) => $"{pid}|{windowClass}";

    /// <summary>
    /// Registra o que esta na tela nesta varredura. Janela nova comeca com 1 aparencia; quem sumiu numa
    /// varredura e volta na seguinte conta mais uma (o menu de cheat abre e fecha, o overlay fica la).
    /// </summary>
    public void Update(IEnumerable<(int Pid, string Class, string Title)> present)
    {
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        lock (_lock)
        {
            var now = DateTime.UtcNow;
            foreach (var (pid, cls, _) in present)
            {
                var key = Key(pid, cls);
                seen.Add(key);
                if (_entries.TryGetValue(key, out var e))
                {
                    e.ScansSeen++;
                    e.LastSeenUtc = now;
                    if (!e.Present)
                    {
                        e.Present = true;
                        e.Appearances++;
                    }
                }
                else
                {
                    _entries[key] = new Entry { Key = key, Present = true, ScansSeen = 1, FirstSeenUtc = now, LastSeenUtc = now, Appearances = 1 };
                }
            }
            // O que nao apareceu nesta varredura sai de cena: a proxima vez que voltar e "abriu de novo".
            foreach (var e in _entries.Values)
                if (!seen.Contains(e.Key)) e.Present = false;
        }
    }

    /// <summary>(abriu_de_novo, aparencias, varreduras em que apareceu) — 0/0/0 quando a chave nunca foi vista.</summary>
    public (bool Reopened, int Appearances, int ScansSeen) State(int pid, string windowClass)
    {
        lock (_lock)
            return _entries.TryGetValue(Key(pid, windowClass), out var e) ? (e.Reopened, e.Appearances, e.ScansSeen) : (false, 0, 0);
    }
}