using System.ComponentModel;
using System.Diagnostics.Eventing.Reader;
using System.Security;
using System.Text.RegularExpressions;
using HidraAC.Core;
using HidraAC.Platform;
using Microsoft.Win32;

namespace HidraAC.Checks;

/// <summary>DLLs carregadas no processo do jogo: assinatura (MODULE_MATCH) e pasta suspeita (MODULE_SUSPICIOUS_DIR).</summary>
public sealed class GameCheck : ICheck
{
    public string Name => "game";

    public IEnumerable<Finding> Run(ScanContext ctx)
    {
        var list = new List<Finding>();
        foreach (var (game, proc) in GameDetector.FindAll(ctx.Policy, ctx.Processes))
        {
            string exe;
            try { exe = proc.ProcessName + ".exe"; }
            catch { continue; }
            ctx.Stats["game"] = game.Id;

            List<(string Name, string Path)> modules;
            try
            {
                modules = ModuleLister.List(proc);
            }
            catch (Exception ex) when (ex is Win32Exception or InvalidOperationException or UnauthorizedAccessException)
            {
                list.Add(Finding.Create(FindingCodes.GameModulesUnreadable, Severity.Info, game.Name,
                    $"{exe} (pid {proc.Id}): {ex.Message}", ctx.NowUtc)
                    .With(("processo", exe), ("pid", proc.Id), ("motivo", ex.Message)));
                continue;
            }

            ctx.Stats["game_modules"] = modules.Count;
            var gamePath = FileCandidates.ImagePath(proc.Id) ?? "";
            var gameDir = gamePath.Length > 0 ? Path.GetDirectoryName(gamePath) ?? "" : "";
            foreach (var (name, path) in modules)
            {
                if (SignatureMatcher.IsAllowlisted(name, ctx.Policy.ModuleAllowlist)) continue;
                foreach (var sig in SignatureMatcher.Matches(name, ctx.Policy.Signatures.Modules))
                    list.Add(Finding.Create(FindingCodes.ModuleMatch, sig.Severity, sig.Label,
                        $"{name} em {exe} (pid {proc.Id}): {path}", ctx.NowUtc)
                        .With(("caminho", path), ("processo", exe), ("pid", proc.Id)));

                // Jogo instalado no Desktop/Downloads: as DLLs da pasta dele nao contam; DLL assinada tambem nao.
                SignatureInfo? si = null;
                if (SignatureMatcher.InSuspiciousDir(path, ctx.Policy.SuspiciousDirs, out _)
                    && FalseAlarmRules.ReportModuleDir(path, gameDir, () => (si ??= Signer.Inspect(path)).Status))
                    list.Add(Finding.Create(FindingCodes.ModuleSuspiciousDir, Severity.Medium, "DLL de pasta suspeita",
                        $"{path} em {exe} (pid {proc.Id})", ctx.NowUtc)
                        .With(("caminho", path), ("processo", exe), ("pid", proc.Id), ("assinatura", si?.Status), ("assinante", si?.Name)));
            }
        }
        return list;
    }
}

/// <summary>
/// C:\Windows\Prefetch: .pf recentes (24 h) que batem com processos, pasta quase vazia (PREFETCH_EMPTY)
/// e Prefetch desligado no registro (PREFETCH_DISABLED). Os detalhes trazem SysMain e EnablePrefetcher juntos.
/// </summary>
public sealed class PrefetchCheck : ICheck
{
    public string Name => "prefetch";

    public IEnumerable<Finding> Run(ScanContext ctx)
    {
        var list = new List<Finding>();
        var enable = ReadEnablePrefetcher();
        var sysMain = SysMainText(ctx);
        ctx.Stats["enable_prefetcher"] = enable?.ToString() ?? "?";

        var dir = new DirectoryInfo(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "Prefetch"));
        FileInfo[]? files = null;
        try
        {
            files = dir.Exists ? dir.GetFiles("*.pf") : Array.Empty<FileInfo>();
        }
        catch (Exception ex) when (!ctx.IsAdmin && ex is UnauthorizedAccessException or SecurityException or IOException)
        {
            // sem admin: NOT_ADMIN ja cobre a pasta
        }
        var countText = files is null ? "pasta ilegível" : $"{files.Length} arquivo(s) .pf";

