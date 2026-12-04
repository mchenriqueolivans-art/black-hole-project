using System.Diagnostics;
using HidraAC.Checks;
using HidraAC.Core;

namespace HidraAC.Platform;

/// <summary>
/// v1.14: le a fase da partida - o jogo esta aberto? esta em primeiro plano? desde quando? - e alimenta o
/// <see cref="GameTracker"/>. O processo do jogo e encontrado uma vez e o PID memorizado: cada leitura depois
/// disso custa duas chamadas de sistema, nao um GetProcesses(). Nunca lanca (leitura sem jogo nao e erro).
/// <para>
/// Aprimoramentos (ramo aprimora-drael): uma trava em volta de cada leitura (o Tick vem de varias threads); o PID
/// memorizado tem o nome conferido (PID reaproveitado por outro programa nao vira em_partida); o foco vale para
/// qualquer executavel listado para o MESMO jogo (lancador + cliente); sem jogo aberto, o GetProcesses() completo
/// so roda a cada <see cref="GamePhases.EnumerateEvery"/> e o GameAndPrintLoop passa a dica do PID (<see cref="Hint"/>).
/// </para>
/// </summary>
public sealed class GameWatcher
{
    private readonly object _gate = new();
    private readonly GameTracker _tracker = new();
    private readonly Func<Process[]> _enumerate;
    private int _pid;
    private string? _gameId;
    private GameDef? _game;
    private int _hintPid;
    private string? _hintGameId;
    private DateTime? _lastEnum;
    private (int Pid, string Name) _foreground;
    private int _enumerations;

    public GameWatcher() : this(Process.GetProcesses) { }

    /// <summary>Fonte de processos trocavel (testes contam quantas enumeracoes completas aconteceram).</summary>
    internal GameWatcher(Func<Process[]> enumerate) => _enumerate = enumerate ?? Process.GetProcesses;

    public GameSnapshot Snapshot => _tracker.Current;
    public long InMatchSeconds => _tracker.InMatchSeconds;
    public int AltTabs => _tracker.AltTabs;

    /// <summary>Quantas vezes a lista completa de processos foi lida (so para teste/diagnostico).</summary>
    internal int Enumerations => Volatile.Read(ref _enumerations);

    /// <summary>Le agora e devolve a foto nova da fase.</summary>
    public GameSnapshot Tick(Policy policy, DateTime nowUtc)
    {
        lock (_gate) return _tracker.Tick(Probe(policy, nowUtc), nowUtc);
    }

    /// <summary>
    /// Dica de quem ja enumerou os processos (GameAndPrintLoop, a cada 5 s): PID e jogo. Nenhuma chamada de sistema
    /// aqui; a proxima leitura confere o PID pelo nome antes de usar.
    /// </summary>
    public void Hint(int pid, string? gameId)
    {
        if (pid <= 0 || string.IsNullOrEmpty(gameId)) return;
        lock (_gate)
        {
            _hintPid = pid;
            _hintGameId = gameId;
        }
    }

    /// <summary>Leitura sem limite de enumeracao (comportamento de sempre; usada fora do Tick).</summary>
    public GameProbe Probe(Policy policy)
    {
        lock (_gate) return ProbeCore(policy, null);
    }

    /// <summary>Leitura do Tick: com dica e com teto de uma enumeracao completa a cada <see cref="GamePhases.EnumerateEvery"/>.</summary>
    internal GameProbe Probe(Policy policy, DateTime nowUtc)
    {
        lock (_gate) return ProbeCore(policy, nowUtc);
    }

    /// <summary>Foco: a janela da frente e o processo guardado ou outro executavel listado para o MESMO jogo.</summary>
    internal static bool IsFocused(int fgPid, string? fgName, int gamePid, GameDef game)
        => fgPid > 0 && (fgPid == gamePid || SignatureMatcher.IsGameExe(fgName, game));

    /// <summary>O PID guardado ainda e do jogo (nome confere com games[].exe)? PID reaproveitado = nao.</summary>
    internal static bool StillGame(string? liveName, GameDef game) => SignatureMatcher.IsGameExe(liveName, game);

