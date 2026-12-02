using System.Management;
using HidraAC.Core;
using Microsoft.Win32;

namespace HidraAC.Platform;

/// <summary>Informacoes do PC para o 1o sinal (v1.4). O que nao der para ler fica de fora.</summary>
public static class PcInfoCollector
{
    public static PcInfo Collect(bool isAdmin)
    {
        var pc = new PcInfo { WindowsUserIsAdmin = isAdmin };
        Try(() =>
        {
            foreach (var o in Query("SELECT Caption, BuildNumber FROM Win32_OperatingSystem"))
            {
                pc.Os = PcInfoRules.CleanOs(o["Caption"] as string);
                pc.Build = o["BuildNumber"] as string;
            }
        });
        Try(() =>
        {
            using var hklm = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
            using var k = hklm.OpenSubKey(@"SOFTWARE\Microsoft\Windows NT\CurrentVersion");
            pc.Build ??= k?.GetValue("CurrentBuildNumber") as string;
            if (pc.Os is null && k?.GetValue("ProductName") is string pn) pc.Os = PcInfoRules.CleanOs(pn);
        });
        Try(() => pc.Cpu = Query("SELECT Name FROM Win32_Processor").Select(o => (o["Name"] as string)?.Trim()).FirstOrDefault(n => !string.IsNullOrEmpty(n)));
        Try(() => pc.Gpu = PcInfoRules.JoinNonEmpty(Query("SELECT Name FROM Win32_VideoController").Select(o => o["Name"] as string)));
        Try(() =>
        {
            foreach (var o in Query("SELECT TotalPhysicalMemory FROM Win32_ComputerSystem"))
                if (o["TotalPhysicalMemory"] is ulong bytes) pc.RamGb = PcInfoRules.RoundGb(bytes, binary: true);
        });
        Try(() =>
        {
            foreach (var o in Query("SELECT Manufacturer, Product FROM Win32_BaseBoard"))
                pc.Board = PcInfoRules.JoinNonEmpty(new[] { o["Manufacturer"] as string, o["Product"] as string }, " ");
        });
        Try(() =>
        {
            foreach (var o in Query("SELECT Manufacturer, SMBIOSBIOSVersion FROM Win32_BIOS"))
                pc.Bios = PcInfoRules.JoinNonEmpty(new[] { o["Manufacturer"] as string, o["SMBIOSBIOSVersion"] as string }, " ");
        });
        Try(() =>
        {
            var screens = Screen.AllScreens;
            pc.Monitors = screens.Length;
            pc.Resolution = string.Join(" + ", screens.Select(s => $"{s.Bounds.Width}x{s.Bounds.Height}"));
        });
        Try(() =>
        {
            var root = Path.GetPathRoot(Environment.SystemDirectory) ?? "C:\\";
            pc.DiskGb = PcInfoRules.RoundGb((ulong)new DriveInfo(root).TotalSize, binary: false);
        });
        return pc;
    }

    private static List<ManagementBaseObject> Query(string wql)
    {
        using var s = new ManagementObjectSearcher(wql);
        return s.Get().Cast<ManagementBaseObject>().ToList();
    }

    private static void Try(Action a)
    {
        try { a(); }
        catch (Exception ex) { Log.Warn("info do PC", ex); }
    }
}