        if (enable == 0)
            list.Add(Finding.Create(FindingCodes.PrefetchDisabled, Severity.Medium, "Prefetch desligado",
                $"EnablePrefetcher=0; SysMain {sysMain}; {countText}", ctx.NowUtc));

        if (files is null) return list;
        ctx.Stats["prefetch_files"] = files.Length;
        if (files.Length < ctx.Policy.PrefetchMinFiles)
            list.Add(Finding.Create(FindingCodes.PrefetchEmpty, Severity.Medium, "Prefetch quase vazio",
                $"{files.Length} arquivo(s) .pf (mínimo {ctx.Policy.PrefetchMinFiles}); SysMain {sysMain}; EnablePrefetcher={enable?.ToString() ?? "?"}", ctx.NowUtc));

        var since = ctx.NowUtc.AddHours(-24);
        // App 1.17.0: nomes executados nas ultimas 48 h (para a pista "rodou_48h" do nome aleatorio).
        var recent = ctx.PrefetchRecent ??= new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var since48 = ctx.NowUtc.AddHours(-48);
        foreach (var f in files)
        {
            DateTime when;
            try { when = f.LastWriteTimeUtc; }
            catch { continue; }
            if (when >= since48 && PrefetchExeName(f.Name) is { } exe) recent.Add(exe);
            if (when < since) continue;
            foreach (var sig in SignatureMatcher.Matches(f.Name, ctx.Policy.Signatures.Processes))
                list.Add(Finding.Create(FindingCodes.PrefetchMatch, sig.Severity, sig.Label,
                    $"{f.Name} (última execução {Text.ShortUtc(when)})", ctx.NowUtc)
                    .With(("caminho", f.FullName)));
        }
        return list;
    }

    /// <summary>"GLYQSIKHAWXOYZQR.EXE-1A2B3C4D.pf" -> "GLYQSIKHAWXOYZQR.EXE"; null se nao tiver o formato.</summary>
    internal static string? PrefetchExeName(string pfName)
    {
        if (!pfName.EndsWith(".pf", StringComparison.OrdinalIgnoreCase)) return null;
        var dash = pfName.LastIndexOf('-');
        return dash > 0 ? pfName[..dash] : null;
    }

    /// <summary>EnablePrefetcher do registro. internal: o PcaCheck usa para decidir o que reportar ele mesmo.</summary>
    internal static int? ReadEnablePrefetcher()
    {
        try
        {
            using var hklm = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
            using var k = hklm.OpenSubKey(@"SYSTEM\CurrentControlSet\Control\Session Manager\Memory Management\PrefetchParameters");
            return k?.GetValue("EnablePrefetcher") is int v ? v : null;
        }
        catch
        {
            return null;
        }
    }


    /// <summary>internal: o PcaCheck reusa (mesma consulta, nada de leitura nova).</summary>
    internal static Platform.ServiceState? SafeSysMain()
    {
        try { return ServiceInspector.Inspect(new[] { new RequiredService { Name = "SysMain", Label = "SysMain" } }).FirstOrDefault(); }
        catch (ServiceListUnavailableException) { return null; }
    }

    /// <summary>
    /// SysMain rodando de verdade (existe, rodando e nao desativado)? Primeiro o que o ServicesCheck ja leu nesta
    /// varredura; senao a mesma consulta do PrefetchCheck. null = nao deu para saber.
    /// </summary>
    internal static bool? SysMainRunning(ScanContext ctx)
    {
        try
        {
            var s = ctx.ServiceStates?.FirstOrDefault(x => string.Equals(x.Name, "SysMain", StringComparison.OrdinalIgnoreCase))
                    ?? SafeSysMain();
            if (s is null) return null;
            return s.Exists && s.Running && s.Start != "disabled";
        }
        catch
        {
            return null;
        }
    }
    private static string SysMainText(ScanContext ctx)
    {
        var s = ctx.ServiceStates?.FirstOrDefault(x => string.Equals(x.Name, "SysMain", StringComparison.OrdinalIgnoreCase))
                ?? SafeSysMain();
        if (s is null) return "desconhecido";
        if (!s.Exists) return "inexistente";
        return (s.Running ? "rodando" : "parado") + (s.Start == "disabled" ? " (desativado)" : "");
    }
}

