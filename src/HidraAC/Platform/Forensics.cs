using System.Diagnostics;
using System.Diagnostics.Eventing.Reader;
using System.Management;
using System.Runtime.InteropServices;
using HidraAC.Core;
using Microsoft.Win32;

namespace HidraAC.Platform;

/// <summary>Le eventos do Windows ja convertidos em EventInfo. Sem acesso (ex.: Security sem admin) lanca UnauthorizedAccessException.</summary>
public static class EventReader
{
    public static List<EventInfo> Read(string log, string xpath, int max)
    {
        var list = new List<EventInfo>();
        var q = new EventLogQuery(log, PathType.LogName, xpath) { ReverseDirection = true };
        using var reader = new EventLogReader(q);
        for (var n = 0; n < max; n++)
        {
            using var rec = reader.ReadEvent();
            if (rec is null) break;
            try { list.Add(EventInfo.Parse(rec.ToXml())); }
            catch (Exception ex) { Log.Warn($"evento {rec.Id} ilegivel", ex); }
        }
        return list;
    }

    /// <summary>XPath: ids dados, ultimas N horas, provedor opcional.</summary>
    public static string XPath(IEnumerable<int> ids, int hours, string? provider = null)
    {
        var idExpr = string.Join(" or ", ids.Select(i => $"EventID={i}"));
        var prov = provider is null ? "" : $"Provider[@Name='{provider}'] and ";
        return $"*[System[{prov}({idExpr}) and TimeCreated[timediff(@SystemTime) <= {(long)hours * 3600 * 1000}]]]";
    }
}

/// <summary>Threads de um processo (estado + motivo da espera). Usa a lista do sistema; nao abre o processo.</summary>
public static class ThreadReader
{
    public static (int Suspended, int Total) Count(int pid)
    {
        using var p = Process.GetProcessById(pid);
        var items = new List<(System.Diagnostics.ThreadState, ThreadWaitReason?)>();
        foreach (ProcessThread t in p.Threads)
        {
            try
            {
                var st = t.ThreadState;
                items.Add((st, st == System.Diagnostics.ThreadState.Wait ? t.WaitReason : null));
            }
            catch (InvalidOperationException)
            {
                // thread terminou no meio da leitura
            }
        }
        return ThreadRules.Count(items);
    }
}

/// <summary>UsnJournalID de cada volume fixo NTFS/ReFS (FSCTL_QUERY_USN_JOURNAL).</summary>
public static class UsnReader
{
    public sealed record VolumeJournal(string Volume, ulong? JournalId, string? Error);

    public static List<VolumeJournal> Query()
    {
        var list = new List<VolumeJournal>();
        foreach (var d in DriveInfo.GetDrives())
        {
            string fmt;
            try
            {
                if (d.DriveType != DriveType.Fixed || !d.IsReady) continue;
                fmt = d.DriveFormat;
            }
            catch
            {
                continue;
            }
            if (!fmt.Equals("NTFS", StringComparison.OrdinalIgnoreCase) && !fmt.Equals("ReFS", StringComparison.OrdinalIgnoreCase)) continue;
            var vol = d.Name.TrimEnd('\\'); // "C:"
            list.Add(QueryVolume(vol));
        }
        return list;
    }

    private static VolumeJournal QueryVolume(string vol)
    {
        var path = @"\\.\" + vol;
        foreach (var access in new[] { Native.GENERIC_READ, 0u })
        {
            using var h = Native.CreateFileW(path, access, Native.FILE_SHARE_READ | Native.FILE_SHARE_WRITE, IntPtr.Zero, Native.OPEN_EXISTING, 0, IntPtr.Zero);
            if (h.IsInvalid) continue;
            var buf = new byte[80];
            if (Native.DeviceIoControl(h, Native.FSCTL_QUERY_USN_JOURNAL, IntPtr.Zero, 0, buf, buf.Length, out _, IntPtr.Zero))
                return new VolumeJournal(vol, BitConverter.ToUInt64(buf, 0), null);
            var err = Marshal.GetLastWin32Error();
            if (err is Native.ERROR_JOURNAL_NOT_ACTIVE or Native.ERROR_JOURNAL_DELETE_IN_PROGRESS)
                return new VolumeJournal(vol, null, null);
            if (access == 0) return new VolumeJournal(vol, null, err is 1 or 5 ? "sem acesso (precisa de admin)" : $"erro {err}");
        }
        return new VolumeJournal(vol, null, "sem acesso");
    }
}

