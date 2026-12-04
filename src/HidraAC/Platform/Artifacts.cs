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
        if (bytes.Length >= 2 && bytes[0] == 0xFF && bytes[1] == 0xFE) return Encoding.Unicode.GetString(bytes, 2, bytes.Length - 2);
        if (bytes.Length >= 4 && bytes[1] == 0 && bytes[3] == 0) return Encoding.Unicode.GetString(bytes);
        return Encoding.Latin1.GetString(bytes);
    }
}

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

    private static List<AmcacheFile>? _cache;
    private static long _cachedSize = -1;
    private static long _cachedMtimeTicks = -1;

    /// <summary>
    /// Lista de .exe registrados. Cacheia por (tamanho, hora de modificacao): enquanto o hive nao muda, a varredura
    /// de 6,5 MB nao se repete. Nunca lanca (sem acesso = lista anterior ou vazia).
    /// </summary>
    public static List<AmcacheFile> Scan(bool force = false)
    {
        try
        {
            var info = new FileInfo(FilePath);
            if (!info.Exists)
            {
                _cache = null;
                return new List<AmcacheFile>();
            }
            var size = info.Length;
            var mtime = info.LastWriteTimeUtc.Ticks;
            if (!force && _cache is not null && _cachedSize == size && _cachedMtimeTicks == mtime) return _cache;

            var buffer = new byte[(int)Math.Min(size, MaxBytes)];
            int total;
            using (var stream = new FileStream(FilePath, FileMode.Open, FileAccess.Read,
                       FileShare.ReadWrite | FileShare.Delete, 1 << 20, FileOptions.SequentialScan))
            {
                total = 0;
                while (total < buffer.Length)
                {
                    var read = stream.Read(buffer, total, buffer.Length - total);
                    if (read <= 0) break;
                    total += read;
                }
            }

            var found = new List<AmcacheFile>();
            var seen = new HashSet<AmcacheFile>();
            var slice = Math.Min(total, buffer.Length);
            if (slice > 0)
            {
                // alinhamento par: o normal no hive
                AmcacheRules.Extract(Encoding.Unicode.GetString(buffer, 0, slice - (slice % 2)), found, seen);
                // alinhamento impar: parte das celulas comeca num byte torto
                if (slice > 1) AmcacheRules.Extract(Encoding.Unicode.GetString(buffer, 1, slice - 1), found, seen);
            }

            _cache = found;
            _cachedSize = size;
            _cachedMtimeTicks = mtime;
            return found;
        }
        catch
        {
            return _cache ?? new List<AmcacheFile>();
        }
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
            if (!EmulatorRegRules.LooksLikeEmulator(rootName)) continue;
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