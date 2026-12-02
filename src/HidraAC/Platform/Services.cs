using System.Diagnostics;
using System.ServiceProcess;
using HidraAC.Core;
using Microsoft.Win32;

namespace HidraAC.Platform;

public sealed record ServiceState(string Name, string Label, bool Exists, bool Running, string Start)
{
    /// <summary>Nome real no Windows (difere de Name quando a politica usa curinga, ex.: CDPUserSvc_*).</summary>
    public string ActualName { get; init; } = "";
    /// <summary>PID do processo do servico (0 = parado, driver ou desconhecido).</summary>
    public int Pid { get; init; }
    public bool IsDriver { get; init; }
    /// <summary>Severidade da politica (v1.1); null = regra da v1.</summary>
    public string? Severity { get; init; }

    /// <summary>Ok = existe, esta rodando e nao esta desativado.</summary>
    public bool Ok => Exists && Running && Start != "disabled";

    public RequiredService Policy => new() { Name = Name, Label = Label, Severity = Severity };

    public ServiceReport ToReport() => new() { Name = Name, Running = Running, Start = Start };
}

public static class ServiceInspector
{
    /// <summary>Le estado, tipo de inicio e PID. Aceita servicos Win32 e drivers (ex.: bam) e nomes com "*" no fim.</summary>
    public static List<ServiceState> Inspect(IEnumerable<RequiredService> required)
    {
        var raw = new List<(ServiceController Sc, bool Driver)>();
        try { raw.AddRange(ServiceController.GetServices().Select(s => (s, false))); }
        catch (Exception ex)
        {
            // Sem a lista nao da para dizer "nao existe": a varredura nao acusa servico nenhum desta vez.
            throw new ServiceListUnavailableException("nao deu para listar servicos", ex);
        }
        if (raw.Count == 0) throw new ServiceListUnavailableException("lista de servicos vazia", null);
        try { raw.AddRange(ServiceController.GetDevices().Select(s => (s, true))); }
        catch (Exception ex) { throw new ServiceListUnavailableException("nao deu para listar drivers", ex); }

        try
        {
            var result = new List<ServiceState>();
            foreach (var rs in required)
            {
                if (!ServiceDefaults.IsSafeName(rs.Name))
                {
                    result.Add(new ServiceState(rs.Name, rs.Label, false, false, "unknown") { Severity = rs.Severity });
                    continue;
                }

                var candidates = raw.Where(r => ServiceRules.NameMatches(rs.Name, r.Sc.ServiceName)).ToList();
                (ServiceController Sc, bool Driver)? hit = candidates.Count == 0 ? null
                    : candidates.OrderByDescending(c => SafeStatus(c.Sc) == ServiceControllerStatus.Running).First();
                var actual = hit?.Sc.ServiceName ?? rs.Name.TrimEnd('*');
                var start = ServiceDefaults.StartName(ReadStart(actual));
                if (hit is null)
                {
                    result.Add(new ServiceState(rs.Name, rs.Label, false, false, start) { ActualName = actual, Severity = rs.Severity });
                    continue;
                }

                var sc = hit.Value.Sc;
                var running = SafeStatus(sc) == ServiceControllerStatus.Running;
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
                var pid = running && !hit.Value.Driver ? QueryPid(actual) : 0;
                result.Add(new ServiceState(rs.Name, rs.Label, true, running, start)
                {
                    ActualName = actual,
                    Pid = pid,
                    IsDriver = hit.Value.Driver,
                    Severity = rs.Severity,
                });
            }
            return result;
        }
        finally
        {
            foreach (var (s, _) in raw) s.Dispose();
        }
    }

    private static ServiceControllerStatus? SafeStatus(ServiceController sc)
    {
        try { return sc.Status; }
        catch { return null; }
    }

