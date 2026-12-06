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
                ctx.NowUtc)
                .With(("onde", PcaRules.DisabledWhere(machine, user)), ("hklm", Describe(machine)), ("hkcu", Describe(user))));

        var entries = PcaReader.Read(ctx.NowUtc.AddHours(-WindowHours(ctx.Policy)));
        ctx.Stats["pca_entries"] = entries.Count;
        ctx.Stats["pca_driver_shims"] = entries.Count(PcaRules.IsDriverShim);
        ctx.Stats["pca_driver_blocked"] = entries.Count(PcaRules.IsDriverBlocked);

        // Aprimoramento: o Prefetch so "cobre" se estiver gravando E sendo lido (EnablePrefetcher, SysMain, admin).
        // Sem admin ou com SysMain parado, o PCA reporta o lancamento fresco ele mesmo (so aumenta cobertura).
        var enable = PrefetchCheck.ReadEnablePrefetcher();
        bool? sysMain = enable is int e && e != 0 && ctx.IsAdmin ? PrefetchCheck.SysMainRunning(ctx) : null;
        var covered = PcaRules.PrefetchCovers(enable, sysMain, ctx.IsAdmin);
        ctx.Stats["pca_prefetch_cobre"] = covered ? "sim" : "nao";

        // Unidades lidas uma vez por varredura, e so se algum achado precisar (caminho sem letra).
        var roots = new Lazy<IReadOnlyList<string>>(PcaReader.DriveRoots);
        list.AddRange(Evaluate(entries, ctx.Policy, ctx.NowUtc, PcaReader.ExistsOnDisk, covered,
            path => PcaReader.Locate(path, () => roots.Value)));
        return list;
    }

    /// <summary>Logica pura (testavel): existencia no disco entra por delegato.</summary>
    public static List<Finding> Evaluate(IReadOnlyList<PcaEntry> entries, Policy policy, DateTime nowUtc,
        Func<string, bool> existsOnDisk)
        // comportamento de antes: Prefetch ligado no registro = cobre as ultimas 24 h
        => Evaluate(entries, policy, nowUtc, existsOnDisk, PrefetchCheck.ReadEnablePrefetcher() != 0, null);

    /// <summary>Igual a de 4 parametros, com o localizador do arquivo (caminho sem letra/longo).</summary>
    public static List<Finding> Evaluate(IReadOnlyList<PcaEntry> entries, Policy policy, DateTime nowUtc,
        Func<string, bool> existsOnDisk, Func<string, PcaLocation>? locate)
        => Evaluate(entries, policy, nowUtc, existsOnDisk, PrefetchCheck.ReadEnablePrefetcher() != 0, locate);

    /// <summary>Logica pura com a cobertura do Prefetch decidida por fora (sem depender do registro da maquina).</summary>
    public static List<Finding> Evaluate(IReadOnlyList<PcaEntry> entries, Policy policy, DateTime nowUtc,
        Func<string, bool> existsOnDisk, bool prefetchCovers)
        => Evaluate(entries, policy, nowUtc, existsOnDisk, prefetchCovers, null);

    /// <summary>
    /// Toda a logica. Aprimoramentos (sem tirar nada): dois orcamentos de 15 (drivers e PCA_MATCH, cada um nunca
    /// menor que antes); driver barrado deduplicado tambem pelo caminho; quando o PCA_MATCH estoura o teto, cada
    /// caminho distinto ganha vaga antes das repeticoes; <paramref name="locate"/> (chamado so para quem vira
    /// PCA_MATCH, uma vez por caminho) corrige "JA APAGADO" de arquivo que esta em outra unidade.
    /// </summary>
    public static List<Finding> Evaluate(IReadOnlyList<PcaEntry> entries, Policy policy, DateTime nowUtc,
        Func<string, bool> existsOnDisk, bool prefetchCovers, Func<string, PcaLocation>? locate)
    {
        var list = new List<Finding>();
        if (entries.Count == 0 || policy.Signatures.Processes.Count == 0) return list;

        var blockedShown = new HashSet<string>(StringComparer.Ordinal);
        var shownDriver = 0;
        var occurrences = entries
            .GroupBy(e => e.Path, StringComparer.OrdinalIgnoreCase)
            .ToDictionary(g => g.Key, g => g.Count(), StringComparer.OrdinalIgnoreCase);

        // Fila na ordem de hoje: driver (ja pronto) ou candidato a PCA_MATCH (entrada + assinatura).
        var slots = new List<(Finding? Driver, PcaEntry? Entry, Signature? Sig, bool Exists)>();
        var candidates = new List<int>();
        var candidatePaths = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var existsByPath = new Dictionary<string, bool>(StringComparer.OrdinalIgnoreCase);

        foreach (var entry in entries)
        {
            // Os dois orcamentos cheios e ja ha um caminho distinto por vaga: a 1a passada da selecao ja esta decidida,
            // nada que vier depois entra (para de olhar o disco, como antes parava no teto).
            if (shownDriver >= PcaRules.MaxDriverFindings && candidatePaths.Count >= PcaRules.MaxFindings) break;

            if (PcaRules.IsDriverBlocked(entry) && shownDriver < PcaRules.MaxDriverFindings)
            {
                var stamp = entry.Path.ToUpperInvariant() + "|" + (entry.Status ?? "") + "|"
                            + Text.Truncate(entry.Message ?? "", 200);
                if (blockedShown.Add(stamp))
                {
                    slots.Add((Finding.Create(FindingCodes.PcaDriverBlocked, Severity.Medium, "Driver barrado pelo PCA",
                        Text.Truncate($"{entry.Path}: status {entry.Status ?? "?"}; " +
                                      (entry.Message ?? "sem mensagem do resolver"), 260), nowUtc)
                        .With(("caminho", entry.Path), ("data_utc", Finding.FormatUtc(entry.Utc)),
                              ("status", entry.Status), ("fonte", entry.Source),
                              ("produto", entry.Product), ("versao", entry.Version), ("mensagem", entry.Message)),
                        null, null, false));
                    shownDriver++;
                }
            }

            var file = SignatureMatcher.FileName(entry.Path);
            var sigs = SignatureMatcher.Matches(file, policy.Signatures.Processes).ToList();
            if (sigs.Count == 0) continue; // sem assinatura nem precisa olhar o disco
            // Fechamento do ramo: um File.Exists por CAMINHO por varredura (cheat rodado centenas de vezes em 48 h
            // repetia o mesmo caminho centenas de vezes).
            if (!existsByPath.TryGetValue(entry.Path, out var exists))
                existsByPath[entry.Path] = exists = existsOnDisk(entry.Path);
            if (!PcaRules.ShouldReport(entry, nowUtc, exists, prefetchCovers)) continue;
            candidatePaths.Add(entry.Path);
            foreach (var sig in sigs)
            {
                candidates.Add(slots.Count);
                slots.Add((null, entry, sig, exists));
            }
        }

        // Selecao do PCA_MATCH: cabe no teto = todos, como antes; estourou = 1a passada um por caminho, 2a o resto.
        var chosen = new HashSet<int>();
        if (candidates.Count <= PcaRules.MaxFindings)
        {
            chosen.UnionWith(candidates);
        }
        else
        {
            var paths = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var i in candidates)
            {
                if (chosen.Count >= PcaRules.MaxFindings) break;
                if (paths.Add(slots[i].Entry!.Path)) chosen.Add(i);
            }
            foreach (var i in candidates)
            {
                if (chosen.Count >= PcaRules.MaxFindings) break;
                chosen.Add(i);
            }
        }

        var located = new Dictionary<string, PcaLocation?>(StringComparer.OrdinalIgnoreCase);
        for (var i = 0; i < slots.Count; i++)
        {
            var slot = slots[i];
            if (slot.Driver is not null)
            {
                list.Add(slot.Driver);
                continue;
            }
            if (!chosen.Contains(i)) continue;
            list.Add(BuildMatch(slot.Entry!, slot.Sig!, slot.Exists, nowUtc, prefetchCovers,
                occurrences.GetValueOrDefault(slot.Entry!.Path), Locate(slot.Entry!.Path, locate, located)));
        }
        return list;
    }

    private static PcaLocation? Locate(string path, Func<string, PcaLocation>? locate, Dictionary<string, PcaLocation?> cache)
    {
        if (locate is null) return null;
        if (cache.TryGetValue(path, out var known)) return known;
        PcaLocation? where;
        try { where = locate(path); }
        catch { where = null; }
        cache[path] = where;
        return where;
    }

    private static Finding BuildMatch(PcaEntry entry, Signature sig, bool exists, DateTime nowUtc, bool prefetchCovers,
        int occurrences, PcaLocation? where)
    {
        var resolved = where?.ResolvedPath;
        // ShouldReport viu "nao existe", mas o arquivo esta em outra unidade (ou o caminho e longo): nao e apagado.
        var elsewhere = !exists && resolved is not null;
        var state = exists ? "arquivo ainda existe"
            : elsewhere ? $"arquivo ainda existe em {resolved}"
            : "JA APAGADO do disco";
        var driveLess = where?.DriveLess == true;
        return Finding.Create(FindingCodes.PcaMatch, sig.Severity, sig.Label,
                $"{entry.Path} ({Text.ShortUtc(entry.Utc)}; " + state + ")", nowUtc)
            .With(("caminho", entry.Path), ("data_utc", Finding.FormatUtc(entry.Utc)),
                  ("fonte", entry.Source), ("apagado", exists || elsewhere ? "nao" : "sim"),
                  ("assinante", entry.Publisher), ("status", entry.Status),
                  ("caminho_resolvido", resolved),
                  ("caminho_sem_letra", driveLess ? "sim" : null),
                  ("unidades_conferidas", driveLess ? (object)where!.DrivesChecked : null),
                  ("prefetch_cobre", prefetchCovers ? "sim" : "nao"),
                  ("produto", entry.Product), ("versao", entry.Version), ("mensagem", entry.Message),
                  ("ocorrencias_pca", occurrences > 0 ? (object)occurrences : null));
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
        ctx.Stats["amcache_erro"] = AmcacheReader.LastStatus;
        ctx.Stats["amcache_ms"] = AmcacheReader.LastMs;
        AddRecent(ctx, files, AmcacheReader.Times);
        list.AddRange(Evaluate(files, ctx.Policy, ctx.NowUtc, PathExists, AmcacheReader.Times));
        return list;
    }

    /// <summary>Logica pura (testavel): null = nao da para conferir o caminho (caminho de dispositivo).</summary>
    public static List<Finding> Evaluate(IReadOnlyList<AmcacheFile> files, Policy policy, DateTime nowUtc,
        Func<string, bool?> existsOnDisk)
        => Evaluate(files, policy, nowUtc, existsOnDisk, null);

    /// <summary>
    /// Aprimoramento: <paramref name="times"/> ("arquivo.exe" em minusculas -&gt; LastWriteTime da chave
    /// InventoryApplicationFile) acrescenta ultima_gravacao_utc/idade_dias; nome so visto no .LOG1/.LOG2 ganha
    /// fonte_log. Nome acentuado que so casa sem acento ("Trapaça.exe" x "trapaca") tambem vale. Severidade, label
    /// e detail continuam os mesmos.
    /// </summary>
    public static List<Finding> Evaluate(IReadOnlyList<AmcacheFile> files, Policy policy, DateTime nowUtc,
        Func<string, bool?> existsOnDisk, IReadOnlyDictionary<string, DateTime>? times)
    {
        var list = new List<Finding>();
        if (files.Count == 0 || policy.Signatures.Processes.Count == 0) return list;

        var shown = 0;
        foreach (var group in AmcacheRules.GroupByName(files))
        {
            if (shown >= AmcacheRules.MaxFindings) break;
            var sigs = SignatureMatcher.Matches(group.Key, policy.Signatures.Processes).ToList();
            if (sigs.Count == 0)
            {
                var folded = AmcacheRules.Fold(group.Key);
                if (!string.Equals(folded, group.Key, StringComparison.Ordinal))
                    sigs = SignatureMatcher.Matches(folded, policy.Signatures.Processes).ToList();
            }
            DateTime? written = times is not null && times.TryGetValue(group.Key.ToLowerInvariant(), out var t) ? t : null;
            var onlyLog = group.All(f => f.FromLog);
            foreach (var sig in sigs)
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
                          ("apagado", exists switch { true => "nao", false => "sim", _ => null }),
                          ("ultima_gravacao_utc", written is DateTime w ? Finding.FormatUtc(w) : null),
                          ("idade_dias", written is DateTime w2 ? (object)Math.Max(0, (int)Math.Floor((nowUtc - w2).TotalDays)) : null),
                          ("fonte_log", onlyLog ? "sim" : null)));
                shown++;
                if (shown >= AmcacheRules.MaxFindings) break;
            }
        }
        return list;
    }

    /// <summary>
    /// App 1.17.0: executaveis do Amcache com caminho que vira DOS (DevicePaths) entram em ctx.RecentExecs, com a data
    /// de gravacao da chave quando o hive tem (senao sem data: conta como rastro, nao como "rodou nas ultimas 48 h").
    /// </summary>
    internal static void AddRecent(ScanContext ctx, IReadOnlyList<AmcacheFile> files, IReadOnlyDictionary<string, DateTime>? times)
    {
        var recent = ctx.RecentExecs ??= new List<RecentExec>();
        var seen = recent.Select(r => r.Path).ToHashSet(StringComparer.OrdinalIgnoreCase);
        foreach (var f in files)
        {
            if (recent.Count >= BamCheck.MaxRecent * 2) break;
            var dos = DevicePaths.ToDos(PcaRules.Expand(f.Raw));
            if (dos is null || !FingerprintRules.IsExecutable(dos) || !seen.Add(dos)) continue;
            DateTime? when = times is not null && times.TryGetValue(SignatureMatcher.FileName(dos).ToLowerInvariant(), out var t) ? t : null;
            recent.Add(new RecentExec(dos, when, "amcache"));
        }
    }

    /// <summary>True = ta la; false = sumiu (e a pasta onde deveria estar continua existindo); null = nao se sabe.</summary>
    private static bool? PathExists(string? raw)
    {
        var path = PcaRules.Expand(raw);
        if (path.Length < 5 || path[1] != ':' || path[2] != '\\') return null; // \\Device\… nao tem letra
        try
        {
            // FileProbe: acesso negado / perfil de outra conta sem admin = null (File.Exists dava false e virava "sumiu")
            var e = FileProbe.Exists(path);
            if (e != false) return e;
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
        // so quando houve mudanca: quais softwares de mouse/teclado de fabricante estao abertos (contexto do juiz)
        var names = new List<string>();
        foreach (var p in ctx.Processes)
        {
            try { names.Add(p.ProcessName); }
            catch { /* processo saiu */ }
        }
        return Build(changes, ctx.NowUtc, regeditRecent, current, EmulatorRegRules.MouseSoftwareRunning(names));
    }

    /// <summary>Logica pura (testavel): duas fotos + a corroboracao do regedit.</summary>
    public static List<Finding> Evaluate(RegSnapshot reference, RegSnapshot current, DateTime nowUtc, bool regeditRecent)
        => Build(EmulatorRegRules.Diff(reference, current), nowUtc, regeditRecent, current, null);

    /// <summary>Igual, com a lista de software de mouse aberto (vai em software_mouse).</summary>
    public static List<Finding> Evaluate(RegSnapshot reference, RegSnapshot current, DateTime nowUtc, bool regeditRecent,
        IReadOnlyList<string>? mouseSoftware)
        => Build(EmulatorRegRules.Diff(reference, current), nowUtc, regeditRecent, current, mouseSoftware);

    private static List<Finding> Build(List<RegChange> changes, DateTime nowUtc, bool regeditRecent,
        RegSnapshot? current = null, IReadOnlyList<string>? mouseSoftware = null)
    {
        if (changes.Count == 0) return new List<Finding>();

        // chaves de filtro (UpperFilters/LowerFilters) nunca contam como chave de emulador
        var filterKeys = changes.Count(c => EmulatorRegRules.IsInputFilterKey(c.Key));
        var emulatorChanges = changes
            .Where(c => !EmulatorRegRules.IsInputFilterKey(c.Key) && EmulatorRegRules.LooksLikeEmulator(c.Key))
            .ToList();
        var emulatorKeys = emulatorChanges.Count;
        var onlyFilters = filterKeys > 0 && filterKeys == changes.Count;
        var described = EmulatorRegRules.Describe(changes);
        var what = emulatorKeys > 0
            ? $"Registro de emulador mudou: {emulatorKeys} de {changes.Count} valor(es)"
            : onlyFilters
                ? "Filtro de entrada de mouse/teclado mudou"
                : "Ponteiro/mouse mudou no registro";
        var detail = $"{what}: {described}" + (regeditRecent ? "; regedit/reg aberto nas ultimas 2 h" : "");

        // "TiMi@HKCU\Software\XOptimizer": qual dica casou e onde (o juiz ve na hora se foi alarme falso)
        var hints = emulatorChanges
            .Select(c =>
            {
                var bang = c.Key.IndexOf('!');
                var key = bang >= 0 ? c.Key[..bang] : c.Key;
                return $"{EmulatorRegRules.MatchedHint(c.Key)}@{key}";
            })
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .Take(EmulatorRegRules.MaxListed)
            .ToList();
        string? filters = null;
        if (filterKeys > 0)
        {
            var extra = EmulatorRegRules.NonDefaultFilters(current);
            filters = extra.Count > 0 ? string.Join("; ", extra) : "nenhum";
        }
        var software = mouseSoftware is { Count: > 0 }
            ? string.Join("; ", mouseSoftware.Take(EmulatorRegRules.MaxListed))
            : null;

        return new List<Finding>
        {
            Finding.Create(FindingCodes.EmulatorRegChanged, Severity.Medium, Text.Truncate(what, 120),
                Text.Truncate(detail, 300), nowUtc)
                .With(("valores_mudados", changes.Count),
                      ("detalhes", described),
                      ("chaves_emulador", emulatorKeys),
                      ("regedit_recente", regeditRecent ? "sim" : "nao"),
                      ("dicas_emulador", hints.Count > 0 ? string.Join("; ", hints) : null),
                      ("software_mouse", software),
                      ("so_ponteiro", emulatorKeys == 0 && filterKeys == 0 ? "sim" : null),
                      ("filtros_entrada", filters)),
        };
    }
}