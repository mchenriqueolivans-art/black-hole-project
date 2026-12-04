using System.Buffers.Binary;
using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace HidraAC.Core;

/// <summary>De qual arquivo do PCA veio a linha: os dois formatos sao diferentes.</summary>
public enum PcaKind { AppLaunch, GeneralDb }

/// <summary>
/// Uma linha dos .txt do PCA (<c>%WINDIR%\appcompat\pca</c>). <see cref="Utc"/> e a hora gravada no proprio arquivo.
/// E' aqui que fica o rastro de quem rodou no PC mesmo DEPOIS de o executavel ser apagado.
/// </summary>
/// <remarks>
/// Aprimoramento (ramo aprimora-drael): <see cref="Product"/> (campo 4) e <see cref="Version"/> (campo 6) do
/// PcaGeneralDb tambem sao guardados; parametros opcionais no fim, o record continua compativel.
/// </remarks>
public sealed record PcaEntry(string Path, DateTime Utc, string Source, string? Status, string? Message, string? Publisher,
    string? Product = null, string? Version = null);

/// <summary>Um .exe que o Amcache registrou em algum momento da vida util do Windows (o hive guarda o nome).</summary>
/// <param name="FromLog">
/// Aprimoramento: true = o nome so apareceu no Amcache.hve.LOG1/.LOG2 (gravacao recente ainda nao consolidada no
/// hive principal).
/// </param>
public sealed record AmcacheFile(string Name, string Raw, bool FromLog = false);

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

    /// <summary>
    /// Aprimoramento: PCA_DRIVER_BLOCKED tem orcamento PROPRIO, do mesmo tamanho do de PCA_MATCH (15). Nenhum dos dois
    /// tipos sai com menos achados do que antes (quando dividiam um teto so); no total sao no maximo 30.
    /// </summary>
    public const int MaxDriverFindings = MaxFindings;

    /// <summary>
    /// O Prefetch so "cobre" as ultimas 24 h (e o PCA pode deixar o lancamento fresco para PREFETCH_MATCH/BAM_MATCH)
    /// quando ele de fato esta gravando e sendo lido: EnablePrefetcher != 0, SysMain rodando e o app com admin (sem
    /// admin a pasta Prefetch nao e legivel). Qualquer duvida (null) = nao cobre, e o PCA reporta ele mesmo.
    /// </summary>
    public static bool PrefetchCovers(int? enablePrefetcher, bool? sysMainRunning, bool isAdmin)
        => enablePrefetcher is int e && e != 0 && sysMainRunning == true && isAdmin;

    /// <summary>Onde o DisablePCA=1 esta: "hklm", "hkcu", "hklm+hkcu" (vazio quando nenhum dos dois).</summary>
    public static string DisabledWhere(int? machinePolicy, int? userPolicy)
        => machinePolicy == 1 && userPolicy == 1 ? "hklm+hkcu"
            : machinePolicy == 1 ? "hklm"
            : userPolicy == 1 ? "hkcu"
            : "";

    /// <summary>
    /// Caminho sem letra de unidade (o PcaGeneralDb grava arquivo de outro disco como "\drives\AnyDesk.exe"):
    /// comeca com UMA barra so (nada de "\\server\..." nem "\\?\...").
    /// </summary>
    public static bool IsDriveLess(string? path)
        => !string.IsNullOrEmpty(path) && path.Length >= 2 && path[0] == '\\' && path[1] != '\\';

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
        var product = parts.Length >= 4 ? parts[3].Trim() : "";
        var version = parts.Length >= 6 ? parts[5].Trim() : "";
        return new PcaEntry(
            path2, when2, SourceOf(kind),
            status.Length == 0 ? null : status,
            message.Length == 0 ? null : message,
            publisher.Length == 0 ? null : publisher,
            product.Length == 0 ? null : product,
            version.Length == 0 ? null : version);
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
    /// <remarks>
    /// Aprimoramento: as duas classes aceitam tambem letra acentuada (Latin-1 sem × e ÷, Latin Extended-A) e
    /// cirilico, entao "CheatEngineç.exe"/"AimbotGrátis.exe" entram. Quantificador, \b e timeouts iguais.
    /// </remarks>
    private static readonly Regex ExeRun = new(@"[A-Za-z0-9._'()+\- \\:\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u017F\u0400-\u04FF]{2,240}?\.exe\b",
        RegexOptions.CultureInvariant, TimeSpan.FromSeconds(2));

    /// <summary>Só nome de arquivo: sem virgula, sem parentese solto (letra acentuada/cirilica vale, como no ExeRun).</summary>
    private static readonly Regex ValidName = new(@"^[A-Za-z0-9._'()+\- \u00C0-\u00D6\u00D8-\u00F6\u00F8-\u017F\u0400-\u04FF]+$",
        RegexOptions.CultureInvariant, TimeSpan.FromSeconds(2));

    /// <summary>Prefijo de disco que o hive grava ("\\Device\\HarddiskVolume3\\") e nao significa nada pro jogador.</summary>
    private static readonly Regex DevicePrefix = new(@"^\\Device\\[A-Za-z]+?[0-9]*\\", RegexOptions.CultureInvariant, TimeSpan.FromSeconds(2));

    /// <summary>
    /// Varre um pedaco decodificado e acrescenta os .exe validos. Alinhamento errado gera lixo filtrado aqui.
    /// </summary>
    public static void Extract(string decoded, List<AmcacheFile> into, HashSet<AmcacheFile>? seen = null)
    {
        foreach (Match m in ExeRun.Matches(decoded))
        {
            var name = StripLeadingNonAscii(Pick(SignatureMatcher.FileName(m.Value.Trim())));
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
    /// Fechamento do ramo (1.14.0): byte de cabecalho de celula do hive (0xC0..0xFF / 0x04xx) decodificado como letra
    /// acentuada/cirilica GRUDADA antes de um nome ASCII ("àcheat.exe") virava outro nome — partia o agrupamento e
    /// gastava vaga do teto. Letra nao ASCII no INICIO sai quando o resto comeca com letra/digito ASCII e ainda e um
    /// nome (≥ 5 caracteres): fica igual ao que o regex ASCII do main achava ("Ácaro.exe" → "caro.exe"). Acento no
    /// meio ("AimbotGrátis.exe") e nome todo cirilico ("читер.exe") continuam inteiros.
    /// </summary>
    public static string StripLeadingNonAscii(string name)
    {
        if (string.IsNullOrEmpty(name) || name[0] < 128) return name;
        var i = 0;
        while (i < name.Length && name[i] >= 128) i++;
        if (i >= name.Length || !char.IsAsciiLetterOrDigit(name[i])) return name;
        var rest = name[i..];
        return rest.Length >= 5 ? rest : name;
    }

    /// <summary>
    /// Igual a <see cref="Extract"/>, mas estouro de tempo do regex nao perde o que ja foi acumulado em
    /// <paramref name="into"/>: devolve false (varredura parcial) em vez de lancar.
    /// </summary>
    public static bool TryExtract(string decoded, List<AmcacheFile> into, HashSet<AmcacheFile>? seen = null)
    {
        try
        {
            Extract(decoded, into, seen);
            return true;
        }
        catch (RegexMatchTimeoutException)
        {
            return false;
        }
    }

    /// <summary>
    /// Nome sem acento ("Trapaça.exe" -&gt; "Trapaca.exe"): segunda chance para assinatura escrita em ASCII.
    /// So tira as marcas da decomposicao (FormD); o resto fica igual.
    /// </summary>
    public static string Fold(string? name)
    {
        if (string.IsNullOrEmpty(name)) return "";
        string decomposed;
        try { decomposed = name.Normalize(NormalizationForm.FormD); }
        catch (ArgumentException) { return name; }
        var sb = new StringBuilder(decomposed.Length);
        foreach (var c in decomposed)
            if (CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.NonSpacingMark) sb.Append(c);
        try { return sb.ToString().Normalize(NormalizationForm.FormC); }
        catch (ArgumentException) { return sb.ToString(); }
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

/// <summary>
/// Leitor MINIMO de hive do registro (formato regf), so para uma coisa: a hora de gravacao (LastWriteTime) das
/// chaves InventoryApplicationFile do Amcache, cujo nome e "&lt;arquivo&gt;.exe|&lt;hash hex&gt;". Serve para separar
/// historico antigo de coisa recente — NAO e hora de execucao (o Windows regrava a chave) e nunca sobe severidade.
/// Tudo com checagem de limite; buffer estranho devolve o que ja achou e nunca lanca.
/// </summary>
public static class RegfMini
{
    private const int BaseBlock = 0x1000;
    private const int HbinHeader = 0x20;
    private const int NkNameLength = 0x48;
    private const int NkName = 0x4C;
    private const ushort CompressedName = 0x20;

    /// <summary>"arquivo.exe" (minusculas) -&gt; maior LastWriteTime (UTC) visto numa chave "arquivo.exe|hex".</summary>
    public static Dictionary<string, DateTime> InventoryTimes(ReadOnlySpan<byte> hive, int maxSteps = 2_000_000)
    {
        var map = new Dictionary<string, DateTime>(StringComparer.Ordinal);
        try { Walk(hive, maxSteps, map); }
        catch { /* buffer estranho: fica o que ja foi achado */ }
        return map;
    }

    private static void Walk(ReadOnlySpan<byte> hive, int maxSteps, Dictionary<string, DateTime> map)
    {
        if (hive.Length < BaseBlock + HbinHeader) return;
        if (hive[0] != (byte)'r' || hive[1] != (byte)'e' || hive[2] != (byte)'g' || hive[3] != (byte)'f') return;
        var min = new DateTime(2000, 1, 1, 0, 0, 0, DateTimeKind.Utc);
        var max = DateTime.UtcNow.AddDays(1);
        long steps = 0;
        long pos = BaseBlock;
        while (pos + HbinHeader <= hive.Length)
        {
            if (++steps > maxSteps) return;
            var at = (int)pos;
            if (hive[at] != (byte)'h' || hive[at + 1] != (byte)'b' || hive[at + 2] != (byte)'i' || hive[at + 3] != (byte)'n') return;
            long size = BinaryPrimitives.ReadInt32LittleEndian(hive.Slice(at + 8, 4));
            if (size <= 0 || size % BaseBlock != 0 || pos + size > hive.Length) return;
            var end = pos + size;
            long cell = pos + HbinHeader;
            while (cell + 4 <= end)
            {
                if (++steps > maxSteps) return;
                long raw = BinaryPrimitives.ReadInt32LittleEndian(hive.Slice((int)cell, 4));
                var abs = Math.Abs(raw);
                if (abs < 8 || abs % 8 != 0 || cell + abs > end) break; // celula corrompida: abandona este hbin
                if (raw < 0) TryNk(hive.Slice((int)cell + 4, (int)abs - 4), map, min, max);
                cell += abs;
            }
            pos = end;
        }
    }

    private static void TryNk(ReadOnlySpan<byte> data, Dictionary<string, DateTime> map, DateTime min, DateTime max)
    {
        if (data.Length < NkName || data[0] != (byte)'n' || data[1] != (byte)'k') return;
        var flags = BinaryPrimitives.ReadUInt16LittleEndian(data.Slice(2, 2));
        var fileTime = BinaryPrimitives.ReadInt64LittleEndian(data.Slice(4, 8));
        int nameLength = BinaryPrimitives.ReadUInt16LittleEndian(data.Slice(NkNameLength, 2));
        if (nameLength < 7 || NkName + nameLength > data.Length) return;
        var rawName = data.Slice(NkName, nameLength);
        string name;
        if ((flags & CompressedName) != 0) name = Encoding.Latin1.GetString(rawName);
        else if (nameLength % 2 == 0) name = Encoding.Unicode.GetString(rawName);
        else return;

        var bar = name.IndexOf('|');
        if (bar < 5 || bar == name.Length - 1) return;
        var file = name[..bar];
        if (!file.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)) return;
        for (var i = bar + 1; i < name.Length; i++)
            if (!Uri.IsHexDigit(name[i])) return;
        if (fileTime <= 0) return;
        DateTime when;
        try { when = DateTime.FromFileTimeUtc(fileTime); }
        catch (ArgumentOutOfRangeException) { return; }
        if (when < min || when > max) return;
        var key = file.ToLowerInvariant();
        if (!map.TryGetValue(key, out var was) || when > was) map[key] = when;
    }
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
        // aprimoramento (aprimora-drael): XuanZhi (LDPlayer), MuMu (NetEase), MobileGamePC (Gameloop da Tencent).
        // "Netease" de proposito NAO e dica de raiz: pegaria jogos da NetEase (Marvel Rivals, Naraka).
        "XuanZhi", "MuMu", "MobileGamePC",
    };

    /// <summary>
    /// Fabricante cuja raiz sob HKCU\Software NAO e emulador, mas que tem filho que e: so esses filhos sao lidos
    /// (prefixo do nome, sem diferenciar maiusculas). O resto da raiz do fabricante nunca entra na foto.
    /// </summary>
    public static readonly (string Vendor, string[] ChildPrefixes)[] VendorChildren =
    {
        ("Tencent", new[] { "MobileGamePC", "GameLoop" }),
        ("Netease", new[] { "MuMu" }),
    };

    /// <summary>Classe de dispositivo Mouse (UpperFilters/LowerFilters legiveis sem admin).</summary>
    public const string MouseClass = "{4d36e96f-e325-11ce-bfc1-08002be10318}";

    /// <summary>Classe de dispositivo Teclado.</summary>
    public const string KeyboardClass = "{4d36e96b-e325-11ce-bfc1-08002be10318}";

    /// <summary>Prefixo das chaves das classes na foto ("...\Class\{guid}!UpperFilters").</summary>
    public const string ClassKeyPrefix = @"HKLM\SYSTEM\CurrentControlSet\Control\Class\";

    /// <summary>Filtros que o proprio Windows poe nas duas classes (nao contam como filtro de entrada extra).</summary>
    public static readonly string[] DefaultInputFilters = { "mouclass", "kbdclass" };

    /// <summary>Processos de software de mouse/teclado de fabricante (contexto para o juiz, nunca acusa).</summary>
    public static readonly string[] MouseSoftware =
    {
        "lghub", "lghub_agent", "RazerCentralService", "Razer Synapse", "RazerSynapse", "iCUE",
        "SteelSeriesGG", "SteelSeriesEngine", "Bloody",
    };

    /// <summary>Teto de itens nas listas novas do achado (dicas_emulador, software_mouse).</summary>
    public const int MaxListed = 6;

    /// <summary>Primeira dica de emulador que casa (mesma regra do <see cref="LooksLikeEmulator"/>); null = nenhuma.</summary>
    public static string? MatchedHint(string? key)
        => string.IsNullOrWhiteSpace(key)
            ? null
            : EmulatorHints.FirstOrDefault(h => key.Contains(h, StringComparison.OrdinalIgnoreCase));

    /// <summary>Filho aprovado de um fabricante (Tencent\MobileGamePC, Netease\MuMuPlayer-12.0...).</summary>
    public static bool IsVendorChild(string? vendor, string? child)
        => !string.IsNullOrWhiteSpace(vendor) && !string.IsNullOrWhiteSpace(child)
           && VendorChildren.Any(v => string.Equals(v.Vendor, vendor, StringComparison.OrdinalIgnoreCase)
                                      && v.ChildPrefixes.Any(p => child.StartsWith(p, StringComparison.OrdinalIgnoreCase)));

    /// <summary>A raiz e de um fabricante da lista <see cref="VendorChildren"/>?</summary>
    public static bool IsVendor(string? name)
        => !string.IsNullOrWhiteSpace(name)
           && VendorChildren.Any(v => string.Equals(v.Vendor, name, StringComparison.OrdinalIgnoreCase));

    /// <summary>Chave de UpperFilters/LowerFilters da classe de mouse ou de teclado.</summary>
    public static bool IsInputFilterKey(string? key)
        => !string.IsNullOrEmpty(key)
           && key.StartsWith(ClassKeyPrefix, StringComparison.OrdinalIgnoreCase)
           && (key.Contains(MouseClass, StringComparison.OrdinalIgnoreCase) || key.Contains(KeyboardClass, StringComparison.OrdinalIgnoreCase))
           && (key.EndsWith("!UpperFilters", StringComparison.OrdinalIgnoreCase) || key.EndsWith("!LowerFilters", StringComparison.OrdinalIgnoreCase));

    /// <summary>Filtros de entrada que nao sao os do Windows (mouclass/kbdclass), distintos e em ordem.</summary>
    public static List<string> NonDefaultFilters(RegSnapshot? snapshot)
    {
        if (snapshot is null) return new List<string>();
        return snapshot.Values
            .Where(kv => IsInputFilterKey(kv.Key))
            .SelectMany(kv => (kv.Value ?? "").Split('|'))
            .Select(n => n.Trim())
            .Where(n => n.Length > 0 && !DefaultInputFilters.Contains(n, StringComparer.OrdinalIgnoreCase))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .OrderBy(n => n, StringComparer.OrdinalIgnoreCase)
            .ToList();
    }

    /// <summary>Processos de software de mouse rodando (prefixo do nome), distintos, em ordem, no maximo 6.</summary>
    public static List<string> MouseSoftwareRunning(IEnumerable<string?>? processNames)
    {
        if (processNames is null) return new List<string>();
        return processNames
            .Where(n => !string.IsNullOrWhiteSpace(n)
                        && MouseSoftware.Any(m => n!.StartsWith(m, StringComparison.OrdinalIgnoreCase)))
            .Select(n => n!.Trim())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .OrderBy(n => n, StringComparer.OrdinalIgnoreCase)
            .Take(MaxListed)
            .ToList();
    }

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