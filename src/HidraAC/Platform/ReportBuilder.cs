using System.Diagnostics;
using System.IO.Compression;
using System.Runtime.InteropServices;
using System.Security;
using System.Text;
using HidraAC.Core;
using Microsoft.Win32;
using Microsoft.Win32.SafeHandles;

namespace HidraAC.Platform;

/// <summary>
/// Relatorio de telagem (v1.2): so nomes, caminhos, datas e tamanhos. Nunca le o conteudo de arquivos do
/// usuario; so os artefatos do sistema ($I da lixeira, .pf, .lnk e os .txt do PCA). Roda numa thread de
/// prioridade baixa para nao pesar no jogo.
/// </summary>
public static class ReportBuilder
{
    public static readonly TimeSpan UsnBudgetPerVolume = TimeSpan.FromSeconds(20);

    /// <summary>Gera o relatorio numa thread de prioridade minima e devolve quando terminar.</summary>
    public static Task<ScreenshareReport> BuildAsync(Policy policy, string bootId, string reason, string? gameId, bool isAdmin,
        FingerprintCache? fp = null, int gamePid = 0)
    {
        var tcs = new TaskCompletionSource<ScreenshareReport>(TaskCreationOptions.RunContinuationsAsynchronously);
        var t = new Thread(() =>
        {
            try { tcs.SetResult(Build(policy, bootId, reason, gameId, isAdmin, fp, gamePid)); }
            catch (Exception ex) { tcs.SetException(ex); }
        })
        {
            IsBackground = true,
            Priority = ThreadPriority.Lowest,
            Name = "HidraAC-relatorio",
        };
        t.Start();
        return tcs.Task;
    }

    public static ScreenshareReport Build(Policy policy, string bootId, string reason, string? gameId, bool isAdmin,
        FingerprintCache? fp = null, int gamePid = 0)
    {
        var now = DateTime.UtcNow;
        var since = now.AddHours(-policy.ReportWindowHours);
        var report = new ScreenshareReport
        {
            BootId = bootId,
            Reason = reason,
            GeneratedAt = Finding.FormatUtc(now),
            WindowHours = policy.ReportWindowHours,
            Game = gameId,
        };
        var tr = report.Truncated;
        var sec = report.Sections;

        Run("usn", () =>
        {
            if (!isAdmin)
            {
                tr["usn"] = true; // sem admin nao da para abrir o volume
                return;
            }
            var (items, cut) = Usn(since);
            tr["usn"] = cut;
            sec.Usn = ReportRules.Cap(ReportRules.GroupUsn(items), ReportRules.MaxUsn, i => i.T, tr, "usn");
        });
        Run("prefetch", () =>
        {
            var list = Prefetch(isAdmin, tr);
            if (list is not null) sec.Prefetch = ReportRules.Cap(list, ReportRules.MaxPrefetch, i => i.LastRun, tr, "prefetch");
        });
        Run("bam", () =>
        {
            var list = Bam(since, isAdmin, tr);
            if (list is not null) sec.Bam = ReportRules.Cap(list, ReportRules.MaxBam, i => i.LastRun, tr, "bam");
        });
        Run("pca", () => sec.Pca = ReportRules.Cap(Pca(since), ReportRules.MaxPca, i => i.T, tr, "pca"));
        Run("recycle", () => sec.Recycle = ReportRules.Cap(Recycle(), ReportRules.MaxRecycle, i => i.DeletedAt, tr, "recycle"));
        Run("downloads", () => sec.Downloads = ReportRules.Cap(Downloads(now - ReportRules.RecentWindow), ReportRules.MaxDownloads, i => i.T, tr, "downloads"));
        Run("recent", () => sec.Recent = ReportRules.Cap(Recent(now - ReportRules.RecentWindow), ReportRules.MaxRecent, i => i.T, tr, "recent"));
        Run("game_logs", () => sec.GameLogs = ReportRules.Cap(GameLogs(policy.GameLogDirs), ReportRules.MaxGameLogs, i => i.T, tr, "game_logs"));
        ReportSources.AddAll(report, policy, isAdmin, fp, gamePid, since);
        return report;
    }

