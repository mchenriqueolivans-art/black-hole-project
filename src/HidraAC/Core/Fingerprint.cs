using System.Text;

namespace HidraAC.Core;

/// <summary>signatures.hashes: impressao digital SHA-256 de um arquivo marcado pela staff.</summary>
public sealed class HashSignature
{
    public string Sha256 { get; set; } = "";
    public string Label { get; set; } = "";
    public string Severity { get; set; } = Core.Severity.High;
}

/// <summary>
/// Aprimoramento (signatures.pe_profiles): perfil de importacao (pe_imp_id) cadastrado pela staff. Vira
/// PE_PROFILE_MATCH com severidade no maximo medium (importacao parecida e prova mais fraca que hash).
/// </summary>
public sealed class PeProfileSignature
{
    /// <summary>pe_imp_id: 16 hex minusculos.</summary>
    public string ImpId { get; set; } = "";
    public string Label { get; set; } = "";
    public string Severity { get; set; } = Core.Severity.Medium;

    /// <summary>imp_id valido: exatamente 16 hex (normalizado para minusculas); senao "".</summary>
    public static string NormalizeImpId(string? s)
    {
        var v = (s ?? "").Trim().ToLowerInvariant();
        return v.Length == 16 && v.All(Uri.IsHexDigit) ? v : "";
    }
}

/// <summary>Um arquivo do POST /api/ac/arquivos.</summary>
public sealed class FileReport
{
    public string Sha256 { get; set; } = "";
    public string Name { get; set; } = "";
    public string Path { get; set; } = "";
    public long Size { get; set; }
    public string Signer { get; set; } = "";
    /// <summary>
    /// process | driver | module | downloads | desktop | temp; app 1.17.0: rastro (exe que ainda existe, visto pelo
    /// BAM/Amcache) e uso_dados (visto no Uso de dados do Windows).
    /// </summary>
    public string Source { get; set; } = "";
    /// <summary>v1.14: assinatura estrutural do PE (bits|DLLs|funcoes|tamanho) - 16 hex; vazio se nao leu o PE.</summary>
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    public string? PeId { get; set; }
    /// <summary>
    /// Aprimoramento: impressao so da tabela de importacao (bits|DLLs|funcoes, SEM tamanho) - 16 hex. Igual entre
    /// builds do mesmo cheat. Ausente (null) quando o PE nao foi lido.
    /// </summary>
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    public string? PeImpId { get; set; }
    /// <summary>
    /// App 1.17.0 (v1.19): data de compilacao (TimeDateStamp, segundos Unix UTC). So quando aproveitavel
    /// (<see cref="PeStampRules.Usable"/>): de 2005 a agora+2 d, fora da lista de bloqueio, sem REPRO e nao .NET.
    /// </summary>
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    public uint? PeTs { get; set; }
    /// <summary>App 1.17.0: Machine do COFF (332 x86, 34404 x64, 43620 arm64) quando o cabecalho foi lido.</summary>
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    public int? PeMaq { get; set; }
    /// <summary>App 1.17.0: true so quando o PE tem entrada REPRO (data e hash; pe_ts nao vai).</summary>
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    public bool? PeRepro { get; set; }

    /// <summary>Preenche pe_ts/pe_maq/pe_repro a partir da leitura do cabecalho.</summary>
    public void SetStamp(PeStampInfo? s, DateTime nowUtc)
    {
        if (s is null) return;
        PeMaq = s.Machine;
        PeRepro = s.Repro == true ? true : null;
        PeTs = PeStampRules.Usable(s, nowUtc) ? s.Ts : null;
    }
}

public sealed class FilesRequest
{
    public List<FileReport> Files { get; set; } = new();
}

public sealed class FilesResponse
{
    public bool Ok { get; set; }
    public int Accepted { get; set; }
    public int Known { get; set; }
}

/// <summary>Arquivo candidato a impressao digital (ainda sem hash).</summary>
public sealed record FileCandidate(string Path, long Size, DateTime LastWriteUtc, string Source);

