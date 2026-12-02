using System.Drawing;

namespace HidraAC.Core;

/// <summary>Foto de uma janela de primeiro nivel para comparar antes/depois de uma tecla.</summary>
public sealed record WindowSnap(long Handle, int Pid, string Exe, string Title, string Class, bool Visible, uint ExStyle, uint Affinity, Rectangle Bounds, string SigStatus, string Path = "");

/// <summary>
/// Resultado de uma tecla do teste de menu. NoFocus = o jogo nao estava em primeiro plano: a tecla NAO foi apertada.
/// </summary>
public sealed record KeyProbe(string Key, List<WindowSnap> NewWindows, List<WindowSnap> ChangedWindows, double DiffPct, double ClosedDiffPct, bool NoFocus = false)
{
    public static KeyProbe Skipped(string key) => new(key, new(), new(), 0, 0, true);
}

/// <summary>O jogo, o processo pai dele (launcher) e a pasta de instalacao: o que o teste de menu e o GAME_HANDLE_ACCESS nao contam.</summary>
/// <param name="ParentPid">Pai confiavel (assinatura valida ou dentro da pasta do jogo); 0 = nenhum.</param>
public sealed record GameFamily(int GamePid, int ParentPid, string GameDir)
{
    public static readonly GameFamily None = new(0, 0, "");

    /// <summary>
    /// Pai do jogo so conta como "familia" se tem assinatura valida (Steam, Epic, launcher oficial) ou fica na pasta
    /// do jogo; um loader sem assinatura que abriu o jogo continua sendo olhado. Pai que nasceu depois do jogo = pid
    /// reaproveitado (nao e o pai).
    /// </summary>
    public static int TrustParent(int parentPid, string parentPath, string parentSig, string gameDir, DateTime? parentStart = null, DateTime? gameStart = null)
    {
        if (parentPid <= 4) return 0;
        if (parentStart is { } ps && gameStart is { } gs && ps > gs) return 0;
        return parentSig == "valida" || InDir(parentPath, gameDir) ? parentPid : 0;
    }