    private static void Run(string name, Action a)
    {
        try { a(); }
        catch (Exception ex) { Log.Warn($"relatorio: secao {name} falhou", ex); }
    }

    /// <summary>JSON comprimido com gzip (o corpo do POST /api/ac/relatorio).</summary>
    public static byte[] Gzip(ScreenshareReport report)
    {
        var json = Encoding.UTF8.GetBytes(Json.Serialize(report));
        using var ms = new MemoryStream();
        using (var gz = new GZipStream(ms, CompressionLevel.Optimal, leaveOpen: true)) gz.Write(json);
        return ms.ToArray();
    }

    /// <summary>Limite do servidor para /api/ac/relatorio (gzip) com folga; descomprimido ate 40 MB.</summary>
    public const int MaxGzipBytes = 4 * 1000 * 1000;
    public const int MaxRawBytes = 38 * 1024 * 1024;

    /// <summary>
    /// Gzip que cabe no limite: enquanto passar de 4 MB (ou 40 MB descomprimido), corta pela metade a maior secao e
    /// marca truncated nela. Nunca manda um relatorio que o servidor vai recusar.
    /// </summary>
    public static byte[] GzipUnderLimit(ScreenshareReport report, int maxGzip = MaxGzipBytes, int maxRaw = MaxRawBytes)
    {
        for (var round = 0; ; round++)
        {
            var raw = Encoding.UTF8.GetBytes(Json.Serialize(report));
            var gz = GzipBytes(raw);
            if ((gz.Length <= maxGzip && raw.Length <= maxRaw) || round >= 40) return gz;
            var lists = SectionLists(report).Where(s => s.List.Count > 0).ToList();
            if (lists.Count == 0) return gz;
            var (name, list) = lists.OrderByDescending(s => Encoding.UTF8.GetByteCount(Json.Serialize(s.List))).First();
            var keep = list.Count / 2;
            while (list.Count > keep) list.RemoveAt(list.Count - 1);
            report.Truncated[name] = true;
            Log.Info($"telagem grande ({gz.Length / 1024} KB gzip): secao {name} cortada para {keep}");
        }
    }

    /// <summary>Todas as secoes em lista (fixas e extras), com o nome usado no JSON.</summary>
    internal static List<(string Name, System.Collections.IList List)> SectionLists(ScreenshareReport r)
    {
        var s = r.Sections;
        var list = new List<(string, System.Collections.IList)>();
        void Add(string n, System.Collections.IList? l)
        {
            if (l is not null) list.Add((n, l));
        }
        Add("usn", s.Usn);
        Add("prefetch", s.Prefetch);
        Add("bam", s.Bam);
        Add("pca", s.Pca);
        Add("recycle", s.Recycle);
        Add("downloads", s.Downloads);
        Add("recent", s.Recent);
        Add("game_logs", s.GameLogs);
        foreach (var (k, v) in s.Extra)
            if (v is System.Collections.IList l && !l.IsFixedSize && !l.IsReadOnly) Add(k, l);
        return list;
    }

    private static byte[] GzipBytes(byte[] json)
    {
        using var ms = new MemoryStream();
        using (var gz = new GZipStream(ms, CompressionLevel.Optimal, leaveOpen: true)) gz.Write(json);
        return ms.ToArray();
    }

    // ------------------------------------------------------------------ USN

    private static (List<UsnItem> Items, bool Truncated) Usn(DateTime sinceUtc)
    {
        var all = new List<UsnItem>();
        var truncated = false;
        foreach (var d in DriveInfo.GetDrives())
        {
            try
            {
                if (d.DriveType != DriveType.Fixed || !d.IsReady || !d.DriveFormat.Equals("NTFS", StringComparison.OrdinalIgnoreCase)) continue;
            }
            catch
            {
                continue;
            }
            var vol = d.Name.TrimEnd('\\');
            try
            {
                truncated |= ReadVolume(vol, sinceUtc, all);
            }
            catch (Exception ex)
            {
                Log.Warn($"USN {vol} ilegivel", ex);
                truncated = true;
            }
        }
        return (all, truncated);
    }

