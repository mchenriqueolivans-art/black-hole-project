using System.Globalization;
using System.Text;
using HidraAC.Core;
using Microsoft.Win32;

namespace HidraAC.Platform;

/// <summary>
/// Rastro que sobra quando o executavel JA FOI APAGADO: os .txt do PCA (Program Cache / App Launcher).
/// Prefetch e BAM so conhecem o que existe hoje; o PCA guarda a historia da janela inteira.
/// </summary>
public static class PcaReader
{
    /// <summary>Maior .txt que vale a pena ler (PcaGeneralDb0.txt ja passa de 200 KB em maquina movimentada).</summary>
    private const int MaxBytes = 16 * 1024 * 1024;

    public static string Dir => Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.Windows), "appcompat", "pca");

    /// <summary>
    /// Le todos os Pca*.txt desde <paramref name="sinceUtc"/> e devolve em ordem cronologica inversa, sem linha
    /// repetida (o mesmo lancamento aparece nos dois formatos de arquivo). Nunca lanca.
    /// </summary>
    public static List<PcaEntry> Read(DateTime sinceUtc, int max = PcaRules.MaxEntries)
    {
        var found = new List<PcaEntry>();
        string[] files;
        try { files = Directory.GetFiles(Dir, "Pca*.txt"); }
        catch { return found; }

        foreach (var file in files)
        {
            string text;
            try { text = ReadText(file); }
            catch { continue; }
            var kind = PcaRules.KindOf(Path.GetFileName(file));
            foreach (var line in text.Split('\n'))
            {
                var entry = PcaRules.ParseLine(line.TrimEnd('\r'), kind);
                if (entry is null || entry.Utc < sinceUtc) continue;
                found.Add(entry);
                // teto bruto de leitura: o corte final (idade/assinatura) acontece no check
                if (found.Count >= max * 4) break;
            }
            if (found.Count >= max * 4) break;
        }

        return found
            .GroupBy(e => (e.Path, e.Utc))
            .Select(g => g.First())
            .OrderByDescending(e => e.Utc)
            .Take(max)
            .ToList();
    }

    /// <summary>
    /// O caminho que o PCA anotou ainda existe no disco? false = foi apagado ou renomeado - e ai que o PCA e o
    /// Amcache sao a unica prova de que o programa rodou.
    /// </summary>
    public static bool ExistsOnDisk(string? pcaPath)
    {
        var path = PcaRules.Expand(pcaPath);
        if (path.Length == 0 || path.Length > 260) return false;
        try { return File.Exists(path) || Directory.Exists(path); }
        catch { return false; }
    }

    /// <summary>Teto de unidades testadas para um caminho sem letra (A: a Z:).</summary>
    public const int MaxDrives = 26;

    /// <summary>
    /// Onde o arquivo do PCA esta de verdade. Diferente de <see cref="ExistsOnDisk"/> (que continua sendo o booleano
    /// do <see cref="PcaRules.ShouldReport"/>, com o teto de 260): caminho sem letra ("\drives\AnyDesk.exe", que o
    /// PcaGeneralDb grava para arquivo de outro disco) e testado em cada unidade, e caminho longo nao tem teto.
    /// Raizes padrao: unidades Fixas/Removiveis prontas (passe a lista ja lida, uma vez por varredura). Nunca lanca.
    /// </summary>
    public static PcaLocation Locate(string? pcaPath, Func<IEnumerable<string>>? driveRoots = null, Func<string, bool>? exists = null)
    {
        var path = PcaRules.Expand(pcaPath);
        if (path.Length == 0) return new PcaLocation(null, false, 0);
        exists ??= DefaultExists;
        if (PcaRules.IsDriveLess(path))
        {
            IEnumerable<string> roots;
            try { roots = (driveRoots ?? DriveRoots)(); }
            catch { roots = Array.Empty<string>(); }
            var checkedDrives = 0;
            foreach (var root in roots.Take(MaxDrives))
            {
                if (string.IsNullOrWhiteSpace(root)) continue;
                checkedDrives++;
                var candidate = root.TrimEnd('\\', '/') + path;
                if (SafeExists(exists, candidate)) return new PcaLocation(candidate, true, checkedDrives);
            }
            return new PcaLocation(null, true, checkedDrives);
        }
        return SafeExists(exists, path) ? new PcaLocation(path, false, 0) : new PcaLocation(null, false, 0);
    }

    /// <summary>Raizes das unidades Fixas e Removiveis prontas ("C:\", "D:\"...), no maximo 26. Nunca lanca.</summary>
    public static IReadOnlyList<string> DriveRoots()
    {
        var roots = new List<string>();
        DriveInfo[] drives;
        try { drives = DriveInfo.GetDrives(); }
        catch { return roots; }
        foreach (var d in drives)
        {
            try
            {
                if ((d.DriveType == DriveType.Fixed || d.DriveType == DriveType.Removable) && d.IsReady)
                    roots.Add(d.RootDirectory.FullName);
            }
            catch { /* unidade sumiu no meio: pula */ }
            if (roots.Count >= MaxDrives) break;
        }
        return roots;
    }

    private static bool DefaultExists(string path) => File.Exists(path) || Directory.Exists(path);

    private static bool SafeExists(Func<string, bool> exists, string path)
    {
        try { return exists(path); }
        catch { return false; }
    }

    /// <summary>Provedor de code pages (1252 etc.) registrado uma vez so.</summary>
    private static readonly Lazy<bool> CodePages = new(() =>
    {
        try
        {
            Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
            return true;
        }
        catch
        {
            return false;
        }
    });

    /// <summary>
    /// Codificacao do ramo ANSI: a code page ANSI do SISTEMA (kernel32!GetACP — 1252 no Windows em portugues, a que o
    /// PcaAppLaunchDic usa ao gravar). Fechamento do ramo (1.14.0): antes vinha da cultura do USUARIO (formato
    /// regional); Windows PT-BR com regiao Japao/China decodificava em 932/936 e engolia a letra depois de cada acento
    /// (o caminho saia errado e o PCA_MATCH dizia "JA APAGADO" sem ser). Sem GetACP, a da cultura; qualquer falha,
    /// Latin1, como era antes.
    /// </summary>
    internal static Encoding AnsiEncoding(int? ansiCodePage = null)
    {
        try
        {
            _ = CodePages.Value;
            var cp = ansiCodePage ?? SystemAnsiCodePage() ?? CultureInfo.CurrentCulture.TextInfo.ANSICodePage;
            return cp > 0 ? Encoding.GetEncoding(cp) : Encoding.Latin1;
        }
        catch
        {
            return Encoding.Latin1;
        }
    }

    [System.Runtime.InteropServices.DllImport("kernel32.dll")]
    private static extern uint GetACP();

    /// <summary>Code page ANSI do sistema (GetACP); null se a chamada falhar ou devolver 0.</summary>
    internal static int? SystemAnsiCodePage()
    {
        try
        {
            var cp = (int)GetACP();
            return cp > 0 ? cp : null;
        }
        catch
        {
            return null;
        }
    }

    /// <summary>
    /// Decodifica os bytes de um Pca*.txt: UTF-16LE (com ou sem BOM) igual a antes; o resto pela code page ANSI
    /// (<paramref name="ansiCodePage"/> para teste; null = a da cultura atual).
    /// </summary>
    public static string ReadText(byte[] bytes, int? ansiCodePage = null)
    {
        if (bytes.Length >= 2 && bytes[0] == 0xFF && bytes[1] == 0xFE) return Encoding.Unicode.GetString(bytes, 2, bytes.Length - 2);
        if (bytes.Length >= 4 && bytes[1] == 0 && bytes[3] == 0) return Encoding.Unicode.GetString(bytes);
        try { return AnsiEncoding(ansiCodePage).GetString(bytes); }
        catch { return Encoding.Latin1.GetString(bytes); }
    }

    /// <summary>UTF-16LE (com ou sem BOM) ou ANSI, igual a leitura usada na telagem.</summary>
    public static string ReadText(string file)
    {
        byte[] bytes;
        using (var stream = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete,
                   1 << 16, FileOptions.SequentialScan))
        {
            var length = (int)Math.Min(stream.Length, MaxBytes);
            bytes = new byte[length];
            var total = 0;
            while (total < length)
            {
                var read = stream.Read(bytes, total, length - total);
                if (read <= 0) break;
                total += read;
            }
            if (total < length) Array.Resize(ref bytes, total);
        }
        return ReadText(bytes);
    }
}

