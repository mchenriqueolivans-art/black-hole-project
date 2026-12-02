using System.Diagnostics;
using System.Management;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.ServiceProcess;
using HidraAC.Core;
using Microsoft.Win32;

namespace HidraAC.Platform;

/// <summary>
/// Informacoes completas do PC (v1.5). Cada parte roda em paralelo; o que nao terminar dentro do teto (~3 s) fica de
/// fora desta vez (o sinal nunca espera por isto: o Agent usa a ultima coleta pronta).
/// </summary>
public static class PcInfoCollector
{
    public static readonly string[] StartServices =
        { "System", "Explorer", "DPS", "PcaSvc", "SysMain", "EventLog", "DiagTrack", "CDPSvc", "DusmSvc", "bam", "Schedule" };

    public static PcInfo Collect(bool isAdmin) => Collect(isAdmin, TimeSpan.FromSeconds(3));

    public static PcInfo Collect(bool isAdmin, TimeSpan budget)
    {
        var pc = new PcInfo { WindowsUserIsAdmin = isAdmin, WindowsUser = Environment.UserName };
        try { pc.Timezone = TimeZoneInfo.Local.Id; } catch { /* sem fuso */ }

        var parts = new Func<Action<PcInfo>>[] { Os, SystemInfo, Cpu, Gpus, Disks, Screens, Adapters, Steam, () => ServicesStart(null) };
        var tasks = parts.Select(p => Task.Run(() =>
        {
            try { return p(); }
            catch (Exception ex)
            {
                Log.Warn("info do PC: parte falhou", ex);
                return null;
            }
        })).ToArray();
        try { Task.WaitAll(tasks, budget); }
        catch (AggregateException) { /* cada parte ja trata o seu erro */ }
        foreach (var t in tasks.Where(t => t.IsCompletedSuccessfully && t.Result is not null))
        {
            try { t.Result!(pc); }
            catch (Exception ex) { Log.Warn("info do PC: aplicar parte", ex); }
        }

        // servicos dependem do ultimo boot (System): completa se a parte do sistema chegou depois
        if (pc.ServicesStart is { } ss && pc.LastBoot is not null)
            foreach (var s in ss.Where(s => s.Name == "System" && s.Started is null)) s.Started = pc.LastBoot;
        return pc;
    }

    // ---------------------------------------------------------------- partes

    private static Action<PcInfo> Os()
    {
        string? caption = null, build = null, install = null, boot = null;
        foreach (var o in Query(null, "SELECT Caption, BuildNumber, InstallDate, LastBootUpTime FROM Win32_OperatingSystem"))
        {
            caption = o["Caption"] as string;
            build = o["BuildNumber"] as string;
            install = PcInfoV15.IsoFromWmi(o["InstallDate"] as string);
            boot = PcInfoV15.IsoFromWmi(o["LastBootUpTime"] as string);
        }
        using var hklm = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
        using var k = hklm.OpenSubKey(@"SOFTWARE\Microsoft\Windows NT\CurrentVersion");
        var edition = k?.GetValue("EditionID") as string;
        var display = k?.GetValue("DisplayVersion") as string;
        build ??= k?.GetValue("CurrentBuildNumber") as string;
        var ubr = k?.GetValue("UBR") as int?;
        return pc =>
        {
            pc.Os = PcInfoRules.CleanOs(caption) ?? PcInfoRules.CleanOs(k?.GetValue("ProductName") as string);
            pc.Edition = PcInfoRules.JoinNonEmpty(new[] { edition, display }, " ");
            pc.Build = build is null ? null : ubr is null ? build : $"{build}.{ubr}";
            pc.InstallDate = install;
            pc.LastBoot = boot;
        };
    }

