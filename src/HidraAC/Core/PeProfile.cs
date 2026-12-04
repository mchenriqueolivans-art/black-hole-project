namespace HidraAC.Core;

/// <summary>
/// v1.14: assinatura estrutural de um executavel (tamanho, DLLs e funcoes importadas). Serve para reconhecer o
/// cheat que foi RECOMPILADO ou RENOMEADO: o SHA-256 muda no rebuild, as importacoes continuam as mesmas.
/// </summary>
public sealed record PeProfile(long Bytes, bool Is64, IReadOnlyList<string> Dlls, IReadOnlyCollection<string> Functions)
{
    // Aprimoramento (ramo aprimora-drael): valores derivados calculados uma vez so (preguicoso). Nao entram na
    // igualdade do record nem sao copiados pelo "with" (ver construtor de copia e Equals abaixo).
    private string? _id;
    private string? _importId;
    private HashSet<string>? _functionSet;
    private HashSet<string>? _dllSet;

    /// <summary>Copia do "with": so as quatro propriedades; os valores derivados sao recalculados.</summary>
    private PeProfile(PeProfile original)
    {
        Bytes = original.Bytes;
        Is64 = original.Is64;
        Dlls = original.Dlls;
        Functions = original.Functions;
    }

    public int FunctionCount => Functions.Count;

    /// <summary>DLLs distintas, minusculas, ordenadas.</summary>
    public string DllKey
        => string.Join(",", Dlls.Select(d => d.Trim().ToLowerInvariant()).Where(d => d.Length > 0)
            .Distinct(StringComparer.Ordinal).OrderBy(d => d, StringComparer.Ordinal));

    /// <summary>
    /// Baldes barato para comparar sem O(n^2): bits do PE + quantas DLLs + quantas funcoes (na casa das 8).
    /// Arquivos com tabelas de importacao diferentes nunca se comparam.
    /// </summary>
    public string GroupKey => $"{(Is64 ? 64 : 32)}|{Dlls.Count}|{(FunctionCount / 8) * 8}";

    /// <summary>Identificador curto e estavel (vai no POST /api/ac/arquivos como pe_id).</summary>
    public string Id => _id ??= Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(
        System.Text.Encoding.UTF8.GetBytes($"{(Is64 ? 64 : 32)}|{DllKey}|{FunctionCount}|{Bytes}")))[..16].ToLowerInvariant();

    /// <summary>
    /// Aprimoramento: impressao da TABELA DE IMPORTACAO, sem o tamanho (vai como pe_imp_id). O mesmo cheat
    /// recompilado muda de tamanho e de SHA-256, mas costuma manter exatamente as mesmas importacoes:
    /// SHA-256("bits|dlls|funcoes em minusculas, distintas, ordenadas, unidas por ','")[..16].
    /// </summary>
    public string ImportId => _importId ??= Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(
        System.Text.Encoding.UTF8.GetBytes($"{(Is64 ? 64 : 32)}|{DllKey}|{FunctionKey}")))[..16].ToLowerInvariant();

    /// <summary>Funcoes em minusculas, distintas, ordenadas (Ordinal), unidas por ','.</summary>
    private string FunctionKey
        => string.Join(",", Functions.Select(f => (f ?? "").ToLowerInvariant())
            .Distinct(StringComparer.Ordinal).OrderBy(f => f, StringComparer.Ordinal));

    /// <summary>Aprimoramento: funcoes ja em conjunto (OrdinalIgnoreCase, a mesma deduplicacao do Jaccard de antes).</summary>
    internal HashSet<string> FunctionSet => _functionSet ??= Functions.ToHashSet(StringComparer.OrdinalIgnoreCase);

    /// <summary>
    /// Aprimoramento: DLLs ja em conjunto. Mesma deduplicacao do Jaccard de antes (OrdinalIgnoreCase sobre os nomes
    /// como vieram do PE) para o resultado da comparacao ficar identico.
    /// </summary>
    internal HashSet<string> DllSet => _dllSet ??= Dlls.ToHashSet(StringComparer.OrdinalIgnoreCase);

    public bool Equals(PeProfile? other)
        => other is not null && (ReferenceEquals(this, other)
            || (Bytes == other.Bytes && Is64 == other.Is64
                && EqualityComparer<IReadOnlyList<string>>.Default.Equals(Dlls, other.Dlls)
                && EqualityComparer<IReadOnlyCollection<string>>.Default.Equals(Functions, other.Functions)));

    public override int GetHashCode() => HashCode.Combine(Bytes, Is64, Dlls, Functions);
}

