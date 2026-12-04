using System.Globalization;
using HidraAC.Core;
using HidraAC.Platform;
using Microsoft.Win32;

namespace HidraAC.Checks;

/// <summary>
/// PCA (Program Cache / App Launcher) dos ultimos dias: quem executou algo aqui MESMO DEPOIS de o arquivo ser
/// apagado (PCA_MATCH), driver que o shim barrou (PCA_DRIVER_BLOCKED) e PCA desligado por politica (PCA_DISABLED).
/// Prefetch e BAM so conhecem o que existe hoje; o PCA guarda a historia.
/// </summary>
public sealed class PcaCheck : ICheck
{
    public string Name => "pca";

    public IEnumerable<Finding> Run(ScanContext ctx)
    {
        var list = new List<Finding>();

        var machine = ReadDisablePca(RegistryHive.LocalMachine);
        var user = ReadDisablePca(RegistryHive.CurrentUser);
        ctx.Stats["pca_disable_policy"] = $"{machine?.ToString() ?? "?"}/{user?.ToString() ?? "?"}";
        if (PcaRules.Disabled(machine, user))
            list.Add(Finding.Create(FindingCodes.PcaDisabled, Severity.Medium, "PCA desligado por politica",
                $"DisablePCA=1 (HKLM {Describe(machine)}; HKCU {Describe(user)}); o Windows parou de anotar app e driver",
                ctx.NowUtc));

        var entries = PcaReader.Read(ctx.NowUtc.AddHours(-WindowHours(ctx.Policy)));
        ctx.Stats["pca_entries"] = entries.Count;
        ctx.Stats["pca_driver_shims"] = entries.Count(PcaRules.IsDriverShim);
        ctx.Stats["pca_driver_blocked"] = entries.Count(PcaRules.IsDriverBlocked);

        list.AddRange(Evaluate(entries, ctx.Policy, ctx.NowUtc, PcaReader.ExistsOnDisk));
        return list;
    }

    /// <summary>Logica pura (testavel): existencia no disco entra por delegato.</summary>
    public static List<Finding> Evaluate(IReadOnlyList<PcaEntry> entries, Policy policy, DateTime nowUtc,
        Func<string, bool> existsOnDisk)
    {
        var list = new List<Finding>();
        if (entries.Count == 0 || policy.Signatures.Processes.Count == 0) return list;

        // Prefetch ligado = PREFETCH_MATCH/BAM_MATCH cobrem as ultimas 24 h: dentro dela deixa para eles.
        var covered = PrefetchCheck.ReadEnablePrefetcher() != 0;
        var blockedShown = new HashSet<string>(StringComparer.Ordinal);
        var shown = 0;

        foreach (var entry in entries)
        {
            if (shown >= PcaRules.MaxFindings) break;
            var exists = existsOnDisk(entry.Path);

            if (PcaRules.IsDriverBlocked(entry))
            {
                var stamp = (entry.Status ?? "") + "|" + Text.Truncate(entry.Message ?? "", 200);
                if (blockedShown.Add(stamp))
                {
                    list.Add(Finding.Create(FindingCodes.PcaDriverBlocked, Severity.Medium, "Driver barrado pelo PCA",
                        Text.Truncate($"{entry.Path}: status {entry.Status ?? "?"}; " +
                                      (entry.Message ?? "sem mensagem do resolver"), 260), nowUtc)
                        .With(("caminho", entry.Path), ("data_utc", Finding.FormatUtc(entry.Utc)),
                              ("status", entry.Status), ("fonte", entry.Source)));
                    shown++;
                }
            }

            if (!PcaRules.ShouldReport(entry, nowUtc, exists, covered)) continue;

            var file = SignatureMatcher.FileName(entry.Path);
            foreach (var sig in SignatureMatcher.Matches(file, policy.Signatures.Processes))
            {
                list.Add(Finding.Create(FindingCodes.PcaMatch, sig.Severity, sig.Label,
                    $"{entry.Path} ({Text.ShortUtc(entry.Utc)}; " + (exists ? "arquivo ainda existe" : "JA APAGADO do disco") + ")",
                    nowUtc)
                    .With(("caminho", entry.Path), ("data_utc", Finding.FormatUtc(entry.Utc)),
                          ("fonte", entry.Source), ("apagado", exists ? "nao" : "sim"),
                          ("assinante", entry.Publisher), ("status", entry.Status)));
                shown++;
                if (shown >= PcaRules.MaxFindings) break;
            }
        }
        return list;
    }

    /// <summary>Janela do PCA: 48 h por padrao, controlada por pca_window_hours na politica.</summary>
    public static int WindowHours(Policy policy)
        => Math.Clamp(policy.PcaWindowHours <= 0 ? PcaRules.DefaultWindowHours : policy.PcaWindowHours, 1, 24 * 30);

    /// <summary>SOFTWARE\Policies\Microsoft\Windows\AppCompat\DisablePCA (HKLM e HKCU).</summary>
    private static int? ReadDisablePca(RegistryHive hive)
    {
        try
        {
            using var baseKey = RegistryKey.OpenBaseKey(hive, RegistryView.Registry64);
            using var key = baseKey.OpenSubKey(@"SOFTWARE\Policies\Microsoft\Windows\AppCompat");
            return key?.GetValue("DisablePCA") switch
            {
                int v => v,
                long v => (int)v,
                _ => null,
            };
        }
        catch
        {
            return null;
        }
    }

    private static string Describe(int? value) => value switch { null => "?", 0 => "0", 1 => "1", _ => value.ToString() ?? "?" };
}

