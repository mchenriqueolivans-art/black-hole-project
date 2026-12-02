using System.Diagnostics;
using System.Security.Principal;
using System.Text;
using HidraAC.Core;

namespace HidraAC.Platform;

/// <summary>Cria/atualiza/apaga a tarefa agendada "Hidra AC" com o schtasks.exe. Precisa de admin.</summary>
public static class Autostart
{
    /// <summary>Garante a tarefa apontando para o exe atual. Devolve null se ok, ou o motivo da falha.</summary>
    public static string? Ensure(Uri server)
    {
        var exe = Environment.ProcessPath;
        if (string.IsNullOrEmpty(exe)) return "caminho do app desconhecido";
        var args = AutostartTask.ActionArguments(server);
        var (qCode, qOut) = RunSchtasks(AutostartTask.QueryArgs());
        if (qCode == 0 && !AutostartTask.NeedsUpdate(qOut, exe, args)) return null;

        string user;
        using (var id = WindowsIdentity.GetCurrent()) user = id.Name;
        var xmlPath = Path.Combine(Path.GetTempPath(), $"hidra-tarefa-{Guid.NewGuid():N}.xml");
        try
        {
            File.WriteAllText(xmlPath, AutostartTask.BuildXml(exe, args, user), Encoding.Unicode);
            var (code, output) = RunSchtasks(AutostartTask.CreateArgs(xmlPath));
            if (code != 0)
            {
                Log.Warn($"schtasks /Create saiu {code}: {output}");
                return $"não deu para criar a tarefa (código {code})";
            }
            Log.Info($"tarefa \"{AutostartTask.TaskName}\" criada/atualizada para {exe} {args}");
            return null;
        }
        finally
        {
            try { File.Delete(xmlPath); } catch { /* ignora */ }
        }
    }

    public static void Remove()
    {
        var (code, output) = RunSchtasks(AutostartTask.DeleteArgs());
        if (code == 0) Log.Info($"tarefa \"{AutostartTask.TaskName}\" apagada");
        else Log.Info($"tarefa \"{AutostartTask.TaskName}\" nao apagada ({code}): {output}");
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
