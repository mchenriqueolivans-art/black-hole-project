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

    /// <summary>
    /// Aprimoramento (ramo aprimora-drael): ritmo do laco proprio que le a fase (Agent.GamePhaseLoop), separado da
    /// varredura - um alt-tab inteiro dentro de uma varredura longa passa a ser visto.
    /// </summary>
    public static readonly TimeSpan TickInterval = TimeSpan.FromSeconds(1);

    /// <summary>
    /// Aprimoramento: sem jogo aberto, o GameWatcher so enumera todos os processos (GetProcesses) a cada isto - o
    /// mesmo ritmo do GameAndPrintLoop, que tambem passa a dica do PID. Jogo recem-aberto aparece em ate 5 s.
    /// </summary>
    public static readonly TimeSpan EnumerateEvery = TimeSpan.FromSeconds(5);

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

    /// <summary>Fechamento do ramo (1.14.0): de quem e o foco — "jogo", "outro_exe" ou "" (sem foco / nao informado).</summary>
    public string FocusBy { get; init; } = "";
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

    /// <summary>
    /// Aprimoramento: quando esta foto foi tirada (relogio do <see cref="GameTracker"/>; no app e o MonoClock).
    /// null = foto montada a mao (testes, <see cref="None"/>): sem <c>fase_idade_s</c>.
    /// </summary>
    public DateTime? TakenAt { get; init; }

    /// <summary>
    /// Fechamento do ramo (1.14.0): de quem era o foco nesta foto — "jogo" (o processo do jogo) ou "outro_exe" (outro
    /// executavel do mesmo jogo, da mesma instalacao). null/"" = sem foco ou foto montada a mao. Vai em
    /// <c>data.foco_por</c> (extra, so em em_partida).
    /// </summary>
    public string? FocoPor { get; init; }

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

    /// <summary>
    /// Aprimoramento (aditivo, nao entra em <see cref="Data"/>): <c>fase_idade_s</c> = idade da foto no momento do
    /// carimbo (so com <see cref="TakenAt"/>, minimo 0) e, so em em_partida, <c>desde_a_abertura</c>. Vao DEPOIS das
    /// chaves de <see cref="Data"/>: se o achado ja estiver perto do teto de 20 chaves, so estes extras sao cortados.
    /// </summary>
    public IEnumerable<(string Key, object? Value)> ExtraData(DateTime nowMono)
    {
        if (TakenAt is { } taken) yield return ("fase_idade_s", Math.Max(0L, (long)(nowMono - taken).TotalSeconds));
        if (Fase == GamePhases.EmPartida) yield return ("desde_a_abertura", SinceOpenedSeconds);
        if (Fase == GamePhases.EmPartida && !string.IsNullOrEmpty(FocoPor)) yield return ("foco_por", FocoPor);
    }
}

/// <summary>
/// Conta o tempo de jogo entre duas leituras. Regras: so conta lacunas de ate
/// <see cref="GamePhases.MaxTickGap"/>; trocar de processo zera a memoria do anterior; o total
/// (<see cref="InMatchSeconds"/> e <see cref="AltTabs"/>) vale para a execucao inteira do app.
/// Alt-tab só conta na VOLTA: ficou fora da frente por pelo menos <see cref="GamePhases.RealSeparation"/>
/// e voltou (quem sai e nao volta nao gera alt-tab).
/// Aprimoramento: thread-safe (uma trava no Tick inteiro) e soma em milissegundos.
/// </summary>
public sealed class GameTracker
{
    // Aprimoramento: Tick e chamado pelo ScanLoop, pelo batimento e pelo laco proprio da fase (threads diferentes).
    private readonly object _gate = new();
    private DateTime? _lastTick;
    private DateTime? _focusSince;
    private DateTime? _leftAt;
    private DateTime? _openedAt;
    private int _openedPid;
    private string? _openedId;
    // Aprimoramento: tempo somado em MILISSEGUNDOS (lacunas < 1 s nao viram 0); a foto e o protocolo seguem em segundos.
    private long _inMatchMs;
    private long _focusStreakMs;
    private int _altTabs;
    private volatile GameSnapshot _current = GameSnapshot.None;

    /// <summary>Ultima foto (troca de referencia atomica: quem le de outra thread ve sempre uma foto inteira).</summary>
    public GameSnapshot Current { get => _current; private set => _current = value; }

    /// <summary>Tempo com o jogo em frente nesta execucao do app.</summary>
    public long InMatchSeconds => Interlocked.Read(ref _inMatchMs) / 1000;

    public int AltTabs => Volatile.Read(ref _altTabs);

    public GameSnapshot Tick(GameProbe probe, DateTime nowUtc)
    {
        lock (_gate) return TickLocked(probe, nowUtc);
    }

    private GameSnapshot TickLocked(GameProbe probe, DateTime nowUtc)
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
            _focusStreakMs = 0;
            Current = new GameSnapshot(GamePhases.SemJogo, probe.GameId, probe.Exe, probe.Pid, false, 0,
                Interlocked.Read(ref _inMatchMs) / 1000, 0, _altTabs, null) { TakenAt = now };
            return Current;
        }

        // Trocou o processo do jogo (reabriu, ou é outro jogo): zera a memoria anterior.
        if (_openedAt is null || _openedPid != probe.Pid || !string.Equals(_openedId, probe.GameId, StringComparison.OrdinalIgnoreCase))
        {
            _openedAt = now;
            _openedPid = probe.Pid;
            _openedId = probe.GameId;
            _focusSince = null;
            _focusStreakMs = 0;
        }

        var openedAt = _openedAt ?? now;
        var fase = GamePhases.Of(true, probe.Focused);

        if (probe.Focused)
        {
            if (_leftAt is { } left)
            {
                // Voltou para a frente: se ficou fora por tempo bom foi alt-tab de verdade (senao foi sã troca de janela).
                if (now - left >= GamePhases.RealSeparation) Interlocked.Increment(ref _altTabs);
                _leftAt = null;
            }
            if (_focusSince is null)
            {
                _focusSince = now;
                _focusStreakMs = 0;
            }
            else if (gap > TimeSpan.Zero && gap <= GamePhases.MaxTickGap)
            {
                // mesmas condicoes de antes; so a unidade mudou (ms em vez de segundos truncados a cada leitura)
                var ms = (long)gap.TotalMilliseconds;
                _focusStreakMs += ms;
                Interlocked.Add(ref _inMatchMs, ms);
            }
        }
        else
        {
            _leftAt ??= now; // desde quando está fora da frente
            _focusSince = null;
            _focusStreakMs = 0;
        }

        Current = new GameSnapshot(fase, probe.GameId, probe.Exe, probe.Pid, probe.Focused, _focusStreakMs / 1000,
            Interlocked.Read(ref _inMatchMs) / 1000, Math.Max(0, (long)(now - openedAt).TotalSeconds), _altTabs, openedAt)
        { TakenAt = now, FocoPor = probe.Focused && probe.FocusBy.Length > 0 ? probe.FocusBy : null };
        return Current;
    }
}