/// <summary>Regras de quais arquivos entram (v1.3).</summary>
public static class FingerprintRules
{
    public const long MaxFileBytes = 64L * 1024 * 1024;
    public const int MaxNewHashesPerScan = 300;
    public const int MaxPerUpload = 500;
    /// <summary>App 1.17.0: candidatos "rastro"/"uso_dados" (BAM, Amcache, Uso de dados) por varredura.</summary>
    public const int MaxTracePerScan = 150;
    public static readonly TimeSpan ScanBudget = TimeSpan.FromSeconds(15);
    public static readonly TimeSpan UserDirWindow = TimeSpan.FromDays(7);

    public static readonly HashSet<string> Executables = new(StringComparer.OrdinalIgnoreCase) { "exe", "dll", "sys", "scr" };

    public static bool IsExecutable(string? path)
    {
        var n = SignatureMatcher.FileName(path);
        var dot = n.LastIndexOf('.');
        return dot > 0 && Executables.Contains(n[(dot + 1)..]);
    }

    public static bool UnderWindows(string path, string windowsDir)
        => path.StartsWith(windowsDir.TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase);

    /// <summary>Processo/DLL do jogo: fora de C:\Windows, executavel, ate 64 MB.</summary>
    public static bool IncludeProcessOrModule(string path, long size, string windowsDir)
        => size > 0 && size <= MaxFileBytes && IsExecutable(path) && !UnderWindows(path, windowsDir);

    /// <summary>Driver: entra, menos os de C:\Windows\System32\drivers assinados pela Microsoft (ou catalogo do Windows).</summary>
    public static bool IncludeDriver(string path, long size, string signer, string windowsDir)
    {
        if (size <= 0 || size > MaxFileBytes) return false;
        var inBox = path.StartsWith(Path.Combine(windowsDir, "System32", "drivers") + "\\", StringComparison.OrdinalIgnoreCase);
        var microsoft = signer.Contains("Microsoft", StringComparison.OrdinalIgnoreCase);
        return !(inBox && microsoft);
    }

    /// <summary>Downloads/Desktop/Temp: executavel, ate 64 MB, alterado nos ultimos 7 dias.</summary>
    public static bool IncludeUserFile(string path, long size, DateTime lastWriteUtc, DateTime nowUtc)
        => size > 0 && size <= MaxFileBytes && IsExecutable(path) && nowUtc - lastWriteUtc <= UserDirWindow;

    /// <summary>Strings so em executavel sem assinatura ou em pasta de usuario (Downloads/Desktop/Temp).</summary>
    public static bool ScanStrings(string signer, string source)
        => string.IsNullOrEmpty(signer) || source is "downloads" or "desktop" or "temp";

    public static string NormalizeSha(string? s)
    {
        var v = (s ?? "").Trim().ToLowerInvariant();
        return v.Length == 64 && v.All(Uri.IsHexDigit) ? v : "";
    }

    /// <summary>Chave do cache: caminho + tamanho + data (arquivo trocado = calcula de novo).</summary>
    public static string CacheKey(FileCandidate c) => $"{c.Path.ToLowerInvariant()}|{c.Size}|{c.LastWriteUtc.Ticks}";

    /// <summary>Lotes de no maximo 500 para o POST /api/ac/arquivos.</summary>
    public static List<List<FileReport>> Batches(IEnumerable<FileReport> files, int max = MaxPerUpload)
        => files.Chunk(max).Select(c => c.ToList()).ToList();
}

/// <summary>Resultado guardado por arquivo (hash, assinante e strings achadas por versao da lista).</summary>
public sealed class FingerprintEntry
{
    public required FileCandidate File { get; init; }
    public required string Sha256 { get; init; }
    public required string Signer { get; init; }
    public string? StringsKey { get; set; }
    public List<string> StringHits { get; set; } = new();
    /// <summary>APIs do conjunto de injecao (null = ainda nao analisado; vazio = nao e injetor).</summary>
    public IReadOnlyList<string>? InjectionApis { get; set; }
    /// <summary>Assinatura estrutural do PE (v1.14), para o FINGERPRINT_NEAR.</summary>
    public PeProfile? Pe { get; set; }
    /// <summary>App 1.17.0: data de compilacao e Machine do PE (lidos do bloco que o hash ja leu); null = nao e PE.</summary>
    public PeStampInfo? Stamp { get; set; }
}

