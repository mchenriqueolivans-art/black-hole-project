using HidraAC.Core;
using HidraAC.Platform;

namespace HidraAC.Checks;

/// <summary>Sem administrador a varredura fica incompleta: NOT_ADMIN (medium).</summary>
public sealed class AdminCheck : ICheck
{
    public string Name => "admin";

    public IEnumerable<Finding> Run(ScanContext ctx)
    {
        if (!ctx.IsAdmin)
            yield return Finding.Create(FindingCodes.NotAdmin, Severity.Medium, "Sem administrador",
                "Hidra AC aberto sem privilégio de administrador (varredura incompleta)", ctx.NowUtc);
    }
}

/// <summary>Depurador ligado ao Hidra AC (DEBUGGER) e .exe alterado durante a execucao (SELF_TAMPER).</summary>
public sealed class SelfCheck : ICheck
{
    public string Name => "self";

    public IEnumerable<Finding> Run(ScanContext ctx)
    {
        var list = new List<Finding>();
        if (SystemProbe.DebuggerAttached())
            list.Add(Finding.Create(FindingCodes.Debugger, Severity.High, "Depurador no Hidra AC",
                "depurador ligado ao processo do Hidra AC", ctx.NowUtc));

        // Variavel do .NET que carrega codigo no Hidra (profiler, startup hook...): no processo, no usuario ou na maquina,
        // ou o Hidra ja teve de se reabrir limpo por causa dela (--ambiente-limpo).
        var envBad = RuntimeEnvGuard.SuspiciousEverywhere();
        var startedClean = RuntimeEnvGuard.StartedClean();
        if (envBad.Count > 0 || startedClean)
            list.Add(Finding.Create(FindingCodes.SelfTamper, Severity.High, "Ambiente do .NET adulterado",
                envBad.Count > 0 ? "variáveis que carregam código no Hidra AC: " + string.Join(", ", envBad)
                    : "Hidra AC reaberto sem variáveis do .NET adulteradas", ctx.NowUtc)
                .With(("variaveis", string.Join(",", envBad)), ("reaberto_limpo", startedClean), ("motivo", "ambiente do runtime adulterado")));

        if (!string.IsNullOrEmpty(ctx.StartupBuildHash) && !string.IsNullOrEmpty(ctx.OwnExePath))
        {
            var now = SystemProbe.Sha256File(ctx.OwnExePath);
            if (now.Length > 0 && !string.Equals(now, ctx.StartupBuildHash, StringComparison.OrdinalIgnoreCase))
                list.Add(Finding.Create(FindingCodes.SelfTamper, Severity.High, "Hidra AC alterado",
                    $"hash do .exe mudou: {ctx.StartupBuildHash[..12]}… -> {now[..12]}…", ctx.NowUtc));
        }

        // DLL estranha DENTRO do proprio Hidra (injetada para enganar o anti-cheat)
        var win = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
        var appDirs = SelfProtection.AppDirs();
        var ownExe = ctx.OwnExePath ?? "";
        var modules = SelfProtection.OwnModules();
        ctx.Stats["self_modules"] = modules.Count;
        foreach (var path in modules)
        {
            if (SignatureMatcher.IsAllowlisted(SignatureMatcher.FileName(path), ctx.Policy.ModuleAllowlist)) continue; // overlays conhecidos
            var si = Signer.Inspect(path);
            if (!SelfModuleRules.IsSuspicious(path, si.Status, si.Name, win, appDirs, ownExe)) continue;
            list.Add(Finding.Create(FindingCodes.SelfTamper, Severity.High, "DLL estranha no Hidra AC", path, ctx.NowUtc)
                .With(("caminho", path), ("assinatura", si.Status), ("assinante", si.Name), ("motivo", "dll no processo do Hidra")));
        }
        return list;
    }
}

/// <summary>
/// Servicos obrigatorios e vigiados (v1.1): desativado/inexistente = severity da politica (padrao high);
/// parado = um nivel abaixo (padrao medium).
/// </summary>
public sealed class ServicesCheck : ICheck
{
    public string Name => "services";

    public IEnumerable<Finding> Run(ScanContext ctx)
    {
        var list = new List<Finding>();
        var all = ctx.Policy.RequiredServices.Concat(ctx.Policy.WatchServices).ToList();
        var states = ServiceInspector.Inspect(all);
        ctx.ServiceStates = states;
        ctx.Stats["services"] = states.Take(ctx.Policy.RequiredServices.Count).ToList();
        ctx.Stats["watch_services"] = states.Skip(ctx.Policy.RequiredServices.Count)
            .Select(s => $"{s.ActualName}:{(s.Exists ? (s.Running ? "rodando" : "parado") : "inexistente")}/{s.Start}").ToList();
        list.AddRange(Evaluate(states, ctx.NowUtc));
        return list;
    }