/// <summary>
/// Resultado do <see cref="PcaReader.Locate"/>: caminho onde o arquivo foi achado (null = em lugar nenhum), se o
/// caminho do PCA vinha sem letra de unidade e quantas unidades foram testadas.
/// </summary>
public sealed record PcaLocation(string? ResolvedPath, bool DriveLess, int DrivesChecked);

/// <summary>
/// Amcache.hve: banco que guarda nome/caminho de todo executavel ja registrado. O arquivo FICA para tras mesmo
/// depois de o .exe ser apagado - por isso serve para provar o cheat sumido.
/// Leitura sem VSS: abre com FileShare.ReadWrite e vasculha as strings UTF-16LE do hve inteiro.
/// </summary>
public static class AmcacheReader
{
    private const long MaxBytes = 64L * 1024 * 1024;

    public static string FilePath => Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.Windows), @"AppCompat\Programs", "Amcache.hve");

    /// <summary>Teto de leitura de cada Amcache.hve.LOG1/.LOG2.</summary>
    private const long MaxLogBytes = 16L * 1024 * 1024;

    private static List<AmcacheFile>? _cache;
    private static long _cachedSize = -1;
    private static long _cachedMtimeTicks = -1;
    private static Dictionary<string, DateTime>? _times;

    /// <summary>Cache proprio de cada log (.LOG1/.LOG2) por (tamanho, hora de escrita).</summary>
    private sealed class LogCache
    {
        public List<AmcacheFile> Files = new();
        public long Size = -1;
        public long MtimeTicks = -1;
        /// <summary>Fechamento do ramo: Environment.TickCount64 da ultima leitura de verdade (0 = nunca leu).</summary>
        public long ReadAtMs;
    }

    private static readonly LogCache[] Logs = { new(), new() };
    private static List<AmcacheFile>? _merged;

    /// <summary>
    /// Fechamento do ramo (1.14.0): os .LOG1/.LOG2 mudam a cada flush (qualquer programa aberto durante a partida mexe
    /// neles). Mudou ou nao, cada log so e relido no maximo uma vez a cada 10 min — a releitura (ate 16 MB, duas
    /// decodificacoes e o regex) nao vira pico de CPU/memoria no meio do jogo. A primeira leitura e na hora.
    /// </summary>
    public static readonly TimeSpan LogRereadEvery = TimeSpan.FromMinutes(10);

    /// <summary>
    /// Fechamento do ramo (1.14.0): leitura do hive que estourou o tempo do regex fica com o parcial (unido ao que ja
    /// se tinha) e e refeita depois deste intervalo mesmo sem o hive mudar — o fim do hive nao fica escondido a sessao
    /// inteira. Status continua "timeout" ate uma leitura completa.
    /// </summary>
    public static readonly TimeSpan IncompleteRetryEvery = TimeSpan.FromMinutes(5);

    private static long _incompleteAtMs; // 0 = a ultima leitura do hive foi completa

    /// <summary>O log pode ser relido agora? Nunca lido (ou forcado): sim. Senao so passado o intervalo.</summary>
    internal static bool LogDue(long readAtMs, long nowMs, bool force)
        => force || readAtMs == 0 || nowMs - readAtMs >= (long)LogRereadEvery.TotalMilliseconds || nowMs < readAtMs;

    /// <summary>A leitura parcial (timeout) ja pode ser refeita?</summary>
    internal static bool RetryIncomplete(long incompleteAtMs, long nowMs)
        => incompleteAtMs != 0 && (nowMs - incompleteAtMs >= (long)IncompleteRetryEvery.TotalMilliseconds || nowMs < incompleteAtMs);

    /// <summary>
    /// Parcial (timeout) + o que a leitura anterior achou: nada que ja foi visto some por causa do corte. Ordem: o
    /// parcial novo primeiro, depois o antigo que faltou; teto <see cref="AmcacheRules.MaxFiles"/>.
    /// </summary>
    internal static List<AmcacheFile> KeepPrevious(List<AmcacheFile> partial, IReadOnlyList<AmcacheFile>? previous)
    {
        if (previous is null || previous.Count == 0) return partial;
        var result = new List<AmcacheFile>(partial);
        var seen = new HashSet<AmcacheFile>(partial);
        foreach (var f in previous)
        {
            if (result.Count >= AmcacheRules.MaxFiles) break;
            if (seen.Add(f)) result.Add(f);
        }
        return result;
    }

    /// <summary>
    /// Aprimoramento: como foi a ultima leitura do hive principal — "ok", "sem_acesso" (UnauthorizedAccess),
    /// "ausente" (arquivo nao existe), "timeout" (regex estourou: ficou o parcial, cacheado) ou "erro".
    /// </summary>
    public static string LastStatus { get; private set; } = "ok";

    /// <summary>Milissegundos da ultima varredura real (0 quando tudo veio do cache).</summary>
    public static long LastMs { get; private set; }

    /// <summary>
    /// Aprimoramento: "arquivo.exe" (minusculas) -&gt; LastWriteTime da chave InventoryApplicationFile do hive (ver
    /// <see cref="RegfMini"/>). Vazio quando nao deu para ler. Mesma chave de cache da lista.
    /// </summary>
    public static IReadOnlyDictionary<string, DateTime> Times
        => (IReadOnlyDictionary<string, DateTime>?)_times ?? new Dictionary<string, DateTime>();

    /// <summary>
    /// Lista de .exe registrados. Cacheia por (tamanho, hora de modificacao): enquanto o hive nao muda, a varredura
    /// de 6,5 MB nao se repete. Nunca lanca (sem acesso = lista anterior ou vazia).
    /// Aprimoramento: estouro do regex nao joga fora o parcial (e grava o cache igual, para nao refazer tudo a cada
    /// passada); os logs .LOG1/.LOG2 tambem sao varridos e nome que so esta neles entra com FromLog=true.
    /// Fechamento do ramo (1.14.0): o parcial se une ao que ja havia e e refeito em <see cref="IncompleteRetryEvery"/>;
    /// cada log e relido no maximo a cada <see cref="LogRereadEvery"/>.
    /// </summary>
    public static List<AmcacheFile> Scan(bool force = false)
    {
        var watch = System.Diagnostics.Stopwatch.StartNew();
        var scanned = false;
        try
        {
            var info = new FileInfo(FilePath);
            if (!info.Exists)
            {
                _cache = null;
                _times = null;
                _merged = null;
                _incompleteAtMs = 0;
                LastStatus = ProbeMissing(FilePath);
                LastMs = 0;
                return new List<AmcacheFile>();
            }
            var size = info.Length;
            var mtime = info.LastWriteTimeUtc.Ticks;
            var nowMs = Environment.TickCount64;
            var mainChanged = force || _cache is null || _cachedSize != size || _cachedMtimeTicks != mtime
                              || RetryIncomplete(_incompleteAtMs, nowMs); // fechamento: parcial e refeito em 5 min
            if (mainChanged)
            {
                scanned = true;
                var (buffer, total) = ReadAll(FilePath, MaxBytes);

                var found = new List<AmcacheFile>();
                var seen = new HashSet<AmcacheFile>();
                var complete = true;
                var slice = Math.Min(total, buffer.Length);
                if (slice > 0)
                {
                    // alinhamento par: o normal no hive
                    complete &= AmcacheRules.TryExtract(Encoding.Unicode.GetString(buffer, 0, slice - (slice % 2)), found, seen);
                    // alinhamento impar: parte das celulas comeca num byte torto
                    if (slice > 1 && found.Count < AmcacheRules.MaxFiles)
                        complete &= AmcacheRules.TryExtract(Encoding.Unicode.GetString(buffer, 1, slice - 1), found, seen);
                }

                _times = RegfMini.InventoryTimes(buffer.AsSpan(0, slice));
                // Fechamento do ramo: parcial nao apaga o que a leitura anterior ja tinha achado, e fica marcado
                // para ser refeito (IncompleteRetryEvery) mesmo sem o hive mudar.
                _cache = complete ? found : KeepPrevious(found, _cache);
                _cachedSize = size;
                _cachedMtimeTicks = mtime;
                _incompleteAtMs = complete ? 0 : Math.Max(1, nowMs);
                _merged = null;
                LastStatus = complete ? "ok" : "timeout";
            }

            var logsChanged = false;
            for (var i = 0; i < Logs.Length; i++)
                logsChanged |= ScanLog(FilePath + ".LOG" + (i + 1), Logs[i], force);
            if (logsChanged) scanned = true;

            if (_merged is null || mainChanged || logsChanged) _merged = Merge(_cache!, Logs);
            LastMs = scanned ? watch.ElapsedMilliseconds : 0;
            return _merged;
        }
        catch (UnauthorizedAccessException)
        {
            LastStatus = "sem_acesso";
            LastMs = scanned ? watch.ElapsedMilliseconds : 0;
            return _merged ?? _cache ?? new List<AmcacheFile>();
        }
        catch
        {
            LastStatus = "erro";
            LastMs = scanned ? watch.ElapsedMilliseconds : 0;
            return _merged ?? _cache ?? new List<AmcacheFile>();
        }
    }

    /// <summary>
    /// FileInfo.Exists diz false tanto para "nao existe" quanto para "pasta sem permissao" (app sem admin): uma
    /// abertura de teste separa os dois casos. Nada e lido.
    /// </summary>
    private static string ProbeMissing(string path)
    {
        try
        {
            using var _ = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 1);
            return "erro"; // abriu mas o FileInfo dizia que nao existia: estado estranho
        }
        catch (UnauthorizedAccessException) { return "sem_acesso"; }
        catch (FileNotFoundException) { return "ausente"; }
        catch (DirectoryNotFoundException) { return "ausente"; }
        catch { return "erro"; }
    }

    /// <summary>Hive principal primeiro; do log so entra nome que o hive nao tem (FromLog=true). Teto MaxFiles no total.</summary>
    private static List<AmcacheFile> Merge(List<AmcacheFile> main, LogCache[] logs)
    {
        var merged = new List<AmcacheFile>(main);
        var names = new HashSet<string>(main.Select(f => f.Name), StringComparer.OrdinalIgnoreCase);
        var added = new HashSet<AmcacheFile>();
        foreach (var log in logs)
            foreach (var f in log.Files)
            {
                if (merged.Count >= AmcacheRules.MaxFiles) return merged;
                if (names.Contains(f.Name)) continue;
                var fromLog = f with { FromLog = true };
                if (added.Add(fromLog)) merged.Add(fromLog);
            }
        return merged;
    }

    /// <summary>Varre um .LOGn (so nomes de .exe). Devolve true quando leu de novo (mudou). Falha = log vazio.</summary>
    private static bool ScanLog(string path, LogCache cache, bool force)
    {
        try
        {
            var info = new FileInfo(path);
            if (!info.Exists || info.Length == 0)
            {
                var had = cache.Files.Count > 0;
                cache.Files = new List<AmcacheFile>();
                cache.Size = -1;
                cache.MtimeTicks = -1;
                return had;
            }
            var size = info.Length;
            var mtime = info.LastWriteTimeUtc.Ticks;
            if (!force && cache.Size == size && cache.MtimeTicks == mtime) return false;
            // Fechamento do ramo: mudou, mas releitura so a cada LogRereadEvery (o que ja foi lido continua valendo).
            if (!LogDue(cache.ReadAtMs, Environment.TickCount64, force)) return false;

            var (buffer, total) = ReadAll(path, MaxLogBytes);
            var found = new List<AmcacheFile>();
            var seen = new HashSet<AmcacheFile>();
            if (total > 0)
            {
                AmcacheRules.TryExtract(Encoding.Unicode.GetString(buffer, 0, total - (total % 2)), found, seen);
                if (total > 1 && found.Count < AmcacheRules.MaxFiles)
                    AmcacheRules.TryExtract(Encoding.Unicode.GetString(buffer, 1, total - 1), found, seen);
            }
            cache.Files = found;
            cache.Size = size;
            cache.MtimeTicks = mtime;
            cache.ReadAtMs = Math.Max(1, Environment.TickCount64);
            return true;
        }
        catch
        {
            return false; // log trancado/sem acesso: fica o que ja havia (nunca derruba a leitura do hive)
        }
    }

    private static (byte[] Buffer, int Total) ReadAll(string path, long max)
    {
        using var stream = new FileStream(path, FileMode.Open, FileAccess.Read,
            FileShare.ReadWrite | FileShare.Delete, 1 << 20, FileOptions.SequentialScan);
        var buffer = new byte[(int)Math.Min(stream.Length, max)];
        var total = 0;
        while (total < buffer.Length)
        {
            var read = stream.Read(buffer, total, buffer.Length - total);
            if (read <= 0) break;
            total += read;
        }
        return (buffer, total);
    }
}

