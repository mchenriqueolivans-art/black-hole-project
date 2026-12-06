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

    /// <summary>SID do dono da pasta (null = nao deu para ler).</summary>
    public static string? OwnerSid(string path)
    {
        try { return new DirectoryInfo(path).GetAccessControl(AccessControlSections.Owner).GetOwner(typeof(SecurityIdentifier))?.Value; }
        catch { return null; }
    }

    /// <summary>Tira do caminho a pasta plantada (HidraAC.suspeita-&lt;ticks&gt;). Devolve o novo caminho ou null.</summary>
    public static string? MoveAside(string root, long ticks)
    {
        var dest = DataDirRules.QuarantinePath(root, ticks);
        try
        {
            Directory.Move(root, dest);
            return dest;
        }
        catch (Exception ex)
        {
            Log.Warn($"pasta de dados {root} com dono suspeito e nao deu para tirar do caminho: nao usada", ex);
            return null;
        }
    }

    /// <summary>ACL para o que ja existia dentro da pasta: dono Administradores e volta a herdar so a da pasta.</summary>
    public static FileSystemSecurity ChildAcl(bool isDirectory)
    {
        FileSystemSecurity sec = isDirectory ? new DirectorySecurity() : new FileSecurity();
        sec.SetOwner(new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null));
        sec.SetAccessRuleProtection(false, false);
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
            var reparse = exists && IsReparsePoint(root);
            // so elevado da para corrigir: pasta que ja existia com outro dono foi plantada por usuario comum
            var trusted = !exists || reparse || !elevated || DataDirRules.IsTrustedOwner(OwnerSid(root));
            switch (DataDirRules.Decide(exists, reparse, elevated, BuildInfo.TestManifest, trusted))
            {
                case DataDirAction.Refuse:
                    Log.Warn(exists ? $"pasta de dados recusada: {root} e um link (reparse point)" : "pasta de dados nao existe e o app nao esta elevado: nao cria");
                    return false;
                case DataDirAction.Quarantine:
                    var aside = MoveAside(root, DateTime.UtcNow.Ticks);
                    if (aside is null) return false;
                    Log.Warn($"pasta de dados {root} tinha dono que nao e Administradores/SYSTEM: movida para {aside} e criada de novo");
                    goto case DataDirAction.Create;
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
