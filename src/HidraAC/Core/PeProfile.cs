namespace HidraAC.Core;

/// <summary>
/// v1.14: assinatura estrutural de um executavel (tamanho, DLLs e funcoes importadas). Serve para reconhecer o
/// cheat que foi RECOMPILADO ou RENOMEADO: o SHA-256 muda no rebuild, as importacoes continuam as mesmas.
/// </summary>
public sealed record PeProfile(long Bytes, bool Is64, IReadOnlyList<string> Dlls, IReadOnlyCollection<string> Functions)
{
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
    public string Id => Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(
        System.Text.Encoding.UTF8.GetBytes($"{(Is64 ? 64 : 32)}|{DllKey}|{FunctionCount}|{Bytes}")))[..16].ToLowerInvariant();
}

/// <summary>Um arquivo com perfil pronto para compara.</summary>
public sealed record PeSubject(string Path, long Size, string Sha256, string Source, PeProfile Profile);

/// <summary>Dois arquivos quase identicos.</summary>
public sealed record PeNear(PeSubject Left, PeSubject Right, int Score, int SharedFunctions);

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

    /// <summary>Teto de comparacoes por varredura (custo de CPU).</summary>
    public const int MaxComparisons = 4000;

    /// <summary>Arquivos por grupo de comparacao.</summary>
    public const int MaxPerGroup = 60;

    public static PeProfile? Of(PeImports.Result? pe, long bytes)
        => pe is null || pe.Functions.Count == 0 ? null : new PeProfile(bytes, pe.Is64, pe.Dlls, pe.Functions);

    public static int SharedFunctions(PeProfile a, PeProfile b)
        => a.FunctionCount < b.FunctionCount
            ? a.Functions.Count(f => b.Functions.Contains(f))
            : b.Functions.Count(f => a.Functions.Contains(f));

    private static double Jaccard(IReadOnlyList<string> a, IReadOnlyList<string> b)
    {
        var setA = a.ToHashSet(StringComparer.OrdinalIgnoreCase);
        var setB = b.ToHashSet(StringComparer.OrdinalIgnoreCase);
        if (setA.Count == 0 || setB.Count == 0) return 0;
        var union = setA.Count + setB.Count;
        var inter = setA.Count(x => setB.Contains(x));
        return union - inter == 0 ? 0 : (double)inter / (union - inter);
    }

    /// <summary>Pontuacao 0..1: 55% funcoes iguais, 30% DLLs iguais, 15% tamanho proximo.</summary>
    public static double Similarity(PeProfile a, PeProfile b)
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
    /// Pares quase iguais, um por dupla de arquivos (sem espelho trocado), do melhor para o pior.
    /// A esquerda fica quem veio primeiro da lista: o FingerprintCheck ja manda o que esta vivo no jogo.
    /// Nunca lanca.
    /// </summary>
    public static List<PeNear> FindPairs(IEnumerable<PeSubject> subjects)
    {
        var pairs = new List<PeNear>();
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
            var compared = 0;
            foreach (var key in groups.Keys.OrderBy(k => k, StringComparer.Ordinal))
            {
                var ids = groups[key];
                for (var i = 0; i < ids.Count && compared < MaxComparisons; i++)
                {
                    for (var j = i + 1; j < ids.Count && compared < MaxComparisons; j++)
                    {
                        compared++;
                        var a = all[ids[i]];
                        var b = all[ids[j]];
                        if (a.Sha256.Length == 64 && a.Sha256.Equals(b.Sha256, StringComparison.OrdinalIgnoreCase)) continue; // hash igual: ja é o mesmo arquivo
                        if (!Near(a.Profile, b.Profile, out var shared, out var score)) continue;
                        var leftFirst = i < j;
                        var near = new PeNear(leftFirst ? a : b, leftFirst ? b : a, score, shared);
                        var pairKey = (leftFirst ? a.Path : b.Path) + "\u001f" + (leftFirst ? b.Path : a.Path);
                        if (best.TryGetValue(pairKey, out var cur) && cur.Score >= score) continue;
                        best[pairKey] = near;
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
}