/// <summary>VBS/HVCI/protecao DMA (Win32_DeviceGuard) e Secure Boot (registro).</summary>
public static class PostureReader
{
    public static string Read()
    {
        uint? vbs = null;
        uint[]? running = null, available = null;
        try
        {
            var scope = Wmi.Scope(@"root\Microsoft\Windows\DeviceGuard");
            using var s = Wmi.Searcher(scope, new ObjectQuery("SELECT * FROM Win32_DeviceGuard"));
            foreach (var o in s.Get())
            {
                using (o)
                {
                    vbs = o["VirtualizationBasedSecurityStatus"] is uint v ? v : null;
                    running = o["SecurityServicesRunning"] as uint[];
                    available = o["AvailableSecurityProperties"] as uint[];
                }
                break;
            }
        }
        catch (Exception ex)
        {
            Log.Warn("Win32_DeviceGuard ilegivel", ex);
        }

        bool? secureBoot = null;
        try
        {
            using var hklm = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
            using var k = hklm.OpenSubKey(@"SYSTEM\CurrentControlSet\Control\SecureBoot\State");
            if (k?.GetValue("UEFISecureBootEnabled") is int sb) secureBoot = sb == 1;
        }
        catch
        {
            // fica "?"
        }

        var (v1, h, d) = SecurityPosture.FromDeviceGuard(vbs, running, available);
        return SecurityPosture.Format(v1, h, d, secureBoot);
    }
}

/// <summary>
/// Hooks de baixo nivel de mouse/teclado no PROPRIO Hidra (nunca no jogo). O callback so olha a flag
/// "injetado" e, se o jogo estiver em foco, soma um contador. Nenhuma tecla e guardada.
/// </summary>
public sealed class InputMonitor : IDisposable
{
    private readonly Native.LowLevelProc _mouseProc;
    private readonly Native.LowLevelProc _keyboardProc;
    private Thread? _thread;
    private uint _threadId;
    private IntPtr _mouseHook, _keyboardHook;
    private volatile int _gamePid;

    public InjectionStats Stats { get; } = new();
    public bool Active { get; private set; }

    /// <summary>PID do jogo detectado (0 = nenhum). So conta quando a janela em foco e deste processo.</summary>
    public int GamePid { get => _gamePid; set => _gamePid = value; }

    private volatile bool _suspended;

    /// <summary>true durante o "teste-menu": as teclas que o proprio Hidra manda nao contam como INPUT_INJECTED.</summary>
    public bool Suspended { get => _suspended; set => _suspended = value; }

    public InputMonitor()
    {
        _mouseProc = MouseCallback;
        _keyboardProc = KeyboardCallback;
    }

    [DllImport("user32.dll")]
    private static extern UIntPtr SetTimer(IntPtr hWnd, UIntPtr id, uint ms, IntPtr proc);

    [DllImport("user32.dll")]
    private static extern bool KillTimer(IntPtr hWnd, UIntPtr id);

    private const uint WmTimer = 0x0113;

    /// <summary>Evento injetado anotado pelo callback (so isso: nada de conta nem consulta pesada dentro do hook).</summary>
    private readonly record struct Pending(bool Mouse, IntPtr Foreground, long Minute);

    private readonly System.Collections.Concurrent.ConcurrentQueue<Pending> _pending = new();
    private const int MaxPending = 20_000;

    /// <summary>De quanto em quanto tempo os hooks sao reinstalados (o Windows remove hook lento sem avisar).</summary>
    public static readonly TimeSpan ReinstallEvery = TimeSpan.FromSeconds(30);

    /// <summary>Quantas vezes os hooks foram reinstalados (diagnostico).</summary>
    public int Reinstalls { get; private set; }

    private void InstallHooks()
    {
        // Instala os novos ANTES de tirar os velhos: nenhum instante sem hook.
        var mod = Native.GetModuleHandleW(null);
        var mouse = Native.SetWindowsHookExW(Native.WH_MOUSE_LL, _mouseProc, mod, 0);
        var keyboard = Native.SetWindowsHookExW(Native.WH_KEYBOARD_LL, _keyboardProc, mod, 0);
        var oldMouse = _mouseHook;
        var oldKeyboard = _keyboardHook;
        if (mouse != IntPtr.Zero) _mouseHook = mouse;
        if (keyboard != IntPtr.Zero) _keyboardHook = keyboard;
        if (mouse != IntPtr.Zero && oldMouse != IntPtr.Zero) Native.UnhookWindowsHookEx(oldMouse);
        if (keyboard != IntPtr.Zero && oldKeyboard != IntPtr.Zero) Native.UnhookWindowsHookEx(oldKeyboard);
    }

