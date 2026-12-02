using System.Globalization;

namespace HidraAC.Core;

/// <summary>Retangulo de um monitor no desktop virtual (pixels fisicos; X/Y podem ser negativos).</summary>
public sealed record MonitorRect(int X, int Y, int Width, int Height);

/// <summary>Onde cada monitor entra na imagem composta. Number = 1, 2, 3... da esquerda para a direita.</summary>
public sealed record MonitorPlacement(int Source, int Number, int X, int Y, int Width, int Height);

public sealed record PrintLayout(int Width, int Height, double Scale, IReadOnlyList<MonitorPlacement> Placements);

/// <summary>Monta a imagem de varios monitores respeitando a posicao real de cada um.</summary>
public static class PrintLayoutCalc
{
    public const int MaxPerMonitor = 1600;
    public const int MaxTotalWidth = 3840;

    /// <summary>
    /// Escala unica para todos (mantem o arranjo exato): cada monitor no maximo maxPerMonitor de largura e a
    /// imagem toda no maximo maxTotal. Sobra (desktop nao retangular) fica preta.
    /// </summary>
    public static PrintLayout Compute(IReadOnlyList<MonitorRect> monitors, int maxPerMonitor = MaxPerMonitor, int maxTotal = MaxTotalWidth)
    {
        if (monitors.Count == 0) return new PrintLayout(0, 0, 0, Array.Empty<MonitorPlacement>());
        var minX = monitors.Min(m => m.X);
        var minY = monitors.Min(m => m.Y);
        var totalW = monitors.Max(m => m.X + m.Width) - minX;
        var totalH = monitors.Max(m => m.Y + m.Height) - minY;

        var scale = Math.Min(1.0, monitors.Min(m => maxPerMonitor / (double)Math.Max(1, m.Width)));
        if (totalW * scale > maxTotal) scale = maxTotal / (double)totalW;

        var order = monitors.Select((m, i) => (m, i)).OrderBy(t => t.m.X).ThenBy(t => t.m.Y)
            .Select((t, n) => (t.i, n + 1)).ToDictionary(t => t.i, t => t.Item2);
        var placements = monitors.Select((m, i) => new MonitorPlacement(
            i, order[i],
            (int)Math.Round((m.X - minX) * scale),
            (int)Math.Round((m.Y - minY) * scale),
            Math.Max(1, (int)Math.Round(m.Width * scale)),
            Math.Max(1, (int)Math.Round(m.Height * scale)))).ToList();

        return new PrintLayout(
            Math.Max(1, (int)Math.Round(totalW * scale)),
            Math.Max(1, (int)Math.Round(totalH * scale)),
            scale, placements);
    }
}

/// <summary>Detecta imagem "toda preta" (jogo em tela cheia que o metodo de captura nao enxerga).</summary>
public static class BlackDetector
{
    public const int Threshold = 16;

    /// <summary>Preta se menos de 0,5% das amostras tem algum canal acima de 16.</summary>
    public static bool IsBlack(IEnumerable<(byte R, byte G, byte B)> samples)
    {
        int total = 0, lit = 0;
        foreach (var (r, g, b) in samples)
        {
            total++;
            if (r > Threshold || g > Threshold || b > Threshold) lit++;
        }
        return total == 0 || lit * 200 < total;
    }
}

public static class Watermark
{
    /// <summary>"Hidra AC · Fulano · 02/12 23:59:01 · Super Hero aberto" (hora local).</summary>
    public static string Text(string? player, DateTime local, string? gameName)
    {
        var who = string.IsNullOrWhiteSpace(player) ? "jogador" : player.Trim();
        var game = string.IsNullOrWhiteSpace(gameName) ? "nenhum jogo aberto" : gameName.Trim() + " aberto";
        return $"Hidra AC · {who} · {local.ToString("dd/MM HH:mm:ss", CultureInfo.InvariantCulture)} · {game}";
    }
}

/// <summary>
/// Regra da varredura completa: com jogo aberto a cada scan_seconds_in_game (se vier), senao scan_seconds;
/// na abertura do app e quando o jogo abre (fechado -> aberto), varre na hora.
/// </summary>
public sealed class ScanScheduler
{
    private DateTime? _last;
    private bool _gameWasOpen;
    private bool _reviewWas;

    /// <summary>v1.11: durante a analise da staff a varredura e a cada 10 s (ou menos, se a politica ja pede menos).</summary>
    public const int ReviewSeconds = 10;

    public static int IntervalSeconds(Policy policy, bool gameOpen, bool review = false)
    {
        var s = gameOpen && policy.ScanSecondsInGame is > 0 ? policy.ScanSecondsInGame.Value : policy.ScanSeconds;
        return review ? Math.Min(s, ReviewSeconds) : s;
    }

    /// <summary>true = varrer agora. Chame Done(agora) depois de varrer.</summary>
    public bool Due(DateTime nowUtc, bool gameOpen, Policy policy, out string why, bool review = false)
    {
        var opened = gameOpen && !_gameWasOpen;
        _gameWasOpen = gameOpen;
        var reviewStarted = review && !_reviewWas;
        _reviewWas = review;
        if (opened) { why = "jogo abriu"; return true; }
        if (reviewStarted) { why = "analise comecou"; return true; }
        if (_last is null) { why = "inicio"; return true; }
        if (nowUtc - _last.Value >= TimeSpan.FromSeconds(IntervalSeconds(policy, gameOpen, review))) { why = "intervalo"; return true; }
        why = "";
        return false;
    }

    public void Done(DateTime nowUtc) => _last = nowUtc;
}

/// <summary>
/// Regra dos prints periodicos (v1.1): com print_only_in_game, so com jogo aberto; com jogo aberto o intervalo e
/// print_minutes_in_game (se vier) senao print_minutes; quando o jogo abre, print na hora.
/// Prints de achado e de pedido da staff nao passam por aqui (acontecem sempre).
/// </summary>
public sealed class PrintScheduler
{
    private DateTime? _last;
    private bool _gameWasOpen;
    private bool _reviewWas;

    /// <summary>
    /// true = tirar print periodico agora. Relogio injetado (testavel). v1.11: durante a analise da staff, print a
    /// cada 1 min mesmo sem jogo, e um na hora em que a analise comeca.
    /// </summary>
    public bool Tick(DateTime nowUtc, bool gameOpen, Policy policy, out string why, bool review = false)
    {
        why = "";
        var opened = gameOpen && !_gameWasOpen;
        _gameWasOpen = gameOpen;
        var reviewStarted = review && !_reviewWas;
        _reviewWas = review;
        if (opened || reviewStarted)
        {
            _last = nowUtc;
            why = opened ? "jogo abriu" : "analise comecou";
            return true;
        }
        if (policy.PrintOnlyInGame && !gameOpen && !review)
        {
            _last = null; // recomeca a contar quando o jogo abrir
            return false;
        }
        var minutes = review ? 1 : gameOpen && policy.PrintMinutesInGame is > 0 ? policy.PrintMinutesInGame.Value : policy.PrintMinutes;
        if (_last is null)
        {
            _last = nowUtc;
            return false;
        }
        if (nowUtc - _last.Value >= TimeSpan.FromMinutes(minutes))
        {
            _last = nowUtc;
            why = "intervalo";
            return true;
        }
        return false;
    }
}