/// <summary>Le o registro do ponteiro/mouse e as chaves de emulador sob HKCU\Software. Sem admin funciona igual.</summary>
public static class EmulatorRegReader
{
    private const string MouseKey = @"Control Panel\Mouse";
    private const int MaxDepth = 2; // raiz -> subchave -> filho dela (nada de descer mais)

    /// <summary>Todos os valores de HKCU\Control Panel\Mouse + as chaves de emulador. Erro vira campo Error.</summary>
    public static RegSnapshot Snapshot()
    {
        var values = new Dictionary<string, string>(StringComparer.Ordinal);
        var problems = new List<string>();
        try
        {
            using var currentUser = Registry.CurrentUser;
            using (var mouse = currentUser.OpenSubKey(MouseKey))
                AddKey(values, mouse, $@"HKCU\{MouseKey}");
            using (var software = currentUser.OpenSubKey("Software"))
            {
                if (software is not null) AddEmulatorKeys(values, software, problems);
                else problems.Add("HKCU\\Software indisponivel");
            }
        }
        catch (Exception ex) when (ex is UnauthorizedAccessException or InvalidOperationException or ArgumentException)
        {
            problems.Add(ex.GetType().Name);
        }
        AddInputFilters(values);
        if (values.Count == 0 && problems.Count > 0)
            return new RegSnapshot(values, string.Join("; ", problems.Distinct()));
        return new RegSnapshot(values, null);
    }

