using System.Diagnostics;
using System.Management;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using HidraAC.Checks;
using HidraAC.Core;
using Microsoft.Win32.SafeHandles;

namespace HidraAC.Platform;

/// <summary>Assinatura: Status = valida | invalida | nenhuma; Name = assinante.</summary>
public sealed record SignatureInfo(string Status, string Name);

/// <summary>Assinatura digital: Authenticode embutido (WinVerifyTrust + certificado) ou catalogo do Windows.</summary>
public static class Signer
{
    private static readonly Guid GenericVerifyV2 = new("00AAC56B-CD44-11d0-8CC2-00C04FC295EE");
    private static readonly object CatLock = new();
    private static IntPtr _catAdmin;

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct WINTRUST_FILE_INFO
    {
        public uint cbStruct;
        [MarshalAs(UnmanagedType.LPWStr)] public string pcwszFilePath;
        public IntPtr hFile;
        public IntPtr pgKnownSubject;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct WINTRUST_DATA
    {
        public uint cbStruct;
        public IntPtr pPolicyCallbackData;
        public IntPtr pSIPClientData;
        public uint dwUIChoice;
        public uint fdwRevocationChecks;
        public uint dwUnionChoice;
        public IntPtr pFile;
        public uint dwStateAction;
        public IntPtr hWVTStateData;
        public IntPtr pwszURLReference;
        public uint dwProvFlags;
        public uint dwUIContext;
        public IntPtr pSignatureSettings;
    }

    [DllImport("wintrust.dll", CharSet = CharSet.Unicode)]
    private static extern int WinVerifyTrust(IntPtr hwnd, ref Guid action, ref WINTRUST_DATA data);

    [DllImport("wintrust.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool CryptCATAdminAcquireContext2(out IntPtr catAdmin, IntPtr subsystem, string hashAlgorithm, IntPtr strongHashPolicy, uint flags);

    [DllImport("wintrust.dll", SetLastError = true)]
    private static extern bool CryptCATAdminCalcHashFromFileHandle2(IntPtr catAdmin, SafeFileHandle file, ref uint hashSize, byte[]? hash, uint flags);

    [DllImport("wintrust.dll", SetLastError = true)]
    private static extern IntPtr CryptCATAdminEnumCatalogFromHash(IntPtr catAdmin, byte[] hash, uint hashSize, uint flags, IntPtr prevCatInfo);

    [DllImport("wintrust.dll")]
    private static extern bool CryptCATAdminReleaseCatalogContext(IntPtr catAdmin, IntPtr catInfo, uint flags);

    /// <summary>Nome do assinante, ou "" se nao assinado/invalido. Sem rede (so cache de revogacao).</summary>
    public static string Get(string path) => Inspect(path) is { Status: "valida" } i ? i.Name : "";

    private static readonly System.Collections.Concurrent.ConcurrentDictionary<string, SignatureInfo> Cache = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>assinatura = valida | invalida | nenhuma, e o nome do assinante (com cache por caminho+tamanho+data).</summary>
    public static SignatureInfo Inspect(string path)
    {
        string key;
        try
        {
            var fi = new FileInfo(path);
            key = $"{path}|{fi.Length}|{fi.LastWriteTimeUtc.Ticks}";
        }
        catch
        {
            return new SignatureInfo("nenhuma", "");
        }
        if (Cache.TryGetValue(key, out var hit)) return hit;
        var info = InspectUncached(path);
        if (Cache.Count < 20000) Cache[key] = info;
        return info;
    }

    private static SignatureInfo InspectUncached(string path)
    {
        try
        {
            var ok = VerifyEmbedded(path);
            string? name = null;
            try
            {
#pragma warning disable SYSLIB0057 // .NET 8: le o certificado do arquivo assinado
                using var cert = new X509Certificate2(X509Certificate.CreateFromSignedFile(path));
#pragma warning restore SYSLIB0057
                var cn = cert.GetNameInfo(X509NameType.SimpleName, false);
                name = string.IsNullOrWhiteSpace(cn) ? cert.Subject : cn;
            }
            catch
            {
                // sem assinatura embutida
            }
            if (ok) return new SignatureInfo("valida", name ?? "assinado");
            if (name is not null) return new SignatureInfo("invalida", name);
            return InWindowsCatalog(path) ? new SignatureInfo("valida", "Microsoft Windows (catálogo)") : new SignatureInfo("nenhuma", "");
        }
        catch
        {
            return new SignatureInfo("nenhuma", "");
        }
    }

    private static bool VerifyEmbedded(string path)
    {
        var fileInfo = new WINTRUST_FILE_INFO { cbStruct = (uint)Marshal.SizeOf<WINTRUST_FILE_INFO>(), pcwszFilePath = path };
        var pFile = Marshal.AllocHGlobal(Marshal.SizeOf<WINTRUST_FILE_INFO>());
        try
        {
            Marshal.StructureToPtr(fileInfo, pFile, false);
            var data = new WINTRUST_DATA
            {
                cbStruct = (uint)Marshal.SizeOf<WINTRUST_DATA>(),
                dwUIChoice = 2,            // WTD_UI_NONE
                fdwRevocationChecks = 0,   // WTD_REVOKE_NONE
                dwUnionChoice = 1,         // WTD_CHOICE_FILE
                pFile = pFile,
                dwProvFlags = 0x1000,      // WTD_CACHE_ONLY_URL_RETRIEVAL (sem rede)
            };
            var action = GenericVerifyV2;
            return WinVerifyTrust(IntPtr.Zero, ref action, ref data) == 0;
        }
        finally
        {
            Marshal.DestroyStructure<WINTRUST_FILE_INFO>(pFile);
            Marshal.FreeHGlobal(pFile);
        }
    }

    /// <summary>O arquivo esta num catalogo do Windows (arquivos do sistema e drivers de caixa).</summary>
    private static bool InWindowsCatalog(string path)
    {
        lock (CatLock)
        {
            if (_catAdmin == IntPtr.Zero && !CryptCATAdminAcquireContext2(out _catAdmin, IntPtr.Zero, "SHA256", IntPtr.Zero, 0)) return false;
            using var fh = File.OpenHandle(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            uint size = 0;
            CryptCATAdminCalcHashFromFileHandle2(_catAdmin, fh, ref size, null, 0);
            if (size == 0 || size > 256) return false;
            var hash = new byte[size];
            if (!CryptCATAdminCalcHashFromFileHandle2(_catAdmin, fh, ref size, hash, 0)) return false;
            var cat = CryptCATAdminEnumCatalogFromHash(_catAdmin, hash, size, 0, IntPtr.Zero);
            if (cat == IntPtr.Zero) return false;
            CryptCATAdminReleaseCatalogContext(_catAdmin, cat, 0);
            return true;
        }
    }
}

/// <summary>Junta os arquivos candidatos (processos, drivers, DLLs do jogo, Downloads/Desktop/Temp).</summary>
public static class FileCandidates
{
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(uint access, bool inherit, int pid);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool QueryFullProcessImageNameW(IntPtr process, uint flags, StringBuilder name, ref uint size);

    [DllImport("psapi.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern uint GetDeviceDriverFileNameW(IntPtr imageBase, StringBuilder fileName, uint size);

    public static string WindowsDir => Environment.GetFolderPath(Environment.SpecialFolder.Windows);

    public static List<FileCandidate> Collect(ScanContext ctx, DateTime nowUtc, List<(string Path, string Signer)>? driverSigners = null)
    {
        var win = WindowsDir;
        var list = new List<FileCandidate>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        void Add(string? path, string source, Func<FileInfo, bool> rule)
        {
            if (string.IsNullOrWhiteSpace(path) || !seen.Add(path)) return;
            try
            {
                var fi = new FileInfo(path);
                if (!fi.Exists || !rule(fi)) return;
                list.Add(new FileCandidate(fi.FullName, fi.Length, fi.LastWriteTimeUtc, source));
            }
            catch
            {
                // sem acesso
            }
        }

        foreach (var p in ctx.Processes)
        {
            if (p.Id == ctx.OwnPid || p.Id <= 4) continue;
            Add(ImagePath(p.Id), "process", fi => FingerprintRules.IncludeProcessOrModule(fi.FullName, fi.Length, win));
        }

        foreach (var d in DriverPaths())
            Add(d, "driver", fi => FingerprintRules.IncludeDriver(fi.FullName, fi.Length, DriverSigner(fi.FullName, win), win));

        foreach (var (_, proc) in GameDetector.FindAll(ctx.Policy, ctx.Processes))
        {
            try
            {
                foreach (var (_, path) in ModuleLister.List(proc))
                    Add(path, "module", fi => FingerprintRules.IncludeProcessOrModule(fi.FullName, fi.Length, win));
            }
            catch
            {
                // jogo protegido: GAME_MODULES_UNREADABLE ja cobre
            }
        }

        var home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        foreach (var (dir, source) in new[]
                 {
                     (Path.Combine(home, "Downloads"), "downloads"),
                     (Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "desktop"),
                     (Path.GetTempPath(), "temp"),
                 })
        {
            foreach (var f in ReportBuilder.Walk(dir, 2))
            {
                if (!FingerprintRules.IsExecutable(f)) continue;
                Add(f, source, fi => FingerprintRules.IncludeUserFile(fi.FullName, fi.Length, fi.LastWriteTimeUtc, nowUtc));
            }
        }

        // App 1.17.0 (v1.19): exe que ainda existe e que o BAM/Amcache viu rodar ("rastro") ou que usou rede
        // ("uso_dados"). Ate 150 por varredura, pastas de usuario primeiro; entram no mesmo teto de hashes (300 / ~15 s).
        var traces = TraceCandidates(ctx.RecentExecs, ctx.DataUsage, win);
        var added = 0;
        var tried = 0;
        foreach (var (path, source) in traces)
        {
            if (added >= FingerprintRules.MaxTracePerScan || ++tried > FingerprintRules.MaxTracePerScan * 4) break;
            var before = list.Count;
            Add(path, source, fi => FingerprintRules.IncludeProcessOrModule(fi.FullName, fi.Length, win));
            if (list.Count > before) added++;
        }
        return list;
    }

    /// <summary>
    /// Ordem dos candidatos de rastro: pasta de usuario primeiro, depois o resto; fora de C:\Windows e das pastas de
    /// programas conhecidos (o teto de hashes e curto e o cheat nao mora em Program Files do Steam).
    /// </summary>
    internal static List<(string Path, string Source)> TraceCandidates(IEnumerable<RecentExec>? execs, IEnumerable<NetUsageApp>? usage, string windowsDir)
    {
        var all = new List<(string Path, string Source)>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var r in execs ?? Array.Empty<RecentExec>())
            if (seen.Add(r.Path)) all.Add((r.Path, "rastro"));
        foreach (var a in usage ?? Array.Empty<NetUsageApp>())
            if (a.CaminhoDos is { } p && seen.Add(p)) all.Add((p, "uso_dados"));
        return all
            .Where(x => FingerprintRules.IsExecutable(x.Path) && !FingerprintRules.UnderWindows(x.Path, windowsDir) && !DataUsageRules.IsNoisy(x.Path))
            .OrderBy(x => DataUsageRules.IsUserDir(x.Path) ? 0 : 1)
            .ToList();
    }

    /// <summary>Drivers de C:\Windows\System32\drivers so precisam da assinatura para decidir se entram.</summary>
    private static readonly System.Collections.Concurrent.ConcurrentDictionary<string, string> DriverSigners = new(StringComparer.OrdinalIgnoreCase);

    private static string DriverSigner(string path, string win)
        => path.StartsWith(Path.Combine(win, "System32", "drivers") + "\\", StringComparison.OrdinalIgnoreCase)
            ? DriverSigners.GetOrAdd(path, Signer.Get)
            : "";

    /// <summary>Caminho do .exe de um processo (QueryFullProcessImageName, so precisa de acesso limitado).</summary>
    public static string? ImagePath(int pid)
    {
        var h = OpenProcess(0x1000 /* PROCESS_QUERY_LIMITED_INFORMATION */, false, pid);
        if (h == IntPtr.Zero) return null;
        try
        {
            var sb = new StringBuilder(1024);
            var size = (uint)sb.Capacity;
            return QueryFullProcessImageNameW(h, 0, sb, ref size) ? sb.ToString(0, (int)size) : null;
        }
        finally
        {
            Native.CloseHandle(h);
        }
    }

    /// <summary>Caminhos dos drivers carregados (psapi; sem admin, WMI).</summary>
    public static List<string> DriverPaths()
    {
        var list = new List<string>();
        try
        {
            if (Native.EnumDeviceDrivers(null, 0, out var needed) && needed > 0)
            {
                var bases = new IntPtr[needed / (uint)IntPtr.Size + 16];
                if (Native.EnumDeviceDrivers(bases, (uint)(bases.Length * IntPtr.Size), out needed))
                {
                    var sb = new StringBuilder(1024);
                    foreach (var b in bases.Take((int)(needed / (uint)IntPtr.Size)))
                    {
                        if (b == IntPtr.Zero) continue;
                        sb.Clear();
                        if (GetDeviceDriverFileNameW(b, sb, (uint)sb.Capacity) > 0) list.Add(Win32Path(sb.ToString()));
                    }
                }
            }
        }
        catch
        {
            // segue para o WMI
        }
        if (list.Count > 0) return list;
        try
        {
            using var s = Wmi.Searcher("SELECT PathName FROM Win32_SystemDriver WHERE State='Running'");
            foreach (var o in s.Get())
            {
                using (o)
                    if (o["PathName"] is string p && p.Length > 0) list.Add(Win32Path(p.Trim('"')));
            }
        }
        catch (Exception ex)
        {
            Log.Warn("caminhos de drivers via WMI falharam", ex);
        }
        return list;
    }

    /// <summary>"\SystemRoot\System32\drivers\x.sys" / "\??\C:\x.sys" / "\Windows\..." -> caminho normal.</summary>
    public static string Win32Path(string p)
    {
        var win = WindowsDir;
        if (p.StartsWith(@"\SystemRoot\", StringComparison.OrdinalIgnoreCase)) return Path.Combine(win, p[12..]);
        if (p.StartsWith(@"\??\", StringComparison.Ordinal)) return p[4..];
        if (p.StartsWith(@"\Windows\", StringComparison.OrdinalIgnoreCase)) return Path.Combine(win, p[9..]);
        if (p.StartsWith(@"System32\", StringComparison.OrdinalIgnoreCase)) return Path.Combine(win, p);
        return p;
    }
}

/// <summary>SHA-256 de um arquivo e, se pedido, busca de textos no mesmo passe de leitura.</summary>
public static class FileHasher
{
    public static (string Sha256, IReadOnlyCollection<string> Hits) HashAndScan(string path, StringScanner? scanner)
        => HashAndScan(path, scanner, out _);

    /// <summary>
    /// App 1.17.0: o mesmo passe, devolvendo tambem o comeco do arquivo (ate 64 KB, copiado do bloco que ja foi lido)
    /// para a data de compilacao do PE. Nenhuma leitura extra.
    /// </summary>
    public static (string Sha256, IReadOnlyCollection<string> Hits) HashAndScan(string path, StringScanner? scanner, out byte[] header)
    {
        using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 1 << 16, FileOptions.SequentialScan);
        using var sha = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        var buf = new byte[1 << 20];
        header = Array.Empty<byte>();
        var first = true;
        int n;
        while ((n = fs.Read(buf, 0, buf.Length)) > 0)
        {
            if (first)
            {
                header = buf.AsSpan(0, Math.Min(n, PeStamp.HeaderBytes)).ToArray();
                first = false;
            }
            sha.AppendData(buf, 0, n);
            scanner?.Feed(buf.AsSpan(0, n));
        }
        return (Convert.ToHexString(sha.GetHashAndReset()).ToLowerInvariant(), scanner?.Found ?? (IReadOnlyCollection<string>)Array.Empty<string>());
    }

    public static IReadOnlyCollection<string> ScanOnly(string path, StringScanner scanner)
    {
        using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 1 << 16, FileOptions.SequentialScan);
        var buf = new byte[1 << 20];
        int n;
        while (!scanner.Done && (n = fs.Read(buf, 0, buf.Length)) > 0) scanner.Feed(buf.AsSpan(0, n));
        return scanner.Found;
    }
}
