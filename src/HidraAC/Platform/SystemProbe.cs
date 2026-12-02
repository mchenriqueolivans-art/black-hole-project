using System.ComponentModel;
using System.Diagnostics;
using System.Management;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using HidraAC.Core;
using Microsoft.Win32;

namespace HidraAC.Platform;

/// <summary>Informacoes do proprio app e da maquina.</summary>
public static class SystemProbe
{
    public static string AppVersion
        => (Assembly.GetExecutingAssembly().GetName().Version ?? new Version(1, 0, 0)).ToString(3);

    public static bool IsAdmin()
    {
        try
        {
            using var id = WindowsIdentity.GetCurrent();
            return new WindowsPrincipal(id).IsInRole(WindowsBuiltInRole.Administrator);
        }
        catch
        {
            return false;
        }
    }

    public static bool DebuggerAttached()
    {
        try
        {
            if (Debugger.IsAttached || Native.IsDebuggerPresent()) return true;
            return Native.CheckRemoteDebuggerPresent(Native.GetCurrentProcess(), out var remote) && remote;
        }
        catch
        {
            return Debugger.IsAttached;
        }
    }

    public static string? OwnExePath => Environment.ProcessPath;

    /// <summary>SHA-256 hex minusculo de um arquivo ("" se nao der para ler).</summary>
    public static string Sha256File(string? path)
    {
        if (string.IsNullOrEmpty(path)) return "";
        try
        {
            using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            return Convert.ToHexString(SHA256.HashData(fs)).ToLowerInvariant();
        }
        catch (Exception ex)
        {
            Log.Warn("nao deu para hashear " + path, ex);
            return "";
        }
    }
}

/// <summary>Coleta os componentes de hwid e devolve os hashes (nunca o valor bruto).</summary>
public static class HwidCollector
{
    public static Hwid Collect() => CollectReading().Hwid;

    /// <summary>Le o hwid. DiskFallback = o disco do Windows nao foi achado e entrou o disco de Index 0.</summary>
    public static (Hwid Hwid, bool DiskFallback) CollectReading()
    {
        var fallback = false;
        var hwid = new Hwid
        {
            Machine = HwidHash.Hash(Safe(ReadMachineGuid, "machine")),
            Board = HwidHash.Hash(HwidHash.CleanBoard(Safe(ReadBoardUuid, "board"))),
            Disk = HwidHash.Hash(Safe(() => ReadSystemDiskSerial(out fallback), "disk")),
        };
        return (hwid, fallback);
    }

    private static string Safe(Func<string?> f, string what)
    {
        try { return (f() ?? "").Trim(); }
        catch (Exception ex)
        {
            Log.Warn("hwid " + what + " ilegivel", ex);
            return "";
        }
    }

    private static string? ReadMachineGuid()
    {
        using var hklm = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
        using var key = hklm.OpenSubKey(@"SOFTWARE\Microsoft\Cryptography");
        return key?.GetValue("MachineGuid") as string;
    }

    private static string? ReadBoardUuid()
    {
        using var s = Wmi.Searcher("SELECT UUID FROM Win32_ComputerSystemProduct");
        foreach (var o in s.Get())
        {
            using (o) return o["UUID"] as string;
        }
        return null;
    }