/// <summary>Um arquivo com perfil pronto para compara.</summary>
public sealed record PeSubject(string Path, long Size, string Sha256, string Source, PeProfile Profile);

/// <summary>
/// Dois arquivos quase identicos. Aprimoramento: <paramref name="Pass"/> = 1 (mesmo balde, como sempre) ou 2 (achado
/// so na segunda passada, entre baldes vizinhos).
/// </summary>
public sealed record PeNear(PeSubject Left, PeSubject Right, int Score, int SharedFunctions, int Pass = 1);

public static class PeProfileRules
{
    /// <summary>Sem pelo menos isto de funcoes importadas a parecido nao quer dizer nada.</summary>
    public const int MinFunctions = 12;

    /// <summary>Precisa ter esta quantidade de funcoes em comum.</summary>
    public const int MinSharedFunctions = 8;

    /// <summary>Pontuacao minima (0..1) para chamar de quase igual.</summary>
    public const double MinSimilarity = 0.70;

    /// <summary>Quanto o tamanho pode divergir: 25%. Recompila a mais/menos que isso ja e outro arquivo.</summary>
    public const double MaxSizeDeltaPct = 0.25;

    /// <summary>Teto de achados por varredura (nao enche o painel de pares).</summary>
    public const int MaxFindings = 6;

    /// <summary>Teto de comparacoes por varredura (custo de CPU). Aprimoramento: vale para as duas passadas somadas.</summary>
    public const int MaxComparisons = 4000;

    /// <summary>Arquivos por grupo de comparacao.</summary>
    public const int MaxPerGroup = 60;