/// <summary>
/// Amcache.hve: nome de todo executavel que ja passou pelo PC, mesmo depois de o .exe ser apagado. E' a segunda
/// prova do cheat sumido (a primeira e o PCA). Casa por NOME, porque o hive grava caminho de dispositivo
/// ("\\Device\\HarddiskVolume3\\…") e nao caminho de explorer.
/// </summary>
public sealed class AmcacheCheck : ICheck
{
    public string Name => "amcache";

    public IEnumerable<Finding> Run(ScanContext ctx)
    {
        var list = new List<Finding>();
        if (ctx.Policy.Signatures.Processes.Count == 0) return list;
        var files = AmcacheReader.Scan();
        ctx.Stats["amcache_files"] = files.Count;
        list.AddRange(Evaluate(files, ctx.Policy, ctx.NowUtc, PathExists));
        return list;
    }

    /// <summary>Logica pura (testavel): null = nao da para conferir o caminho (caminho de dispositivo).</summary>
    public static List<Finding> Evaluate(IReadOnlyList<AmcacheFile> files, Policy policy, DateTime nowUtc,
        Func<string, bool?> existsOnDisk)
    {
        var list = new List<Finding>();
        if (files.Count == 0 || policy.Signatures.Processes.Count == 0) return list;

        var shown = 0;
        foreach (var group in AmcacheRules.GroupByName(files))
        {
            if (shown >= AmcacheRules.MaxFindings) break;
            foreach (var sig in SignatureMatcher.Matches(group.Key, policy.Signatures.Processes))
            {
                // amostra mais longa = caminho mais completo que o hive guardou
                var sample = group.OrderByDescending(f => f.Raw.Length).First().Raw;
                var exists = existsOnDisk(sample);
                var where = exists switch
                {
                    true => "; arquivo ainda existe",
                    false => "; arquivo JA APAGADO do disco",
                    _ => "",
                };
                list.Add(Finding.Create(FindingCodes.AmcacheMatch, sig.Severity, sig.Label,
                    $"{group.Key}: {group.Count()} registro(s) no Amcache.hve{where}", nowUtc)
                    .With(("nome", group.Key), ("caminho_amcache", AmcacheRules.Pretty(sample)),
                          ("ocorrencias", group.Count()), ("fonte", "amcache"),
                          ("apagado", exists switch { true => "nao", false => "sim", _ => null })));
                shown++;
                if (shown >= AmcacheRules.MaxFindings) break;
            }
        }
        return list;
    }

    /// <summary>True = ta la; false = sumiu (e a pasta onde deveria estar continua existindo); null = nao se sabe.</summary>
    private static bool? PathExists(string? raw)
    {
        var path = PcaRules.Expand(raw);
        if (path.Length < 5 || path[1] != ':' || path[2] != '\\') return null; // \\Device\… nao tem letra
        try
        {
            if (File.Exists(path)) return true;
            var dir = Path.GetDirectoryName(path);
            return !string.IsNullOrEmpty(dir) && Directory.Exists(dir) ? false : null;
        }
        catch { return null; }
    }
}

/// <summary>
/// Registro do ponteiro: HKCU\Control Panel\Mouse + chaves de emulador sob HKCU\Software mudaram entre duas
/// varreduras (EMULATOR_REG_CHANGED). A primeira foto e so referencia — assim ajuste legitimo antes do app subir
/// nunca acusa, e o que muda durante a corrida aparece (emulador trocando o "mouse falso").
/// </summary>
public sealed class MouseRegCheck : ICheck
{
    public string Name => "mouse_reg";

    private RegSnapshot _reference = RegSnapshot.Empty;

    /// <summary>Ultima foto usada como referencia (troca a cada varredura; publica so para teste).</summary>
    public RegSnapshot Reference => _reference;

    public IEnumerable<Finding> Run(ScanContext ctx)
    {
        var current = EmulatorRegReader.Snapshot();
        var changes = EmulatorRegRules.Diff(_reference, current);
        ctx.Stats["mouse_reg_values"] = current.Values.Count;
        ctx.Stats["mouse_reg_changes"] = changes.Count;
        if (current.Error is not null) ctx.Stats["mouse_reg_error"] = current.Error;
        _reference = current; // daqui para frente esta foto e a referencia
        if (changes.Count == 0) return Array.Empty<Finding>();

        var regeditRecent = PrefetchRecentlyUsed.Any(
            new[] { "REGEDIT", "REG." }, EmulatorRegRules.RegeditWindow, ctx.NowUtc);
        return Build(changes, ctx.NowUtc, regeditRecent);
    }

    /// <summary>Logica pura (testavel): duas fotos + a corroboracao do regedit.</summary>
    public static List<Finding> Evaluate(RegSnapshot reference, RegSnapshot current, DateTime nowUtc, bool regeditRecent)
        => Build(EmulatorRegRules.Diff(reference, current), nowUtc, regeditRecent);

    private static List<Finding> Build(List<RegChange> changes, DateTime nowUtc, bool regeditRecent)
    {
        if (changes.Count == 0) return new List<Finding>();

        var emulatorKeys = changes.Count(c => EmulatorRegRules.LooksLikeEmulator(c.Key));
        var described = EmulatorRegRules.Describe(changes);
        var what = emulatorKeys > 0
            ? $"Registro de emulador mudou: {emulatorKeys} de {changes.Count} valor(es)"
            : "Ponteiro/mouse mudou no registro";
        var detail = $"{what}: {described}" + (regeditRecent ? "; regedit/reg aberto nas ultimas 2 h" : "");

        return new List<Finding>
        {
            Finding.Create(FindingCodes.EmulatorRegChanged, Severity.Medium, Text.Truncate(what, 120),
                Text.Truncate(detail, 300), nowUtc)
                .With(("valores_mudados", changes.Count),
                      ("detalhes", described),
                      ("chaves_emulador", emulatorKeys),
                      ("regedit_recente", regeditRecent ? "sim" : "nao")),
        };
    }
}