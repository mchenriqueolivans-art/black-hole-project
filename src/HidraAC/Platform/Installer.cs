using System.Diagnostics;
using HidraAC.Core;

namespace HidraAC.Platform;

/// <summary>
/// Primeira execucao elevada (rodada 12): copia o exe para %ProgramFiles%\HidraAC\HidraAC.exe e relanca de la. As
/// tarefas agendadas apontam para Environment.ProcessPath, entao passam a usar o exe instalado.
/// </summary>
public static class Installer
{
    public static string InstalledExe
        => InstallRules.InstalledExe(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles));

    private static Version? VersionOf(string path)
    {
        try
        {
            var v = FileVersionInfo.GetVersionInfo(path).FileVersion;
            return Version.TryParse(v, out var parsed) ? parsed : null;
        }
        catch
        {
            return null;
        }
    }

    /// <summary>
    /// null = segue rodando daqui; senao o codigo de saida (relancou o instalado). 'mutex' e solto antes de relancar
    /// para o instalado conseguir abrir.
    /// </summary>
    public static int? Run(string[] args, Mutex mutex)
    {
        try
        {
            var current = Environment.ProcessPath ?? "";
            var target = InstalledExe;
            var singleFile = BuildInfo.SingleFile; // constante do build; um HidraAC.dll ao lado do exe nao muda o modo
            var exists = File.Exists(target);
            var action = InstallRules.Decide(current, target, SystemProbe.IsAdmin(), BuildInfo.TestManifest, singleFile,
                exists, VersionOf(current), exists ? VersionOf(target) : null,
                () => string.Equals(SystemProbe.Sha256File(current), SystemProbe.Sha256File(target), StringComparison.OrdinalIgnoreCase));
            if (action == InstallAction.RunHere) return null;

            if (action == InstallAction.CopyAndRelaunch && !Copy(current, target))
            {
                if (!exists) return null; // nao deu para instalar: segue daqui mesmo
                Log.Warn("instalacao: nao deu para atualizar o exe instalado; usando o que ja esta la");
            }

            // Solta E fecha: com o handle aberto o instalado acharia que ja existe um Hidra rodando.
            try { mutex.ReleaseMutex(); }
            catch (ApplicationException) { /* nao era dono */ }
            mutex.Dispose();
            var psi = new ProcessStartInfo(target) { UseShellExecute = false, WorkingDirectory = Path.GetDirectoryName(target)! };
            foreach (var a in UpdateRules.InstalledArgs(args)) psi.ArgumentList.Add(a);
            Process.Start(psi);
            Log.Info($"relancado de {target}");
            return 0;
        }
        catch (Exception ex)
        {
            Log.Warn("instalacao em Arquivos de Programas falhou; segue daqui", ex);
            return null;
        }
    }

    private static bool Copy(string from, string to)
    {
        var dir = Path.GetDirectoryName(to)!;
        for (var attempt = 0; attempt < 3; attempt++)
        {
            try
            {
                Directory.CreateDirectory(dir); // Arquivos de Programas: so administrador grava
                if (DataDirGuard.IsReparsePoint(dir))
                {
                    Log.Warn($"instalacao recusada: {dir} e um link");
                    return false;
                }
                var tmp = to + ".novo";
                File.Copy(from, tmp, overwrite: true);
                File.Move(tmp, to, overwrite: true);
                Log.Info($"instalado em {to}");
                return true;
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                Log.Warn($"instalacao: tentativa {attempt + 1} falhou", ex);
                Thread.Sleep(700); // a guarda pode estar com o exe aberto por um instante
            }
        }
        return false;
    }
}
