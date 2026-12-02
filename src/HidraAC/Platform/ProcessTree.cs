using System.Runtime.InteropServices;
using HidraAC.Core;

namespace HidraAC.Platform;

/// <summary>Pai de um processo (Toolhelp32: so leitura da lista de processos) e a "familia" do jogo.</summary>
public static class ProcessTree
{
    /// <summary>Pid do processo pai (0 = nao achou).</summary>
    public static int ParentPid(int pid)
    {
        var snap = Native.CreateToolhelp32Snapshot(Native.TH32CS_SNAPPROCESS, 0);
        if (snap == Native.InvalidHandle || snap == IntPtr.Zero) return 0;
        try
        {
            var e = new Native.PROCESSENTRY32W { dwSize = (uint)Marshal.SizeOf<Native.PROCESSENTRY32W>() };
            if (!Native.Process32FirstW(snap, ref e)) return 0;
            do
            {
                if (e.th32ProcessID == (uint)pid) return (int)e.th32ParentProcessID;
            }
            while (Native.Process32NextW(snap, ref e));
            return 0;
        }
        finally
        {
            Native.CloseHandle(snap);
        }
    }

    private static DateTime? StartOf(int pid)
    {
        try
        {
            using var p = System.Diagnostics.Process.GetProcessById(pid);
            return p.StartTime.ToUniversalTime();
        }
        catch
        {
            return null;
        }
    }

    /// <summary>O jogo, o pai confiavel dele e a pasta de instalacao (ver GameFamily.TrustParent).</summary>
    public static GameFamily FamilyOf(int gamePid)
    {
        if (gamePid <= 4) return GameFamily.None;
        try
        {
            var gamePath = FileCandidates.ImagePath(gamePid) ?? "";
            var gameDir = gamePath.Length > 0 ? Path.GetDirectoryName(gamePath) ?? "" : "";
            var parent = ParentPid(gamePid);
            var trusted = 0;
            if (parent > 4)
            {
                var parentPath = FileCandidates.ImagePath(parent) ?? "";
                var sig = parentPath.Length > 0 ? Signer.Inspect(parentPath).Status : "nenhuma";
                trusted = GameFamily.TrustParent(parent, parentPath, sig, gameDir, StartOf(parent), StartOf(gamePid));
            }
            return new GameFamily(gamePid, trusted, gameDir);
        }
        catch (Exception ex)
        {
            Log.Warn("familia do jogo: falhou", ex);
            return new GameFamily(gamePid, 0, "");
        }
    }
}