    /// <summary>Serial do disco que tem a pasta do Windows (C: -> particao -> disco); se falhar, disco de Index 0.</summary>
    private static string? ReadSystemDiskSerial(out bool fallback)
    {
        fallback = false;
        var drive = (Path.GetPathRoot(Environment.SystemDirectory) ?? "C:\\").TrimEnd('\\');
        try
        {
            using var parts = Wmi.Searcher(
                $"ASSOCIATORS OF {{Win32_LogicalDisk.DeviceID='{drive}'}} WHERE AssocClass=Win32_LogicalDiskToPartition");
            foreach (var p in parts.Get())
            {
                using (p)
                {
                    var partId = (p["DeviceID"] as string ?? "").Replace("\\", "\\\\").Replace("'", "\\'");
                    using var disks = Wmi.Searcher(
                        $"ASSOCIATORS OF {{Win32_DiskPartition.DeviceID='{partId}'}} WHERE AssocClass=Win32_DiskDriveToDiskPartition");
                    foreach (var d in disks.Get())
                    {
                        using (d)
                        {
                            var serial = (d["SerialNumber"] as string)?.Trim();
                            if (!string.IsNullOrEmpty(serial)) return serial;
                        }
                    }
                }
            }
        }
        catch (Exception ex)
        {
            Log.Warn("hwid disk: associacao C: falhou, usando Index 0", ex);
        }

        fallback = true;
        using var s = Wmi.Searcher("SELECT SerialNumber FROM Win32_DiskDrive WHERE Index=0");
        foreach (var o in s.Get())
        {
            using (o) return (o["SerialNumber"] as string)?.Trim();
        }
        return null;
    }
}

/// <summary>Lista as DLLs de um processo (32 ou 64 bits) via Toolhelp; se falhar, tenta Process.Modules.</summary>
public static class ModuleLister
{
    public static List<(string Name, string Path)> List(Process p)
    {
        Win32Exception first;
        try
        {
            return Toolhelp((uint)p.Id);
        }
        catch (Win32Exception ex)
        {
            first = ex;
        }
        try
        {
            var list = new List<(string, string)>();
            foreach (ProcessModule m in p.Modules)
            {
                list.Add((m.ModuleName ?? "", m.FileName ?? ""));
            }
            if (list.Count > 0) return list;
        }
        catch
        {
            // fica o erro original
        }
        throw new Win32Exception(first.NativeErrorCode, first.Message);
    }

    private static List<(string Name, string Path)> Toolhelp(uint pid)
    {
        IntPtr snap = Native.InvalidHandle;
        for (var attempt = 0; attempt < 5; attempt++)
        {
            snap = Native.CreateToolhelp32Snapshot(Native.TH32CS_SNAPMODULE | Native.TH32CS_SNAPMODULE32, pid);
            if (snap != Native.InvalidHandle) break;
            if (Marshal.GetLastWin32Error() != 24 /* ERROR_BAD_LENGTH */) break;
        }
        if (snap == Native.InvalidHandle) throw Native.LastError("CreateToolhelp32Snapshot");
        try
        {
            var list = new List<(string, string)>();
            var me = new Native.MODULEENTRY32W { dwSize = (uint)Marshal.SizeOf<Native.MODULEENTRY32W>() };
            if (!Native.Module32FirstW(snap, ref me)) throw Native.LastError("Module32First");
            do
            {
                list.Add((me.szModule ?? "", me.szExePath ?? ""));
                me.dwSize = (uint)Marshal.SizeOf<Native.MODULEENTRY32W>();
            } while (Native.Module32NextW(snap, ref me));
            return list;
        }
        finally
        {
            Native.CloseHandle(snap);
        }
    }
}

/// <summary>Janelas visiveis de primeiro nivel (titulo + pid).</summary>
public static class WindowLister
{
    public static List<(uint Pid, string Title)> VisibleTopLevel()
    {
        var list = new List<(uint, string)>();
        Native.EnumWindowsProc cb = (h, _) =>
        {
            try
            {
                if (!Native.IsWindowVisible(h)) return true;
                var len = Native.GetWindowTextLengthW(h);
                if (len <= 0) return true;
                var sb = new StringBuilder(Math.Min(len, 1024) + 1);
                Native.GetWindowTextW(h, sb, sb.Capacity);
                Native.GetWindowThreadProcessId(h, out var pid);
                var title = sb.ToString();
                if (title.Length > 0) list.Add((pid, title));
            }
            catch
            {
                // ignora a janela
            }
            return true;
        };
        Native.EnumWindows(cb, IntPtr.Zero);
        GC.KeepAlive(cb);
        return list;
    }
}