/// <summary>Cache por execucao: nunca o mesmo arquivo duas vezes; controla quais hashes ja foram enviados.</summary>
public sealed class FingerprintCache
{
    private readonly Dictionary<string, FingerprintEntry> _byKey = new(StringComparer.Ordinal);
    private readonly HashSet<string> _sentHashes = new(StringComparer.OrdinalIgnoreCase);
    private readonly List<FileReport> _pending = new();
    private readonly object _lock = new();

    /// <summary>Arquivos distintos enviados por execucao (v1.7). Ajustavel nos testes.</summary>
    public int MaxDistinct { get; init; } = RateLimits.DistinctFilesPerRun;

    public bool TryGet(FileCandidate c, out FingerprintEntry entry)
    {
        lock (_lock) return _byKey.TryGetValue(FingerprintRules.CacheKey(c), out entry!);
    }

    /// <summary>Guarda e, se o hash ainda nao foi enviado nesta execucao, poe na fila de envio.</summary>
    public void Add(FingerprintEntry e)
    {
        lock (_lock)
        {
            _byKey[FingerprintRules.CacheKey(e.File)] = e;
            if (_sentHashes.Contains(e.Sha256) || _pending.Any(p => p.Sha256 == e.Sha256)) return;
            if (_sentHashes.Count + _pending.Count >= MaxDistinct) return; // limite do servidor: 20.000 por PC

            _pending.Add(new FileReport
            {
                Sha256 = e.Sha256,
                Name = SignatureMatcher.FileName(e.File.Path),
                Path = e.File.Path,
                Size = e.File.Size,
                Signer = e.Signer,
                Source = e.File.Source,
                PeId = e.Pe?.Id ?? "",
            });
            _pending[^1].SetStamp(e.Stamp, DateTime.UtcNow);
        }
    }

    /// <summary>
    /// Aprimoramento: guarda o perfil do PE na entrada e, se o arquivo ainda esta na fila de envio, completa o
    /// pe_id/pe_imp_id dele. Antes o perfil era lido DEPOIS do Add, e o pe_id saia sempre vazio.
    /// </summary>
    public void AttachPe(FingerprintEntry e, PeProfile? pe)
    {
        lock (_lock)
        {
            e.Pe = pe;
            if (pe is null) return;
            foreach (var p in _pending)
            {
                if (!string.Equals(p.Sha256, e.Sha256, StringComparison.OrdinalIgnoreCase)) continue;
                p.PeId = pe.Id;
                p.PeImpId = pe.ImportId;
            }
        }
    }

    /// <summary>
    /// App 1.17.0: troca a data de compilacao da entrada (ex.: releitura com o arquivo inteiro, que confere o REPRO) e
    /// completa pe_ts/pe_maq/pe_repro do arquivo que ainda esta na fila de envio.
    /// </summary>
    public void AttachStamp(FingerprintEntry e, PeStampInfo? stamp, DateTime nowUtc)
    {
        lock (_lock)
        {
            if (stamp is null) return;
            e.Stamp = stamp;
            foreach (var p in _pending)
                if (string.Equals(p.Sha256, e.Sha256, StringComparison.OrdinalIgnoreCase)) p.SetStamp(stamp, nowUtc);
        }
    }

    public List<FileReport> TakePending(int max)
    {
        lock (_lock)
        {
            var take = _pending.Take(max).ToList();
            _pending.RemoveRange(0, take.Count);
            foreach (var f in take) _sentHashes.Add(f.Sha256);
            return take;
        }
    }