    /// <summary>Le o journal do comeco (FirstUsn), guarda o que cai na janela. true = parou pelo teto de tempo.</summary>
    private static bool ReadVolume(string vol, DateTime sinceUtc, List<UsnItem> output)
    {
        using var h = Native.CreateFileW(@"\\.\" + vol, Native.GENERIC_READ, Native.FILE_SHARE_READ | Native.FILE_SHARE_WRITE,
            IntPtr.Zero, Native.OPEN_EXISTING, 0, IntPtr.Zero);
        if (h.IsInvalid) throw new UnauthorizedAccessException("volume " + vol);

        var q = new byte[80];
        if (!Native.DeviceIoControl(h, Native.FSCTL_QUERY_USN_JOURNAL, IntPtr.Zero, 0, q, q.Length, out _, IntPtr.Zero))
            return false; // sem journal neste volume
        var journalId = BitConverter.ToUInt64(q, 0);
        var firstUsn = BitConverter.ToInt64(q, 8);
        var nextUsn = BitConverter.ToInt64(q, 16);

        var sinceFt = sinceUtc.ToFileTimeUtc();
        var paths = new Dictionary<ulong, string>();
        var input = new byte[40]; // READ_USN_JOURNAL_DATA_V0
        BitConverter.GetBytes(uint.MaxValue).CopyTo(input, 8);   // ReasonMask: todas
        BitConverter.GetBytes(journalId).CopyTo(input, 32);
        var buf = new byte[1 << 20];
        var sw = Stopwatch.StartNew();
        var usn = firstUsn;
        while (usn < nextUsn)
        {
            if (sw.Elapsed > UsnBudgetPerVolume) return true;
            BitConverter.GetBytes(usn).CopyTo(input, 0);
            if (!Native.DeviceIoControl(h, Native.FSCTL_READ_USN_JOURNAL, input, input.Length, buf, buf.Length, out var got, IntPtr.Zero))
            {
                if (Marshal.GetLastWin32Error() == Native.ERROR_HANDLE_EOF) break;
                throw Native.LastError("FSCTL_READ_USN_JOURNAL");
            }
            if (got <= 8) break;
            var next = BitConverter.ToInt64(buf, 0);
            var off = 8;
            while (off < got)
            {
                var rec = ReportRules.ParseUsnRecord(buf.AsSpan(0, got), off);
                if (rec is null) break;
                off += (int)rec.Value.Length;
                if (rec.Value.TimeStamp < sinceFt) continue;
                var reason = ReportRules.UsnReason(rec.Value.Reason);
                if (reason is null || !ReportRules.IsInteresting(rec.Value.Name)) continue;
                var dir = ResolveDir(h, rec.Value.ParentLow, paths);
                output.Add(new UsnItem
                {
                    T = Finding.FormatUtc(DateTime.FromFileTimeUtc(rec.Value.TimeStamp)),
                    Name = rec.Value.Name,
                    Path = dir is null ? "?\\" + rec.Value.Name : dir.TrimEnd('\\') + "\\" + rec.Value.Name,
                    Reason = reason,
                    Vol = vol,
                });
            }
            if (next <= usn) break;
            usn = next;
        }
        return false;
    }