/// <summary>Registro BAM: programas executados nas ultimas 24 h cujo nome de arquivo bate com processos.</summary>
public sealed class BamCheck : ICheck
{
    public string Name => "bam";

    /// <summary>App 1.17.0: janela e teto do que vai para ctx.RecentExecs.</summary>
    internal static readonly TimeSpan RecentWindow = TimeSpan.FromDays(7);
    internal const int MaxRecent = 2000;

    private static readonly string[] Roots =
    {
        @"SYSTEM\CurrentControlSet\Services\bam\State\UserSettings",
        @"SYSTEM\CurrentControlSet\Services\bam\UserSettings",
    };

    public IEnumerable<Finding> Run(ScanContext ctx)
    {
        var list = new List<Finding>();
        // App 1.17.0: o BAM tambem alimenta ctx.RecentExecs (7 d, caminho DOS) para o nome aleatorio e os candidatos
        // "rastro" das impressoes digitais. Por isso le mesmo sem assinatura de processo (antes saia aqui).
        var match = ctx.Policy.Signatures.Processes.Count > 0;
        var recent = ctx.RecentExecs ??= new List<RecentExec>();
        var recentSince = ctx.NowUtc - RecentWindow;
        var since = ctx.NowUtc.AddHours(-24);
        var entries = 0;
        using var hklm = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
        foreach (var root in Roots)
        {
            RegistryKey? rootKey;
            try { rootKey = hklm.OpenSubKey(root); }
            catch (Exception ex) when (ex is SecurityException or UnauthorizedAccessException)
            {
                if (ctx.IsAdmin) Log.Warn("BAM sem acesso: " + root, ex);
                continue;
            }
            if (rootKey is null) continue;
            using (rootKey)
            {
                foreach (var sid in rootKey.GetSubKeyNames())
                {
                    RegistryKey? userKey;
                    try { userKey = rootKey.OpenSubKey(sid); }
                    catch { continue; }
                    if (userKey is null) continue;
                    using (userKey)
                    {
                        foreach (var valueName in userKey.GetValueNames())
                        {
                            try
                            {
                                if (userKey.GetValueKind(valueName) != RegistryValueKind.Binary) continue;
                                var when = BamParser.ParseLastRun(userKey.GetValue(valueName) as byte[]);
                                if (when is null) continue;
                                entries++;
                                if (when >= recentSince && recent.Count < MaxRecent && DevicePaths.ToDos(valueName) is { } dos)
                                    recent.Add(new RecentExec(dos, when, "bam"));
                                if (!match || when < since) continue;
                                var file = SignatureMatcher.FileName(valueName);
                                foreach (var sig in SignatureMatcher.Matches(file, ctx.Policy.Signatures.Processes))
                                    list.Add(Finding.Create(FindingCodes.BamMatch, sig.Severity, sig.Label,
                                        $"{valueName} (executado {Text.ShortUtc(when.Value)})", ctx.NowUtc)
                                        .With(("caminho", valueName)));
                            }
                            catch
                            {
                                // valor estranho: ignora
                            }
                        }
                    }
                }
            }
        }
        ctx.Stats["bam_entries"] = entries;
        return list;
    }
}

/// <summary>Logs do Windows limpos nos ultimos 7 dias: Security 1102 e System 104.</summary>
public sealed class EventLogCheck : ICheck
{
    public string Name => "eventlog";

    private static readonly Regex UserDataChannel = new(@"<UserData>.*?<Channel>([^<]*)</Channel>",
        RegexOptions.Singleline | RegexOptions.CultureInvariant);

    public IEnumerable<Finding> Run(ScanContext ctx)
    {
        var list = new List<Finding>();
        Query(ctx, list, "Security", 1102);
        Query(ctx, list, "System", 104);
        return list;
    }

