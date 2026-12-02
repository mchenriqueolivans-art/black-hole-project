using System.Runtime.InteropServices;
using HidraAC.Core;

namespace HidraAC.Platform;

/// <summary>
/// v1.11: o Windows avisa (WM_DEVICECHANGE) no instante em que um aparelho USB/HID sai. Janela so de mensagens
/// (invisivel), criada na thread da tela. Cada interface do mesmo aparelho chega separada: repete dentro de 2 s e
/// descartada. O aviso vai para o Agent, que grava no diario NA HORA (antes de um cabo de panico matar o Hidra).
/// </summary>
public sealed class UsbWatcher : NativeWindow, IDisposable
{
    private const int WM_DEVICECHANGE = 0x0219;
    private const int DBT_DEVICEREMOVECOMPLETE = 0x8004;
    private const int DBT_DEVTYP_DEVICEINTERFACE = 5;
    private const int DEVICE_NOTIFY_WINDOW_HANDLE = 0;
    private const int DEVICE_NOTIFY_ALL_INTERFACE_CLASSES = 4;
    private static readonly IntPtr HWND_MESSAGE = new(-3);

    private readonly Action<string, string> _onRemoved;
    private readonly Dictionary<string, long> _recent = new(StringComparer.OrdinalIgnoreCase);
    private IntPtr _notify;

    /// <param name="onRemoved">(id, nome) — chamado na thread da tela; precisa ser rapido.</param>
    public UsbWatcher(Action<string, string> onRemoved)
    {
        _onRemoved = onRemoved;
        CreateHandle(new CreateParams { Caption = "HidraAC-usb", Parent = HWND_MESSAGE });
        var filter = new DEV_BROADCAST_DEVICEINTERFACE
        {
            dbcc_size = Marshal.SizeOf<DEV_BROADCAST_DEVICEINTERFACE>(),
            dbcc_devicetype = DBT_DEVTYP_DEVICEINTERFACE,
        };
        var buf = Marshal.AllocHGlobal(filter.dbcc_size);
        try
        {
            Marshal.StructureToPtr(filter, buf, false);
            _notify = RegisterDeviceNotificationW(Handle, buf, DEVICE_NOTIFY_WINDOW_HANDLE | DEVICE_NOTIFY_ALL_INTERFACE_CLASSES);
            if (_notify == IntPtr.Zero) Log.Warn($"RegisterDeviceNotification falhou ({Marshal.GetLastWin32Error()}); remocao de USB so pela varredura");
        }
        finally
        {
            Marshal.FreeHGlobal(buf);
        }
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == WM_DEVICECHANGE && (int)m.WParam == DBT_DEVICEREMOVECOMPLETE && m.LParam != IntPtr.Zero)
        {
            try
            {
                var type = Marshal.ReadInt32(m.LParam, 4);
                if (type == DBT_DEVTYP_DEVICEINTERFACE)
                {
                    // DEV_BROADCAST_DEVICEINTERFACE_W: size(4) type(4) reserved(4) guid(16) name(...)
                    var path = Marshal.PtrToStringUni(m.LParam + 28);
                    if (UsbNames.FromInterfacePath(path) is { } dev && Fresh(dev.Id)) _onRemoved(dev.Id, dev.Name);
                }
            }
            catch (Exception ex)
            {
                Log.Warn("aviso de USB ilegivel", ex);
            }
        }
        base.WndProc(ref m);
    }

    private bool Fresh(string id)
    {
        var now = Environment.TickCount64;
        foreach (var k in _recent.Where(kv => now - kv.Value > 10_000).Select(kv => kv.Key).ToList()) _recent.Remove(k);
        if (_recent.TryGetValue(id, out var at) && now - at < 2000) return false;
        _recent[id] = now;
        return true;
    }

    public void Dispose()
    {
        if (_notify != IntPtr.Zero)
        {
            UnregisterDeviceNotification(_notify);
            _notify = IntPtr.Zero;
        }
        if (Handle != IntPtr.Zero) DestroyHandle();
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct DEV_BROADCAST_DEVICEINTERFACE
    {
        public int dbcc_size;
        public int dbcc_devicetype;
        public int dbcc_reserved;
        public Guid dbcc_classguid;
        public char dbcc_name;
    }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern IntPtr RegisterDeviceNotificationW(IntPtr hRecipient, IntPtr notificationFilter, int flags);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool UnregisterDeviceNotification(IntPtr handle);
}