    /// <summary>Caminho da pasta pai pelo id (OpenFileById + GetFinalPathNameByHandle), com cache.</summary>
    private static string? ResolveDir(SafeFileHandle volume, ulong parentRef, Dictionary<ulong, string> cache)
    {
        if (cache.TryGetValue(parentRef, out var known)) return known.Length == 0 ? null : known;
        string result = "";
        try
        {
            var id = new Native.FILE_ID_DESCRIPTOR { dwSize = 24, Type = 0, FileId = unchecked((long)parentRef) };
            using var fh = Native.OpenFileById(volume, ref id, Native.FILE_READ_ATTRIBUTES,
                Native.FILE_SHARE_READ | Native.FILE_SHARE_WRITE | 0x4, IntPtr.Zero, Native.FILE_FLAG_BACKUP_SEMANTICS);
            if (!fh.IsInvalid)
            {
                var sb = new StringBuilder(1024);
                var n = Native.GetFinalPathNameByHandleW(fh, sb, (uint)sb.Capacity, 0);
                if (n > 0 && n < sb.Capacity)
                {
                    result = sb.ToString();
                    if (result.StartsWith(@"\\?\", StringComparison.Ordinal)) result = result[4..];
                }
            }
        }
        catch
        {
            // pasta pai sumiu
        }
        if (cache.Count < 200_000) cache[parentRef] = result;
        return result.Length == 0 ? null : result;
    }

    // ------------------------------------------------------------------ Prefetch

    private static List<PrefetchItem>? Prefetch(bool isAdmin, Dictionary<string, bool> tr)
    {
        var dir = new DirectoryInfo(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "Prefetch"));
        FileInfo[] files;
        try { files = dir.Exists ? dir.GetFiles("*.pf") : Array.Empty<FileInfo>(); }
        catch (Exception ex) when (ex is UnauthorizedAccessException or SecurityException or IOException)
        {
            tr["prefetch"] = true;
            return null;
        }
        var list = new List<PrefetchItem>();
        foreach (var f in files)
        {
            var item = new PrefetchItem { Name = f.Name, Exe = ReportRules.ExeFromPfName(f.Name), LastRun = Finding.FormatUtc(f.LastWriteTimeUtc) };
            try
            {
                var parsed = ParsePrefetchFile(f.FullName);
                if (parsed is not null)
                {
                    if (!string.IsNullOrEmpty(parsed.Value.Exe)) item.Exe = parsed.Value.Exe;
                    if (parsed.Value.LastRunUtc is DateTime lr) item.LastRun = Finding.FormatUtc(lr);
                    item.Runs = parsed.Value.Runs;
                }
            }
            catch
            {
                // fica com a data do arquivo e sem runs
            }
            list.Add(item);
        }
        return list;
    }

    /// <summary>.pf: "MAM\x04" (Win10+, XPRESS Huffman) ou SCCA direto (Win8).</summary>
    public static (string Exe, DateTime? LastRunUtc, int? Runs)? ParsePrefetchFile(string path)
    {
        var raw = File.ReadAllBytes(path);
        if (raw.Length < 8) return null;
        if (raw[0] == (byte)'M' && raw[1] == (byte)'A' && raw[2] == (byte)'M')
        {
            var size = BitConverter.ToInt32(raw, 4);
            if (size <= 0 || size > 64 * 1024 * 1024) return null;
            if (Native.RtlGetCompressionWorkSpaceSize(Native.COMPRESSION_FORMAT_XPRESS_HUFF, out var ws, out _) != 0) return null;
            var output = new byte[size];
            var input = raw.AsSpan(8).ToArray();
            if (Native.RtlDecompressBufferEx(Native.COMPRESSION_FORMAT_XPRESS_HUFF, output, size, input, input.Length, out var final, new byte[ws]) != 0) return null;
            return ReportRules.ParseScca(output.AsSpan(0, final));
        }
        return ReportRules.ParseScca(raw);
    }

    // ------------------------------------------------------------------ BAM

    private static List<BamItem>? Bam(DateTime sinceUtc, bool isAdmin, Dictionary<string, bool> tr)
    {
        var list = new List<BamItem>();
        var any = false;
        using var hklm = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
        foreach (var root in new[] { @"SYSTEM\CurrentControlSet\Services\bam\State\UserSettings", @"SYSTEM\CurrentControlSet\Services\bam\UserSettings" })
        {
            RegistryKey? rk;
            try { rk = hklm.OpenSubKey(root); }
            catch (Exception ex) when (ex is SecurityException or UnauthorizedAccessException) { continue; }
            if (rk is null) continue;
            any = true;
            using (rk)
            {
                foreach (var sid in rk.GetSubKeyNames())
                {
                    using var uk = rk.OpenSubKey(sid);
                    if (uk is null) continue;
                    foreach (var v in uk.GetValueNames())
                    {
                        try
                        {
                            if (uk.GetValueKind(v) != RegistryValueKind.Binary) continue;
                            var t = BamParser.ParseLastRun(uk.GetValue(v) as byte[]);
                            if (t is null || t < sinceUtc) continue;
                            list.Add(new BamItem { Path = v, LastRun = Finding.FormatUtc(t.Value) });
                        }
                        catch
                        {
                            // ignora o valor
                        }
                    }
                }
            }
        }
        if (!any)
        {
            tr["bam"] = true;
            return null;
        }
        return list;
    }

    // ------------------------------------------------------------------ PCA

    private static List<PcaItem> Pca(DateTime sinceUtc)
    {
        var list = new List<PcaItem>();
        var dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "appcompat", "pca");
        if (!Directory.Exists(dir)) return list;
        foreach (var file in Directory.GetFiles(dir, "Pca*.txt"))
        {
            string text;
            try { text = ReadText(file); }
            catch { continue; }
            foreach (var line in text.Split('\n'))
            {
                var p = ReportRules.ParsePcaLine(line.TrimEnd('\r'));
                if (p is null || p.Value.Utc < sinceUtc) continue;
                list.Add(new PcaItem { Path = p.Value.Path, T = Finding.FormatUtc(p.Value.Utc) });
            }
        }
        return list;
    }