    private static void Query(ScanContext ctx, List<Finding> list, string log, int eventId)
    {
        const long sevenDaysMs = 7L * 24 * 60 * 60 * 1000;
        var xpath = $"*[System[Provider[@Name='Microsoft-Windows-Eventlog'] and (EventID={eventId}) and TimeCreated[timediff(@SystemTime) <= {sevenDaysMs}]]]";
        try
        {
            var q = new EventLogQuery(log, PathType.LogName, xpath) { ReverseDirection = true };
            using var reader = new EventLogReader(q);
            // Uma limpeza em massa gera um evento por log: junta por minuto num achado so.
            var byMinute = new SortedDictionary<string, List<string>>(StringComparer.Ordinal);
            for (var n = 0; n < 3000; n++)
            {
                using var rec = reader.ReadEvent();
                if (rec is null) break;
                var when = rec.TimeCreated?.ToUniversalTime() ?? ctx.NowUtc;
                var cleared = log;
                try
                {
                    var m = UserDataChannel.Match(rec.ToXml());
                    if (m.Success && m.Groups[1].Value.Length > 0) cleared = m.Groups[1].Value;
                }
                catch
                {
                    // fica o nome do log consultado
                }
                var key = Text.ShortUtc(when);
                if (!byMinute.TryGetValue(key, out var names)) byMinute[key] = names = new();
                if (!names.Contains(cleared)) names.Add(cleared);
            }
            foreach (var (minute, names) in byMinute.Reverse().Take(10))
            {
                var what = names.Count == 1 ? $"log {names[0]} limpo" : $"{names.Count} logs limpos ({string.Join(", ", names)})";
                list.Add(Finding.Create(FindingCodes.EventLogCleared, Severity.High, "Log do Windows limpo",
                    $"evento {eventId} em {log}, {minute}: {what}", ctx.NowUtc));
            }
        }
        catch (Exception ex) when (ex is UnauthorizedAccessException or EventLogNotFoundException or EventLogException)
        {
            if (ctx.IsAdmin) Log.Warn($"eventlog {log} sem acesso", ex);
        }
    }
}

/// <summary>
/// Aparelhos de hardware (cabo): DEVICE_MATCH por assinatura, DEVICE_CONNECTED/REMOVED entre varreduras
/// e DEVICE_MULTIPLE_MICE quando ha mais de 2 mouses (passthrough tipo Cronus/KMBox).
/// </summary>
public sealed class DeviceCheck : ICheck
{
    private readonly DeviceTracker _tracker = new();
    public string Name => "devices";

    public IEnumerable<Finding> Run(ScanContext ctx)
    {
        var devices = PnpLister.Present();
        ctx.Stats["pnp_devices"] = devices.Count;
        return Evaluate(devices, ctx.Policy, _tracker, ctx.NowUtc);
    }

    /// <summary>Logica pura (testavel) sobre a lista de aparelhos.</summary>
    public static List<Finding> Evaluate(IReadOnlyCollection<PnpDevice> devices, Policy policy, DeviceTracker tracker, DateTime nowUtc)
    {
        var list = new List<Finding>();
        foreach (var d in devices)
        {
            var sig = SignatureMatcher.BestMatch(new[] { d.InstanceId, d.Name }, policy.Signatures.Devices);
            if (sig is not null)
                list.Add(Finding.Create(FindingCodes.DeviceMatch, sig.Severity, sig.Label, DeviceClasses.Describe(d), nowUtc));
        }

        var (added, removed) = tracker.Update(devices);
        foreach (var d in added)
            list.Add(Finding.Create(FindingCodes.DeviceConnected, Severity.Low, "Aparelho conectado", DeviceClasses.Describe(d), nowUtc));
        foreach (var d in removed)
            list.Add(Finding.Create(FindingCodes.DeviceRemoved, Severity.Info, "Aparelho removido", DeviceClasses.Describe(d), nowUtc));

        var mice = DeviceClasses.ExternalMice(devices);
        if (mice.Count > DeviceClasses.MaxMice)
        {
            list.Add(Finding.Create(FindingCodes.DeviceMultipleMice, Severity.Low, "Vários mouses",
                $"{mice.Count} mouses externos: {string.Join("; ", mice)}", nowUtc));
        }
        return list;
    }
}