    /// <summary>PID via QueryServiceStatusEx (so precisa de SERVICE_QUERY_STATUS, funciona sem admin).</summary>
    public static int QueryPid(string serviceName)
    {
        var scm = Native.OpenSCManagerW(null, null, Native.SC_MANAGER_CONNECT);
        if (scm == IntPtr.Zero) return 0;
        try
        {
            var svc = Native.OpenServiceW(scm, serviceName, Native.SERVICE_QUERY_STATUS);
            if (svc == IntPtr.Zero) return 0;
            try
            {
                var buf = new byte[64]; // SERVICE_STATUS_PROCESS = 36 bytes
                if (!Native.QueryServiceStatusEx(svc, Native.SC_STATUS_PROCESS_INFO, buf, buf.Length, out _)) return 0;
                return BitConverter.ToInt32(buf, 28); // dwProcessId
            }
            finally
            {
                Native.CloseServiceHandle(svc);
            }
        }
        finally
        {
            Native.CloseServiceHandle(scm);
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
/// <summary>Resultado de religar um servico.</summary>
public sealed record FixResult(string Name, string Label, bool Ok, bool AlreadyOn, string Message);

/// <summary>Religa servicos: tipo de inicio normal (sc.exe config) + start, esperando o Running. Precisa de admin.</summary>
public static class ServiceFixer
{
    /// <summary>Botao "Ativar servicos obrigatorios": linhas para a tela (nomes curtos).</summary>
    public static List<string> FixAll(IEnumerable<RequiredService> required)
        => ServiceInspector.Inspect(required)
            .Select(st => FixOne(st, TimeSpan.FromSeconds(15)))
            .Select(r => r.Ok
                ? $"✓ {ServiceDefaults.ShortName(r.Name)}: {(r.AlreadyOn ? "já estava ligado" : "ligado")}"
                : $"✗ {ServiceDefaults.ShortName(r.Name)}: {r.Message}")
            .ToList();

    /// <summary>Nunca lanca excecao; o motivo da falha vai em Message.</summary>
    public static FixResult FixOne(ServiceState st, TimeSpan wait)
    {
        try
        {
            if (!ServiceDefaults.IsSafeName(st.ActualName) || st.ActualName.Contains('*'))
                return new FixResult(st.Name, st.Label, false, false, "nome inválido");
            // So os 8 servicos obrigatorios conhecidos: a politica nunca faz o Hidra mexer em outro servico do Windows.
            if (!ServiceDefaults.CanAutoFix(st.ActualName))
                return new FixResult(st.Name, st.Label, false, false, "fora da lista de serviços que o Hidra liga");
            if (!st.Exists) return new FixResult(st.Name, st.Label, false, false, "não existe neste Windows");
            if (st.Ok) return new FixResult(st.Name, st.Label, true, true, "já estava ligado");

            var desired = ServiceDefaults.NormalStartFor(st.Name);
            var (code, output) = RunSc($"config {st.ActualName} start= {desired}");
            if (code != 0)
            {
                Log.Warn($"sc config {st.ActualName} saiu {code}: {output}");
                return new FixResult(st.Name, st.Label, false, false, $"não deu para mudar o tipo de início (código {code})");
            }

            using var sc = new ServiceController(st.ActualName);
            sc.Refresh();
            if (sc.Status != ServiceControllerStatus.Running)
            {
                if (sc.Status is not ServiceControllerStatus.StartPending) sc.Start();
                sc.WaitForStatus(ServiceControllerStatus.Running, wait);
            }
            Log.Info($"servico {st.ActualName} religado ({desired})");
            return new FixResult(st.Name, st.Label, true, false, "religado");
        }
        catch (System.ServiceProcess.TimeoutException)
        {
            Log.Warn($"servico {st.ActualName} nao chegou a Running em {wait.TotalSeconds:0} s");
            return new FixResult(st.Name, st.Label, false, false, $"não ligou em {wait.TotalSeconds:0} s");
        }
        catch (Exception ex)
        {
            Log.Warn("religar servico " + st.ActualName, ex);
            return new FixResult(st.Name, st.Label, false, false, Text.Truncate(ex.Message, 150));
        }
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

/// <summary>A lista de servicos do Windows nao veio (SCM ocupado/negado): nada de "nao existe" nesta varredura.</summary>
public sealed class ServiceListUnavailableException : Exception
{
    public ServiceListUnavailableException(string message, Exception? inner) : base(message, inner) { }
}