    private static void AddKey(Dictionary<string, string> into, RegistryKey? key, string prefix)
    {
        if (key is null) return;
        string[] names;
        try { names = key.GetValueNames(); }
        catch { return; }
        foreach (var name in names)
        {
            try { into[$"{prefix}!{name}"] = AsText(key, name); }
            catch { into[$"{prefix}!{name}"] = "?"; }
            if (into.Count >= EmulatorRegRules.MaxValues) return;
        }
    }

    private static string AsText(RegistryKey key, string name)
    {
        var value = key.GetValue(name);
        return value switch
        {
            null => "",
            string s => Text.Truncate(s, 200),
            string[] many => Text.Truncate(string.Join("|", many), 200),
            byte[] raw => $"bin:{raw.Length}",
            _ => Convert.ToString(value, CultureInfo.InvariantCulture) ?? "?",
        };
    }

    /// <summary>Só as subchaves cujo nome parece emulador (e uma camada abaixo): nada de varrer o HKCU inteiro.</summary>
    private static void AddEmulatorKeys(Dictionary<string, string> into, RegistryKey software, List<string> problems)
    {
        string[] roots;
        try { roots = software.GetSubKeyNames(); }
        catch (Exception ex)
        {
            problems.Add(ex.GetType().Name);
            return;
        }
        foreach (var rootName in roots)
        {
            if (into.Count >= EmulatorRegRules.MaxValues) return;
            if (!EmulatorRegRules.LooksLikeEmulator(rootName))
            {
                // aprimoramento: raiz de fabricante (Tencent, Netease) -> so os filhos aprovados entram
                if (EmulatorRegRules.IsVendor(rootName)) AddVendorChildren(into, software, rootName, problems);
                continue;
            }
            using RegistryKey? root = OpenOrNote(software, rootName, problems);
            if (root is null) continue;
            var prefix = $@"HKCU\Software\{rootName}";
            AddKey(into, root, prefix);
            string[] leaves;
            try { leaves = root.GetSubKeyNames(); }
            catch { continue; }
            foreach (var leafName in leaves)
            {
                if (into.Count >= EmulatorRegRules.MaxValues) return;
                using RegistryKey? leaf = OpenOrNote(root, leafName, problems);
                if (leaf is null) continue;
                AddKey(into, leaf, $"{prefix}\\{leafName}");
            }
        }
    }

