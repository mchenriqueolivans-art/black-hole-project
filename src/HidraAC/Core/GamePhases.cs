namespace HidraAC.Core;

/// <summary>
/// v1.14: em que fase do campeonato o PC esta. O servidor decide "durante a analise" so pela hora; aqui o
/// programa sabe o que sabe mesmo: o processo do jogo existe, tem foco ou nao, ha quanto tempo.
/// </summary>
public static class GamePhases
{
    /// <summary>Nenhum jogo do campeonato aberto.</summary>
    public const string SemJogo = "sem_jogo";

    /// <summary>Jogo aberto, mas outra janela na frente (Discord, navegador, outro jogo).</summary>
    public const string Aberto = "aberto";

    /// <summary>Jogo em primeiro plano: o jogador esta vendo e jogando.</summary>
    public const string EmPartida = "em_partida";

    /// <summary>Todo tempo acima disto entre duas leituras nao entra como tempo de jogo (PC dormiu/app suspendeu).</summary>
    public static readonly TimeSpan MaxTickGap = TimeSpan.FromSeconds(20);

    /// <summary>Saidas e voltas mais rapidas que isto nao contam como alt-tab (so troca de janela).</summary>
    public static readonly TimeSpan RealSeparation = TimeSpan.FromSeconds(5);

    public static string Of(bool running, bool inFocus) => !running ? SemJogo : inFocus ? EmPartida : Aberto;

    /// <summary>Texto curto para log/relatorio (ex.: "em_partida, jogo em frente 12 min, 3 alt-tabs").</summary>
    public static string Describe(GameSnapshot s)
        => $"{s.Fase}, foco continuo {Format(s.FocusStreakSeconds)}, jogo na execucao {Format(s.InMatchSeconds)}"
            + (s.AltTabs > 0 ? $", {s.AltTabs} alt-tab(s)" : "");

    /// <summary>Segundos em "12 min"/"1 h 05 min".</summary>
    public static string Format(long seconds)
    {
        if (seconds <= 0) return "0 min";
        if (seconds < 60) return "menos de 1 min";
        if (seconds < 3600) return $"{seconds / 60} min";
        return $"{seconds / 3600} h {seconds % 3600 / 60:00} min";
    }
}

/// <summary>O que se sabe sobre o jogo numa leitura (o jogo pode nao existir).</summary>
public sealed record GameProbe(string? GameId, string Exe, int Pid, bool Focused)
{
    public static GameProbe None { get; } = new(null, "", 0, false);

    public bool HasGame => !string.IsNullOrEmpty(GameId) && Pid > 0;
}

/// <summary>Foto imutavel da fase da partida (que vai no achado, no sinal e no relatorio).</summary>
public sealed record GameSnapshot(
    string Fase,
    string? GameId,
    string Exe,
    int Pid,
    bool InFocus,
    long FocusStreakSeconds,
    long InMatchSeconds,
    long SinceOpenedSeconds,
    int AltTabs,
    DateTime? OpenedAtUtc)
{
    public static GameSnapshot None { get; } = new(GamePhases.SemJogo, null, "", 0, false, 0, 0, 0, 0, null);

    public bool EmPartida => Fase == GamePhases.EmPartida;

    /// <summary>Dados extras para o achado: fase sempre, tempo/alt-tabs quando existirem.</summary>
    public IEnumerable<(string Key, object? Value)> Data()
    {
        yield return ("fase", Fase);
        yield return ("em_jogo", InFocus);
        if (Fase == GamePhases.EmPartida)
        {
            yield return ("jogo_segundos", InMatchSeconds);
            if (AltTabs > 0) yield return ("alt_tabs", AltTabs);
        }
    }
}

/// <summary>
/// Conta o tempo de jogo entre duas leituras. Regras: so conta lacunas de ate
/// <see cref="GamePhases.MaxTickGap"/>; trocar de processo zera a memoria do anterior; o total
/// (<see cref="InMatchSeconds"/> e <see cref="AltTabs"/>) vale para a execucao inteira do app.
/// Alt-tab só conta na VOLTA: ficou fora da frente por pelo menos <see cref="GamePhases.RealSeparation"/>
/// e voltou (quem sai e nao volta nao gera alt-tab).
/// </summary>
public sealed class GameTracker
{
    private DateTime? _lastTick;
    private DateTime? _focusSince;
    private DateTime? _leftAt;
    private DateTime? _openedAt;
    private int _openedPid;
    private string? _openedId;
    private long _inMatchSeconds;
    private long _focusStreak;
    private int _altTabs;

    public GameSnapshot Current { get; private set; } = GameSnapshot.None;

    /// <summary>Tempo com o jogo em frente nesta execucao do app.</summary>
    public long InMatchSeconds => _inMatchSeconds;

    public int AltTabs => _altTabs;

    public GameSnapshot Tick(GameProbe probe, DateTime nowUtc)
    {
        var now = nowUtc.Kind == DateTimeKind.Local ? nowUtc.ToUniversalTime() : nowUtc;
        if (nowUtc.Kind == DateTimeKind.Unspecified) now = DateTime.SpecifyKind(nowUtc, DateTimeKind.Utc);

        var gap = _lastTick is { } last ? now - last : TimeSpan.Zero;
        _lastTick = now;
        if (gap < TimeSpan.Zero) gap = TimeSpan.Zero; // relogio voltou no tempo: nao subtrai

        if (!probe.HasGame)
        {
            _focusSince = null;
            _leftAt = null;
            _openedAt = null;
            _openedPid = 0;
            _openedId = null;
            _focusStreak = 0;
            Current = new GameSnapshot(GamePhases.SemJogo, probe.GameId, probe.Exe, probe.Pid, false, 0,
                _inMatchSeconds, 0, _altTabs, null);
            return Current;
        }

        // Trocou o processo do jogo (reabriu, ou é outro jogo): zera a memoria anterior.
        if (_openedAt is null || _openedPid != probe.Pid || !string.Equals(_openedId, probe.GameId, StringComparison.OrdinalIgnoreCase))
        {
            _openedAt = now;
            _openedPid = probe.Pid;
            _openedId = probe.GameId;
            _focusSince = null;
            _focusStreak = 0;
        }

        var openedAt = _openedAt ?? now;
        var fase = GamePhases.Of(true, probe.Focused);

        if (probe.Focused)
        {
            if (_leftAt is { } left)
            {
                // Voltou para a frente: se ficou fora por tempo bom foi alt-tab de verdade (senao foi sã troca de janela).
                if (now - left >= GamePhases.RealSeparation) _altTabs++;
                _leftAt = null;
            }
            if (_focusSince is null)
            {
                _focusSince = now;
                _focusStreak = 0;
            }
            else if (gap > TimeSpan.Zero && gap <= GamePhases.MaxTickGap)
            {
                _focusStreak += (long)Math.Floor(gap.TotalSeconds);
                _inMatchSeconds += (long)Math.Floor(gap.TotalSeconds);
            }
        }
        else
        {
            _leftAt ??= now; // desde quando está fora da frente
            _focusSince = null;
            _focusStreak = 0;
        }

        Current = new GameSnapshot(fase, probe.GameId, probe.Exe, probe.Pid, probe.Focused, _focusStreak,
            _inMatchSeconds, Math.Max(0, (long)(now - openedAt).TotalSeconds), _altTabs, openedAt);
        return Current;
    }
}