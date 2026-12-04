using System.Globalization;
using System.Text.RegularExpressions;

namespace HidraAC.Core;

/// <summary>De qual arquivo do PCA veio a linha: os dois formatos sao diferentes.</summary>
public enum PcaKind { AppLaunch, GeneralDb }

/// <summary>
/// Uma linha dos .txt do PCA (<c>%WINDIR%\appcompat\pca</c>). <see cref="Utc"/> e a hora gravada no proprio arquivo.
/// E' aqui que fica o rastro de quem rodou no PC mesmo DEPOIS de o executavel ser apagado.
/// </summary>
public sealed record PcaEntry(string Path, DateTime Utc, string Source, string? Status, string? Message, string? Publisher);

/// <summary>Um .exe que o Amcache registrou em algum momento da vida util do Windows (o hive guarda o nome).</summary>
public sealed record AmcacheFile(string Name, string Raw);

/// <summary>Mudanca de valor do registro entre duas fotos do mesmo lugar.</summary>
public readonly record struct RegChange(string Key, string Before, string After)
{
    /// <summary>Ex.: "HKCU\Control Panel\Mouse!MouseSpeed: 0 -&gt; 1".</summary>
    public override string ToString() => $"{Key}: {Before} -> {After}";
}

/// <summary>
/// v1.13 (app 1.11.0): PCA, Amcache e o registro do mouse. Os dois primeiros guardam rastro do CHEAT QUE JA FOI
/// APAGADO (Prefetch e BAM esquecem o que saiu do disco), o terceiro pega o "mouse falso" de emulador.
/// Tudo aqui e regra pura: quem le o disco e <c>Platform/Artifacts.cs</c>.
/// </summary>
public static class PcaRules
{
    /// <summary>Janela que PREFETCH_MATCH e BAM_MATCH cobram sozinhos: os dois olham as ultimas 24 h.</summary>
    public static readonly TimeSpan FreshWindow = TimeSpan.FromHours(24);

    /// <summary>Janela padrao do PCA (horas) quando a politica nao manda nada (mesma da telagem).</summary>
    public const int DefaultWindowHours = 48;

    /// <summary>Teto de linhas lidas por varredura (evita comer memoria em maquina com PCA gigante).</summary>
    public const int MaxEntries = 4000;

    /// <summary>Teto de achados de PCA por varredura.</summary>
    public const int MaxFindings = 15;

    /// <summary>Nome da fonte que vai no campo "fonte" do achado.</summary>
    public static string SourceOf(PcaKind kind) => kind == PcaKind.GeneralDb ? "general_db" : "app_launch";

    /// <summary>PcaGeneralDb*.txt = banco geral; qualquer outro Pca*.txt = diccionario de lancamentos.</summary>
    public static PcaKind KindOf(string fileName)
        => fileName.Contains("GeneralDb", StringComparison.OrdinalIgnoreCase) ? PcaKind.GeneralDb : PcaKind.AppLaunch;

    /// <summary>
    /// PcaAppLaunchDic.txt: "caminho|2026-12-02 22:18:10.011" (2 campos, data em UTC).
    /// PcaGeneralDb*.txt: 8 campos "data UTC|status|caminho|produto|assinante|versao|mrid|mensagem".
    /// Devolve null quando falta caminho ou data boa. Datas em UTC, como o Windows grava.
    /// </summary>
    public static PcaEntry? ParseLine(string? line, PcaKind kind)
    {
        if (string.IsNullOrWhiteSpace(line)) return null;
        var parts = line.Split('|');
        if (kind == PcaKind.AppLaunch)
        {
            if (parts.Length != 2) return null;
            var path = parts[0].Trim();
            if (path.Length == 0 || !TryDate(parts[1], out var when)) return null;
            return new PcaEntry(path, when, SourceOf(kind), null, null, null);
        }
        if (parts.Length < 3 || !TryDate(parts[0], out var when2)) return null;
        var path2 = parts[2].Trim();
        if (path2.Length == 0) return null;
        var status = parts[1].Trim();
        var message = parts[^1].Trim();
        var publisher = parts.Length >= 5 ? parts[4].Trim() : "";
        return new PcaEntry(
            path2, when2, SourceOf(kind),
            status.Length == 0 ? null : status,
            message.Length == 0 ? null : message,
            publisher.Length == 0 ? null : publisher);
    }

    /// <summary>Data como o Windows escreve ("2026-12-02 22:18:10.011"): sempre UTC.</summary>
    private static bool TryDate(string value, out DateTime utc)
        => DateTime.TryParse(value.Trim(), CultureInfo.InvariantCulture,
            DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out utc);