    /// <summary>
    /// Fabricante cuja raiz nao e emulador (Tencent, Netease): le so os filhos aprovados por
    /// <see cref="EmulatorRegRules.IsVendorChild"/> e um nivel abaixo deles (mesmo teto, mesmo OpenOrNote).
    /// </summary>
    private static void AddVendorChildren(Dictionary<string, string> into, RegistryKey software, string vendorName, List<string> problems)
    {
        using RegistryKey? vendor = OpenOrNote(software, vendorName, problems);
        if (vendor is null) return;
        string[] children;
        try { children = vendor.GetSubKeyNames(); }
        catch { return; }
        foreach (var childName in children)
        {
            if (into.Count >= EmulatorRegRules.MaxValues) return;
            if (!EmulatorRegRules.IsVendorChild(vendorName, childName)) continue;
            using RegistryKey? child = OpenOrNote(vendor, childName, problems);
            if (child is null) continue;
            var prefix = $@"HKCU\Software\{vendorName}\{childName}";
            AddKey(into, child, prefix);
            string[] leaves;
            try { leaves = child.GetSubKeyNames(); }
            catch { continue; }
            foreach (var leafName in leaves)
            {
                if (into.Count >= EmulatorRegRules.MaxValues) return;
                using RegistryKey? leaf = OpenOrNote(child, leafName, problems);
                if (leaf is null) continue;
                AddKey(into, leaf, $"{prefix}\\{leafName}");
            }
        }
    }