    /// <summary>UTF-16LE (com ou sem BOM) ou ANSI.</summary>
    private static string ReadText(string file)
    {
        var b = File.ReadAllBytes(file);
        if (b.Length >= 2 && b[0] == 0xFF && b[1] == 0xFE) return Encoding.Unicode.GetString(b, 2, b.Length - 2);
        if (b.Length >= 4 && b[1] == 0 && b[3] == 0) return Encoding.Unicode.GetString(b);
        return Encoding.Latin1.GetString(b);
    }

    // ------------------------------------------------------------------ Lixeira

    private static List<RecycleItem> Recycle()
    {
        var list = new List<RecycleItem>();
        foreach (var d in DriveInfo.GetDrives())
        {
            try
            {
                if (d.DriveType != DriveType.Fixed || !d.IsReady) continue;
                var bin = Path.Combine(d.RootDirectory.FullName, "$Recycle.Bin");
                if (!Directory.Exists(bin)) continue;
                foreach (var sidDir in SafeDirs(bin))
                {
                    foreach (var f in SafeFiles(sidDir, "$I*"))
                    {
                        try
                        {
                            var info = ReportRules.ParseRecycleInfo(File.ReadAllBytes(f));
                            if (info is null) continue;
                            list.Add(new RecycleItem
                            {
                                Name = SignatureMatcher.FileName(info.Value.Original),
                                Original = info.Value.Original,
                                DeletedAt = Finding.FormatUtc(info.Value.DeletedUtc),
                                Size = info.Value.Size,
                            });
                        }
                        catch
                        {
                            // $I ilegivel
                        }
                    }
                }
            }
            catch
            {
                // volume sem acesso
            }
        }
        return list;
    }

    // ------------------------------------------------------------------ Downloads, Recent, logs de jogo

    private static List<FileItem> Downloads(DateTime sinceUtc)
    {
        var list = new List<FileItem>();
        var dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads");
        foreach (var f in Walk(dir, 2))
        {
            try
            {
                var fi = new FileInfo(f);
                if (!ReportRules.IsInteresting(fi.Name)) continue;
                var t = Max(fi.LastWriteTimeUtc, fi.CreationTimeUtc);
                if (t < sinceUtc) continue;
                list.Add(new FileItem { Name = fi.Name, Path = fi.FullName, T = Finding.FormatUtc(t), Size = fi.Length });
            }
            catch
            {
                // arquivo sumiu
            }
        }
        return list;
    }