    /// <summary>Passagem do shim de driver do PCA (DetectorShim_KernelDriver e companhia).</summary>
    public static bool IsDriverShim(PcaEntry e)
        => Contains(e.Message, "shim") || Contains(e.Message, "kernel driver");

    /// <summary>Status 1 = driver bloqueado; tambem vale mensagem dizendo "block" na hora de resolver.</summary>
    public static bool IsDriverBlocked(PcaEntry e)
        => e.Status == "1" || (Contains(e.Message, "block") && Contains(e.Message, "driver"));

    /// <summary>PCA desligado por politica: DisablePCA=1 no HKLM e/ou HKCU (SOFTWARE\Policies\...\AppCompat).</summary>
    public static bool Disabled(int? machinePolicy, int? userPolicy) => machinePolicy == 1 || userPolicy == 1;

    /// <summary>
    /// Reportar esta entrada ou nao (a parte que evita triplicar o mesmo programa):
    /// • arquivo NAO existe mais no disco -&gt; sempre: esse e o caso do cheat apagado, e Prefetch/BAM ya esqueceram dele;
    /// • arquivo existe e esta dentro das 24 h que Prefetch/BAM cobrem -&gt; deixa para os dois (senao o mesmo lancamento
    /// aparece tres vezes);
    /// • fora disso (velho, ou Prefetch desligado) -&gt; reporta.
    /// </summary>
    public static bool ShouldReport(PcaEntry entry, DateTime nowUtc, bool existsOnDisk, bool freshCoveredByPrefetch)
    {
        if (!existsOnDisk) return true;
        if (!freshCoveredByPrefetch) return true;
        var age = nowUtc - entry.Utc;
        if (age <= TimeSpan.Zero) return true; // data no futuro: relogio mexido no meio da corrida
        return age > FreshWindow;
    }

    /// <summary>Caminho como o PCA grava pode vir com variavel de ambiente ("%USERPROFILE%\…").</summary>
    public static string Expand(string? path)
        => string.IsNullOrWhiteSpace(path) ? "" : Environment.ExpandEnvironmentVariables(path.Trim());

    private static bool Contains(string? haystack, string needle)
        => !string.IsNullOrEmpty(haystack) && haystack.Contains(needle, StringComparison.OrdinalIgnoreCase);
}

/// <summary>Regras do Amcache.hve: extrair nomes de .exe e agrupar por nome.</summary>
public static class AmcacheRules
{
    public const int MaxFiles = 40_000;
    public const int MaxFindings = 12;

    /// <summary>
    /// Treco qualquer terminando em .exe, com espaco e barra dentro ("Cheat Engine.exe", "C:\Users\x\a.exe"):
    /// o hive mistura caminhos e lixo nas mesmas celulas. Casa e valida depois.
    /// </summary>
    private static readonly Regex ExeRun = new(@"[A-Za-z0-9._'()+\- \\:]{2,240}?\.exe\b",
        RegexOptions.CultureInvariant, TimeSpan.FromSeconds(2));

    /// <summary>Só nome de arquivo: sem acento, sem virgula, sem parentese solto.</summary>
    private static readonly Regex ValidName = new(@"^[A-Za-z0-9._'()+\- ]+$", RegexOptions.CultureInvariant, TimeSpan.FromSeconds(2));

    /// <summary>Prefijo de disco que o hive grava ("\\Device\\HarddiskVolume3\\") e nao significa nada pro jogador.</summary>
    private static readonly Regex DevicePrefix = new(@"^\\Device\\[A-Za-z]+?[0-9]*\\", RegexOptions.CultureInvariant, TimeSpan.FromSeconds(2));

