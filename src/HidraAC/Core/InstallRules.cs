namespace HidraAC.Core;

public enum InstallAction
{
    /// <summary>Segue rodando daqui (ja instalado, sem admin, build de teste ou build nao single-file).</summary>
    RunHere,
    /// <summary>Copia este exe para %ProgramFiles%\HidraAC e relanca de la.</summary>
    CopyAndRelaunch,
    /// <summary>Ja tem um igual ou mais novo instalado: relanca o instalado.</summary>
    RelaunchInstalled,
}

/// <summary>
/// Instalacao (rodada 12): na primeira execucao elevada o exe vai para %ProgramFiles%\HidraAC\HidraAC.exe (pasta que
/// so administrador altera) e as tarefas apontam para la. Rodar de Downloads deixava o exe e as DLLs ao lado dele
/// trocaveis por qualquer usuario.
/// </summary>
public static class InstallRules
{
    public const string DirName = "HidraAC";
    public const string ExeName = "HidraAC.exe";

    public static string InstalledExe(string programFiles) => Path.Combine(programFiles, DirName, ExeName);

    /// <summary>Lancador nativo (launcher/launcher.c): limpa o ambiente do .NET e abre o HidraAC.exe da mesma pasta.</summary>
    public const string LauncherName = "HidraAC-Iniciar.exe";

    /// <summary>Lancador ao lado do exe: "C:\Program Files\HidraAC\HidraAC-Iniciar.exe".</summary>
    public static string LauncherPath(string exe) => Path.Combine(Path.GetDirectoryName(Path.GetFullPath(exe))!, LauncherName);

    /// <summary>
    /// O que as tarefas agendadas abrem (seguranca, 2026-12-06): o lancador quando ele esta ao lado do exe instalado
    /// (o processo elevado ja nasce sem CORECLR_*/DOTNET_*: o profiler do .NET nunca carrega); senao o exe, como antes
    /// (pacote sem lancador). Build de teste: sempre o exe.
    /// </summary>
    public static string TaskCommand(string exe, bool launcherReady, bool testBuild)
        => launcherReady && !testBuild ? LauncherPath(exe) : exe;

    public static InstallAction Decide(string currentExe, string installedExe, bool isAdmin, bool testBuild, bool singleFile,
        bool installedExists, Version? current, Version? installed, Func<bool> sameContent)
    {
        if (!isAdmin || testBuild || !singleFile || string.IsNullOrWhiteSpace(currentExe)) return InstallAction.RunHere;
        if (string.Equals(Path.GetFullPath(currentExe), Path.GetFullPath(installedExe), StringComparison.OrdinalIgnoreCase)) return InstallAction.RunHere;
        if (!installedExists || installed is null) return InstallAction.CopyAndRelaunch;
        if (current is null) return InstallAction.RelaunchInstalled;
        if (current > installed) return InstallAction.CopyAndRelaunch;
        if (current < installed) return InstallAction.RelaunchInstalled; // nunca rebaixa a versao instalada
        return sameContent() ? InstallAction.RelaunchInstalled : InstallAction.CopyAndRelaunch;
    }

    /// <summary>
    /// As tarefas agendadas (elevadas, a "Guarda" a cada 1 min) so podem apontar para o exe instalado em Arquivos de
    /// Programas; exe solto em Downloads e trocavel por qualquer usuario (seguranca, 2026-12-06). Build de teste: qualquer um.
    /// </summary>
    public static bool TaskTargetOk(string? exe, string installedExe, bool testBuild)
    {
        if (testBuild) return true;
        if (string.IsNullOrWhiteSpace(exe) || string.IsNullOrWhiteSpace(installedExe)) return false;
        try { return string.Equals(Path.GetFullPath(exe), Path.GetFullPath(installedExe), StringComparison.OrdinalIgnoreCase); }
        catch { return false; }
    }
}

public enum DataDirAction
{
    /// <summary>Pasta existe e nao e link: usa (e, elevado, acerta dono/ACL).</summary>
    Use,
    /// <summary>Nao existe e esta elevado (ou e o build de teste): cria com dono Administradores e ACL protegida.</summary>
    Create,
    /// <summary>Nao usa: e reparse point (junction/symlink) ou nao existe e nao esta elevado.</summary>
    Refuse,
    /// <summary>
    /// Existe com dono que nao e Administradores/SYSTEM e esta elevado: alguem sem admin criou antes (o Hidra so cria
    /// elevado). Move para HidraAC.suspeita-&lt;ticks&gt; e cria de novo com dono Administradores e ACL protegida.
    /// </summary>
    Quarantine,
}

/// <summary>
/// %ProgramData%\HidraAC (rodada 12): so criada elevado (senao o usuario comum vira dono dela e muda a ACL depois);
/// pasta que e reparse point (junction para outro lugar) e recusada.
/// </summary>
public static class DataDirRules
{
    /// <param name="trustedOwner">dono da pasta que ja existe e Administradores/SYSTEM (ver <see cref="IsTrustedOwner"/>).</param>
    public static DataDirAction Decide(bool exists, bool isReparsePoint, bool elevated, bool testBuild, bool trustedOwner = true)
    {
        if (exists)
        {
            if (isReparsePoint) return DataDirAction.Refuse;
            return elevated && !trustedOwner ? DataDirAction.Quarantine : DataDirAction.Use;
        }
        return elevated || testBuild ? DataDirAction.Create : DataDirAction.Refuse;
    }

    /// <summary>Dono aceito para a pasta de dados: Administradores (S-1-5-32-544) ou SYSTEM (S-1-5-18). Desconhecido = nao.</summary>
    public static bool IsTrustedOwner(string? sid)
        => sid is "S-1-5-32-544" or "S-1-5-18";

    /// <summary>
    /// Conferencia depois de criar (seguranca, 2026-12-06): criar uma pasta que ja existe nao faz nada (nem aplica a
    /// ACL), entao um usuario comum que recriou a pasta logo depois da quarentena (ou antes do Create) ganharia a
    /// corrida. Elevado, a pasta so serve se nao for link e o dono for Administradores/SYSTEM; link nunca serve.
    /// </summary>
    public static bool CreatedOk(bool elevated, bool isReparsePoint, string? ownerSid)
        => !isReparsePoint && (!elevated || IsTrustedOwner(ownerSid));

    /// <summary>Para onde vai a pasta plantada: "C:\ProgramData\HidraAC" -> "C:\ProgramData\HidraAC.suspeita-&lt;ticks&gt;".</summary>
    public static string QuarantinePath(string root, long ticks)
        => Path.GetFullPath(root).TrimEnd('\\') + ".suspeita-" + ticks.ToString(System.Globalization.CultureInfo.InvariantCulture);

    /// <summary>'path' fica dentro de 'root' (ou e ela)?</summary>
    public static bool IsUnder(string path, string root)
    {
        if (string.IsNullOrWhiteSpace(path) || string.IsNullOrWhiteSpace(root)) return false;
        var p = Path.GetFullPath(path).TrimEnd('\\');
        var r = Path.GetFullPath(root).TrimEnd('\\');
        return p.Equals(r, StringComparison.OrdinalIgnoreCase) || p.StartsWith(r + "\\", StringComparison.OrdinalIgnoreCase);
    }
}
