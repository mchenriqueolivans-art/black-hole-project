using System.Drawing;

namespace HidraAC.Core;

/// <summary>Foto de uma janela de primeiro nivel para comparar antes/depois de uma tecla.</summary>
public sealed record WindowSnap(long Handle, int Pid, string Exe, string Title, string Class, bool Visible, uint ExStyle, uint Affinity, Rectangle Bounds, string SigStatus);

/// <summary>Resultado de uma tecla do teste de menu.</summary>
public sealed record KeyProbe(string Key, List<WindowSnap> NewWindows, List<WindowSnap> ChangedWindows, double DiffPct, double ClosedDiffPct);

/// <summary>Regras puras do comando "teste-menu" (MENU_PROBE).</summary>
public static class MenuProbeRules
{
    public static readonly string[] DefaultKeys = { "Insert", "Home", "End", "Delete", "F8", "RightShift" };

    /// <summary>% de pixels da miniatura que mudou para contar como "algo apareceu".</summary>
    public const double DiffLimitPct = 3.0;

    /// <summary>Tecla da politica -> codigo virtual (VK). null = desconhecida (ignorada).</summary>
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
            case "leftshift": return 0xA0;
            case "rightctrl": return 0xA3;
            case "leftctrl": return 0xA2;
            case "rightalt": return 0xA5;
            case "tab": return 0x09;
            case "capslock": return 0x14;
            case "numpad0": return 0x60;
        }
        if (k.Length is 2 or 3 && (k[0] == 'F' || k[0] == 'f') && int.TryParse(k[1..], out var f) && f is >= 1 and <= 24) return (ushort)(0x70 + f - 1);
        if (k.Length == 1 && char.IsAsciiLetterOrDigit(k[0])) return char.ToUpperInvariant(k[0]);
        return null;
    }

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

    /// <summary>Monta o achado MENU_PROBE (high = algo apareceu; info = nada apareceu).</summary>
    public static Finding BuildFinding(IReadOnlyList<KeyProbe> keys, string? game, DateTime nowUtc)
    {
        var sev = Severity(keys);
        var hits = keys.Where(k => k.NewWindows.Count + k.ChangedWindows.Count > 0 || k.DiffPct > DiffLimitPct).Select(k => k.Key).ToList();
        var detail = sev == Core.Severity.High
            ? $"algo apareceu com {string.Join(", ", hits)}"
            : hits.Count == 0 ? $"nada apareceu ({keys.Count} tecla(s))" : $"mudou algo assinado/sem fechar com {string.Join(", ", hits)}";
        if (!string.IsNullOrEmpty(game)) detail += $" — jogo {game}";
        var f = Finding.Create(FindingCodes.MenuProbe, sev, "Teste de menu", detail, nowUtc);
        f.Data = Data(keys);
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
    /// high: apareceu janela nova de processo sem assinatura valida, ou janela escondida da captura, ou a tela mudou
    /// alem do limite e voltou ao normal quando a tecla foi apertada de novo. Senao info ("nada apareceu").
    /// </summary>
    public static string Severity(IEnumerable<KeyProbe> keys)
    {
        foreach (var k in keys)
        {
            if (k.NewWindows.Concat(k.ChangedWindows).Any(w => w.SigStatus != "valida" || WindowRules.IsHiddenFromCapture(w.Affinity)))
                return Core.Severity.High;
            if (k.DiffPct > DiffLimitPct && k.ClosedDiffPct < DiffLimitPct / 2) return Core.Severity.High;
        }
        return Core.Severity.Info;
    }

    public static Dictionary<string, object> WindowData(WindowSnap w) => ReportRows.Row(
        ("pid", w.Pid), ("exe", w.Exe), ("titulo", Text.Truncate(w.Title, 80)), ("classe", w.Class),
        ("assinatura", w.SigStatus), ("captura", WindowRules.CaptureText(w.Affinity)),
        ("retangulo", $"{w.Bounds.X},{w.Bounds.Y},{w.Bounds.Width}x{w.Bounds.Height}"));

    /// <summary>data do MENU_PROBE: {keys:[{key, new_windows:[...], changed_windows:[...], diff_pct}]}.</summary>
    public static Dictionary<string, object> Data(IEnumerable<KeyProbe> keys) => new()
    {
        ["keys"] = keys.Select(k => new Dictionary<string, object>
        {
            ["key"] = k.Key,
            ["new_windows"] = k.NewWindows.Take(10).Select(WindowData).ToList(),
            ["changed_windows"] = k.ChangedWindows.Take(10).Select(WindowData).ToList(),
            ["diff_pct"] = k.DiffPct,
            ["closed_diff_pct"] = k.ClosedDiffPct,
        }).ToList(),
    };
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
