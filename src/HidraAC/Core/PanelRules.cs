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

    /// <summary>
    /// Tipo da transparencia (vai em data.painel.transparencia_tipo): nenhuma | por_pixel | alpha | chave_de_cor |
    /// sem_atributo. "" = ninguem preencheu (WindowInfo montada na mao). Nao muda AlphaText nem data.transparencia.
    /// </summary>
    public string LayerKind { get; init; } = "";

    /// <summary>LWA_COLORKEY (1) e LWA_ALPHA (2) de GetLayeredWindowAttributes.</summary>
    public const uint LwaColorKey = 0x01;
    public const uint LwaAlpha = 0x02;

    /// <summary>
    /// Tipo da transparencia a partir do ExStyle e do retorno de GetLayeredWindowAttributes: sem WS_EX_LAYERED =
    /// nenhuma; layered com a leitura falhando = por_pixel (UpdateLayeredWindow, tipico de overlay desenhado);
    /// LWA_ALPHA = alpha; so LWA_COLORKEY = chave_de_cor; layered lida sem nenhuma das duas = sem_atributo.
    /// </summary>
    public static string KindFrom(uint exStyle, bool glwaOk, uint flags)
    {
        if ((exStyle & Layered) == 0) return "nenhuma";
        if (!glwaOk) return "por_pixel";
        if ((flags & LwaAlpha) != 0) return "alpha";
        if ((flags & LwaColorKey) != 0) return "chave_de_cor";
        return "sem_atributo";
    }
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

    /// <summary>
    /// Exe dentro da pasta do Windows, assinatura valida e assinante Microsoft (explorer, barra de tarefas).
    /// So desconta quando a janela NAO tem cara de overlay (ver <see cref="PanelRules.WindowsComponentDiscount"/>).
    /// </summary>
    public bool WindowsComponent { get; init; }

    /// <summary>
    /// A janela esta acima do jogo na ordem das janelas (z-order) ou e topmost. Padrao true: sem z-order conhecido
    /// vale a regra antiga (cobertura e clique contam).
    /// </summary>
    public bool AboveGame { get; init; } = true;

    /// <summary>De onde veio o "clique atravessa": estilo (WS_EX_TRANSPARENT) | inferido (WindowFromPoint) | nao. "" = regra antiga.</summary>
    public string ClickThroughSource { get; init; } = "";

    /// <summary>Nome do assinante do exe (vai em data.painel.assinante).</summary>
    public string Signer { get; init; } = "";

    /// <summary>Nome na lista mas sem assinatura valida (vai em data.painel.lista).</summary>
    public bool ListedUnsigned { get; init; }

    /// <summary>Nome bate num overlay conhecido com assinante esperado: true/false; null = nome fora do mapeamento.</summary>
    public bool? SignerMatches { get; init; }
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

    /// <summary>Aprimoramento: barra de tarefas/explorer (componente do Windows sem cara de overlay).</summary>
    private const int WindowsComponentPenalty = -3;

    /// <summary>
    /// Pontos de cada pista, com chave ASCII estavel (vai em data.painel.pontos). A nota e a soma com teto 0..10:
    /// Score nunca diverge do que a staff le aqui.
    /// </summary>
    public static List<(string Chave, int Pontos)> Points(PanelEvidence e)
    {
        var p = new List<(string, int)>();
        if (MenuLikeClass(e.WindowClass)) p.Add(("classe_menu", MenuClassPoints));
        if (e.SigStatus != "valida") p.Add(("sem_assinatura", UnsignedPoints));
        if (e.OutsideTrustedRoots) p.Add(("fora_pastas", OutsideTrustedPoints));
        if (e.Styles.IsFloatingMenu) p.Add(("flutuante", FloatingMenuPoints));
        if (ClickThroughCounts(e)) p.Add(("clique_atravessa", ClickThroughPoints));
        if (CoverageCounts(e)) p.Add(("cobre_monitor", CoveringScreenPoints));
        if (e.Styles.SemiTransparent) p.Add(("semitransparente", SemiTransparentPoints));
        if (e.Reopened) p.Add(("reabriu", OpeningAndClosingPoints));
        if (e.ListedSigned) p.Add(("lista_assinada", SignedAndListedPenalty));
        if (e.InGameFamily) p.Add(("familia_jogo", InGameFamilyPenalty));
        if (WindowsComponentDiscount(e)) p.Add(("componente_windows", WindowsComponentPenalty));
        return p;
    }

    public static int Score(PanelEvidence e) => Math.Clamp(Points(e).Sum(p => p.Pontos), 0, 10);

    /// <summary>"classe_menu:+3,sem_assinatura:+2,lista_assinada:-4" (data.painel.pontos).</summary>
    public static string PointsText(PanelEvidence e)
        => string.Join(",", Points(e).Select(p =>
            p.Chave + ":" + (p.Pontos >= 0 ? "+" : "") + p.Pontos.ToString(System.Globalization.CultureInfo.InvariantCulture)));

    /// <summary>
    /// Clique atravessa: regra do main 9b2e949 (WS_EX_TRANSPARENT ou WindowFromPoint de outro processo, inclusive
    /// janela desabilitada). Fechamento do ramo (1.14.0): o corte "so acima do jogo" saiu da NOTA (era enfraquecer
    /// sem decisao do dono, e o z-order do jogo pode vir da janela errada); <c>acima_do_jogo</c> e
    /// <c>click_through_fonte</c> continuam em data.painel para a staff. Ver "precisa_remover" no relato.
    /// </summary>
    public static bool ClickThroughCounts(PanelEvidence e) => e.Styles.IsClickThrough;

    /// <summary>Cobre >= 50% do monitor do jogo (regra do main; acima/atras do jogo vai so em data.painel.acima_do_jogo).</summary>
    public static bool CoverageCounts(PanelEvidence e) => e.Coverage >= 0.5;

    /// <summary>
    /// Fechamento do ramo: processos do SHELL do Windows que podem ganhar o desconto de componente (lista fechada).
    /// Host de script/DLL (rundll32, powershell, mshta, wscript, dllhost, conhost, cmd...) NUNCA ganha: um painel de
    /// cheat hospedado neles com janela comum perdia a nota inteira.
    /// </summary>
    public static readonly IReadOnlySet<string> ShellHosts = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "explorer.exe", "ShellExperienceHost.exe", "StartMenuExperienceHost.exe", "SearchHost.exe", "SearchApp.exe",
        "TextInputHost.exe",
    };

    /// <summary>Hosts de script/DLL que nunca sao "componente do Windows" para o painel (mesmo assinados pela Microsoft).</summary>
    public static readonly IReadOnlySet<string> ScriptHosts = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "rundll32.exe", "powershell.exe", "pwsh.exe", "powershell_ise.exe", "mshta.exe", "wscript.exe", "cscript.exe",
        "dllhost.exe", "conhost.exe", "cmd.exe", "regsvr32.exe", "msbuild.exe", "installutil.exe",
    };

    /// <summary>
    /// O exe e um processo do shell da lista fechada, no lugar dele: explorer.exe direto na pasta do Windows; os
    /// demais em System32 ou SystemApps. Assinatura Microsoft e conferida por quem chama.
    /// </summary>
    public static bool IsShellHost(string? proc, string? path, string windowsDir)
    {
        if (string.IsNullOrWhiteSpace(proc) || string.IsNullOrWhiteSpace(path) || string.IsNullOrWhiteSpace(windowsDir)) return false;
        var file = System.IO.Path.GetFileName(path);
        if (!string.Equals(file, proc, StringComparison.OrdinalIgnoreCase)) return false;
        if (ScriptHosts.Contains(file) || !ShellHosts.Contains(file)) return false;
        string? dir;
        try { dir = System.IO.Path.GetDirectoryName(path); }
        catch (ArgumentException) { return false; }
        if (string.IsNullOrEmpty(dir)) return false;
        var win = windowsDir.TrimEnd('\\', '/');
        if (string.Equals(file, "explorer.exe", StringComparison.OrdinalIgnoreCase))
            return string.Equals(dir.TrimEnd('\\'), win, StringComparison.OrdinalIgnoreCase);
        return GameFamily.InDir(path, System.IO.Path.Combine(win, "System32"))
               || GameFamily.InDir(path, System.IO.Path.Combine(win, "SystemApps"));
    }

    /// <summary>
    /// Fechamento do ramo: tipo do clique inferido pelo WindowFromPoint (vai em data.painel.click_through_fonte).
    /// "desabilitada" = a janela esta com WS_DISABLED (o WindowFromPoint pula ela: tecnica de ESP topmost desabilitada);
    /// "inferido" = a atingida esta abaixo dela (ou sem z-order); "tapada" = a atingida esta ACIMA (a janela so esta
    /// coberta por outra). As tres contam na nota, como no main; o tipo e so para a staff.
    /// </summary>
    public static string InferredClickThroughKind(int wZ, int hitZ, bool enabled)
        => !enabled ? "desabilitada" : InferredClickThroughValid(wZ, hitZ, true) ? "inferido" : "tapada";

    /// <summary>
    /// Desconto de componente do Windows (barra de tarefas, explorer) so para janela SEM cara de overlay: nada de
    /// clique atravessando (estilo ou inferido), semitransparencia, WS_EX_LAYERED ou classe de menu. Overlay
    /// sequestrado dentro de processo da Microsoft (ESP) continua com a nota inteira.
    /// </summary>
    public static bool WindowsComponentDiscount(PanelEvidence e)
        => e.WindowsComponent && !ScriptHosts.Contains(e.Proc) && !e.Styles.IsClickThrough && !e.Styles.SemiTransparent
           && (e.Styles.ExStyle & WindowStyles.Layered) == 0 && !MenuLikeClass(e.WindowClass);

    /// <summary>
    /// null = nao acusa (overlay assinado e conhecido, ou evidencias fracas). Fechamento do ramo (1.14.0): janela
    /// cloaked (o DWM nao pinta) volta a valer como no main 9b2e949 — a nota decide; o "cloaked" vai so em
    /// data.painel.cloaked para a staff (o corte que devolvia null enfraquecia o CHEAT_PANEL; ver precisa_remover).
    /// </summary>
    public static string? Severity(PanelEvidence e)
    {
        return Score(e) switch
        {
            >= HighAt => HidraAC.Core.Severity.High,
            >= MediumAt => HidraAC.Core.Severity.Medium,
            >= LowAt => HidraAC.Core.Severity.Low,
            _ => null,
        };
    }

    /// <summary>Motivos em portugues (vai em data.motivos, separados por "; ").</summary>
    public static List<string> Reasons(PanelEvidence e)
    {
        var r = new List<string>();
        if (MenuLikeClass(e.WindowClass)) r.Add($"classe {e.WindowClass}");
        if (e.SigStatus != "valida") r.Add($"assinatura {e.SigStatus}");
        if (e.OutsideTrustedRoots) r.Add("exe fora das pastas do sistema/jogo");
        if (e.Styles.IsFloatingMenu) r.Add("janela flutuante fora da barra de tarefas");
        if (ClickThroughCounts(e)) r.Add("desenhada por cima sem receber o mouse");
        if (CoverageCounts(e)) r.Add($"cobre {CoverageText(e.Coverage)} do monitor do jogo");
        if (e.Styles.SemiTransparent) r.Add($"semitransparente ({e.Styles.AlphaText()})");
        if (e.Reopened) r.Add("abre e fecha durante a partida");
        if (e.ListedSigned) r.Add("na lista de overlays com assinatura valida");
        if (e.InGameFamily) r.Add("processo da familia do jogo");
        if (WindowsComponentDiscount(e)) r.Add("componente do Windows assinado pela Microsoft");
        return r;
    }

    // ------------------------------------------------------------- aprimoramentos: piso, z-order, decisao

    /// <summary>Ordem low &lt; medium &lt; high; null (nao acusa) e a mais baixa.</summary>
    public static int FloorRank(string? sev) => sev switch
    {
        HidraAC.Core.Severity.High => 3,
        HidraAC.Core.Severity.Medium => 2,
        HidraAC.Core.Severity.Low => 1,
        _ => 0,
    };

    /// <summary>A mais alta das duas: CHEAT_PANEL nunca sai abaixo do OVERLAY_WINDOW por classe da mesma janela.</summary>
    public static string? WithFloor(string? panelSev, string? legacySev)
        => FloorRank(legacySev) > FloorRank(panelSev) ? legacySev : panelSev;

    /// <summary>
    /// Severidade que o caminho antigo (OVERLAY_WINDOW por classe) daria para a mesma janela, reaproveitando
    /// FalseAlarmRules.ClassSeverity. Overlay da lista com assinatura conferida nao tem piso.
    /// </summary>
    public static string? LegacyFloor(PanelEvidence e)
        => e.ListedSigned ? null : FalseAlarmRules.ClassSeverity(e.WindowClass, e.SigStatus, e.Coverage > 0);

    /// <summary>A janela esta acima do jogo? Topmost, z-order desconhecido (-1) ou indice menor que o do jogo.</summary>
    public static bool IsAboveGame(bool topmost, int wZ, int gameZ)
        => topmost || wZ < 0 || gameZ < 0 || wZ < gameZ;

    /// <summary>
    /// Fechamento do ramo: z do jogo = o MENOR indice (mais de cima) entre as janelas visiveis do PID do jogo; sem
    /// nenhuma conhecida, o z do MainWindowHandle (<paramref name="mainWindowZ"/>, -1 = desconhecido).
    /// </summary>
    public static int GameZ(IEnumerable<int> visibleGameWindowZ, int mainWindowZ)
    {
        var best = -1;
        foreach (var z in visibleGameWindowZ ?? Enumerable.Empty<int>())
            if (z >= 0 && (best < 0 || z < best)) best = z;
        return best >= 0 ? best : mainWindowZ;
    }

    /// <summary>
    /// WindowFromPoint no centro devolveu janela de outro processo: so vale como "clique atravessa" se a janela
    /// esta habilitada (desabilitada o WindowFromPoint pula sozinho) e a atingida esta ABAIXO dela (indice maior).
    /// Atingida acima = a janela so esta tapada por outra.
    /// </summary>
    public static bool InferredClickThroughValid(int wZ, int hitZ, bool enabled)
        => enabled && (wZ < 0 || hitZ < 0 || hitZ > wZ);

    /// <summary>
    /// O que sai para UMA janela: WINDOW_HIDDEN_FROM_CAPTURE sempre que escondida da captura (inclusive junto do
    /// painel); CHEAT_PANEL quando a nota acusa (e entao nada de OVERLAY_WINDOW); senao a regra antiga de
    /// OVERLAY_WINDOW (classe e generico), com o desconto de lista assinada.
    /// </summary>
    public static List<(string Code, string Severity)> Decide(string? panelSev, string? legacyClassSev, bool hidden, string hiddenSev,
        bool isMenuClass, bool isOverlay, AllowState allow)
        => DecideKinds(panelSev, legacyClassSev, hidden, hiddenSev, isMenuClass, isOverlay, allow).Select(d => (d.Code, d.Severity)).ToList();

    /// <summary>Mesma regra de <see cref="Decide"/>, com o tipo de cada achado (hidden|panel|overlay-class|overlay) para montar o Finding.</summary>
    internal static List<(string Code, string Severity, string Kind)> DecideKinds(string? panelSev, string? legacyClassSev, bool hidden,
        string hiddenSev, bool isMenuClass, bool isOverlay, AllowState allow)
    {
        var r = new List<(string, string, string)>();
        if (hidden) r.Add((FindingCodes.WindowHiddenFromCapture, hiddenSev, "hidden"));
        if (panelSev is not null)
        {
            r.Add((FindingCodes.CheatPanel, panelSev, "panel"));
            return r;
        }
        if (!isMenuClass && !isOverlay) return r;
        if (allow == AllowState.ListedSigned) return r;
        if (isMenuClass && legacyClassSev is not null) r.Add((FindingCodes.OverlayWindow, legacyClassSev, "overlay-class"));
        if (isOverlay) r.Add((FindingCodes.OverlayWindow, HidraAC.Core.Severity.Low, "overlay"));
        return r;
    }

    /// <summary>
    /// data.painel do CHEAT_PANEL (objeto plano, so chaves com valor): pontos, assinante, lista, transparencia_tipo,
    /// piso, acima_do_jogo, click_through_fonte, assinante_confere.
    /// </summary>
    public static Dictionary<string, object?> PanelData(PanelEvidence e, string? piso)
    {
        var d = new Dictionary<string, object?>(StringComparer.Ordinal);
        void Put(string k, object? v)
        {
            if (v is null || (v is string str && str.Length == 0)) return;
            d[k] = v;
        }
        Put("pontos", PointsText(e));
        Put("assinante", e.Signer);
        Put("lista", e.ListedUnsigned ? FalseAlarmRules.ListedUnsignedText : null);
        Put("transparencia_tipo", e.Styles.LayerKind);
        Put("piso", piso);
        Put("acima_do_jogo", e.AboveGame);
        Put("click_through_fonte", e.ClickThroughSource);
        Put("assinante_confere", e.SignerMatches);
        if (e.Styles.Cloaked) Put("cloaked", true); // fechamento do ramo: so dado (a nota decide, como no main)
        return d;
    }

    /// <summary>Classe de janela de menu/ImGui emulado (mesma lista de OVERLAY_WINDOW, mais GLFW explicito).</summary>
    public static bool MenuLikeClass(string cls)
        => WindowRulesV2.IsImGuiClass(cls) || WindowRulesV2.IsCefClass(cls)
           || cls.Contains("GLFW", StringComparison.OrdinalIgnoreCase) || cls.Contains("SDL_app", StringComparison.OrdinalIgnoreCase);

    /// <summary>"72%" em qualquer cultura (o P0 de fr-FR poe espaco, o de tr-TR poe o % na frente).</summary>
    public static string CoverageText(double coverage)
        => ((int)Math.Round(coverage * 100, MidpointRounding.AwayFromZero)).ToString(System.Globalization.CultureInfo.InvariantCulture) + "%";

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

    /// <summary>Entrada ausente ha mais que isto sai da memoria (6 h: nao perde o "reabriu" numa partida longa).</summary>
    public static readonly TimeSpan PruneAfter = TimeSpan.FromHours(6);

    /// <summary>Teto de entradas; passou disso, saem as ausentes mais antigas (presente nunca sai).</summary>
    public const int MaxEntries = 2000;

    public static string Key(int pid, string windowClass) => Key(pid, 0, windowClass);

    /// <summary>
    /// Chave com o inicio do processo (StartTime UTC em ticks; 0 = desconhecido): pid reaproveitado por outro
    /// processo vira outra janela e nao herda o "reabriu".
    /// </summary>
    public static string Key(int pid, long startTicks, string windowClass) => $"{pid}|{startTicks}|{windowClass}";

    /// <summary>Quantas janelas estao na memoria (teste do teto).</summary>
    internal int Count
    {
        get
        {
            lock (_lock) return _entries.Count;
        }
    }

    /// <summary>
    /// Registra o que esta na tela nesta varredura. Janela nova comeca com 1 aparencia; quem sumiu numa
    /// varredura e volta na seguinte conta mais uma (o menu de cheat abre e fecha, o overlay fica la).
    /// </summary>
    public void Update(IEnumerable<(int Pid, string Class, string Title)> present)
        => Update(present.Select(p => (p.Pid, 0L, p.Class, p.Title)), DateTime.UtcNow);

    /// <summary>
    /// Mesmo que <see cref="Update(IEnumerable{ValueTuple{int, string, string}})"/>, com o inicio do processo na
    /// chave e poda: ausente ha mais de <see cref="PruneAfter"/> sai; acima de <see cref="MaxEntries"/> saem as
    /// ausentes mais antigas.
    /// </summary>
    public void Update(IEnumerable<(int Pid, long StartTicks, string Class, string Title)> present, DateTime nowUtc)
    {
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        lock (_lock)
        {
            var now = nowUtc;
            foreach (var (pid, startTicks, cls, _) in present)
            {
                var key = Key(pid, startTicks, cls);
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

            // Poda conservadora: so quem esta ausente; presente nunca sai.
            var cutoff = now - PruneAfter;
            foreach (var old in _entries.Values.Where(e => !e.Present && e.LastSeenUtc < cutoff).Select(e => e.Key).ToList())
                _entries.Remove(old);
            if (_entries.Count > MaxEntries)
            {
                var extra = _entries.Values.Where(e => !e.Present).OrderBy(e => e.LastSeenUtc)
                    .Take(_entries.Count - MaxEntries).Select(e => e.Key).ToList();
                foreach (var k in extra) _entries.Remove(k);
            }
        }
    }

    /// <summary>(abriu_de_novo, aparencias, varreduras em que apareceu) — 0/0/0 quando a chave nunca foi vista.</summary>
    public (bool Reopened, int Appearances, int ScansSeen) State(int pid, string windowClass) => State(pid, 0, windowClass);

    /// <summary>Estado pela chave com o inicio do processo (ver <see cref="Key(int, long, string)"/>).</summary>
    public (bool Reopened, int Appearances, int ScansSeen) State(int pid, long startTicks, string windowClass)
    {
        lock (_lock)
            return _entries.TryGetValue(Key(pid, startTicks, windowClass), out var e) ? (e.Reopened, e.Appearances, e.ScansSeen) : (false, 0, 0);
    }
}