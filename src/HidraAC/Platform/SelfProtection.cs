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

    /// <summary>
    /// Pasta de dados so para Administradores e SYSTEM, herdando para tudo dentro, com dono = Administradores (um
    /// usuario comum que criou a pasta antes deixa de ser dono e de poder mudar a ACL). Link (reparse point) e
    /// recusado. Precisa de admin.
    /// </summary>
    public static bool ProtectDataDir(string? dir = null)
    {
        dir ??= Log.DataDir;
        try
        {
            if (dir.Equals(Log.DataDir, StringComparison.OrdinalIgnoreCase) && !DataDirGuard.Ensure()) return false;
            Directory.CreateDirectory(dir);
            if (DataDirGuard.IsReparsePoint(dir))
            {
                Log.Warn($"pasta de dados {dir} e um link (reparse point): nao protegida nem usada");
                return false;
            }
            var di = new DirectoryInfo(dir);
            di.SetAccessControl(DataDirGuard.SecureAcl()); // dono Administradores + DACL protegida
            // arquivos e pastas que ja existiam: dono Administradores (dono antigo nao muda mais a ACL), tira regras
            // proprias e passa a herdar so a da pasta; nunca segue link (junction dentro da pasta apontando para fora)
            var walk = new System.IO.EnumerationOptions { RecurseSubdirectories = true, AttributesToSkip = FileAttributes.ReparsePoint, IgnoreInaccessible = true };
            foreach (var f in di.EnumerateFileSystemInfos("*", walk))
            {
                try
                {
                    if (f is FileInfo fi) fi.SetAccessControl((FileSecurity)DataDirGuard.ChildAcl(isDirectory: false));
                    else if (f is DirectoryInfo sub) sub.SetAccessControl((DirectorySecurity)DataDirGuard.ChildAcl(isDirectory: true));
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

    /// <summary>
    /// Pastas do proprio app que nao contam no SELF_TAMPER. Single-file (1.6.0): NADA e extraido (sem
    /// IncludeNativeLibrariesForSelfExtract), entao %TEMP%\.net\HidraAC nao e isenta: DLL de la no Hidra e estranha.
    /// Build comum (testes): a do runtime e a pasta do exe so quando e a instalada (ou o build de teste).
    /// Single-file vem da constante do build (HIDRA_SINGLE_FILE), nunca de um HidraAC.dll ao lado do exe (seguranca,
    /// 2026-12-06: um HidraAC.dll vazio em Downloads isentava a pasta e o version.dll plantado ali).
    /// </summary>
    public static List<string> AppDirs()
    {
        var dirs = new List<string>();
        var singleFile = BuildInfo.SingleFile;
        if (!singleFile)
        {
            if (SelfModuleRules.ExemptExeDir(singleFile, BuildInfo.TestManifest, AppContext.BaseDirectory, Path.GetDirectoryName(Installer.InstalledExe) ?? ""))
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
            DataDirGuard.EnsureFor(FilePath);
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
            RuntimeEnvGuard.StripRuntimeVars(psi); // o Hidra reaberto nunca herda profiler/startup hook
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

/// <summary>
/// Seguranca (2026-12-06): Hidra elevado (inclusive o --guard da tarefa) com variavel do .NET que carrega codigo
/// (profiler, startup hook...) nao segue: reabre sem elas e sai. Segunda camada: o profiler carrega antes do Main,
/// quem impede de verdade e o lancador nativo (<see cref="Launcher"/>). Regras em <see cref="RuntimeEnvRules"/>.
/// </summary>
public static class RuntimeEnvGuard
{
    /// <summary>Chamado no comeco do Main. null = segue; senao o codigo de saida.</summary>
    public static int? Enforce(string[] args)
    {
        List<string> bad;
        try { bad = RuntimeEnvRules.Tampering(Environment.GetEnvironmentVariables()); }
        catch { return null; }
        switch (RuntimeEnvRules.Decide(SystemProbe.IsAdmin(), bad.Count > 0, RuntimeEnvRules.HasCleanFlag(args)))
        {
            case RuntimeEnvAction.Continue:
                return null;
            case RuntimeEnvAction.Exit:
                Log.Warn("ambiente do .NET adulterado mesmo depois de reabrir limpo (" + string.Join(", ", bad) + "); fecha sem rodar como administrador");
                return 4;
        }
        Log.Warn("ambiente do .NET adulterado (" + string.Join(", ", bad) + "); reabrindo o Hidra sem essas variaveis");
        try
        {
            var psi = new ProcessStartInfo(Environment.ProcessPath!) { UseShellExecute = false };
            StripRuntimeVars(psi);
            foreach (var a in RuntimeEnvRules.CleanArgs(args)) psi.ArgumentList.Add(a);
            Process.Start(psi);
            return 0;
        }
        catch (Exception ex)
        {
            Log.Warn("nao deu para reabrir o Hidra sem as variaveis; fecha", ex);
            return 4;
        }
    }

    /// <summary>Tira do processo filho toda variavel do runtime .NET (CORECLR_, COR_PROFILER, DOTNET_, COMPlus_).</summary>
    public static void StripRuntimeVars(ProcessStartInfo psi)
    {
        foreach (var key in psi.Environment.Keys.Where(RuntimeEnvRules.ShouldStrip).ToList()) psi.Environment.Remove(key);
    }

    /// <summary>Variaveis adulteradas no processo, no ambiente do usuario (HKCU) e no da maquina (HKLM).</summary>
    public static List<string> SuspiciousEverywhere()
    {
        var all = new List<string>();
        foreach (var target in new[] { EnvironmentVariableTarget.Process, EnvironmentVariableTarget.User, EnvironmentVariableTarget.Machine })
        {
            try { all.AddRange(RuntimeEnvRules.Tampering(Environment.GetEnvironmentVariables(target))); }
            catch { /* sem acesso: ignora */ }
        }
        return all.Distinct(StringComparer.OrdinalIgnoreCase).OrderBy(n => n, StringComparer.OrdinalIgnoreCase).ToList();
    }

    /// <summary>Este processo foi reaberto limpo por causa de variavel adulterada?</summary>
    public static bool StartedClean()
    {
        try { return RuntimeEnvRules.HasCleanFlag(Environment.GetCommandLineArgs().Skip(1)); }
        catch { return false; }
    }
}