    /// <summary>Envio falhou: devolve para a fila (tenta na proxima varredura).</summary>
    public void Requeue(IEnumerable<FileReport> files)
    {
        lock (_lock)
        {
            foreach (var f in files)
            {
                _sentHashes.Remove(f.Sha256);
                if (_pending.All(p => p.Sha256 != f.Sha256)) _pending.Add(f);
            }
        }
    }

    public List<FingerprintEntry> Entries() { lock (_lock) return _byKey.Values.ToList(); }

    /// <summary>
    /// v1.17 (cofre de cheats): a entrada mais recente com esta impressao digital, ou null se o Hidra nao listou esse
    /// arquivo nesta execucao. E o UNICO jeito de o app achar o arquivo pedido: o site manda so a impressao digital.
    /// </summary>
    public FingerprintEntry? FindBySha(string? sha)
    {
        var v = FingerprintRules.NormalizeSha(sha);
        if (v.Length == 0) return null;
        lock (_lock)
            return _byKey.Values
                .Where(e => string.Equals(e.Sha256, v, StringComparison.OrdinalIgnoreCase))
                .OrderByDescending(e => e.File.LastWriteUtc)
                .FirstOrDefault();
    }

    public int PendingCount { get { lock (_lock) return _pending.Count; } }
    public int Count { get { lock (_lock) return _byKey.Count; } }
}

/// <summary>
/// Procura varios textos em ASCII e UTF-16LE, sem diferenciar maiusculas (A-Z), lendo o arquivo em blocos.
/// Guarda o fim do bloco anterior para achar texto que cruza a divisa entre dois blocos.
/// </summary>
public sealed class StringScanner
{
    private readonly List<(string Text, byte[] Ascii, byte[] Utf16)> _needles;
    private readonly int _keep;
    private byte[] _tail = Array.Empty<byte>();
    private readonly HashSet<string> _found = new(StringComparer.OrdinalIgnoreCase);

    public StringScanner(IEnumerable<string> needles)
    {
        _needles = needles
            .Where(n => !string.IsNullOrWhiteSpace(n) && n.Trim().Length >= 3)
            .Select(n => n.Trim())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .Select(n =>
            {
                var lower = Lower(n);
                return (n, Encoding.Latin1.GetBytes(lower.Select(ch => ch <= '\u00FF' ? ch : '?').ToArray()), Encoding.Unicode.GetBytes(lower));
            })
            .ToList();
        _keep = _needles.Count == 0 ? 0 : _needles.Max(n => Math.Max(n.Ascii.Length, n.Utf16.Length)) - 1;
    }

    public bool Done => _found.Count == _needles.Count;
    public IReadOnlyCollection<string> Found => _found;

    public void Feed(ReadOnlySpan<byte> block)
    {
        if (_needles.Count == 0 || block.Length == 0) return;
        var buf = new byte[_tail.Length + block.Length];
        _tail.CopyTo(buf, 0);
        block.CopyTo(buf.AsSpan(_tail.Length));
        for (var i = 0; i < buf.Length; i++)
        {
            var b = buf[i];
            if (b is >= (byte)'A' and <= (byte)'Z') buf[i] = (byte)(b + 32);
        }
        foreach (var (text, ascii, utf16) in _needles)
        {
            if (_found.Contains(text)) continue;
            if (buf.AsSpan().IndexOf(ascii) >= 0 || buf.AsSpan().IndexOf(utf16) >= 0) _found.Add(text);
        }
        var keep = Math.Min(_keep, buf.Length);
        _tail = buf.AsSpan(buf.Length - keep).ToArray();
    }

    private static string Lower(string s)
    {
        var sb = new StringBuilder(s.Length);
        foreach (var c in s) sb.Append(c is >= 'A' and <= 'Z' ? (char)(c + 32) : c);
        return sb.ToString();
    }

    /// <summary>Chave da lista de textos (muda quando a staff cadastra texto novo -> varre de novo).</summary>
    public static string ListKey(IEnumerable<Signature> strings)
        => string.Join("\u001f", strings.Select(s => s.Match.ToLowerInvariant()).OrderBy(s => s, StringComparer.Ordinal));
}
