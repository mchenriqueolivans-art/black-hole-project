using System.Collections.Concurrent;
using HidraAC.Core;

namespace HidraAC.Platform;

/// <summary>
/// Bloqueio de mouse/teclado do jogador durante o teste de menu (v1.9). Com BlockInput ativo, SO a thread que
/// bloqueou consegue mandar SendInput e soltar o bloqueio; por isso tudo (BlockInput(true), as teclas do teste e
/// BlockInput(false)) roda numa thread propria desta classe.
/// Seguranca: o laco da thread solta sozinho no teto de 30 s (mesmo que quem pediu tenha travado); Dispose solta;
/// fechar o processo solta (ProcessExit, e o Windows solta quando a thread morre); se mesmo assim continuar bloqueado
/// 3 s depois do teto (thread presa), o processo e encerrado - o unico jeito garantido de devolver mouse/teclado.
/// BlockInput falhou (sem administrador) = segue sem bloqueio (Blocked = false), as teclas continuam saindo.
/// </summary>
public sealed class InputLock : IDisposable
{
    private sealed class Job
    {
        public required Action Work;
        public readonly ManualResetEventSlim Done = new(false);
        public Exception? Error;
    }

    /// <summary>Encerrar o processo se o bloqueio nao soltou (trocavel so para teste).</summary>
    internal static Action KillProcess = () =>
    {
        Log.Error("bloqueio do teste de menu nao soltou: encerrando o Hidra para devolver mouse/teclado");
        try { SessionStore.Current?.MarkClosed("hidra"); } catch { /* ignora */ } // nao e "morto por fora"
        System.Diagnostics.Process.GetCurrentProcess().Kill();
    };

    private readonly BlockingCollection<Job> _queue = new();
    private readonly Func<bool, bool> _block;
    private readonly TimeSpan _max;
    private readonly Thread _thread;
    private readonly ManualResetEventSlim _started = new(false);
    private readonly System.Threading.Timer _watchdog;
    private readonly EventHandler _onExit;
    private long _startMs;
    private volatile bool _blocked;
    private volatile bool _everBlocked;
    private volatile bool _capped;
    private int _threadId;
    private int _disposed;

    /// <summary>Mouse/teclado bloqueados agora.</summary>
    public bool Blocked => _blocked;

    /// <summary>BlockInput(true) deu certo em algum momento.</summary>
    public bool EverBlocked => _everBlocked;

    /// <summary>O teto soltou o bloqueio antes do fim.</summary>
    public bool Capped => _capped;

    /// <summary>Id gerenciado da thread do bloqueio (testes).</summary>
    public int ThreadId => _threadId;

    /// <param name="block">BlockInput (trocavel so para teste).</param>
    /// <param name="max">Teto (padrao 30 s; menor so em teste).</param>
    private InputLock(Func<bool, bool> block, TimeSpan max)
    {
        _block = block;
        _max = max;
        _thread = new Thread(Loop) { IsBackground = true, Name = "hidra-teste-menu-bloqueio" };
        // Vigia independente: thread presa com o bloqueio ainda ligado depois do teto + 3 s = encerra o processo.
        _watchdog = new System.Threading.Timer(_ =>
        {
            if (_blocked) KillProcess();
        }, null, max + TimeSpan.FromSeconds(3), Timeout.InfiniteTimeSpan);
        _onExit = (_, _) => Release(TimeSpan.FromMilliseconds(500));
        AppDomain.CurrentDomain.ProcessExit += _onExit;
    }

    /// <summary>Liga o bloqueio na thread propria. Nunca lanca: falhou = Blocked false (segue sem bloqueio).</summary>
    public static InputLock Start(Func<bool, bool>? block = null, TimeSpan? max = null)
    {
        var l = new InputLock(block ?? Native.BlockInput, max ?? ProbeShield.Max);
        l._thread.Start();
        if (!l._started.Wait(TimeSpan.FromSeconds(3))) Log.Warn("teste-menu: thread do bloqueio demorou para iniciar");
        return l;
    }

    private void Loop()
    {
        _threadId = Environment.CurrentManagedThreadId;
        _startMs = Environment.TickCount64;
        try
        {
            try
            {
                _blocked = _everBlocked = _block(true);
            }
            catch (Exception ex)
            {
                Log.Warn("BlockInput falhou", ex);
            }
            _started.Set();
            while (true)
            {
                if (_blocked && Environment.TickCount64 - _startMs >= (long)_max.TotalMilliseconds)
                {
                    Unblock();
                    _capped = true;
                    Log.Warn($"teste-menu: teto de {_max.TotalSeconds:0} s, mouse/teclado liberados");
                }
                Job? job;
                try
                {
                    if (!_queue.TryTake(out job, 100))
                    {
                        if (_queue.IsCompleted) break;
                        continue;
                    }
                }
                catch (InvalidOperationException)
                {
                    break; // fila fechada
                }
                try { job.Work(); }
                catch (Exception ex) { job.Error = ex; }
                finally { job.Done.Set(); }
            }
        }
        finally
        {
            Unblock();
            _started.Set();
        }
    }

    /// <summary>So na thread do bloqueio.</summary>
    private void Unblock()
    {
        if (!_blocked) return;
        try { _block(false); }
        catch (Exception ex) { Log.Warn("BlockInput(false) falhou", ex); }
        _blocked = false;
    }

    /// <summary>Roda 'work' na thread do bloqueio e espera (no maximo 'timeout'). Fila fechada = roda aqui mesmo.</summary>
    public void Invoke(Action work, TimeSpan? timeout = null)
    {
        var job = new Job { Work = work };
        bool queued;
        try { queued = !_queue.IsAddingCompleted && _queue.TryAdd(job); }
        catch (InvalidOperationException) { queued = false; }
        if (!queued)
        {
            work();
            return;
        }
        if (!job.Done.Wait(timeout ?? TimeSpan.FromSeconds(5))) throw new TimeoutException("thread do bloqueio nao respondeu");
        if (job.Error is not null) throw new InvalidOperationException("falhou na thread do bloqueio", job.Error);
    }

    /// <summary>Aperta uma tecla (desce+sobe) pela thread do bloqueio: com BlockInput ativo so ela consegue.</summary>
    public void Tap(ushort vk) => Invoke(() => MenuProber.Tap(vk));

    /// <summary>Solta mouse/teclado (na thread do bloqueio). Pode chamar varias vezes.</summary>
    public void Release(TimeSpan? timeout = null)
    {
        if (!_blocked) return;
        try { Invoke(Unblock, timeout ?? TimeSpan.FromSeconds(2)); }
        catch (Exception ex) { Log.Warn("soltar o bloqueio falhou", ex); }
    }

    public void Dispose()
    {
        if (Interlocked.Exchange(ref _disposed, 1) == 1) return;
        Release();
        try { _queue.CompleteAdding(); } catch { /* ignora */ }
        if (!_thread.Join(TimeSpan.FromSeconds(2)) && _blocked)
            BanLockRules.StartKillWatchdog(() => _blocked, () => KillProcess(), BanLockRules.KillAfter);
        AppDomain.CurrentDomain.ProcessExit -= _onExit;
        if (!_blocked) _watchdog.Dispose();
    }
}
