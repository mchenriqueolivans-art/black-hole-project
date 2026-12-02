using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using HidraAC.Core;

namespace HidraAC.Platform;

/// <summary>
/// Protecoes do proprio Hidra (app 1.3.0):
/// - DACL do processo: SYSTEM e Administradores com acesso total; Everyone/Usuarios so consultam (sem encerrar,
///   suspender, escrever/alocar memoria ou criar thread). Admin elevado (ou SYSTEM) ainda pode encerrar o Hidra.
/// - Pasta %ProgramData%\HidraAC so para Administradores/SYSTEM (herdando para device.dat, logs, policy.json, bans.json).
/// </summary>
public static class SelfProtection
{
    [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool ConvertStringSecurityDescriptorToSecurityDescriptorW(string sddl, uint revision, out IntPtr sd, IntPtr size);

    [DllImport("advapi32.dll", SetLastError = true)]
    private static extern bool GetSecurityDescriptorDacl(IntPtr sd, out bool present, out IntPtr dacl, out bool defaulted);

    [DllImport("advapi32.dll", SetLastError = true)]
    private static extern uint SetSecurityInfo(IntPtr handle, int objectType, uint info, IntPtr owner, IntPtr group, IntPtr dacl, IntPtr sacl);

    [DllImport("advapi32.dll", SetLastError = true)]
    private static extern uint GetSecurityInfo(IntPtr handle, int objectType, uint info, IntPtr owner, IntPtr group, out IntPtr dacl, IntPtr sacl, out IntPtr sd);

    [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool ConvertSecurityDescriptorToStringSecurityDescriptorW(IntPtr sd, uint revision, uint info, out IntPtr sddl, IntPtr len);

    [DllImport("kernel32.dll")]
    private static extern IntPtr LocalFree(IntPtr mem);

    private const int SeKernelObject = 6;
    private const uint DaclInfo = 0x4, ProtectedDacl = 0x80000000;

    /// <summary>Aplica a DACL no processo atual. true = aplicou.</summary>
    public static bool ProtectProcess()
    {
        if (!ConvertStringSecurityDescriptorToSecurityDescriptorW(ProcessDacl.Sddl(), 1, out var sd, IntPtr.Zero)) return false;
        try
        {
            if (!GetSecurityDescriptorDacl(sd, out var present, out var dacl, out _) || !present) return false;
            var r = SetSecurityInfo(Native.GetCurrentProcess(), SeKernelObject, DaclInfo | ProtectedDacl, IntPtr.Zero, IntPtr.Zero, dacl, IntPtr.Zero);
            if (r != 0) Log.Warn($"DACL do processo: erro {r}");
            else Log.Info("processo protegido (Everyone sem encerrar/suspender/escrever memoria/criar thread)");
            return r == 0;
        }
        finally
        {
            LocalFree(sd);
        }
    }

    /// <summary>DACL atual do processo em SDDL (para teste/diagnostico).</summary>
    public static string? CurrentProcessSddl()
    {
        if (GetSecurityInfo(Native.GetCurrentProcess(), SeKernelObject, DaclInfo, IntPtr.Zero, IntPtr.Zero, out _, IntPtr.Zero, out var sd) != 0) return null;
        try
        {
            if (!ConvertSecurityDescriptorToStringSecurityDescriptorW(sd, 1, DaclInfo, out var str, IntPtr.Zero)) return null;
            try { return Marshal.PtrToStringUni(str); }
            finally { LocalFree(str); }
        }
        finally
        {
            LocalFree(sd);
        }
    }

    /// <summary>Pasta de dados so para Administradores e SYSTEM, herdando para tudo dentro. Precisa de admin.</summary>
    public static bool ProtectDataDir(string? dir = null)
    {
        dir ??= Log.DataDir;
        try
        {
            Directory.CreateDirectory(dir);
            var di = new DirectoryInfo(dir);
            var sec = new DirectorySecurity();
            sec.SetAccessRuleProtection(isProtected: true, preserveInheritance: false);
            var inherit = InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit;
            sec.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null), FileSystemRights.FullControl, inherit, PropagationFlags.None, AccessControlType.Allow));
            sec.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null), FileSystemRights.FullControl, inherit, PropagationFlags.None, AccessControlType.Allow));
            di.SetAccessControl(sec);
            // arquivos e pastas que ja existiam: tira regras proprias e passa a herdar so a da pasta
            foreach (var f in di.EnumerateFileSystemInfos("*", SearchOption.AllDirectories))
            {
                try
                {
                    if (f is FileInfo fi)
                    {
                        var fs = new FileSecurity();
                        fs.SetAccessRuleProtection(false, false);
                        fi.SetAccessControl(fs);
                    }
                    else if (f is DirectoryInfo sub)
                    {
                        var ds = new DirectorySecurity();
                        ds.SetAccessRuleProtection(false, false);
                        sub.SetAccessControl(ds);
                    }
                }
                catch (Exception ex)
                {
                    Log.Warn("ACL de " + f.FullName, ex);
                }
            }
            Log.Info("pasta de dados protegida (so Administradores/SYSTEM)");
            return true;
        }
        catch (Exception ex)
        {
            Log.Warn("nao deu para proteger a pasta de dados", ex);
            return false;
        }
    }

    // ---------------------------------------------------------------- modulos do proprio processo

    [DllImport("psapi.dll", SetLastError = true)]
    private static extern bool EnumProcessModulesEx(IntPtr process, [Out] IntPtr[]? modules, int cb, out int needed, uint filter);

    [DllImport("psapi.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern uint GetModuleFileNameExW(IntPtr process, IntPtr module, StringBuilder name, uint size);

    /// <summary>DLLs carregadas no proprio Hidra (pseudo-handle do processo: funciona mesmo com a DACL protegida).</summary>
    public static List<string> OwnModules()
    {
        var list = new List<string>();
        var self = Native.GetCurrentProcess();
        if (!EnumProcessModulesEx(self, null, 0, out var needed, 0x3 /* LIST_MODULES_ALL */) || needed <= 0) return list;
        var mods = new IntPtr[needed / IntPtr.Size + 32];
        if (!EnumProcessModulesEx(self, mods, mods.Length * IntPtr.Size, out needed, 0x3)) return list;
        var sb = new StringBuilder(1024);
        foreach (var m in mods.Take(Math.Min(mods.Length, needed / IntPtr.Size)))
        {
            if (m == IntPtr.Zero) continue;
            sb.Clear();
            if (GetModuleFileNameExW(self, m, sb, (uint)sb.Capacity) > 0) list.Add(sb.ToString());
        }
        return list;
    }

    /// <summary>Pastas do proprio app: a do exe (build comum), a de extracao do single-file e a do runtime.</summary>
    public static List<string> AppDirs()
    {
        var dirs = new List<string>();
        // single-file: o HidraAC.dll nao existe ao lado do exe (vem dentro do pacote)
        var singleFile = !File.Exists(Path.Combine(AppContext.BaseDirectory, "HidraAC.dll"));
        var extractBase = Environment.GetEnvironmentVariable("DOTNET_BUNDLE_EXTRACT_BASE_DIR");
        dirs.Add(Path.Combine(string.IsNullOrWhiteSpace(extractBase) ? Path.Combine(Path.GetTempPath(), ".net") : extractBase, "HidraAC"));
        if (!singleFile)
        {
            dirs.Add(AppContext.BaseDirectory);
            // build que depende do .NET instalado: a raiz do dotnet (runtimes e hostfxr)
            var runtime = RuntimeEnvironment.GetRuntimeDirectory();
            dirs.Add(runtime);
            var root = Directory.GetParent(runtime.TrimEnd('\\'))?.Parent?.Parent?.FullName;
            if (root is not null && File.Exists(Path.Combine(root, "dotnet.exe"))) dirs.Add(root);
        }
        return dirs;
    }
}

/// <summary>Ultima politica salva em %ProgramData%\HidraAC\policy.json (para o --guard saber quais sao os jogos).</summary>
public static class PolicyStore
{
    public static string FilePath { get; set; } = Path.Combine(Log.DataDir, "policy.json");

    public static void Save(Policy p)
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(FilePath)!);
            var tmp = FilePath + ".tmp";
            File.WriteAllText(tmp, Json.Serialize(p));
            File.Move(tmp, FilePath, overwrite: true);
        }
        catch (Exception ex)
        {
            Log.Warn("nao deu para salvar policy.json", ex);
        }
    }

    public static Policy? Load()
    {
        try { return File.Exists(FilePath) ? Policy.Parse(File.ReadAllText(FilePath)) : null; }
        catch { return null; }
    }
}

/// <summary>"HidraAC.exe --guard" (tarefa a cada 1 min): rapido e sem janela.</summary>
public static class Guard
{
    public const string MutexName = @"Local\HidraAC-SingleInstance";

    public static int Run(string[] args)
    {
        try
        {
            var running = Mutex.TryOpenExisting(MutexName, out var m);
            m?.Dispose();
            if (running) return 0;
            var names = Process.GetProcesses().Select(p =>
            {
                try { return p.ProcessName; }
                catch { return ""; }
                finally { p.Dispose(); }
            }).ToList();
            if (!GuardRules.ShouldLaunch(false, PolicyStore.Load(), names)) return 0;
            var psi = new ProcessStartInfo(Environment.ProcessPath!) { UseShellExecute = false };
            foreach (var a in GuardRules.LaunchArgs(args)) psi.ArgumentList.Add(a);
            Process.Start(psi);
            Log.Warn("guarda: o Hidra nao estava rodando com o jogo aberto; reaberto");
            return 0;
        }
        catch (Exception ex)
        {
            Log.Warn("guarda falhou", ex);
            return 0;
        }
    }
}