    private static Action<PcInfo> SystemInfo()
    {
        string? model = null, board = null, bios = null, uuid = null;
        int? ram = null;
        foreach (var o in Query(null, "SELECT Manufacturer, Model, TotalPhysicalMemory FROM Win32_ComputerSystem"))
        {
            model = PcInfoRules.JoinNonEmpty(new[] { o["Manufacturer"] as string, o["Model"] as string }, " ");
            if (o["TotalPhysicalMemory"] is ulong bytes) ram = PcInfoRules.RoundGb(bytes, binary: true);
        }
        foreach (var o in Query(null, "SELECT UUID FROM Win32_ComputerSystemProduct")) uuid = (o["UUID"] as string)?.Trim();
        foreach (var o in Query(null, "SELECT Manufacturer, Product FROM Win32_BaseBoard"))
            board = PcInfoRules.JoinNonEmpty(new[] { o["Manufacturer"] as string, o["Product"] as string }, " ");
        foreach (var o in Query(null, "SELECT Manufacturer, SMBIOSBIOSVersion, ReleaseDate FROM Win32_BIOS"))
        {
            var date = PcInfoV15.ParseWmiDate(o["ReleaseDate"] as string);
            bios = PcInfoRules.JoinNonEmpty(new[] { o["Manufacturer"] as string, o["SMBIOSBIOSVersion"] as string, date?.ToString("yyyy-MM-dd") }, " ");
        }
        return pc =>
        {
            pc.SystemModel = model;
            pc.Board = board;
            pc.Bios = bios;
            pc.SystemUuid = string.IsNullOrEmpty(uuid) ? null : uuid;
            pc.RamGb = ram;
        };
    }

    private static Action<PcInfo> Cpu()
    {
        string? name = null;
        int cores = 0, threads = 0;
        foreach (var o in Query(null, "SELECT Name, NumberOfCores, NumberOfLogicalProcessors FROM Win32_Processor"))
        {
            name ??= (o["Name"] as string)?.Trim();
            cores += Convert.ToInt32(o["NumberOfCores"] ?? 0);
            threads += Convert.ToInt32(o["NumberOfLogicalProcessors"] ?? 0);
        }
        return pc =>
        {
            pc.Cpu = name;
            pc.CpuCores = cores > 0 ? cores : null;
            pc.CpuThreads = threads > 0 ? threads : null;
        };
    }

    private static Action<PcInfo> Gpus()
    {
        var regVram = GpuVramFromRegistry();
        var dxgi = DxgiCapture.AdapterMemory();
        var list = new List<PcGpu>();
        foreach (var o in Query(null, "SELECT Name, AdapterCompatibility, DriverVersion, DriverDate FROM Win32_VideoController"))
        {
            var name = (o["Name"] as string)?.Trim() ?? "";
            if (name.Length == 0) continue;
            double? vram = null;
            if (regVram.TryGetValue(name, out var rv) && rv > 0) vram = PcInfoV15.RoundGb1(rv);
            else if (dxgi.FirstOrDefault(a => a.Description.Equals(name, StringComparison.OrdinalIgnoreCase)) is { Dedicated: > 0 } d) vram = PcInfoV15.RoundGb1(d.Dedicated);
            list.Add(new PcGpu
            {
                Name = name,
                Vendor = PcInfoV15.GpuVendor(name, o["AdapterCompatibility"] as string),
                VramGb = vram,
                Driver = o["DriverVersion"] as string,
                DriverDate = PcInfoV15.ParseWmiDate(o["DriverDate"] as string)?.ToString("yyyy-MM-dd"),
            });
        }
        return pc =>
        {
            pc.Gpus = list.Count > 0 ? list : null;
            pc.Gpu = PcInfoRules.JoinNonEmpty(list.Select(g => g.Name));
        };
    }

    /// <summary>VRAM pelo registro do driver (HardwareInformation.qwMemorySize; o AdapterRAM do WMI erra acima de 4 GB).</summary>
    private static Dictionary<string, ulong> GpuVramFromRegistry()
    {
        var map = new Dictionary<string, ulong>(StringComparer.OrdinalIgnoreCase);
        using var hklm = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
        using var cls = hklm.OpenSubKey(@"SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}");
        if (cls is null) return map;
        foreach (var sub in cls.GetSubKeyNames().Where(n => n.All(char.IsDigit)))
        {
            try
            {
                using var k = cls.OpenSubKey(sub);
                if (k?.GetValue("DriverDesc") is not string desc) continue;
                ulong size = 0;
                switch (k.GetValue("HardwareInformation.qwMemorySize"))
                {
                    case long l: size = (ulong)l; break;
                    case byte[] b when b.Length >= 8: size = BitConverter.ToUInt64(b, 0); break;
                }
                if (size == 0)
                {
                    switch (k.GetValue("HardwareInformation.MemorySize"))
                    {
                        case int i: size = (uint)i; break;
                        case byte[] b when b.Length >= 4: size = BitConverter.ToUInt32(b, 0); break;
                    }
                }
                if (size > 0) map[desc.Trim()] = size;
            }
            catch
            {
                // subchave protegida
            }
        }
        return map;
    }