    /// <summary>
    /// UpperFilters/LowerFilters das classes de mouse e teclado (HKLM, so leitura, sem admin): filtro de entrada
    /// novo (ex.: Interception) aparece aqui. Falha de leitura e so ignorada (nao vira Error da foto).
    /// </summary>
    private static void AddInputFilters(Dictionary<string, string> into)
    {
        try
        {
            using var hklm = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
            foreach (var cls in new[] { EmulatorRegRules.MouseClass, EmulatorRegRules.KeyboardClass })
            {
                try
                {
                    using var key = hklm.OpenSubKey($@"SYSTEM\CurrentControlSet\Control\Class\{cls}");
                    if (key is null) continue;
                    foreach (var name in new[] { "UpperFilters", "LowerFilters" })
                    {
                        try
                        {
                            if (key.GetValue(name) is null) continue;
                            into[$"{EmulatorRegRules.ClassKeyPrefix}{cls}!{name}"] = AsText(key, name);
                        }
                        catch { /* ignora */ }
                    }
                }
                catch { /* ignora */ }
            }
        }
        catch { /* ignora */ }
    }

    private static RegistryKey? OpenOrNote(RegistryKey parent, string name, List<string> problems)
    {
        try { return parent.OpenSubKey(name); }
        catch
        {
            problems.Add(name);
            return null;
        }
    }
}

/// <summary>Prefetch como relogio bruto: o .pf recem-escrito diz o que o usuario encostou agora.</summary>
public static class PrefetchRecentlyUsed
{
    /// <summary>Algum .pf comecando por um destes prefixos foi gravado dentro da janela? (ex.: REGEDIT).</summary>
    public static bool Any(string[] prefixes, TimeSpan window, DateTime nowUtc)
    {
        string[] files;
        try
        {
            var dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "Prefetch");
            files = Directory.GetFiles(dir, "*.pf");
        }
        catch { return false; }
        foreach (var file in files)
        {
            var name = Path.GetFileNameWithoutExtension(file);
            if (name.Length == 0 || !prefixes.Any(p => name.StartsWith(p, StringComparison.OrdinalIgnoreCase))) continue;
            try
            {
                if (nowUtc - File.GetLastWriteTimeUtc(file) <= window) return true;
            }
            catch { continue; }
        }
        return false;
    }
}