    /// <summary>Liga os hooks numa thread com fila de mensagens propria. false = nao deu (segue sem).</summary>
    public bool Start()
    {
        if (_thread is not null) return Active;
        using var ready = new ManualResetEventSlim(false);
        _thread = new Thread(() =>
        {
            _threadId = Native.GetCurrentThreadId();
            InstallHooks();
            Active = _mouseHook != IntPtr.Zero || _keyboardHook != IntPtr.Zero;
            ready.Set();
            if (!Active) return;
            // Timer da propria thread (250 ms): conta a fila; a cada 30 s reinstala os hooks NA MESMA thread.
            var timer = SetTimer(IntPtr.Zero, UIntPtr.Zero, 250, IntPtr.Zero);
            var lastInstall = Environment.TickCount64;
            try
            {
                while (Native.GetMessageW(out var msg, IntPtr.Zero, 0, 0) > 0)
                {
                    if (msg.message != WmTimer) continue;
                    Drain();
                    if (Environment.TickCount64 - lastInstall >= (long)ReinstallEvery.TotalMilliseconds)
                    {
                        lastInstall = Environment.TickCount64;
                        try
                        {
                            InstallHooks();
                            Reinstalls++;
                        }
                        catch (Exception ex)
                        {
                            Log.Warn("reinstalar hooks de entrada falhou", ex);
                        }
                    }
                }
            }
            finally
            {
                if (timer != UIntPtr.Zero) KillTimer(IntPtr.Zero, timer);
                if (_mouseHook != IntPtr.Zero) Native.UnhookWindowsHookEx(_mouseHook);
                if (_keyboardHook != IntPtr.Zero) Native.UnhookWindowsHookEx(_keyboardHook);
                Active = false;
            }
        })
        {
            IsBackground = true,
            Name = "HidraAC-entrada",
            Priority = ThreadPriority.AboveNormal,
        };
        _thread.Start();
        ready.Wait(TimeSpan.FromSeconds(5));
        Log.Info(Active ? "monitor de entrada ligado" : "monitor de entrada indisponivel");
        return Active;
    }

    private IntPtr MouseCallback(int nCode, IntPtr wParam, IntPtr lParam)
    {
        if (nCode >= 0)
        {
            var flags = (uint)Marshal.ReadInt32(lParam, 12); // MSLLHOOKSTRUCT.flags
            if ((flags & (Native.LLMHF_INJECTED | Native.LLMHF_LOWER_IL_INJECTED)) != 0) Count(true);
        }
        return Native.CallNextHookEx(IntPtr.Zero, nCode, wParam, lParam);
    }

    private IntPtr KeyboardCallback(int nCode, IntPtr wParam, IntPtr lParam)
    {
        if (nCode >= 0)
        {
            var flags = (uint)Marshal.ReadInt32(lParam, 8); // KBDLLHOOKSTRUCT.flags (vkCode nunca e lido)
            if ((flags & (Native.LLKHF_INJECTED | Native.LLKHF_LOWER_IL_INJECTED)) != 0) Count(false);
        }
        return Native.CallNextHookEx(IntPtr.Zero, nCode, wParam, lParam);
    }

    /// <summary>Dentro do hook: so anota (sem lock, sem consultar processo). A conta e feita no Drain.</summary>
    private void Count(bool mouse)
    {
        if (_gamePid == 0 || _suspended || _pending.Count >= MaxPending) return;
        _pending.Enqueue(new Pending(mouse, Native.GetForegroundWindow(), Environment.TickCount64 / 60000));
    }

    /// <summary>Fora do hook (timer da thread): so conta o que aconteceu com a janela do jogo em primeiro plano.</summary>
    internal void Drain()
    {
        var game = _gamePid;
        IntPtr lastFg = IntPtr.Zero;
        uint lastPid = 0;
        while (_pending.TryDequeue(out var p))
        {
            if (game == 0 || p.Foreground == IntPtr.Zero) continue;
            if (p.Foreground != lastFg)
            {
                lastFg = p.Foreground;
                Native.GetWindowThreadProcessId(p.Foreground, out lastPid);
            }
            if (lastPid == (uint)game) Stats.Record(p.Mouse, p.Minute);
        }
    }

    /// <summary>Para teste: o que o callback faria com um evento injetado.</summary>
    internal void SimulateInjected(bool mouse) => Count(mouse);

    public void Dispose()
    {
        if (_thread is null) return;
        Native.PostThreadMessageW(_threadId, Native.WM_QUIT, IntPtr.Zero, IntPtr.Zero);
        _thread.Join(TimeSpan.FromSeconds(2));
        _thread = null;
    }
}