    /// <summary>
    /// Varre um pedaco decodificado e acrescenta os .exe validos. Alinhamento errado gera lixo filtrado aqui.
    /// </summary>
    public static void Extract(string decoded, List<AmcacheFile> into, HashSet<AmcacheFile>? seen = null)
    {
        foreach (Match m in ExeRun.Matches(decoded))
        {
            var name = Pick(SignatureMatcher.FileName(m.Value.Trim()));
            if (name.Length < 5 || name.Length > 200) continue;
            if (!name.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)) continue;
            if (!ValidName.IsMatch(name)) continue;
            if (name.Any(char.IsControl)) continue;
            if (seen is not null && !seen.Add(new AmcacheFile(name, m.Value.Trim()))) continue;
            into.Add(new AmcacheFile(name, m.Value.Trim()));
            if (into.Count >= MaxFiles) return;
        }
    }

    /// <summary>
    /// O nome de verdade. Com UM espaco no meio ("Cheat Engine.exe") o inteiro vale; com texto colado antes
    /// ("texto depois disso aimbot.exe") vale o que vem depois do ultimo espaco.
    /// </summary>
    public static string Pick(string name)
    {
        var trimmed = name.Trim();
        return trimmed.Count(c => c == ' ') <= 1 ? trimmed : trimmed[(trimmed.LastIndexOf(' ') + 1)..];
    }

    /// <summary>Caminho legivel: tira o prefixo de dispositivo e devolve o que o resto ve no explorer.</summary>
    public static string Pretty(string? raw)
    {
        var value = (raw ?? "").Trim();
        return value.Length == 0 ? "" : DevicePrefix.Replace(value, string.Empty, 1);
    }

    /// <summary>Agrupamento por nome (o hive repete o mesmo executavel em varios registros).</summary>
    public static List<IGrouping<string, AmcacheFile>> GroupByName(IEnumerable<AmcacheFile> files)
        => files.GroupBy(f => f.Name, StringComparer.OrdinalIgnoreCase).ToList();
}

/// <summary>Foto de valores do registro ("<c>raiz!subchave!valor</c>" -&gt; texto). A primeira foto e so referencia.</summary>
public sealed record RegSnapshot(Dictionary<string, string> Values, string? Error)
{
    public static readonly RegSnapshot Empty = new(new Dictionary<string, string>(StringComparer.Ordinal), null);

    /// <summary>Só compara quando as duas fotos dao (sem erro e com valores).</summary>
    public bool Usable => Error is null && Values.Count > 0;
}

/// <summary>Registro do ponteiro/emulador: diff entre duas fotos e as chaves que entregam emulador.</summary>
public static class EmulatorRegRules
{
    /// <summary>Trechos de nome de subchave que entregam emulador de Android ("mouse falso" costuma morar ai).</summary>
    public static readonly string[] EmulatorHints =
    {
        "BlueStacks", "Bluestacks", "LDPlayer", "Nox", "MEmu", "Microvirt",
        "MSI App Player", "Gameloop", "TiMi", "Droid4X", "YouWave", "Android",
    };

    /// <summary>Quantas mudancas ir para o detail; o total vai em "valores_mudados".</summary>
    public const int MaxReportedChanges = 6;

    /// <summary>Teto de valores lidos por varredura (Control Panel\Mouse + chaves de emulador).</summary>
    public const int MaxValues = 2000;

    /// <summary>Janela que corrobora ajuste manual ("regedit/reg aberto nas ultimas horas").</summary>
    public static readonly TimeSpan RegeditWindow = TimeSpan.FromHours(2);

    public static bool LooksLikeEmulator(string? keyOrName)
        => !string.IsNullOrWhiteSpace(keyOrName)
           && EmulatorHints.Any(h => keyOrName.Contains(h, StringComparison.OrdinalIgnoreCase));

    /// <summary>
    /// Diferenca entre duas fotos. Primeira foto = referencia (nada muda); valor que sumiu conta como removido.
    /// Ordem fixa por chave para o achado sair igual em toda maquina (dedupe do servidor e por codigo+texto).
    /// </summary>
    public static List<RegChange> Diff(RegSnapshot previous, RegSnapshot current)
    {
        var changes = new List<RegChange>();
        if (!previous.Usable || !current.Usable) return changes;
        foreach (var (key, value) in current.Values)
        {
            if (previous.Values.TryGetValue(key, out var was))
            {
                if (!string.Equals(was, value, StringComparison.Ordinal)) changes.Add(new RegChange(key, was, value));
            }
            else
            {
                changes.Add(new RegChange(key, "", value));
            }
        }
        foreach (var (key, was) in previous.Values)
            if (!current.Values.ContainsKey(key))
                changes.Add(new RegChange(key, was, ""));
        changes.Sort((a, b) => StringComparer.Ordinal.Compare(a.Key, b.Key));
        return changes;
    }

    /// <summary>"a: x -&gt; y; b: x -&gt; y (+n)". Sem mudanca devolve vazio.</summary>
    public static string Describe(IEnumerable<RegChange> changes)
    {
        var all = changes as IList<RegChange> ?? changes.ToList();
        if (all.Count == 0) return "";
        var shown = string.Join("; ", all.Take(MaxReportedChanges).Select(c => c.ToString()));
        var rest = all.Count - Math.Min(all.Count, MaxReportedChanges);
        return rest > 0 ? $"{shown} (+{rest})" : shown;
    }
}