    private static Action<PcInfo> Disks()
    {
        var list = new List<PcDisk>();
        try
        {
            foreach (var o in Query(@"root\Microsoft\Windows\Storage", "SELECT FriendlyName, Size, MediaType, BusType FROM MSFT_PhysicalDisk"))
            {
                var size = o["Size"] is ulong s ? (int?)PcInfoRules.RoundGb(s, binary: false) : null;
                list.Add(new PcDisk
                {
                    Model = (o["FriendlyName"] as string)?.Trim() ?? "?",
                    SizeGb = size,
                    Type = PcInfoV15.DiskType(ToInt(o["MediaType"]), ToInt(o["BusType"])),
                });
            }
        }
        catch (Exception ex)
        {
            Log.Warn("MSFT_PhysicalDisk ilegivel; usando Win32_DiskDrive", ex);
        }
        if (list.Count == 0)
        {
            foreach (var o in Query(null, "SELECT Model, Size FROM Win32_DiskDrive"))
                list.Add(new PcDisk { Model = (o["Model"] as string)?.Trim() ?? "?", SizeGb = o["Size"] is ulong s ? PcInfoRules.RoundGb(s, binary: false) : null });
        }
        int? sysDisk = null;
        try { sysDisk = PcInfoRules.RoundGb((ulong)new DriveInfo(Path.GetPathRoot(Environment.SystemDirectory) ?? "C:\\").TotalSize, binary: false); }
        catch { /* sem disco */ }
        return pc =>
        {
            pc.Disks = list.Count > 0 ? list : null;
            pc.DiskGb = sysDisk;
        };
    }

    private static int? ToInt(object? v)
    {
        try { return v is null ? null : Convert.ToInt32(v); }
        catch { return null; }
    }