    private GameProbe ProbeCore(Policy policy, DateTime? nowUtc)
    {
        try
        {
            var foreground = SafeForegroundPid();
            if (_pid > 0 && _gameId is not null)
            {
                try
                {
                    using var live = Process.GetProcessById(_pid);
                    var name = Name(live);
                    var game = _game ?? FindGame(policy, _gameId);
                    if (game is not null && StillGame(name, game))
                        return new GameProbe(_gameId, name, _pid, Focused(foreground, _pid, game));
                    // PID reaproveitado por outro programa: esquece e procura de novo (mesmo caminho de quando fecha)
                }
                catch (Exception ex) when (ex is ArgumentException or InvalidOperationException)
                {
                    // fechou o jogo: memoriza de novo na proxima leitura
                }
                _pid = 0;
                _gameId = null;
                _game = null;
            }

            // Dica do GameAndPrintLoop: confere o PID pelo nome, sem enumerar tudo.
            if (nowUtc is not null && _hintPid > 0 && _hintGameId is not null)
            {
                var hintPid = _hintPid;
                var hintGame = FindGame(policy, _hintGameId);
                _hintPid = 0;
                _hintGameId = null;
                if (hintGame is not null)
                {
                    try
                    {
                        using var p = Process.GetProcessById(hintPid);
                        var name = Name(p);
                        if (StillGame(name, hintGame))
                        {
                            _pid = hintPid;
                            _gameId = hintGame.Id;
                            _game = hintGame;
                            return new GameProbe(_gameId, name, _pid, Focused(foreground, _pid, hintGame));
                        }
                    }
                    catch (Exception ex) when (ex is ArgumentException or InvalidOperationException)
                    {
                        // dica velha (processo ja fechou): descarta e segue
                    }
                }
            }

            if (nowUtc is { } now)
            {
                // Sem jogo: a lista completa so a cada 5 s. Relogio para tras (now < _lastEnum) enumera e reajusta.
                if (_lastEnum is { } lastEnum && now >= lastEnum && now - lastEnum < GamePhases.EnumerateEvery)
                    return GameProbe.None;
                _lastEnum = now;
            }

            Process[] all;
            try
            {
                all = _enumerate() ?? Array.Empty<Process>();
                Interlocked.Increment(ref _enumerations);
            }
            catch (Exception ex) { Log.Warn("GetProcesses falhou (fase do jogo)", ex); return GameProbe.None; }
            try
            {
                var hit = GameDetector.Find(policy, all);
                if (hit is null) return GameProbe.None;
                _pid = hit.Value.Process.Id;
                _gameId = hit.Value.Game.Id;
                _game = hit.Value.Game;
                return new GameProbe(_gameId, Name(hit.Value.Process), _pid, Focused(foreground, _pid, _game));
            }
            finally
            {
                foreach (var p in all) p.Dispose();
            }
        }
        catch (Exception ex)
        {
            Log.Warn("fase do jogo falhou", ex);
            return GameProbe.None;
        }
    }

    /// <summary>
    /// Foco com o PID guardado ou com outro executavel do mesmo jogo. O nome da janela da frente so e relido quando o
    /// PID da frente muda (cache de uma entrada): no maximo uma leitura extra por troca de janela.
    /// </summary>
    private bool Focused(int foreground, int gamePid, GameDef game)
    {
        if (foreground <= 0) return false;
        if (foreground == gamePid) return true;
        if (_foreground.Pid != foreground)
        {
            string fgName;
            try
            {
                using var fg = Process.GetProcessById(foreground);
                fgName = fg.ProcessName + ".exe";
            }
            catch { fgName = ""; }
            _foreground = (foreground, fgName);
        }
        return IsFocused(foreground, _foreground.Name, gamePid, game);
    }

    private static GameDef? FindGame(Policy policy, string gameId)
        => policy.Games.FirstOrDefault(g => string.Equals(g.Id, gameId, StringComparison.OrdinalIgnoreCase));

    private static int SafeForegroundPid()
    {
        try { return MenuProber.ForegroundPid(); }
        catch { return 0; }
    }

    private static string Name(Process p)
    {
        try { return p.ProcessName + ".exe"; }
        catch { return ""; }
    }
}
