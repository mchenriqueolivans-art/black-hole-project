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
/// Hooks de baixo nivel de mouse/teclado no PROPRIO Hidra (nunca no jogo) + Raw Input para saber QUAL aparelho
/// se mexeu. O callback so olha a flag "injetado" e anota o instante/aparelho; se o jogo estiver em foco, soma.
/// Nenhuma tecla e guardada.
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

    /// <summary>Quem se mexeu por aparelho fisico (Raw Input): mouses emulaDos (KMBox/Cronus) tem hDevice proprio.</summary>
    public InputActivityLog Activity { get; } = new();

    public bool Active { get; private set; }

    /// <summary>
    /// true quando o Raw Input ligado (janela de mensagem + RegisterRawInputDevices deu certo + laco de mensagens
    /// vivo despachando o WM_INPUT). Antes so olhava a janela; agora diz a verdade sobre "monitor ligado".
    /// </summary>
    public bool RawInputActive => _rawWindow != IntPtr.Zero && _rawRegistered && _pumping;

    /// <summary>RegisterRawInputDevices devolveu true (counter raw_registrado).</summary>
    public bool RawRegistered => _rawRegistered;

    private volatile bool _rawRegistered;
    private volatile bool _pumping;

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

    /// <summary>
    /// Evento de um aparelho fisico: chave VID/PID, caminho bruto, o instante alto-resolucao da cadencia e (aprimoramento)
    /// o tipo (mouse/teclado), os botoes, o passo dx/dy (limitado a ±32767) e o hDevice (0 = o Windows nao disse).
    /// </summary>
    private readonly record struct RawPending(string Key, string DevPath, bool Mouse, bool Absolute, IntPtr Foreground, long Minute, long Stamp,
        uint Type, ushort ButtonFlags, short DX, short DY, IntPtr Device);

    private readonly System.Collections.Concurrent.ConcurrentQueue<Pending> _pending = new();
    private readonly System.Collections.Concurrent.ConcurrentQueue<RawPending> _rawPending = new();
    private const int MaxPending = 20_000;

    /// <summary>De quanto em quanto tempo os hooks sao reinstalados (o Windows remove hook lento sem avisar).</summary>
    public static readonly TimeSpan ReinstallEvery = TimeSpan.FromSeconds(30);

    /// <summary>Quantas vezes os hooks foram reinstalados (diagnostico).</summary>
    public int Reinstalls { get; private set; }

    /// <summary>Janela de mensagem na thread de entrada: sem aparencia, recebe WM_INPUT dos aparelhos.</summary>
    private IntPtr _rawWindow;
    private Native.WndProc? _wndProcRef; // viva enquanto a janela existir (o delegate nao pode ser coletado)
    // hDevice -> (chave VID/PID, caminho). A regex do PhysicalKey roda so na 1a vez de cada hDevice (antes rodava a
    // cada evento). Teto de 64: estourou, limpa (o Windows reaproveita handle e aparelho vai e volta).
    private readonly Dictionary<IntPtr, (string Key, string Path)> _devNames = new();
    private const int MaxDevNames = 64;
    private readonly CadenceStats _cadence = new();

    // Cadencia POR APARELHO (aditivo; a misturada de cima continua igual). So a thread de entrada grava (DrainRaw);
    // a varredura troca o dicionario dentro do _cadenceLock e drena fora dele.
    private Dictionary<string, CadenceStats> _cadenceByKey = new(StringComparer.OrdinalIgnoreCase);
    private HashSet<string> _cadenceOverflowKeys = new(StringComparer.OrdinalIgnoreCase);
    private readonly object _cadenceLock = new();
    private const int MaxCadenceDevices = CadenceRules.MaxDevices;
    private const int MaxOverflowKeys = 64;

    /// <summary>Aparelhos que ficaram sem cadencia propria (passaram do teto de 4) no ultimo DrainCadencePerDevice.</summary>
    public int LastCadenceOverflow { get; private set; }

    // Unidade fisica por hDevice (ContainerId ou no USB pai): resolvida no DrainRaw, nunca no WM_INPUT. Teto 64.
    private readonly Dictionary<IntPtr, string?> _unitByDevice = new();
    private const int MaxUnits = 64;
    private readonly System.Collections.Concurrent.ConcurrentQueue<IntPtr> _removedDevices = new();
    private const int MaxRemovedPending = 256;

    // Saude do Raw Input (counters raw_*). Interlocked: o WM_INPUT/DrainRaw gravam, a varredura zera.
    private long _rawEvents, _rawEventsGame, _rawNoDeviceGame, _rawDroppedQueue;

    /// <summary>Foto da cadencia do ponteiro com o jogo em foco (zera a janela analisada).</summary>
    public CadenceReport DrainCadence() => _cadence.Drain(() => System.Diagnostics.Stopwatch.Frequency);

    /// <summary>
    /// Foto da cadencia de cada aparelho (no maximo 4) e zera. A cadencia misturada (DrainCadence) continua sendo
    /// avaliada do mesmo jeito; esta so acrescenta candidatos para o INPUT_REGULARITY.
    /// </summary>
    public IReadOnlyList<(string Key, CadenceReport Report)> DrainCadencePerDevice()
    {
        Dictionary<string, CadenceStats> old;
        HashSet<string> overflow;
        lock (_cadenceLock)
        {
            old = _cadenceByKey;
            overflow = _cadenceOverflowKeys;
            _cadenceByKey = new Dictionary<string, CadenceStats>(StringComparer.OrdinalIgnoreCase);
            _cadenceOverflowKeys = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        }
        LastCadenceOverflow = overflow.Count;
        var f = System.Diagnostics.Stopwatch.Frequency;
        return old.Select(kv => (kv.Key, kv.Value.Drain(() => f))).ToList();
    }

    /// <summary>Saude do Raw Input desde a ultima varredura (zera os contadores).</summary>
    public RawHealth DrainHealth() => new(
        Interlocked.Exchange(ref _rawEvents, 0),
        Interlocked.Exchange(ref _rawEventsGame, 0),
        Interlocked.Exchange(ref _rawNoDeviceGame, 0),
        _rawRegistered,
        Interlocked.Exchange(ref _rawDroppedQueue, 0));

    // ---------------------------------------------------------------- seams de teste (internal)
    private int _wndProcCalls;

    /// <summary>Teste: quantas vezes o WndProc recebeu WM_APP+1 (prova de que o laco despacha mensagens).</summary>
    internal int WndProcCalls => Volatile.Read(ref _wndProcCalls);

    /// <summary>Teste: com true, o WM_INPUT real nao anota nada (o teste fica deterministico com alguem mexendo o mouse).</summary>
    internal volatile bool PauseRealRaw;

    /// <summary>Teste: simula o resultado do RegisterRawInputDevices (null = chamada de verdade).</summary>
    internal Func<bool>? RegisterOverride;

    /// <summary>Teste: unidade fisica no lugar do cfgmgr32 (hDevice, chave) -> unidade.</summary>
    internal Func<IntPtr, string, string?>? UnitOverride;

    /// <summary>Teste: janela de mensagem do Raw Input.</summary>
    internal IntPtr RawWindow => _rawWindow;

    /// <summary>Teste: tamanho do cache hDevice -> nome.</summary>
    internal int DevNameCacheCount => _devNames.Count;

    /// <summary>Teste: o que o WM_INPUT enfileiraria (mesmo RawPending, mesmos filtros e contadores).</summary>
    internal void SimulateRaw(uint type, string key, string path, short dx, short dy, ushort buttons, bool absolute, long stamp,
        IntPtr foreground, bool countAsWmInput = true, IntPtr? device = null)
    {
        if (countAsWmInput) Interlocked.Increment(ref _rawEvents);
        var dev = device ?? new IntPtr(1);
        EnqueueRaw(type, dev, dev == IntPtr.Zero ? "" : key, dev == IntPtr.Zero ? "" : path,
            absolute ? Native.MouseMoveAbsolute : (ushort)0, buttons, dx, dy, foreground, stamp);
    }

    /// <summary>Teste: chama o cache de nome do aparelho direto.</summary>
    internal (string Key, string Path) DeviceKeyForTest(IntPtr device) => DeviceKey(device);

    /// <summary>Filtros comuns do WM_INPUT real e do SimulateRaw: jogo, teste-menu e fila cheia (contada).</summary>
    private void EnqueueRaw(uint type, IntPtr device, string key, string path, ushort mouseFlags, ushort buttons, int dx, int dy,
        IntPtr foreground, long stamp)
    {
        if (_gamePid == 0 || _suspended) return;
        if (_rawPending.Count >= MaxPending)
        {
            Interlocked.Increment(ref _rawDroppedQueue);
            return;
        }
        var mouse = type == Native.RIM_TYPEMOUSE;
        _rawPending.Enqueue(new RawPending(key, path, mouse, mouse && (mouseFlags & Native.MouseMoveAbsolute) != 0,
            foreground, Environment.TickCount64 / 60000, stamp,
            type, mouse ? buttons : (ushort)0, mouse ? RawInputParser.ClampDelta(dx) : (short)0, mouse ? RawInputParser.ClampDelta(dy) : (short)0,
            device));
    }

    /// <summary>
    /// Dentro do WM_INPUT: le o RAWINPUT pelo HRAWINPUT (GetRawInputData) e so anota (cache de nome ja quente; nada de
    /// lock pesado). Nenhuma excecao pode escapar de callback nativo. Sempre devolve DefWindowProcW (o WM_INPUT exige,
    /// para o Windows liberar o buffer).
    /// </summary>
    private unsafe IntPtr HandleRawInput(InputMonitor self, IntPtr hWnd, IntPtr wParam, IntPtr lParam)
    {
        try
        {
            uint size = 64;
            byte* buf = stackalloc byte[64];
            var hdr = (uint)RawInputParser.HeaderSize(IntPtr.Size);
            var got = Native.GetRawInputData(lParam, Native.RID_INPUT, buf, ref size, hdr);
            // -1 = handle invalido/buffer pequeno; 0 = nada. Nos dois casos nada e anotado.
            if (got != uint.MaxValue && got != 0 && got <= 64 && !self.PauseRealRaw)
            {
                Interlocked.Increment(ref self._rawEvents); // lido com sucesso, antes do filtro do jogo
                var ev = RawInputParser.Parse(new ReadOnlySpan<byte>(buf, (int)got), IntPtr.Size);
                if (ev.Valid && self._gamePid != 0 && !self._suspended)
                {
                    var device = new IntPtr(ev.Device);
                    var (key, path) = device == IntPtr.Zero ? ("", "") : self.DeviceKey(device);
                    self.EnqueueRaw(ev.Type, device, key, path, ev.MouseFlags, ev.ButtonFlags, ev.DX, ev.DY,
                        Native.GetForegroundWindow(), System.Diagnostics.Stopwatch.GetTimestamp());
                }
            }
        }
        catch (Exception)
        {
            // nunca derruba o app por causa de um evento de entrada
        }
        return Native.DefWindowProcW(hWnd, Native.WM_INPUT, wParam, lParam);
    }

    /// <summary>WM_INPUT_DEVICE_CHANGE (RIDEV_DEVNOTIFY): aparelho saiu = aviso para o DrainRaw esquecer o hDevice.</summary>
    private void OnDeviceChange(IntPtr wParam, IntPtr lParam)
    {
        try
        {
            if ((uint)wParam.ToInt64() == Native.GIDC_REMOVAL && _removedDevices.Count < MaxRemovedPending)
                _removedDevices.Enqueue(lParam);
        }
        catch (Exception)
        {
            // so aviso
        }
    }

    private void InstallMessageWindow()
    {
        try
        {
            _wndProcRef = (hWnd, msg, wParam, lParam) =>
            {
                if (msg == Native.WM_INPUT) return HandleRawInput(this, hWnd, wParam, lParam);
                if (msg == Native.WM_APP + 1) Interlocked.Increment(ref _wndProcCalls);
                else if (msg == Native.WM_INPUT_DEVICE_CHANGE) OnDeviceChange(wParam, lParam);
                return Native.DefWindowProcW(hWnd, msg, wParam, lParam);
            };
            var wc = new Native.WNDCLASSEXW
            {
                cbSize = (uint)System.Runtime.InteropServices.Marshal.SizeOf<Native.WNDCLASSEXW>(),
                lpfnWndProc = _wndProcRef,
                hInstance = Native.GetModuleHandleW(null),
                lpszClassName = "HidraAC.RawInput",
            };
            Native.RegisterClassExW(ref wc);
            _rawWindow = Native.CreateWindowExW(0, "HidraAC.RawInput", "", 0, 0, 0, 0, 0, Native.MessageOnlyParent, IntPtr.Zero, wc.hInstance, IntPtr.Zero);
            if (_rawWindow == IntPtr.Zero) return;
            RegisterRaw();
            Log.Info("raw input ligado: aparelhos de entrada acompanhados");
        }
        catch (Exception ex)
        {
            Log.Warn("raw input indisponivel", ex);
        }
    }

    private void RegisterRaw()
    {
        // RIDEV_DEVNOTIFY (aditivo): o Windows avisa quando o aparelho sai (WM_INPUT_DEVICE_CHANGE), para o cache
        // de nome/unidade nao confundir um hDevice reaproveitado. INPUTSINK continua.
        var flags = Native.RIDEV_INPUTSINK | Native.RIDEV_DEVNOTIFY;
        var devices = new[]
        {
            new Native.RAWINPUTDEVICE { UsagePage = Native.HIDUsagePage, Usage = Native.UsageMouse, Flags = flags, Target = _rawWindow },
            new Native.RAWINPUTDEVICE { UsagePage = Native.HIDUsagePage, Usage = Native.UsageKeyboard, Flags = flags, Target = _rawWindow },
        };
        var size = (uint)System.Runtime.InteropServices.Marshal.SizeOf<Native.RAWINPUTDEVICE>();
        var ok = RegisterOverride is { } fake ? fake() : Native.RegisterRawInputDevices(devices, (uint)devices.Length, size);
        _rawRegistered = ok;
        if (!ok)
            Log.Warn("RegisterRawInputDevices falhou (" + System.Runtime.InteropServices.Marshal.GetLastWin32Error() + ")");
    }

    /// <summary>Desfaz o Raw Input na saida da thread: tira o registro, destroi a janela e libera a classe.</summary>
    private void CleanupRaw()
    {
        try
        {
            if (_rawRegistered && RegisterOverride is null)
            {
                var devices = new[]
                {
                    new Native.RAWINPUTDEVICE { UsagePage = Native.HIDUsagePage, Usage = Native.UsageMouse, Flags = Native.RIDEV_REMOVE, Target = IntPtr.Zero },
                    new Native.RAWINPUTDEVICE { UsagePage = Native.HIDUsagePage, Usage = Native.UsageKeyboard, Flags = Native.RIDEV_REMOVE, Target = IntPtr.Zero },
                };
                Native.RegisterRawInputDevices(devices, (uint)devices.Length, (uint)Marshal.SizeOf<Native.RAWINPUTDEVICE>());
            }
            _rawRegistered = false;
            if (_rawWindow != IntPtr.Zero)
            {
                Native.DestroyWindow(_rawWindow);
                _rawWindow = IntPtr.Zero;
                // A classe aponta para o delegate DESTE monitor: liberada, o proximo monitor registra a sua.
                Native.UnregisterClassW("HidraAC.RawInput", Native.GetModuleHandleW(null));
            }
        }
        catch (Exception ex)
        {
            Log.Warn("desligar raw input falhou", ex);
        }
    }

    /// <summary>
    /// Caminho do aparelho ("\\\\?\hid#vid_258a&amp;pid_002a...") e a chave fisica VID/PID. Cacheia por hDevice a chave
    /// JA calculada (a regex roda uma vez por aparelho, nao a cada evento). Teto de 64 entradas.
    /// </summary>
    private (string Key, string Path) DeviceKey(IntPtr device)
    {
        if (_devNames.TryGetValue(device, out var cached)) return cached;
        var path = QueryDeviceName(device) ?? "";
        var entry = (DeviceClasses.PhysicalKey(path), path);
        if (_devNames.Count >= MaxDevNames) _devNames.Clear();
        _devNames[device] = entry;
        return entry;
    }

    private string? QueryDeviceName(IntPtr device)
    {
        var size = 0u;
        Native.GetRawInputDeviceInfo(device, Native.RIDI_DEVICENAME, null!, ref size);
        if (size == 0) return null;
        var buf = new System.Text.StringBuilder((int)size + 1);
        return Native.GetRawInputDeviceInfo(device, Native.RIDI_DEVICENAME, buf, ref size) > 0 ? buf.ToString().TrimEnd('\0') : null;
    }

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
            // Janela de mensagem na MESMA thread: e ela que recebe WM_INPUT dos aparelhos fisicos.
            InstallMessageWindow();
            if (!Active)
            {
                CleanupRaw(); // sem laco: o raw input nao ficaria vivo (e a classe nao pode apontar para um delegate morto)
                ready.Set();
                return;
            }
            // O laco logo abaixo e o que despacha o WM_INPUT: a partir daqui o raw input esta vivo. Marcado antes do
            // ready para o Start() ja devolver o estado certo (as mensagens que chegarem ate o while ficam na fila).
            _pumping = true;
            ready.Set();
            // Timer da propria thread (250 ms): conta a fila; a cada 30 s reinstala os hooks NA MESMA thread.
            var timer = SetTimer(IntPtr.Zero, UIntPtr.Zero, 250, IntPtr.Zero);
            var lastInstall = Environment.TickCount64;
            try
            {
                while (Native.GetMessageW(out var msg, IntPtr.Zero, 0, 0) > 0)
                {
                    if (msg.message == WmTimer) { Drain(); DrainRaw(); }
                    else
                    {
                        // Sem DispatchMessageW o WndProc (e o HandleRawInput) nunca rodava.
                        Native.DispatchMessageW(ref msg);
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
            }
            finally
            {
                _pumping = false;
                if (timer != UIntPtr.Zero) KillTimer(IntPtr.Zero, timer);
                if (_mouseHook != IntPtr.Zero) Native.UnhookWindowsHookEx(_mouseHook);
                if (_keyboardHook != IntPtr.Zero) Native.UnhookWindowsHookEx(_keyboardHook);
                CleanupRaw();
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
        Log.Info(Active ? "monitor de entrada ligado" + (RawInputActive ? " (com raw input)" : "") : "monitor de entrada indisponivel");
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

    /// <summary>
    /// Conta o que cada aparelho FISICO fez com a janela do jogo em primeiro plano (Raw Input).
    /// Movimento ABSOLUTO (touchpad/tablet) nao entra na cadencia: ele nao tem passo uniforme.
    /// Teclado conta como teclado (nunca como aparelho de ponteiro nem na cadencia); evento de mouse vazio
    /// (sem movimento e sem botao: colecao de mouse de teclado gamer) nao conta.
    /// </summary>
    internal void DrainRaw()
    {
        var game = _gamePid;
        IntPtr lastFg = IntPtr.Zero;
        uint lastPid = 0;
        var freq = System.Diagnostics.Stopwatch.Frequency;
        while (_rawPending.TryDequeue(out var r))
        {
            if (game == 0 || r.Foreground == IntPtr.Zero) continue;
            if (r.Foreground != lastFg)
            {
                lastFg = r.Foreground;
                // Janela que ja nao existe devolve thread 0 e NAO escreve o pid: sem zerar, o pid da janela anterior
                // (o jogo) ficaria valendo para ela.
                if (Native.GetWindowThreadProcessId(r.Foreground, out lastPid) == 0) lastPid = 0;
            }
            if (lastPid != (uint)game) continue;
            Interlocked.Increment(ref _rawEventsGame);
            if (r.Device == IntPtr.Zero)
            {
                // hDevice 0 com o jogo em foco: o Windows nao disse de onde veio (SendInput costuma vir assim). So dado.
                Interlocked.Increment(ref _rawNoDeviceGame);
                continue;
            }
            if (r.Type != Native.RIM_TYPEMOUSE)
            {
                Activity.Record(r.Key, r.DevPath, false, r.Minute);
                continue;
            }
            var moved = r.Absolute || r.DX != 0 || r.DY != 0;
            var button = r.ButtonFlags != 0;
            if (!moved && !button) continue;
            Activity.Record(r.Key, r.DevPath, true, r.Minute, button && !moved, r.Absolute); // 1.14.0: absoluto contado a parte
            Activity.RecordPointer(r.Key, r.Stamp, freq, ResolveUnit(r.Device, r.Key, r.DevPath));
            if (!r.Absolute && (r.DX != 0 || r.DY != 0))
            {
                _cadence.Record(r.Stamp, r.DX, r.DY);
                RecordDeviceCadence(r.Key, r.Stamp, r.DX, r.DY);
            }
        }
        // Aparelho que saiu: esquece o hDevice (o Windows reaproveita o handle para outro aparelho).
        while (_removedDevices.TryDequeue(out var gone))
        {
            _devNames.Remove(gone);
            _unitByDevice.Remove(gone);
        }
    }

    /// <summary>Segundo nivel da cadencia: um anel por aparelho (teto 4; os demais so contam como excedentes).</summary>
    private void RecordDeviceCadence(string key, long stamp, short dx, short dy)
    {
        lock (_cadenceLock)
        {
            if (!_cadenceByKey.TryGetValue(key, out var stats))
            {
                if (_cadenceByKey.Count >= MaxCadenceDevices)
                {
                    if (_cadenceOverflowKeys.Count < MaxOverflowKeys) _cadenceOverflowKeys.Add(key);
                    return;
                }
                _cadenceByKey[key] = stats = new CadenceStats();
            }
            stats.Record(stamp, dx, dy);
        }
    }

    /// <summary>
    /// Unidade fisica do hDevice (uma consulta ao cfgmgr32 por aparelho, cacheada). So para chave VID_xxxx&amp;PID_yyyy;
    /// qualquer falha = null (desconhecida, nunca acusa).
    /// </summary>
    private string? ResolveUnit(IntPtr device, string key, string devPath)
    {
        try
        {
            if (UnitOverride is { } fake) return fake(device, key);
            if (device == IntPtr.Zero || !DeviceClasses.IsVidPidKey(key)) return null;
            if (_unitByDevice.TryGetValue(device, out var unit)) return unit;
            unit = DeviceUnits.Resolve(devPath);
            if (_unitByDevice.Count >= MaxUnits) _unitByDevice.Clear();
            _unitByDevice[device] = unit;
            return unit;
        }
        catch (Exception)
        {
            return null;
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

/// <summary>
/// Unidade fisica de um aparelho de Raw Input pelo cfgmgr32 (sem admin): ContainerId do no do aparelho; sem ele (ou
/// com o container da propria maquina, que e de todo aparelho interno), o id do primeiro no USB pai sem "&amp;MI_".
/// Qualquer falha = null. Roda uma vez por hDevice (cacheado no InputMonitor), nunca dentro do WM_INPUT.
/// </summary>
public static class DeviceUnits
{
    /// <summary>Container "da propria maquina": aparelho interno, nao diferencia unidade.</summary>
    public static readonly Guid MachineContainer = new("00000000-0000-0000-ffff-ffffffffffff");
    private const int MaxParents = 16;

    public static string? Resolve(string? interfacePath)
    {
        try
        {
            if (string.IsNullOrWhiteSpace(interfacePath)) return null;
            var instanceId = InterfaceInstanceId(interfacePath) ?? DeviceClasses.InterfacePathToInstanceId(interfacePath);
            if (instanceId.Length == 0) return null;
            if (Native.CM_Locate_DevNodeW(out var devInst, instanceId, 0) != Native.CR_SUCCESS) return null;
            var container = ContainerId(devInst);
            if (container is { } c && c != Guid.Empty && c != MachineContainer) return c.ToString("B").ToUpperInvariant();
            var cur = devInst;
            for (var i = 0; i < MaxParents; i++)
            {
                if (Native.CM_Get_Parent(out var parent, cur, 0) != Native.CR_SUCCESS) return null;
                var id = DeviceId(parent);
                if (id is null) return null;
                if (id.StartsWith(@"USB\VID_", StringComparison.OrdinalIgnoreCase) && !id.Contains("&MI_", StringComparison.OrdinalIgnoreCase))
                    return id.ToUpperInvariant();
                cur = parent;
            }
            return null;
        }
        catch (Exception)
        {
            return null;
        }
    }

    private static string? InterfaceInstanceId(string path)
    {
        try
        {
            var key = Native.DEVPKEY_Device_InstanceId;
            uint size = 0;
            Native.CM_Get_Device_Interface_PropertyW(path, ref key, out _, null, ref size, 0);
            if (size == 0 || size > 4096) return null;
            var buf = new byte[size];
            if (Native.CM_Get_Device_Interface_PropertyW(path, ref key, out var type, buf, ref size, 0) != Native.CR_SUCCESS) return null;
            if (type != Native.DEVPROP_TYPE_STRING) return null;
            var s = System.Text.Encoding.Unicode.GetString(buf, 0, (int)Math.Min(size, (uint)buf.Length)).TrimEnd('\0');
            return s.Length == 0 ? null : s;
        }
        catch (Exception)
        {
            return null;
        }
    }

    private static Guid? ContainerId(uint devInst)
    {
        var key = Native.DEVPKEY_Device_ContainerId;
        var buf = new byte[16];
        uint size = 16;
        if (Native.CM_Get_DevNode_PropertyW(devInst, ref key, out var type, buf, ref size, 0) != Native.CR_SUCCESS) return null;
        if (type != Native.DEVPROP_TYPE_GUID || size < 16) return null;
        return new Guid(buf);
    }

    private static string? DeviceId(uint devInst)
    {
        var buf = new char[Native.MAX_DEVICE_ID_LEN + 1];
        if (Native.CM_Get_Device_IDW(devInst, buf, (uint)buf.Length, 0) != Native.CR_SUCCESS) return null;
        var s = new string(buf).TrimEnd('\0');
        var nul = s.IndexOf('\0');
        return nul >= 0 ? s[..nul] : s;
    }
}