    /// <summary>'path' esta dentro de 'dir' (pasta inteira, sem confundir C:\Jogo com C:\Jogo2)?</summary>
    public static bool InDir(string path, string dir)
    {
        if (string.IsNullOrWhiteSpace(path) || string.IsNullOrWhiteSpace(dir)) return false;
        var d = dir.TrimEnd('\\', '/') + "\\";
        return d.Length > 3 && path.Replace('/', '\\').StartsWith(d, StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>O processo (pid + caminho do exe) e o jogo, o pai confiavel dele ou um exe da pasta do jogo?</summary>
    public bool Contains(int pid, string path)
        => (GamePid > 0 && pid == GamePid) || (ParentPid > 4 && pid == ParentPid) || InDir(path, GameDir);
}

/// <summary>Regras puras do comando "teste-menu" (MENU_PROBE).</summary>
public static class MenuProbeRules
{
    public static readonly string[] DefaultKeys = { "Insert", "Home", "End", "Delete", "F8", "RightShift" };

    /// <summary>% de pixels da miniatura que mudou para contar como "algo apareceu".</summary>
    public const double DiffLimitPct = 3.0;

    /// <summary>
    /// Tecla da politica -> codigo virtual (VK). So teclas que NAO escrevem nada (no chat do jogo ou em outro
    /// programa): Insert, Home, End, Delete, PageUp, PageDown, F1-F12, Shift/Ctrl/Alt da direita, Pause, ScrollLock.
    /// Letras, numeros, Tab, Caps e o resto = null (ignoradas).
    /// </summary>
    public static ushort? VirtualKey(string key)
    {
        var k = key.Trim();
        switch (k.ToLowerInvariant())
        {
            case "insert": return 0x2D;
            case "home": return 0x24;
            case "end": return 0x23;
            case "delete": return 0x2E;
            case "pageup": return 0x21;
            case "pagedown": return 0x22;
            case "rightshift": return 0xA1;
            case "rightctrl": return 0xA3;
            case "rightalt": return 0xA5;
            case "pause": return 0x13;
            case "scrolllock": return 0x91;
        }
        if (k.Length is 2 or 3 && (k[0] == 'F' || k[0] == 'f') && k[1..].All(char.IsAsciiDigit) && int.TryParse(k[1..], out var f) && f is >= 1 and <= 12)
            return (ushort)(0x70 + f - 1);
        return null;
    }

    /// <summary>
    /// Janelas que contam na comparacao: tira as do proprio jogo, do pai confiavel dele e dos exes da pasta do jogo
    /// (menu/HUD do proprio jogo, launcher, crash reporter).
    /// </summary>
    public static List<WindowSnap> Foreign(IEnumerable<WindowSnap> snaps, GameFamily family)
        => snaps.Where(w => !family.Contains(w.Pid, w.Path)).ToList();

    public const int MaxKeys = 10;

    /// <summary>Teclas da politica: so as conhecidas, sem repetir, no maximo 10. Vazia = padrao.</summary>
    public static List<string> CleanKeys(IEnumerable<string>? keys)
    {
        var list = (keys ?? Array.Empty<string>())
            .Where(k => !string.IsNullOrWhiteSpace(k) && VirtualKey(k) is not null)
            .Select(k => k.Trim())
            .DistinctBy(k => VirtualKey(k))
            .Take(MaxKeys)
            .ToList();
        return list.Count > 0 ? list : DefaultKeys.ToList();
    }

    /// <summary>X-AC-Note do print: "teste-menu: &lt;tecla&gt;" so com [A-Za-z0-9_ :.-], no maximo 40 caracteres.</summary>
    public static string Note(string key) => PrintNote.Clean("teste-menu: " + key);

    /// <summary>
    /// Area do monitor do jogo dentro do print composto (fracoes 0..1 da imagem), para o diff olhar so o jogo.
    /// null = monitor fora do arranjo (usa a imagem toda).
    /// </summary>
    public static (double X, double Y, double W, double H)? GameArea(IReadOnlyList<MonitorRect> monitors, MonitorRect game)
    {
        if (monitors.Count == 0) return null;
        var minX = monitors.Min(m => m.X);
        var minY = monitors.Min(m => m.Y);
        var totalW = (double)(monitors.Max(m => m.X + m.Width) - minX);
        var totalH = (double)(monitors.Max(m => m.Y + m.Height) - minY);
        if (totalW <= 0 || totalH <= 0 || !monitors.Contains(game)) return null;
        return ((game.X - minX) / totalW, (game.Y - minY) / totalH, game.Width / totalW, game.Height / totalH);
    }

    /// <summary>
    /// Monta o achado MENU_PROBE. high = janela de OUTRO processo (sem assinatura valida ou escondida da captura)
    /// apareceu/mudou; medium = so a imagem do jogo mudou e voltou ao fechar (pode ser menu do proprio jogo); info =
    /// nada apareceu, ou as teclas ficaram "sem foco" (nao apertadas). cobertura/bloqueio (v1.9): ver ProbeShield;
    /// null = campo fora do data.
    /// </summary>
    public static Finding BuildFinding(IReadOnlyList<KeyProbe> keys, string? game, DateTime nowUtc, string? cobertura = null, string? bloqueio = null)
    {
        var sev = Severity(keys);
        var pressed = keys.Where(k => !k.NoFocus).ToList();
        var noFocus = keys.Where(k => k.NoFocus).Select(k => k.Key).ToList();
        var hits = pressed.Where(k => k.NewWindows.Count + k.ChangedWindows.Count > 0 || k.DiffPct > DiffLimitPct).Select(k => k.Key).ToList();
        string detail;
        if (sev == Core.Severity.High) detail = $"janela de outro programa apareceu com {string.Join(", ", hits)}";
        else if (sev == Core.Severity.Medium) detail = $"a tela do jogo mudou e voltou ao fechar com {string.Join(", ", hits)}";
        else if (pressed.Count == 0) detail = $"jogo sem foco: nenhuma tecla apertada ({keys.Count})";
        else detail = hits.Count == 0 ? $"nada apareceu ({pressed.Count} tecla(s))" : $"mudou algo assinado/sem fechar com {string.Join(", ", hits)}";
        if (pressed.Count > 0 && noFocus.Count > 0) detail += $"; sem foco: {string.Join(", ", noFocus)}";
        if (!string.IsNullOrEmpty(game)) detail += $" — jogo {game}";
        var f = Finding.Create(FindingCodes.MenuProbe, sev, "Teste de menu", detail, nowUtc);
        f.Data = Data(keys, cobertura, bloqueio);
        return f;
    }

    /// <summary>Teclas "estendidas" precisam da flag KEYEVENTF_EXTENDEDKEY.</summary>
    public static bool IsExtended(ushort vk) => vk is 0x2D or 0x24 or 0x23 or 0x2E or 0x21 or 0x22 or 0xA3 or 0xA5;

    /// <summary>
    /// Compara janelas: novas (visiveis e que nao existiam), e as que mudaram (ficaram visiveis/invisiveis, mudaram de
    /// afinidade de captura, de estilo layered ou de tamanho em mais de 10 px).
    /// </summary>
    public static (List<WindowSnap> New, List<WindowSnap> Changed) Compare(IReadOnlyCollection<WindowSnap> before, IReadOnlyCollection<WindowSnap> after)
    {
        var map = before.GroupBy(w => w.Handle).ToDictionary(g => g.Key, g => g.First());
        var added = new List<WindowSnap>();
        var changed = new List<WindowSnap>();
        foreach (var w in after)
        {
            if (!map.TryGetValue(w.Handle, out var b))
            {
                if (w.Visible) added.Add(w);
                continue;
            }
            var layeredNow = (w.ExStyle & 0x80000) != 0;
            var layeredBefore = (b.ExStyle & 0x80000) != 0;
            var sizeChanged = Math.Abs(w.Bounds.Width - b.Bounds.Width) > 10 || Math.Abs(w.Bounds.Height - b.Bounds.Height) > 10;
            if (w.Visible != b.Visible || w.Affinity != b.Affinity || layeredNow != layeredBefore || (w.Visible && sizeChanged))
                changed.Add(w);
        }
        return (added, changed);
    }

    /// <summary>
    /// % de pixels diferentes entre duas miniaturas RGB do mesmo tamanho (3 bytes por pixel). Pixel muda quando algum
    /// canal varia mais que 'tolerance'.
    /// </summary>
    public static double DiffPercent(byte[] a, byte[] b, int tolerance = 32)
    {
        if (a.Length == 0 || a.Length != b.Length) return 0;
        var px = a.Length / 3;
        var diff = 0;
        for (var i = 0; i + 2 < a.Length; i += 3)
        {
            if (Math.Abs(a[i] - b[i]) > tolerance || Math.Abs(a[i + 1] - b[i + 1]) > tolerance || Math.Abs(a[i + 2] - b[i + 2]) > tolerance)
                diff++;
        }
        return Math.Round(100.0 * diff / px, 2);
    }

    /// <summary>
    /// As listas NewWindows/ChangedWindows ja chegam sem o jogo, o pai e a pasta do jogo (Foreign). high: janela de
    /// outro processo sem assinatura valida ou escondida da captura. medium: so a imagem do jogo mudou alem do limite
    /// e voltou ao normal quando a tecla foi apertada de novo (pode ser menu do proprio jogo: a staff olha o print).
    /// Teclas "sem foco" nao contam. Senao info.
    /// </summary>
    public static string Severity(IEnumerable<KeyProbe> keys)
    {
        var sev = Core.Severity.Info;
        foreach (var k in keys.Where(k => !k.NoFocus))
        {
            if (k.NewWindows.Concat(k.ChangedWindows).Any(w => w.SigStatus != "valida" || WindowRules.IsHiddenFromCapture(w.Affinity)))
                return Core.Severity.High;
            if (k.DiffPct > DiffLimitPct && k.ClosedDiffPct < DiffLimitPct / 2) sev = Core.Severity.Medium;
        }
        return sev;
    }

    public static Dictionary<string, object> WindowData(WindowSnap w) => ReportRows.Row(
        ("pid", w.Pid), ("exe", w.Exe), ("caminho", w.Path), ("titulo", Text.Truncate(w.Title, 80)), ("classe", w.Class),
        ("assinatura", w.SigStatus), ("captura", WindowRules.CaptureText(w.Affinity)),
        ("retangulo", $"{w.Bounds.X},{w.Bounds.Y},{w.Bounds.Width}x{w.Bounds.Height}"));

    /// <summary>
    /// data do MENU_PROBE: {keys:[{key, sem_foco, new_windows:[...], changed_windows:[...], diff_pct, closed_diff_pct}],
    /// cobertura, bloqueio} (cobertura/bloqueio so quando informados).
    /// </summary>
    public static Dictionary<string, object> Data(IEnumerable<KeyProbe> keys, string? cobertura = null, string? bloqueio = null)
    {
        var d = new Dictionary<string, object>
        {
            ["keys"] = keys.Select(k => new Dictionary<string, object>
            {
                ["key"] = k.Key,
                ["sem_foco"] = k.NoFocus,
                ["new_windows"] = k.NewWindows.Take(10).Select(WindowData).ToList(),
                ["changed_windows"] = k.ChangedWindows.Take(10).Select(WindowData).ToList(),
                ["diff_pct"] = k.DiffPct,
                ["closed_diff_pct"] = k.ClosedDiffPct,
            }).ToList(),
        };
        if (cobertura is not null) d["cobertura"] = cobertura;
        if (bloqueio is not null) d["bloqueio"] = bloqueio;
        return d;
    }
}

/// <summary>
/// Regras puras da tela de cobertura e do bloqueio de mouse/teclado durante o teste de menu (v1.9, app 1.7.0).
/// </summary>
public static class ProbeShield
{
    /// <summary>Teto do bloqueio e da cobertura: passou disso, solta mouse/teclado e tira a tela, aconteca o que acontecer.</summary>
    public const int MaxSeconds = 30;

    public static readonly TimeSpan Max = TimeSpan.FromSeconds(MaxSeconds);

    /// <summary>WDA_EXCLUDEFROMCAPTURE: a janela some dos prints (o que esta embaixo aparece).</summary>
    public const uint WdaExcludeFromCapture = 0x11;

    /// <summary>WDA_EXCLUDEFROMCAPTURE existe desde o Windows 10 2004 (build 19041); antes vira tela preta no print.</summary>
    public const int MinBuildForExclude = 19041;

    /// <summary>data.cobertura: ficou na tela o teste todo.</summary>
    public const string CoverShown = "mostrada";

    /// <summary>data.cobertura: nao foi mostrada (Windows sem WDA_EXCLUDEFROMCAPTURE, monitor do jogo desconhecido, erro).</summary>
    public const string CoverNone = "sem_cobertura";

    /// <summary>data.cobertura: apareceu e foi tirada no meio (o jogo perdeu o foco/minimizou, ou bateu o teto de 30 s).</summary>
    public const string CoverDropped = "desligada";

    /// <summary>data.bloqueio: mouse/teclado do jogador bloqueados ate o fim do teste.</summary>
    public const string BlockActive = "ativo";

    /// <summary>data.bloqueio: BlockInput falhou (sem administrador): o teste seguiu sem bloquear.</summary>
    public const string BlockNone = "sem_bloqueio";

    /// <summary>data.bloqueio: bloqueou, mas o teto de 30 s soltou antes do fim do teste.</summary>
    public const string BlockCapped = "teto_30s";

    /// <summary>Passou do teto? (relogio monotonico em ms; relogio que "voltou" conta como passou, por seguranca).</summary>
    public static bool Expired(long startMs, long nowMs) => nowMs < startMs || nowMs - startMs >= MaxSeconds * 1000L;

    /// <summary>
    /// So mostra a cobertura se ela fica FORA do print: Windows com WDA_EXCLUDEFROMCAPTURE, a chamada deu certo e a
    /// afinidade lida de volta e mesmo 0x11. Senao a cobertura sairia no print e o teste nao veria o menu.
    /// </summary>
    public static bool CanExclude(int osBuild, bool setOk, uint readBack)
        => osBuild >= MinBuildForExclude && setOk && readBack == WdaExcludeFromCapture;

    /// <summary>Cobertura pode ficar: o jogo continua em primeiro plano e nao minimizou.</summary>
    public static bool KeepCover(int foregroundPid, int gamePid, bool gameMinimized)
        => gamePid > 0 && foregroundPid == gamePid && !gameMinimized;

    public static string CoverStatus(bool shown, bool dropped) => !shown ? CoverNone : dropped ? CoverDropped : CoverShown;

    public static string BlockStatus(bool blocked, bool capped) => !blocked ? BlockNone : capped ? BlockCapped : BlockActive;
}

/// <summary>Reforcos de janela da rodada 10 (mantendo os codigos WINDOW_HIDDEN_FROM_CAPTURE e OVERLAY_WINDOW).</summary>
public static class WindowRulesV2
{
    private static readonly string[] OverlayClasses = { "ImGui Platform", "Dear ImGui", "GLFW30" };

    /// <summary>Classe de janela de ImGui/GLFW (menus de cheat comuns).</summary>
    public static bool IsImGuiClass(string cls) => OverlayClasses.Any(c => cls.Contains(c, StringComparison.OrdinalIgnoreCase));

    public static bool IsCefClass(string cls) => cls.Equals("CEF-OSC-WIDGET", StringComparison.OrdinalIgnoreCase);

    /// <summary>Janela escondida da captura: high se o processo nao tem assinatura valida ou esta em Temp/Downloads.</summary>
    public static string HiddenSeverity(string sigStatus, string path)
        => sigStatus != "valida" || path.Contains(@"\Temp\", StringComparison.OrdinalIgnoreCase) || path.Contains(@"\Downloads\", StringComparison.OrdinalIgnoreCase)
            ? Core.Severity.High
            : Core.Severity.Medium;

    /// <summary>
    /// Anti-spam: um aviso por processo+classe a cada 30 min. Enquanto a janela continua la, a varredura devolve o
    /// MESMO achado (mesma chave de deduplicacao: nao reenvia, e o estado nao pisca entre "Protegido" e outro).
    /// </summary>
    public sealed class Throttle
    {
        private readonly Dictionary<string, (DateTime At, Finding F)> _last = new(StringComparer.OrdinalIgnoreCase);
        public static readonly TimeSpan Window = TimeSpan.FromMinutes(30);

        public Finding Gate(string code, string exe, string cls, DateTime nowUtc, Func<Finding> make)
        {
            var key = code + "|" + exe + "|" + cls;
            lock (_last)
            {
                if (_last.TryGetValue(key, out var t) && nowUtc - t.At < Window && nowUtc >= t.At) return t.F;
                var f = make();
                _last[key] = (nowUtc, f);
                return f;
            }
        }
    }
}

/// <summary>X-AC-Note (v1.7): ate 40 caracteres de [A-Za-z0-9_ :.-]; o resto vira "-".</summary>
public static class PrintNote
{
    public const int Max = 40;

    public static string Clean(string? note)
    {
        var chars = (note ?? "").Trim().Select(c => char.IsAsciiLetterOrDigit(c) || c is '_' or ' ' or ':' or '.' or '-' ? c : '-').ToArray();
        var s = new string(chars);
        return s.Length <= Max ? s : s[..Max];
    }
}