/// <summary>Drivers carregados no kernel (nomes base, ex.: dbk64.sys).</summary>
public static class DriverLister
{
    public static List<string> Loaded()
    {
        var names = new List<string>();
        if (!Native.EnumDeviceDrivers(null, 0, out var needed) || needed == 0) return names;
        var count = (int)(needed / (uint)IntPtr.Size) + 16;
        var bases = new IntPtr[count];
        if (!Native.EnumDeviceDrivers(bases, (uint)(bases.Length * IntPtr.Size), out needed)) return names;
        var n = Math.Min(bases.Length, (int)(needed / (uint)IntPtr.Size));
        var sb = new StringBuilder(260);
        for (var i = 0; i < n; i++)
        {
            if (bases[i] == IntPtr.Zero) continue;
            sb.Clear();
            if (Native.GetDeviceDriverBaseNameW(bases[i], sb, (uint)sb.Capacity) > 0) names.Add(sb.ToString());
        }
        return names;
    }

    /// <summary>Plano B sem admin: drivers em execucao segundo o WMI.</summary>
    public static List<string> FromWmi()
    {
        var names = new List<string>();
        using var s = Wmi.Searcher("SELECT Name, PathName FROM Win32_SystemDriver WHERE State='Running'");
        foreach (var o in s.Get())
        {
            using (o)
            {
                var path = o["PathName"] as string;
                var file = SignatureMatcher.FileName(path);
                names.Add(string.IsNullOrEmpty(file) ? (o["Name"] as string ?? "") : file);
            }
        }
        return names.Where(x => x.Length > 0).ToList();
    }
}

/// <summary>Aparelhos PnP presentes via SetupAPI (nao precisa de admin).</summary>
public static class PnpLister
{
    public static List<PnpDevice> Present()
    {
        var list = new List<PnpDevice>();
        var set = Native.SetupDiGetClassDevsW(IntPtr.Zero, null, IntPtr.Zero, Native.DIGCF_PRESENT | Native.DIGCF_ALLCLASSES);
        if (set == Native.InvalidHandle || set == IntPtr.Zero) throw Native.LastError("SetupDiGetClassDevs");
        try
        {
            var data = new Native.SP_DEVINFO_DATA { cbSize = (uint)Marshal.SizeOf<Native.SP_DEVINFO_DATA>() };
            var idBuf = new StringBuilder(512);
            for (uint i = 0; ; i++)
            {
                if (!Native.SetupDiEnumDeviceInfo(set, i, ref data))
                {
                    if (Marshal.GetLastWin32Error() == Native.ERROR_NO_MORE_ITEMS) break;
                    continue;
                }
                idBuf.Clear();
                if (!Native.SetupDiGetDeviceInstanceIdW(set, ref data, idBuf, idBuf.Capacity, out _)) continue;
                var name = Property(set, ref data, Native.SPDRP_FRIENDLYNAME);
                if (string.IsNullOrWhiteSpace(name)) name = Property(set, ref data, Native.SPDRP_DEVICEDESC);
                list.Add(new PnpDevice(idBuf.ToString(), name ?? "", data.ClassGuid));
                if (i > 20000) break; // trava de seguranca
            }
        }
        finally
        {
            Native.SetupDiDestroyDeviceInfoList(set);
        }
        return list;
    }

    private static string? Property(IntPtr set, ref Native.SP_DEVINFO_DATA data, uint prop)
    {
        Native.SetupDiGetDeviceRegistryPropertyW(set, ref data, prop, out _, null, 0, out var required);
        if (required == 0 || required > 4096) return null;
        var buf = new byte[required];
        if (!Native.SetupDiGetDeviceRegistryPropertyW(set, ref data, prop, out _, buf, required, out _)) return null;
        return Encoding.Unicode.GetString(buf).TrimEnd('\0').Trim();
    }
}
