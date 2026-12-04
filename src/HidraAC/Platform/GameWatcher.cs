using System.Diagnostics;
using HidraAC.Checks;
using HidraAC.Core;

namespace HidraAC.Platform;

/// <summary>
/// v1.14: le a fase da partida - o jogo esta aberto? esta em primeiro plano? desde quando? - e alimenta o
/// <see cref="GameTracker"/>. O processo do jogo e encontrado uma vez e o PID memorizado: cada leitura depois
/// disso custa duas chamadas de sistema, nao um GetProcesses(). Nunca lanca (leitura sem jogo nao e erro).
/// </summary>
public sealed class GameWatcher
{
    private readonly GameTracker _tracker = new();
    private int _pid;
    private string? _gameId;

    public GameSnapshot Snapshot => _tracker.Current;
    public long InMatchSeconds => _tracker.InMatchSeconds;
    public int AltTabs => _tracker.AltTabs;

    /// <summary>Le agora e devolve a foto nova da fase.</summary>
    public GameSnapshot Tick(Policy policy, DateTime nowUtc) => _tracker.Tick(Probe(policy), nowUtc);

    public GameProbe Probe(Policy policy)
    {
        try
        {
            var foreground = SafeForegroundPid();
            if (_pid > 0 && _gameId is not null)
            {
                try
                {
                    using var live = Process.GetProcessById(_pid);
                    return new GameProbe(_gameId, Name(live), _pid, foreground == _pid);
                }
                catch (Exception ex) when (ex is ArgumentException or InvalidOperationException)
                {
                    // fechou o jogo: memoriza de novo na proxima leitura
                    _pid = 0;
                    _gameId = null;
                }
            }

            Process[] all;
            try { all = Process.GetProcesses(); }
            catch (Exception ex) { Log.Warn("GetProcesses falhou (fase do jogo)", ex); return GameProbe.None; }
            try
            {
                var hit = GameDetector.Find(policy, all);
                if (hit is null) return GameProbe.None;
                _pid = hit.Value.Process.Id;
                _gameId = hit.Value.Game.Id;
                return new GameProbe(_gameId, Name(hit.Value.Process), _pid, foreground == _pid);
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