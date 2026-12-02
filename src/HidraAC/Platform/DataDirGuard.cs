using System.Security.AccessControl;
using System.Security.Principal;
using HidraAC.Core;

namespace HidraAC.Platform;

/// <summary>
/// %ProgramData%\HidraAC (rodada 12): criada so elevada, com dono Administradores e ACL protegida (SYSTEM e
/// Administradores); pasta (ou subpasta) que e reparse point e recusada. Quem grava ali passa por EnsureFor.
/// </summary>
public static class DataDirGuard
{
    private static readonly object Lock = new();
    private static bool _ready;

    public static string Root => Log.DataDir;

    public static bool IsReparsePoint(string path)
    {
        try { return (File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0; }
        catch { return false; }
    }

    /// <summary>DACL protegida (sem heranca do ProgramData) e dono = Administradores.</summary>
    public static DirectorySecurity SecureAcl()
    {
        var sec = new DirectorySecurity();
        var admins = new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null);
        sec.SetOwner(admins);
        sec.SetAccessRuleProtection(isProtected: true, preserveInheritance: false);
        var inherit = InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit;
        sec.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null), FileSystemRights.FullControl, inherit, PropagationFlags.None, AccessControlType.Allow));
        sec.AddAccessRule(new FileSystemAccessRule(admins, FileSystemRights.FullControl, inherit, PropagationFlags.None, AccessControlType.Allow));
        return sec;
    }

    /// <summary>Garante a pasta de dados. true = pode gravar nela.</summary>
    public static bool Ensure()
    {
        lock (Lock)
        {
            var root = Root;
            var exists = Directory.Exists(root);
            if (_ready && exists && !IsReparsePoint(root)) return true;
            var elevated = SystemProbe.IsAdmin();
            switch (DataDirRules.Decide(exists, exists && IsReparsePoint(root), elevated, BuildInfo.TestManifest))
            {
                case DataDirAction.Refuse:
                    Log.Warn(exists ? $"pasta de dados recusada: {root} e um link (reparse point)" : "pasta de dados nao existe e o app nao esta elevado: nao cria");
                    return false;
                case DataDirAction.Create:
                    try
                    {
                        if (elevated) new DirectoryInfo(root).Create(SecureAcl()); // ja nasce com dono Administradores
                        else Directory.CreateDirectory(root); // so o build de teste
                    }
                    catch (Exception ex)
                    {
                        Log.Warn("nao deu para criar a pasta de dados", ex);
                        return false;
                    }
                    break;
            }
            _ready = true;
            return true;
        }
    }

    /// <summary>
    /// Antes de gravar 'filePath': se fica dentro da pasta de dados, ela tem que estar segura (senao IOException);
    /// subpasta que e link tambem e recusada. Fora dela (testes): so cria a pasta.
    /// </summary>
    public static void EnsureFor(string filePath)
    {
        var dir = Path.GetDirectoryName(Path.GetFullPath(filePath))!;
        var inside = DataDirRules.IsUnder(dir, Root);
        if (inside && !Ensure()) throw new IOException("pasta de dados do Hidra recusada (link ou sem administrador)");
        Directory.CreateDirectory(dir);
        if (inside && IsReparsePoint(dir)) throw new IOException($"pasta {dir} e um link (reparse point): recusada");
    }

    /// <summary>Pasta do log: a de dados quando segura; senao %LOCALAPPDATA%\HidraAC\logs (antes de elevar).</summary>
    public static string LogDir()
    {
        if ((SystemProbe.IsAdmin() || BuildInfo.TestManifest) && Ensure())
        {
            var logs = Path.Combine(Root, "logs");
            if (!Directory.Exists(logs) || !IsReparsePoint(logs)) return logs;
        }
        return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "HidraAC", "logs");
    }
}
