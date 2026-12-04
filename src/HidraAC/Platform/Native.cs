using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;

namespace HidraAC.Platform;

/// <summary>Chamadas nativas do Windows. So leitura de informacao do sistema; nada e injetado em jogo nenhum.</summary>
internal static class Native
{
    // ---------- kernel32 ----------
    [DllImport("kernel32.dll")]
    internal static extern bool IsDebuggerPresent();

    [DllImport("kernel32.dll", SetLastError = true)]
    internal static extern bool CheckRemoteDebuggerPresent(IntPtr hProcess, out bool isDebuggerPresent);

    [DllImport("kernel32.dll")]
    internal static extern IntPtr GetCurrentProcess();

    [DllImport("kernel32.dll", SetLastError = true)]
    internal static extern bool AttachConsole(int dwProcessId);

    [DllImport("kernel32.dll", SetLastError = true)]
    internal static extern IntPtr GetStdHandle(int nStdHandle);

    [DllImport("kernel32.dll", SetLastError = true)]
    internal static extern bool CloseHandle(IntPtr handle);

    internal const uint TH32CS_SNAPMODULE = 0x00000008;
    internal const uint TH32CS_SNAPMODULE32 = 0x00000010;
    internal static readonly IntPtr InvalidHandle = new(-1);

    [DllImport("kernel32.dll", SetLastError = true)]
    internal static extern IntPtr CreateToolhelp32Snapshot(uint dwFlags, uint th32ProcessID);

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    internal struct MODULEENTRY32W
    {
        public uint dwSize;
        public uint th32ModuleID;
        public uint th32ProcessID;
        public uint GlblcntUsage;
        public uint ProccntUsage;
        public IntPtr modBaseAddr;
        public uint modBaseSize;
        public IntPtr hModule;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)] public string szModule;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string szExePath;
    }

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    internal static extern bool Module32FirstW(IntPtr hSnapshot, ref MODULEENTRY32W lpme);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    internal static extern bool Module32NextW(IntPtr hSnapshot, ref MODULEENTRY32W lpme);

    internal const uint TH32CS_SNAPPROCESS = 0x00000002;

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    internal struct PROCESSENTRY32W
    {
        public uint dwSize;
        public uint cntUsage;
        public uint th32ProcessID;
        public IntPtr th32DefaultHeapID;
        public uint th32ModuleID;
        public uint cntThreads;
        public uint th32ParentProcessID;
        public int pcPriClassBase;
        public uint dwFlags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string szExeFile;
    }

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    internal static extern bool Process32FirstW(IntPtr hSnapshot, ref PROCESSENTRY32W lppe);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    internal static extern bool Process32NextW(IntPtr hSnapshot, ref PROCESSENTRY32W lppe);

    // ---------- psapi ----------
    [DllImport("psapi.dll", SetLastError = true)]
    internal static extern bool EnumDeviceDrivers([Out] IntPtr[]? lpImageBase, uint cb, out uint lpcbNeeded);

    [DllImport("psapi.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    internal static extern uint GetDeviceDriverBaseNameW(IntPtr imageBase, StringBuilder lpBaseName, uint nSize);

    // ---------- user32 ----------
    internal delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")]
    internal static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll")]
    internal static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    internal static extern int GetWindowTextLengthW(IntPtr hWnd);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    internal static extern int GetWindowTextW(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("user32.dll")]
    internal static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    // ---------- dwmapi ----------
    [DllImport("dwmapi.dll")]
    internal static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

    /// <summary>DWMWA_EXTENDED_FRAME_BOUNDS (9): retangulo visivel da janela, sem a borda invisivel do Windows 10/11.</summary>
    [DllImport("dwmapi.dll")]
    internal static extern int DwmGetWindowAttribute(IntPtr hwnd, int attr, out RECT value, int size);

    /// <summary>DWMWA_CLOAKED (14): a janela existe mas o DWM nao pinta.</summary>
    [DllImport("dwmapi.dll")]
    internal static extern int DwmGetWindowAttributeInt(IntPtr hwnd, int attr, out int value, int size);

    // ---------- setupapi ----------
    internal const uint DIGCF_PRESENT = 0x2;
    internal const uint DIGCF_ALLCLASSES = 0x4;
    internal const uint SPDRP_DEVICEDESC = 0x0;
    internal const uint SPDRP_FRIENDLYNAME = 0xC;
    internal const int ERROR_NO_MORE_ITEMS = 259;
    internal const int ERROR_INSUFFICIENT_BUFFER = 122;

    [StructLayout(LayoutKind.Sequential)]
    internal struct SP_DEVINFO_DATA
    {
        public uint cbSize;
        public Guid ClassGuid;
        public uint DevInst;
        public IntPtr Reserved;
    }

    [DllImport("setupapi.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    internal static extern IntPtr SetupDiGetClassDevsW(IntPtr classGuid, string? enumerator, IntPtr hwndParent, uint flags);

    [DllImport("setupapi.dll", SetLastError = true)]
    internal static extern bool SetupDiEnumDeviceInfo(IntPtr deviceInfoSet, uint memberIndex, ref SP_DEVINFO_DATA deviceInfoData);

    [DllImport("setupapi.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    internal static extern bool SetupDiGetDeviceInstanceIdW(IntPtr deviceInfoSet, ref SP_DEVINFO_DATA deviceInfoData,
        StringBuilder deviceInstanceId, int deviceInstanceIdSize, out int requiredSize);

    [DllImport("setupapi.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    internal static extern bool SetupDiGetDeviceRegistryPropertyW(IntPtr deviceInfoSet, ref SP_DEVINFO_DATA deviceInfoData,
        uint property, out uint propertyRegDataType, byte[]? propertyBuffer, uint propertyBufferSize, out uint requiredSize);

    [DllImport("setupapi.dll", SetLastError = true)]
    internal static extern bool SetupDiDestroyDeviceInfoList(IntPtr deviceInfoSet);

    // ---------- advapi32 (PID do servico) ----------
    internal const uint SC_MANAGER_CONNECT = 0x0001;
    internal const uint SERVICE_QUERY_STATUS = 0x0004;
    internal const int SC_STATUS_PROCESS_INFO = 0;

    [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    internal static extern IntPtr OpenSCManagerW(string? machineName, string? databaseName, uint desiredAccess);

    [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    internal static extern IntPtr OpenServiceW(IntPtr scManager, string serviceName, uint desiredAccess);

    [DllImport("advapi32.dll", SetLastError = true)]
    internal static extern bool QueryServiceStatusEx(IntPtr service, int infoLevel, byte[] buffer, int bufSize, out int bytesNeeded);

    [DllImport("advapi32.dll", SetLastError = true)]
    internal static extern bool CloseServiceHandle(IntPtr handle);

    // ---------- volumes (USN) ----------
    internal const uint GENERIC_READ = 0x80000000;
    internal const uint FILE_SHARE_READ = 0x1;
    internal const uint FILE_SHARE_WRITE = 0x2;
    internal const uint OPEN_EXISTING = 3;
    internal const uint FSCTL_QUERY_USN_JOURNAL = 0x000900F4;
    internal const int ERROR_JOURNAL_NOT_ACTIVE = 1179;
    internal const int ERROR_JOURNAL_DELETE_IN_PROGRESS = 1178;

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    internal static extern Microsoft.Win32.SafeHandles.SafeFileHandle CreateFileW(string fileName, uint desiredAccess, uint shareMode,
        IntPtr securityAttributes, uint creationDisposition, uint flagsAndAttributes, IntPtr templateFile);

    [DllImport("kernel32.dll", SetLastError = true)]
    internal static extern bool DeviceIoControl(Microsoft.Win32.SafeHandles.SafeFileHandle device, uint ioControlCode, IntPtr inBuffer,
        int inBufferSize, byte[] outBuffer, int outBufferSize, out int bytesReturned, IntPtr overlapped);

    // ---------- relatorio de telagem: USN, caminho por id, Prefetch comprimido ----------
    internal const uint FSCTL_READ_USN_JOURNAL = 0x000900BB;
    internal const uint FILE_READ_ATTRIBUTES = 0x80;
    internal const uint FILE_FLAG_BACKUP_SEMANTICS = 0x02000000;
    internal const int ERROR_HANDLE_EOF = 38;

    [DllImport("kernel32.dll", SetLastError = true)]
    internal static extern bool DeviceIoControl(Microsoft.Win32.SafeHandles.SafeFileHandle device, uint ioControlCode, byte[] inBuffer,
        int inBufferSize, byte[] outBuffer, int outBufferSize, out int bytesReturned, IntPtr overlapped);

    [StructLayout(LayoutKind.Explicit, Size = 24)]
    internal struct FILE_ID_DESCRIPTOR
    {
        [FieldOffset(0)] public uint dwSize;
        [FieldOffset(4)] public int Type; // 0 = FileIdType (64 bits)
        [FieldOffset(8)] public long FileId;
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    internal static extern Microsoft.Win32.SafeHandles.SafeFileHandle OpenFileById(Microsoft.Win32.SafeHandles.SafeFileHandle volumeHint,
        ref FILE_ID_DESCRIPTOR fileId, uint desiredAccess, uint shareMode, IntPtr securityAttributes, uint flags);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    internal static extern uint GetFinalPathNameByHandleW(Microsoft.Win32.SafeHandles.SafeFileHandle file, StringBuilder path, uint size, uint flags);

    internal const ushort COMPRESSION_FORMAT_XPRESS_HUFF = 4;

    [DllImport("ntdll.dll")]
    internal static extern uint RtlGetCompressionWorkSpaceSize(ushort format, out uint bufferWorkSpaceSize, out uint fragmentWorkSpaceSize);

    [DllImport("ntdll.dll")]
    internal static extern uint RtlDecompressBufferEx(ushort format, byte[] uncompressed, int uncompressedSize, byte[] compressed,
        int compressedSize, out int finalUncompressedSize, byte[] workSpace);

    // ---------- hooks de entrada (no proprio Hidra) ----------
    internal const int WH_KEYBOARD_LL = 13;
    internal const int WH_MOUSE_LL = 14;
    internal const uint WM_INPUT = 0x0273;
    /// <summary>Janela que recebe mensagem: sem aparencia na tela, vive na thread de entrada do Hidra.</summary>
    internal static readonly IntPtr MessageOnlyParent = new(-3);
    internal delegate IntPtr WndProc(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    internal struct WNDCLASSEXW
    {
        public uint cbSize;
        public uint style;
        public WndProc? lpfnWndProc;
        public int cbClsExtra;
        public int cbWndExtra;
        public IntPtr hInstance;
        public IntPtr hIcon;
        public IntPtr hCursor;
        public IntPtr hbrBackground;
        [MarshalAs(UnmanagedType.LPWStr)] public string? lpszMenuName;
        [MarshalAs(UnmanagedType.LPWStr)] public string lpszClassName;
        public IntPtr hIconSm;
    }

    [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    internal static extern ushort RegisterClassExW(ref WNDCLASSEXW lpwcx);

    [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    internal static extern IntPtr CreateWindowExW(uint exStyle, string className, string windowName, uint style, int x, int y, int w, int h,
        IntPtr parent, IntPtr menu, IntPtr instance, IntPtr param);

    [DllImport("user32.dll", SetLastError = true)]
    internal static extern bool DestroyWindow(IntPtr hWnd);

    [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    internal static extern IntPtr DefWindowProcW(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);

    // ---------- Raw Input: QUAL aparelho fisicos se mexeu (Arduino/KMBox/Cronus tem hDevice proprio) ----------
    /// <summary>RIDI_DEVICENAME (20000007): caminho do aparelho tipo "\\\\?\hid#vid_258a&amp;pid_002a...".</summary>
    internal const uint RIDI_DEVICENAME = 0x20000007;
    internal const uint RIDEV_INPUTSINK = 0x00000100;
    internal const ushort HIDUsagePage = 0x0001;
    internal const ushort UsageMouse = 0x0002;
    internal const ushort UsageKeyboard = 0x0006;

    [StructLayout(LayoutKind.Sequential)]
    internal struct RAWINPUTDEVICE
    {
        public ushort UsagePage;
        public ushort Usage;
        public uint Flags;
        public IntPtr Target;
    }

    [DllImport("user32.dll", SetLastError = true)]
    internal static extern bool RegisterRawInputDevices([In] RAWINPUTDEVICE[] devices, uint count, uint size);

    [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    internal static extern uint GetRawInputDeviceInfo(IntPtr device, uint command, StringBuilder buffer, ref uint size);

    /// <summary>RAWMOUSE.usFlags &amp; 0x1 = movimento absoluto (touchpad/tablet); o resto e relativo.</summary>
    internal const ushort MouseMoveAbsolute = 0x01;
    internal const uint WM_QUIT = 0x0012;
    internal const uint LLMHF_INJECTED = 0x01;
    internal const uint LLMHF_LOWER_IL_INJECTED = 0x02;
    internal const uint LLKHF_LOWER_IL_INJECTED = 0x02;
    internal const uint LLKHF_INJECTED = 0x10;

    internal delegate IntPtr LowLevelProc(int nCode, IntPtr wParam, IntPtr lParam);

    [StructLayout(LayoutKind.Sequential)]
    internal struct MSG
    {
        public IntPtr hwnd;
        public uint message;
        public IntPtr wParam;
        public IntPtr lParam;
        public uint time;
        public int ptX;
        public int ptY;
        public uint lPrivate;
    }

    [DllImport("user32.dll", SetLastError = true)]
    internal static extern IntPtr SetWindowsHookExW(int idHook, LowLevelProc fn, IntPtr hMod, uint threadId);

    [DllImport("user32.dll", SetLastError = true)]
    internal static extern bool UnhookWindowsHookEx(IntPtr hook);

    [DllImport("user32.dll")]
    internal static extern IntPtr CallNextHookEx(IntPtr hook, int nCode, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll")]
    internal static extern int GetMessageW(out MSG msg, IntPtr hWnd, uint min, uint max);

    // ---------- Raw Input de verdade (aprimoramento da 1.10.0): o WM_INPUT precisa ser despachado e lido ----------
    /// <summary>Entrega a mensagem ao WndProc da janela (sem isso o WM_INPUT nunca chega ao HandleRawInput).</summary>
    [DllImport("user32.dll")]
    internal static extern IntPtr DispatchMessageW(ref MSG msg);

    /// <summary>Le o RAWINPUT do HRAWINPUT (lParam do WM_INPUT). O lParam e um handle, nao um ponteiro.</summary>
    [DllImport("user32.dll", SetLastError = true)]
    internal static extern unsafe uint GetRawInputData(IntPtr hRawInput, uint uiCommand, byte* pData, ref uint pcbSize, uint cbSizeHeader);

    internal const uint RID_INPUT = 0x10000003;
    internal const uint RIM_TYPEMOUSE = 0;
    internal const uint RIM_TYPEKEYBOARD = 1;
    internal const uint RIDEV_REMOVE = 0x00000001;
    internal const uint RIDEV_DEVNOTIFY = 0x00002000;
    internal const uint WM_INPUT_DEVICE_CHANGE = 0x00FE;
    internal const uint GIDC_ARRIVAL = 1;
    internal const uint GIDC_REMOVAL = 2;
    internal const uint WM_APP = 0x8000;
    internal const uint SMTO_ABORTIFHUNG = 0x0002;

    [DllImport("user32.dll", SetLastError = true)]
    internal static extern IntPtr SendMessageTimeoutW(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam, uint flags, uint timeout, out IntPtr result);

    [DllImport("user32.dll", SetLastError = true)]
    internal static extern bool PostMessageW(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    internal static extern bool UnregisterClassW(string className, IntPtr instance);

    [StructLayout(LayoutKind.Sequential)]
    internal struct RAWINPUTDEVICELIST
    {
        public IntPtr hDevice;
        public uint dwType;
    }

    /// <summary>Lista dos aparelhos de Raw Input (so para teste/diagnostico; nao roda por varredura).</summary>
    [DllImport("user32.dll", SetLastError = true)]
    internal static extern uint GetRawInputDeviceList([Out] RAWINPUTDEVICELIST[]? list, ref uint count, uint size);

    // ---------- cfgmgr32 (sem admin): unidade fisica do aparelho (ContainerId / no USB pai) ----------
    [StructLayout(LayoutKind.Sequential)]
    internal struct DEVPROPKEY
    {
        public Guid fmtid;
        public uint pid;

        public DEVPROPKEY(Guid g, uint p)
        {
            fmtid = g;
            pid = p;
        }
    }

    internal static readonly DEVPROPKEY DEVPKEY_Device_InstanceId = new(new Guid("78c34fc8-104a-4aca-9ea4-524d52996e57"), 256);
    internal static readonly DEVPROPKEY DEVPKEY_Device_ContainerId = new(new Guid("8c7ed206-3f8a-4827-b3ab-ae9e1faefc6c"), 2);
    internal const uint CR_SUCCESS = 0;
    internal const uint DEVPROP_TYPE_GUID = 0x0000000D;
    internal const uint DEVPROP_TYPE_STRING = 0x00000012;
    internal const int MAX_DEVICE_ID_LEN = 200;

    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)]
    internal static extern uint CM_Get_Device_Interface_PropertyW(string pszDeviceInterface, ref DEVPROPKEY propertyKey, out uint propertyType,
        byte[]? propertyBuffer, ref uint propertyBufferSize, uint flags);

    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)]
    internal static extern uint CM_Locate_DevNodeW(out uint devInst, string deviceId, uint flags = 0);

    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)]
    internal static extern uint CM_Get_DevNode_PropertyW(uint devInst, ref DEVPROPKEY propertyKey, out uint propertyType,
        byte[]? propertyBuffer, ref uint propertyBufferSize, uint flags);

    [DllImport("cfgmgr32.dll")]
    internal static extern uint CM_Get_Parent(out uint parent, uint devInst, uint flags);

    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)]
    internal static extern uint CM_Get_Device_IDW(uint devInst, char[] buffer, uint bufferLen, uint flags);

    [DllImport("user32.dll", SetLastError = true)]
    internal static extern bool PostThreadMessageW(uint threadId, uint msg, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll")]
    internal static extern IntPtr GetForegroundWindow();

    /// <summary>Janela no ponto da tela: com WS_EX_TRANSPARENT ela e ignorada (o clique passa para baixo).</summary>
    [DllImport("user32.dll")]
    internal static extern IntPtr WindowFromPoint(System.Drawing.Point pt);

    /// <summary>LWA_ALPHA (2) = opacidade por software; LWA_COLORKEY (1) = transparente por cor.</summary>
    internal const uint LwaAlpha = 0x02;

    [DllImport("user32.dll")]
    internal static extern bool GetLayeredWindowAttributes(IntPtr hwnd, out uint colorKey, out byte alpha, out uint flags);

    /// <summary>GA_ROOT (2): janela de primeiro nivel que contem 'hwnd' (WindowFromPoint pode devolver um filho).</summary>
    internal const uint GaRoot = 2;

    [DllImport("user32.dll")]
    internal static extern IntPtr GetAncestor(IntPtr hwnd, uint flags);

    /// <summary>Janela desabilitada (WS_DISABLED) e pulada pelo WindowFromPoint.</summary>
    [DllImport("user32.dll")]
    internal static extern bool IsWindowEnabled(IntPtr hwnd);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    internal static extern IntPtr GetModuleHandleW(string? moduleName);

    [DllImport("kernel32.dll")]
    internal static extern uint GetCurrentThreadId();

    [DllImport("user32.dll")]
    internal static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    internal static extern bool SetForegroundWindow(IntPtr hWnd);

    /// <summary>Trava mouse e teclado (precisa de admin). Sempre soltar com BlockInput(false).</summary>
    [DllImport("user32.dll", SetLastError = true)]
    internal static extern bool BlockInput(bool block);

    /// <summary>
    /// Contador de exibicao do cursor desta thread (+1 mostrar / -1 esconder); devolve o contador novo. Cursor
    /// visivel quando &gt;= 0. A trava de banimento usa direto para poder contar e desfazer o que escondeu.
    /// </summary>
    [DllImport("user32.dll")]
    internal static extern int ShowCursor(bool show);

    [StructLayout(LayoutKind.Sequential)]
    internal struct RECT
    {
        public int Left, Top, Right, Bottom;
    }

    [DllImport("user32.dll")]
    internal static extern bool ClipCursor(ref RECT rect);

    [DllImport("user32.dll", EntryPoint = "ClipCursor")]
    internal static extern bool ClipCursorFree(IntPtr zero);

    [DllImport("user32.dll")]
    internal static extern bool SetProcessDpiAwarenessContext(IntPtr value);

    internal static readonly IntPtr DpiPerMonitorV2 = new(-4);

    internal static Win32Exception LastError(string what)
        => new(Marshal.GetLastWin32Error(), what);
}