    /// <summary>Logica pura sobre os estados lidos.</summary>
    public static List<Finding> Evaluate(IEnumerable<ServiceState> states, DateTime nowUtc)
    {
        var list = new List<Finding>();
        foreach (var s in states)
        {
            var name = string.IsNullOrEmpty(s.ActualName) ? s.Name : s.ActualName;
            if (!s.Exists)
                list.Add(Finding.Create(FindingCodes.ServiceDisabled, ServiceRules.ForDisabled(s.Policy), s.Label, $"{name}: não existe", nowUtc));
            else if (s.Start == "disabled")
                list.Add(Finding.Create(FindingCodes.ServiceDisabled, ServiceRules.ForDisabled(s.Policy), s.Label, $"{name}: desativado", nowUtc));
            else if (!s.Running)
                list.Add(Finding.Create(FindingCodes.ServiceStopped, ServiceRules.ForStopped(s.Policy), s.Label, $"{name}: parado (início {s.Start})", nowUtc));
        }
        return list;
    }
}

/// <summary>Processos (nome sem .exe) e titulos de janelas visiveis contra a politica.</summary>
public sealed class ProcessCheck : ICheck
{
    public string Name => "processes";

    public IEnumerable<Finding> Run(ScanContext ctx)
    {
        var list = new List<Finding>();
        var names = new Dictionary<int, string>();
        foreach (var p in ctx.Processes)
        {
            if (p.Id == ctx.OwnPid) continue;
            string name;
            try { name = p.ProcessName; }
            catch { continue; }
            names[p.Id] = name;
            foreach (var sig in SignatureMatcher.Matches(name, ctx.Policy.Signatures.Processes))
            {
                var path = FileCandidates.ImagePath(p.Id);
                var si = path is null ? null : Signer.Inspect(path);
                list.Add(Finding.Create(FindingCodes.ProcessMatch, sig.Severity, sig.Label, $"{name}.exe (pid {p.Id})", ctx.NowUtc)
                    .With(("processo", name + ".exe"), ("pid", p.Id), ("caminho", path), ("assinatura", si?.Status), ("assinante", si?.Name)));
            }
        }

        if (ctx.Policy.Signatures.Windows.Count > 0)
        {
            foreach (var (pid, title) in WindowLister.VisibleTopLevel())
            {
                if (pid == ctx.OwnPid) continue;
                foreach (var sig in SignatureMatcher.Matches(title, ctx.Policy.Signatures.Windows))
                {
                    var owner = names.TryGetValue((int)pid, out var n) ? n + ".exe" : "?";
                    SignatureInfo? si = null;
                    string OwnerSig() => (si ??= FileCandidates.ImagePath((int)pid) is { } op ? Signer.Inspect(op) : new SignatureInfo("nenhuma", "")).Status;
                    // Navegador/Discord assinado: o titulo e de pagina ou conversa (video, artigo) = low.
                    var sev = FalseAlarmRules.WindowMatchSeverity(sig.Severity, owner, OwnerSig);
                    list.Add(Finding.Create(FindingCodes.WindowMatch, sev, sig.Label,
                        $"\"{Text.Truncate(title, 200)}\" ({owner}, pid {pid})", ctx.NowUtc)
                        .With(("processo", owner), ("pid", (long)pid), ("titulo", title), ("assinatura", si?.Status), ("assinante", si?.Name)));
                }
            }
        }
        return list;
    }
}

/// <summary>Drivers carregados (psapi; sem admin cai para o WMI) contra signatures.drivers.</summary>
public sealed class DriverCheck : ICheck
{
    public string Name => "drivers";

    private static string? DriverPath(string name)
        => FileCandidates.DriverPaths().FirstOrDefault(p => SignatureMatcher.FileName(p).Equals(name, StringComparison.OrdinalIgnoreCase));

    public IEnumerable<Finding> Run(ScanContext ctx)
    {
        var list = new List<Finding>();
        if (ctx.Policy.Signatures.Drivers.Count == 0) return list;
        var names = DriverLister.Loaded();
        if (names.Count == 0)
        {
            try { names = DriverLister.FromWmi(); }
            catch (Exception ex) { Log.Warn("drivers via WMI falhou", ex); }
        }
        ctx.Stats["drivers"] = names.Count;
        foreach (var d in names.Distinct(StringComparer.OrdinalIgnoreCase))
        {
            foreach (var sig in SignatureMatcher.Matches(d, ctx.Policy.Signatures.Drivers))
            {
                var path = DriverPath(d);
                var si = path is null ? null : Signer.Inspect(path);
                list.Add(Finding.Create(FindingCodes.DriverMatch, sig.Severity, sig.Label, d, ctx.NowUtc)
                    .With(("caminho", path), ("assinatura", si?.Status), ("assinante", si?.Name)));
            }
        }
        return list;
    }
}
