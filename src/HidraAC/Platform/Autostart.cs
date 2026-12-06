using System.Diagnostics;
using System.Security.Principal;
using System.Text;
using HidraAC.Core;

namespace HidraAC.Platform;

/// <summary>Cria/atualiza/apaga a tarefa agendada "Hidra AC" com o schtasks.exe. Precisa de admin.</summary>
public static class Autostart
{
    /// <summary>
    /// Garante as duas tarefas apontando para o exe atual: "Hidra AC" (no logon) e "Hidra AC Guarda" (a cada 1 min,
    /// --guard). Devolve null se ok, ou o motivo da falha.
    /// </summary>
    public static string? Ensure(Uri server)
    {
        var exe = Environment.ProcessPath;
        if (string.IsNullOrEmpty(exe)) return "caminho do app desconhecido";
        if (!InstallRules.TaskTargetOk(exe, Installer.InstalledExe, BuildInfo.TestManifest))
        {
            Log.Warn($"tarefas nao criadas: {exe} nao e o exe instalado em Arquivos de Programas");
            return "o Hidra não está instalado em Arquivos de Programas";
        }
        var args = AutostartTask.ActionArguments(server);
        // Lancador nativo ao lado do exe instalado: o Hidra elevado ja nasce sem CORECLR_*/DOTNET_* (profiler do .NET
        // carrega antes do Main). Sem lancador, abre o exe como antes. Tarefa antiga com o outro comando e recriada.
        var launcher = BuildInfo.TestManifest ? null : Launcher.Prepare(exe);
        var command = InstallRules.TaskCommand(exe, launcher is not null, BuildInfo.TestManifest);
        string user;
        using (var id = WindowsIdentity.GetCurrent()) user = id.Name;
        return EnsureTask(AutostartTask.TaskName, command, args, () => AutostartTask.BuildXml(command, args, user))
               ?? EnsureTask(AutostartTask.GuardTaskName, command, (args + " --guard").Trim(),
                   () => AutostartTask.BuildGuardXml(command, args, user, DateTime.Now.AddMinutes(1)));
    }

    private static string? EnsureTask(string name, string exe, string expectedArgs, Func<string> xml)
    {
        var (qCode, qOut) = RunSchtasks(AutostartTask.QueryArgs(name));
        if (qCode == 0 && !AutostartTask.NeedsUpdate(qOut, exe, expectedArgs)) return null;
        // XML na pasta de dados (so Administradores gravam), nunca no %TEMP% do usuario (trocavel entre gravar e o schtasks ler).
        var xmlPath = Path.Combine(Log.DataDir, $"tarefa-{Guid.NewGuid():N}.xml");
        try
        {
            DataDirGuard.EnsureFor(xmlPath);
            File.WriteAllText(xmlPath, xml(), Encoding.Unicode);
            var (code, output) = RunSchtasks(AutostartTask.CreateArgs(xmlPath, name));
            if (code != 0)
            {
                Log.Warn($"schtasks /Create \"{name}\" saiu {code}: {output}");
                return $"não deu para criar a tarefa (código {code})";
            }
            Log.Info($"tarefa \"{name}\" criada/atualizada para {exe} {expectedArgs}");
            return null;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            Log.Warn($"tarefa \"{name}\": XML nao gravado", ex);
            return "não deu para criar a tarefa (pasta de dados)";
        }
        finally
        {
            try { File.Delete(xmlPath); } catch { /* ignora */ }
        }
    }

    public static void Remove()
    {
        foreach (var name in new[] { AutostartTask.TaskName, AutostartTask.GuardTaskName })
        {
            var (code, output) = RunSchtasks(AutostartTask.DeleteArgs(name));
            if (code == 0) Log.Info($"tarefa \"{name}\" apagada");
            else Log.Info($"tarefa \"{name}\" nao apagada ({code}): {output}");
        }
    }

    private static (int Code, string Output) RunSchtasks(IReadOnlyList<string> args)
    {
        try
        {
            var psi = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "schtasks.exe"))
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
            };
            foreach (var a in args) psi.ArgumentList.Add(a);
            using var p = Process.Start(psi) ?? throw new InvalidOperationException("schtasks.exe não abriu");
            var outTask = p.StandardOutput.ReadToEndAsync();
            var errTask = p.StandardError.ReadToEndAsync();
            if (!p.WaitForExit(15000))
            {
                try { p.Kill(); } catch { /* ignora */ }
                return (-1, "timeout");
            }
            return (p.ExitCode, (outTask.Result + errTask.Result).Trim());
        }
        catch (Exception ex)
        {
            Log.Warn("schtasks falhou", ex);
            return (-1, ex.Message);
        }
    }
}