    /// <summary>
    /// Aprimoramento: rotinas de runtime/CRT que quase todo executavel importa. Ficam FORA de
    /// <c>contexto.apis_distintas_comuns</c> (so informativo; nao muda nota, severidade nem limiar).
    /// </summary>
    public static readonly IReadOnlySet<string> RuntimeApis = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        // kernel32: erro, heap, secao critica, carga de modulo
        "GetLastError", "SetLastError", "HeapAlloc", "HeapFree", "HeapReAlloc", "HeapSize", "HeapCreate", "HeapDestroy",
        "GetProcessHeap", "EnterCriticalSection", "LeaveCriticalSection", "InitializeCriticalSection",
        "InitializeCriticalSectionAndSpinCount", "InitializeCriticalSectionEx", "DeleteCriticalSection",
        "InitializeSListHead", "GetProcAddress", "LoadLibraryA", "LoadLibraryW", "LoadLibraryExA", "LoadLibraryExW",
        "FreeLibrary", "GetModuleHandleA", "GetModuleHandleW", "GetModuleHandleExA", "GetModuleHandleExW",
        "GetModuleFileNameA", "GetModuleFileNameW",
        // relogio, ids, depurador
        "QueryPerformanceCounter", "QueryPerformanceFrequency", "GetCurrentProcessId", "GetCurrentThreadId",
        "GetCurrentProcess", "GetCurrentThread", "GetSystemTimeAsFileTime", "GetTickCount", "GetTickCount64",
        "IsDebuggerPresent", "IsProcessorFeaturePresent",
        // TLS/FLS, saida, excecoes
        "TlsAlloc", "TlsGetValue", "TlsSetValue", "TlsFree", "FlsAlloc", "FlsGetValue", "FlsSetValue", "FlsFree",
        "Sleep", "ExitProcess", "TerminateProcess", "UnhandledExceptionFilter", "SetUnhandledExceptionFilter",
        "RtlCaptureContext", "RtlLookupFunctionEntry", "RtlVirtualUnwind", "RtlUnwind", "RtlUnwindEx", "RaiseException",
        "EncodePointer", "DecodePointer",
        // inicializacao do CRT, console e texto
        "GetStartupInfoW", "GetCommandLineA", "GetCommandLineW", "GetEnvironmentStringsW", "FreeEnvironmentStringsW",
        "GetStdHandle", "SetStdHandle", "GetFileType", "WriteFile", "CloseHandle", "FlushFileBuffers",
        "GetConsoleMode", "GetConsoleOutputCP", "WriteConsoleW", "MultiByteToWideChar", "WideCharToMultiByte",
        "GetACP", "GetOEMCP", "GetCPInfo", "IsValidCodePage", "GetStringTypeW", "LCMapStringW", "CompareStringW",
        "GetLocaleInfoW",
        // CRT (ucrt/vcruntime/msvcrt)
        "malloc", "free", "calloc", "realloc", "memcpy", "memmove", "memset", "memcmp", "strlen", "wcslen",
        "_initterm", "_initterm_e", "_cexit", "_c_exit", "_exit", "exit", "abort", "terminate", "_crt_atexit",
        "_register_onexit_function", "_initialize_onexit_table", "_seh_filter_exe", "_seh_filter_dll", "_set_app_type",
        "__p___argc", "__p___argv", "__p__commode", "_set_fmode", "_configure_narrow_argv", "_configure_wide_argv",
        "_initialize_narrow_environment", "_initialize_wide_environment", "_get_initial_narrow_environment",
        "_get_initial_wide_environment", "__setusermatherr", "_configthreadlocale", "_set_new_mode",
        "__std_type_info_destroy_list", "__C_specific_handler", "__CxxFrameHandler3", "__CxxFrameHandler4",
        "_CxxThrowException", "__current_exception", "__current_exception_context", "_invalid_parameter_noinfo",
        "_invalid_parameter_noinfo_noreturn", "_purecall", "__acrt_iob_func", "__stdio_common_vfprintf",
        "__stdio_common_vsprintf", "__stdio_common_vswprintf",
    };

    public static PeProfile? Of(PeImports.Result? pe, long bytes)
        => pe is null || pe.Functions.Count == 0 ? null : new PeProfile(bytes, pe.Is64, pe.Dlls, pe.Functions);

    public static int SharedFunctions(PeProfile a, PeProfile b)
        => a.FunctionCount < b.FunctionCount
            ? a.Functions.Count(f => b.Functions.Contains(f))
            : b.Functions.Count(f => a.Functions.Contains(f));

    /// <summary>Jaccard de antes (monta os conjuntos a cada chamada). Mantido como referencia: <see cref="SimilarityLegacy"/>.</summary>
    private static double Jaccard(IReadOnlyList<string> a, IReadOnlyList<string> b)
    {
        var setA = a.ToHashSet(StringComparer.OrdinalIgnoreCase);
        var setB = b.ToHashSet(StringComparer.OrdinalIgnoreCase);
        if (setA.Count == 0 || setB.Count == 0) return 0;
        var union = setA.Count + setB.Count;
        var inter = setA.Count(x => setB.Contains(x));
        return union - inter == 0 ? 0 : (double)inter / (union - inter);
    }

    /// <summary>Aprimoramento: o mesmo Jaccard sobre conjuntos ja prontos no perfil (sem alocar por comparacao).</summary>
    private static double Jaccard(HashSet<string> setA, HashSet<string> setB)
    {
        if (setA.Count == 0 || setB.Count == 0) return 0;
        var union = setA.Count + setB.Count;
        var inter = 0;
        foreach (var x in setA) if (setB.Contains(x)) inter++;
        return union - inter == 0 ? 0 : (double)inter / (union - inter);
    }

    /// <summary>Pontuacao 0..1: 55% funcoes iguais, 30% DLLs iguais, 15% tamanho proximo.</summary>
    public static double Similarity(PeProfile a, PeProfile b)
    {
        var dlls = Jaccard(a.DllSet, b.DllSet);
        var funcs = Jaccard(a.FunctionSet, b.FunctionSet);
        var biggest = Math.Max(a.Bytes, b.Bytes);
        var size = biggest <= 0 ? 0 : 1 - Math.Abs(a.Bytes - b.Bytes) / (double)biggest;
        return 0.55 * funcs + 0.30 * dlls + 0.15 * size;
    }

    /// <summary>A conta de antes do aprimoramento (testes provam que <see cref="Similarity"/> da o mesmo numero).</summary>
    internal static double SimilarityLegacy(PeProfile a, PeProfile b)
    {
        var dlls = Jaccard(a.Dlls, b.Dlls);
        var funcs = Jaccard(a.Functions.ToArray(), b.Functions.ToArray());
        var biggest = Math.Max(a.Bytes, b.Bytes);
        var size = biggest <= 0 ? 0 : 1 - Math.Abs(a.Bytes - b.Bytes) / (double)biggest;
        return 0.55 * funcs + 0.30 * dlls + 0.15 * size;
    }

    /// <summary>Quase igual: funcoes em comum, tamanho proximo e pontuacao acima do minimo.</summary>
    public static bool Near(PeProfile a, PeProfile b, out int shared, out int scorePercent)
    {
        shared = SharedFunctions(a, b);
        var biggest = Math.Max(a.Bytes, b.Bytes);
        var delta = biggest <= 0 ? 1 : (double)Math.Abs(a.Bytes - b.Bytes) / biggest;
        var sim = Similarity(a, b);
        scorePercent = (int)Math.Round(sim * 100);
        return a.FunctionCount >= MinFunctions && b.FunctionCount >= MinFunctions
            && shared >= MinSharedFunctions && delta <= MaxSizeDeltaPct && sim >= MinSimilarity;
    }

    /// <summary>
    /// Aprimoramento: funcoes em comum fora de <see cref="RuntimeApis"/> (so informativo no contexto do par).
    /// </summary>
    public static int DistinctSharedFunctions(PeProfile a, PeProfile b)
    {
        var (small, big) = a.FunctionSet.Count <= b.FunctionSet.Count ? (a.FunctionSet, b.FunctionSet) : (b.FunctionSet, a.FunctionSet);
        var n = 0;
        foreach (var f in small)
        {
            if (big.Contains(f) && !RuntimeApis.Contains(f)) n++;
        }
        return n;
    }

    /// <summary>Ordem em que as origens entram na comparacao (o que esta vivo no jogo primeiro).</summary>
    internal static int SourceRank(string source) => source switch
    {
        "process" => 0,
        "module" => 1,
        "driver" => 2,
        "downloads" => 3,
        "desktop" => 4,
        "temp" => 5,
        _ => 6,
    };

    /// <summary>
    /// Pares quase iguais, um por dupla de arquivos (sem espelho trocado), do melhor para o pior.
    /// A esquerda fica quem veio primeiro da lista: o FingerprintCheck ja manda o que esta vivo no jogo.
    /// Nunca lanca.
    /// </summary>
    public static List<PeNear> FindPairs(IEnumerable<PeSubject> subjects) => FindPairs(subjects, out _);

    /// <summary>
    /// Igual a <see cref="FindPairs(IEnumerable{PeSubject})"/>, contando as comparacoes feitas.
    /// Aprimoramento: (1) os baldes sao percorridos pela melhor origem dos membros (process/module/driver primeiro) e
    /// depois pela chave; (2) com o orcamento que sobrar, uma segunda passada compara baldes vizinhos - mesma faixa de
    /// funcoes com nº de DLLs diferente, e faixa f contra f+1 - marcando o par com <see cref="PeNear.Pass"/> = 2.
    /// Limiares, tetos (4000 comparacoes no total), MaxPerGroup e a regra "esquerda = quem veio antes" nao mudam.
    /// </summary>
    public static List<PeNear> FindPairs(IEnumerable<PeSubject> subjects, out int compared)
    {
        var pairs = new List<PeNear>();
        var count = 0;
        try
        {
            var all = new List<PeSubject>();
            var groups = new Dictionary<string, List<int>>(StringComparer.Ordinal);
            foreach (var s in subjects)
            {
                if (s.Profile.FunctionCount < MinFunctions) continue;
                var key = s.Profile.GroupKey;
                if (!groups.TryGetValue(key, out var ids)) groups[key] = ids = new List<int>();
                if (ids.Count >= MaxPerGroup) continue;
                all.Add(s);
                ids.Add(all.Count - 1);
            }

            var best = new Dictionary<string, PeNear>(StringComparer.OrdinalIgnoreCase);

            void Consider(int ia, int ib, int pass)
            {
                count++;
                var a = all[ia];
                var b = all[ib];
                if (a.Sha256.Length == 64 && a.Sha256.Equals(b.Sha256, StringComparison.OrdinalIgnoreCase)) return; // hash igual: ja é o mesmo arquivo
                if (!Near(a.Profile, b.Profile, out var shared, out var score)) return;
                var leftFirst = ia < ib;
                var near = new PeNear(leftFirst ? a : b, leftFirst ? b : a, score, shared, pass);
                var pairKey = (leftFirst ? a.Path : b.Path) + "\u001f" + (leftFirst ? b.Path : a.Path);
                if (best.TryGetValue(pairKey, out var cur) && cur.Score >= score) return;
                best[pairKey] = near;
            }

            // 1a passada: dentro do mesmo balde, o balde com o que esta vivo no jogo primeiro.
            var order = groups.Keys
                .OrderBy(k => groups[k].Min(i => SourceRank(all[i].Source)))
                .ThenBy(k => k, StringComparer.Ordinal)
                .ToList();
            foreach (var key in order)
            {
                var ids = groups[key];
                for (var i = 0; i < ids.Count && count < MaxComparisons; i++)
                {
                    for (var j = i + 1; j < ids.Count && count < MaxComparisons; j++)
                        Consider(ids[i], ids[j], 1);
                }
            }

            // 2a passada, so com o orcamento que sobrou: baldes vizinhos (bits iguais, faixa de 8 funcoes).
            if (count < MaxComparisons && all.Count > 1)
            {
                var keys = all.Select(s => s.Profile.GroupKey).ToArray();
                var bands = all
                    .Select((s, i) => (Bits: s.Profile.Is64 ? 64 : 32, Band: s.Profile.FunctionCount / 8, Index: i))
                    .GroupBy(x => (x.Bits, x.Band))
                    .ToDictionary(g => g.Key, g => g.Select(x => x.Index).OrderBy(i => i).ToList());
                foreach (var band in bands.Keys.OrderBy(k => k.Bits).ThenBy(k => k.Band))
                {
                    if (count >= MaxComparisons) break;
                    var inside = bands[band];
                    for (var i = 0; i < inside.Count && count < MaxComparisons; i++)
                    {
                        for (var j = i + 1; j < inside.Count && count < MaxComparisons; j++)
                        {
                            if (string.Equals(keys[inside[i]], keys[inside[j]], StringComparison.Ordinal)) continue; // ja e da 1a passada
                            Consider(inside[i], inside[j], 2);
                        }
                    }
                    if (!bands.TryGetValue((band.Bits, band.Band + 1), out var next)) continue;
                    for (var i = 0; i < inside.Count && count < MaxComparisons; i++)
                    {
                        for (var j = 0; j < next.Count && count < MaxComparisons; j++)
                        {
                            if (string.Equals(keys[inside[i]], keys[next[j]], StringComparison.Ordinal)) continue;
                            Consider(Math.Min(inside[i], next[j]), Math.Max(inside[i], next[j]), 2);
                        }
                    }
                }
            }

            pairs = best.Values
                .OrderByDescending(p => p.Score)
                .ThenBy(p => p.Left.Path, StringComparer.Ordinal)
                .Take(MaxFindings)
                .ToList();
        }
        catch (Exception ex) { Log.Warn("comparacao de imports falhou", ex); }
        compared = count;
        return pairs;
    }

    /// <summary>Por que os dois sao quase o mesmo arquivo (texto curto para o detalhe).</summary>
    public static string Reason(PeNear pair)
    {
        var a = pair.Left;
        var b = pair.Right;
        var sameName = string.Equals(SignatureMatcher.FileName(a.Path), SignatureMatcher.FileName(b.Path), StringComparison.OrdinalIgnoreCase);
        var diff = a.Size - b.Size;
        var why = sameName ? "mesmo nome, conteudo trocado" : "nome e/ou tamanho mudaram";
        if (diff == 0) return why;
        return $"{why}; o maior tem {Math.Abs(diff)} bytes a mais que o menor";
    }

    /// <summary>Onde vive o arquivo: dentro do jogo vale mais do que solto na pasta.</summary>
    public static string SeverityOf(PeNear pair)
        => pair.Left.Source is "process" or "module" or "driver" || pair.Right.Source is "process" or "module" or "driver"
            ? Core.Severity.Medium
            : Core.Severity.Low;

    /// <summary>
    /// Aprimoramento: severidade do PE_PROFILE_MATCH = a MENOR entre a cadastrada pela staff e medium. Importacao
    /// parecida e prova mais fraca que hash: sozinha nunca chega a high.
    /// </summary>
    public static string ProfileMatchSeverity(string? registered)
        => Core.Severity.Rank(registered) <= Core.Severity.Rank(Core.Severity.Medium) ? Core.Severity.Normalize(registered) : Core.Severity.Medium;
}