    private static List<RecentItem> Recent(DateTime sinceUtc)
    {
        var list = new List<RecentItem>();
        var dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Microsoft", "Windows", "Recent");
        foreach (var f in SafeFiles(dir, "*.lnk"))
        {
            try
            {
                var fi = new FileInfo(f);
                if (fi.LastWriteTimeUtc < sinceUtc || fi.Length > 1024 * 1024) continue;
                var target = ReportRules.ParseLnkTarget(File.ReadAllBytes(f));
                if (target is null || !ReportRules.IsInteresting(target)) continue;
                list.Add(new RecentItem { Name = fi.Name, Target = target, T = Finding.FormatUtc(fi.LastWriteTimeUtc) });
            }
            catch
            {
                // atalho ilegivel
            }
        }
        return list;
    }

    private static List<GameLogItem> GameLogs(IEnumerable<GameLogDir> dirs)
    {
        var list = new List<GameLogItem>();
        foreach (var d in dirs)
        {
            var dir = Environment.ExpandEnvironmentVariables(d.Dir);
            foreach (var f in Walk(dir, 1))
            {
                try
                {
                    var fi = new FileInfo(f);
                    list.Add(new GameLogItem { Game = d.Game, Name = fi.Name, Path = fi.FullName, T = Finding.FormatUtc(fi.LastWriteTimeUtc), Size = fi.Length });
                }
                catch
                {
                    // sumiu
                }
            }
        }
        return list;
    }

    private static DateTime Max(DateTime a, DateTime b) => a > b ? a : b;

    private static IEnumerable<string> SafeDirs(string dir)
    {
        try { return Directory.GetDirectories(dir); }
        catch { return Array.Empty<string>(); }
    }

    private static IEnumerable<string> SafeFiles(string dir, string pattern)
    {
        try { return Directory.Exists(dir) ? Directory.GetFiles(dir, pattern) : Array.Empty<string>(); }
        catch { return Array.Empty<string>(); }
    }

    /// <summary>Arquivos ate 'depth' niveis abaixo (sem seguir atalhos/juncoes).</summary>
    public static IEnumerable<string> Walk(string dir, int depth)
    {
        if (!Directory.Exists(dir)) yield break;
        foreach (var f in SafeFiles(dir, "*")) yield return f;
        if (depth <= 0) yield break;
        foreach (var sub in SafeDirs(dir))
        {
            FileAttributes attr;
            try { attr = File.GetAttributes(sub); }
            catch { continue; }
            if ((attr & FileAttributes.ReparsePoint) != 0) continue;
            foreach (var f in Walk(sub, depth - 1)) yield return f;
        }
    }

    /// <summary>Contagem por secao (para o --selftest).</summary>
    public static Dictionary<string, object> Summary(ScreenshareReport r) => new()
    {
        ["usn"] = r.Sections.Usn?.Count.ToString() ?? "omitido",
        ["prefetch"] = r.Sections.Prefetch?.Count.ToString() ?? "omitido",
        ["prefetch_com_runs"] = r.Sections.Prefetch?.Count(p => p.Runs is not null) ?? 0,
        ["bam"] = r.Sections.Bam?.Count.ToString() ?? "omitido",
        ["pca"] = r.Sections.Pca?.Count ?? 0,
        ["recycle"] = r.Sections.Recycle?.Count ?? 0,
        ["downloads"] = r.Sections.Downloads?.Count ?? 0,
        ["recent"] = r.Sections.Recent?.Count ?? 0,
        ["game_logs"] = r.Sections.GameLogs?.Count ?? 0,
        ["truncated"] = r.Truncated.Where(kv => kv.Value).Select(kv => kv.Key).ToList(),
        ["extras"] = r.Sections.Extra.ToDictionary(kv => kv.Key, kv => (kv.Value as System.Collections.ICollection)?.Count ?? 0),
        ["gzip_kb"] = Gzip(r).Length / 1024,
    };
}
