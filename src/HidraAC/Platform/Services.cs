using System.Diagnostics;
using System.ServiceProcess;
using HidraAC.Core;
using Microsoft.Win32;

namespace HidraAC.Platform;

public sealed record ServiceState(string Name, string Label, bool Exists, bool Running, string Start)
{
    /// <summary>Ok = existe, esta rodando e nao esta desativado.</summary>
    public bool Ok => Exists && Running && Start != "disabled";

    public ServiceReport ToReport() => new() { Name = Name, Running = Running, Start = Start };
}

public static class ServiceInspector
{
    public static List<ServiceState> Inspect(IEnumerable<RequiredService> required)
    {
        Dictionary<string, ServiceController> all;
        ServiceController[] raw = Array.Empty<ServiceController>();
        try
        {
            raw = ServiceController.GetServices();
            all = raw.GroupBy(s => s.ServiceName, StringComparer.OrdinalIgnoreCase)
                     .ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase);
        }
        catch (Exception ex)
        {
            Log.Warn("nao deu para listar servicos", ex);
            all = new(StringComparer.OrdinalIgnoreCase);
        }

        try
        {
            var result = new List<ServiceState>();
            foreach (var rs in required)
            {
                if (!ServiceDefaults.IsSafeName(rs.Name))
                {
                    result.Add(new ServiceState(rs.Name, rs.Label, false, false, "unknown"));
                    continue;
                }
                var start = ServiceDefaults.StartName(ReadStart(rs.Name));
                if (!all.TryGetValue(rs.Name, out var sc))
                {
                    result.Add(new ServiceState(rs.Name, rs.Label, false, false, start));
                    continue;
                }
                bool running;
                try { running = sc.Status == ServiceControllerStatus.Running; }
                catch { running = false; }
                if (start == "unknown")
                {
                    try
                    {
                        start = sc.StartType switch
                        {
                            ServiceStartMode.Automatic or ServiceStartMode.Boot or ServiceStartMode.System => "auto",
                            ServiceStartMode.Manual => "manual",
                            ServiceStartMode.Disabled => "disabled",
                            _ => "unknown",
                        };
                    }
                    catch
                    {
                        // fica unknown
                    }
                }
                result.Add(new ServiceState(rs.Name, rs.Label, true, running, start));
            }
            return result;
        }
        finally
        {
            foreach (var s in raw) s.Dispose();
        }
    }

    private static int? ReadStart(string name)
    {
        try
        {
            using var hklm = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
            using var key = hklm.OpenSubKey($@"SYSTEM\CurrentControlSet\Services\{name}");
            return key?.GetValue("Start") is int v ? v : null;
        }
        catch
        {
            return null;
        }
    }
}

/// <summary>Botao "Ativar servicos obrigatorios": coloca o tipo de inicio normal e liga. Precisa de admin.</summary>
public static class ServiceFixer
{
    public static List<string> FixAll(IEnumerable<RequiredService> required)
    {
        var lines = new List<string>();
        foreach (var st in ServiceInspector.Inspect(required))
        {
            try
            {
                lines.Add(Fix(st));
            }
            catch (Exception ex)
            {
                Log.Warn("ativar servico " + st.Name, ex);
                lines.Add($"✗ {st.Label}: não deu ({ex.Message})");
            }
        }
        return lines;
    }

    private static string Fix(ServiceState st)
    {
        if (!ServiceDefaults.IsSafeName(st.Name)) return $"✗ {st.Label}: nome inválido";
        if (!st.Exists) return $"✗ {st.Label}: não existe neste Windows";
        if (st.Ok) return $"✓ {st.Label}: já estava ligado";

        var desired = ServiceDefaults.NormalStartFor(st.Name);
        var (code, output) = RunSc($"config {st.Name} start= {desired}");
        if (code != 0)
        {
            Log.Warn($"sc config {st.Name} saiu {code}: {output}");
            return $"✗ {st.Label}: não deu para mudar (código {code})";
        }

        using var sc = new ServiceController(st.Name);
        sc.Refresh();
        if (sc.Status != ServiceControllerStatus.Running)
        {
            if (sc.Status is not ServiceControllerStatus.StartPending) sc.Start();
            sc.WaitForStatus(ServiceControllerStatus.Running, TimeSpan.FromSeconds(15));
        }
        Log.Info($"servico {st.Name} ativado ({desired})");
        return $"✓ {st.Label}: ligado";
    }

    private static (int Code, string Output) RunSc(string args)
    {
        var psi = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "sc.exe"), args)
        {
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
        };
        using var p = Process.Start(psi) ?? throw new InvalidOperationException("sc.exe não abriu");
        var outTask = p.StandardOutput.ReadToEndAsync();
        var errTask = p.StandardError.ReadToEndAsync();
        if (!p.WaitForExit(15000))
        {
            try { p.Kill(); } catch { /* ignora */ }
            return (-1, "timeout");
        }
        return (p.ExitCode, (outTask.Result + errTask.Result).Trim());
    }
}