    private static Action<PcInfo> Screens()
    {
        var names = MonitorNames();
        var list = new List<PcScreen>();
        foreach (var s in Screen.AllScreens)
        {
            var (hwid, generic) = MonitorDevice(s.DeviceName);
            var name = hwid is not null && names.TryGetValue(hwid, out var friendly) ? friendly : generic;
            list.Add(new PcScreen
            {
                Name = string.IsNullOrWhiteSpace(name) ? null : name,
                Resolution = $"{s.Bounds.Width}x{s.Bounds.Height}",
                Hz = RefreshRate(s.DeviceName),
                Primary = s.Primary,
            });
        }
        return pc =>
        {
            pc.Screens = list;
            pc.Monitors = list.Count;
            pc.Resolution = string.Join(" + ", list.Select(s => s.Hz is int hz ? $"{s.Resolution}@{hz}" : s.Resolution));
        };
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern bool EnumDisplaySettingsW(string deviceName, int modeNum, byte[] devMode);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern bool EnumDisplayDevicesW(string? device, uint devNum, byte[] displayDevice, uint flags);

    private static int? RefreshRate(string deviceName)
    {
        var dm = new byte[220];
        BitConverter.GetBytes((ushort)220).CopyTo(dm, 68); // dmSize
        if (!EnumDisplaySettingsW(deviceName, -1 /* ENUM_CURRENT_SETTINGS */, dm)) return null;
        var hz = BitConverter.ToInt32(dm, 184); // dmDisplayFrequency
        return hz > 1 ? hz : null;
    }

    /// <summary>Monitor ligado a um \\.\DISPLAYn: id de hardware (ex.: DEL4321) e nome generico do Windows.</summary>
    private static (string? HardwareId, string? Generic) MonitorDevice(string adapterName)
    {
        var dd = new byte[840];
        BitConverter.GetBytes(840).CopyTo(dd, 0);
        if (!EnumDisplayDevicesW(adapterName, 0, dd, 0)) return (null, null);
        var deviceString = System.Text.Encoding.Unicode.GetString(dd, 68, 256).Split('\0')[0];
        var deviceId = System.Text.Encoding.Unicode.GetString(dd, 328, 256).Split('\0')[0]; // MONITOR\DEL4321\{...}\0001
        var parts = deviceId.Split('\\');
        return (parts.Length > 1 ? parts[1] : null, deviceString);
    }

    /// <summary>WmiMonitorID: nome real do monitor (UserFriendlyName) por id de hardware.</summary>
    private static Dictionary<string, string> MonitorNames()
    {
        var map = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        try
        {
            foreach (var o in Query(@"root\wmi", "SELECT InstanceName, UserFriendlyName, ManufacturerName FROM WmiMonitorID"))
            {
                var inst = o["InstanceName"] as string ?? "";
                var parts = inst.Split('\\');
                if (parts.Length < 2) continue;
                var name = Chars(o["UserFriendlyName"]);
                if (string.IsNullOrWhiteSpace(name)) name = Chars(o["ManufacturerName"]);
                if (!string.IsNullOrWhiteSpace(name)) map[parts[1]] = name.Trim();
            }
        }
        catch (Exception ex)
        {
            Log.Warn("WmiMonitorID ilegivel", ex);
        }
        return map;
    }

    private static string Chars(object? v)
        => v is ushort[] arr ? new string(arr.TakeWhile(c => c != 0).Select(c => (char)c).ToArray()) : "";

    private static Action<PcInfo> Adapters()
    {
        var list = NetworkInterface.GetAllNetworkInterfaces()
            .Where(n => n.NetworkInterfaceType != NetworkInterfaceType.Loopback)
            .Select(n => new PcAdapter
            {
                Name = PcInfoRules.JoinNonEmpty(new[] { n.Name, n.Description }, " - ") ?? n.Name,
                Vpn = n.NetworkInterfaceType is NetworkInterfaceType.Ppp || PcInfoV15.IsVpnAdapter(n.Name, n.Description),
                Up = n.OperationalStatus == OperationalStatus.Up,
            })
            .ToList();
        return pc =>
        {
            pc.Adapters = list;
            pc.Vpn = list.Any(a => a.Vpn && a.Up);
        };
    }

    private static Action<PcInfo> Steam()
    {
        using var k = Registry.CurrentUser.OpenSubKey(@"Software\Valve\Steam");
        var path = (k?.GetValue("SteamPath") as string)?.Replace('/', '\\');
        if (string.IsNullOrEmpty(path)) return _ => { };
        var file = Path.Combine(path, "config", "loginusers.vdf");
        if (!File.Exists(file)) return _ => { };
        var users = PcInfoV15.ParseLoginUsers(File.ReadAllText(file));
        return pc => pc.Steam = users.Count > 0 ? users : null;
    }

    /// <summary>Hora de inicio: servico -> PID -> inicio do processo (svchost compartilhado: o do hospedeiro).</summary>
    public static Action<PcInfo> ServicesStart(string? lastBootIso)
    {
        var list = new List<PcService>();
        var controllers = ServiceController.GetServices().Concat(ServiceController.GetDevices()).ToList();
        try
        {
            foreach (var name in StartServices)
            {
                if (name == "System")
                {
                    list.Add(new PcService { Name = "System", Started = lastBootIso, State = "rodando" });
                    continue;
                }
                if (name == "Explorer")
                {
                    var session = Process.GetCurrentProcess().SessionId;
                    var ex = Process.GetProcessesByName("explorer").Where(p => p.SessionId == session).OrderBy(p => SafeStart(p) ?? DateTime.MaxValue).FirstOrDefault();
                    list.Add(new PcService { Name = "Explorer", Started = ex is null ? null : Iso(SafeStart(ex)), State = ex is null ? "parado" : "rodando" });
                    continue;
                }
                var sc = controllers.FirstOrDefault(s => s.ServiceName.Equals(name, StringComparison.OrdinalIgnoreCase));
                if (sc is null)
                {
                    list.Add(new PcService { Name = name, State = "inexistente" });
                    continue;
                }
                string state;
                try { state = sc.Status == ServiceControllerStatus.Running ? "rodando" : "parado"; }
                catch { state = "?"; }
                string? started = null;
                if (state == "rodando")
                {
                    var pid = ServiceInspector.QueryPid(sc.ServiceName);
                    if (pid > 4)
                    {
                        try
                        {
                            using var p = Process.GetProcessById(pid);
                            started = Iso(SafeStart(p));
                        }
                        catch
                        {
                            // processo protegido ou sumiu
                        }
                    }
                }
                list.Add(new PcService { Name = name, Started = started, State = state });
            }
        }
        finally
        {
            foreach (var c in controllers) c.Dispose();
        }
        return pc => pc.ServicesStart = list;
    }

    private static DateTime? SafeStart(Process p)
    {
        try { return p.StartTime.ToUniversalTime(); }
        catch { return null; }
    }

    private static string? Iso(DateTime? utc) => utc is null ? null : Finding.FormatUtc(utc.Value);

    private static List<ManagementBaseObject> Query(string? scope, string wql)
    {
        using var s = scope is null ? new ManagementObjectSearcher(wql) : new ManagementObjectSearcher(new ManagementScope(scope), new ObjectQuery(wql));
        return s.Get().Cast<ManagementBaseObject>().ToList();
    }
}
