using System.IO.Compression;

namespace HidraAC.Core;

/// <summary>
/// Cofre de cheats (protocolo v1.17, app 1.15.0; dono, 2026-12-05): o site pede o PROPRIO arquivo de um executavel
/// suspeito para guardar como prova. Regras puras (testaveis sem rede):
///  - o sinal traz so impressoes digitais (SHA-256), nunca caminho;
///  - o app so manda arquivo que ele mesmo ja listou como executavel (impressao digital enviada antes);
///  - confere a impressao digital de novo na hora de ler (arquivo trocado = "mudou", nao manda);
///  - ate 16 MB, comprimido em gzip; cada pedido no maximo a cada 10 min.
/// </summary>
public static class SampleRules
{
    public const long MaxBytes = 16L * 1024 * 1024;
    public const int MaxPerSignal = 2;
    public static readonly TimeSpan RetryGap = TimeSpan.FromMinutes(10);

    /// <summary>Motivos do POST /api/ac/amostra em JSON (campo "falta").</summary>
    public static class Falta
    {
        public const string Sumiu = "sumiu", Grande = "grande", Mudou = "mudou", Erro = "erro";
    }

    public enum Decision
    {
        /// <summary>O Hidra nao listou esse arquivo nesta execucao: nao responde (o site pede de novo depois).</summary>
        NotListed,
        /// <summary>Listado, mas o arquivo nao existe mais.</summary>
        Missing,
        /// <summary>Maior que 16 MB.</summary>
        TooBig,
        Send,
    }

    /// <summary>Lista do sinal: so SHA-256 validos, sem repetir, no maximo 2.</summary>
    public static List<string> Clean(IEnumerable<string?>? list)
        => (list ?? Array.Empty<string?>())
            .Select(FingerprintRules.NormalizeSha)
            .Where(s => s.Length > 0)
            .Distinct(StringComparer.Ordinal)
            .Take(MaxPerSignal)
            .ToList();

    public static Decision Decide(bool listed, bool exists, long size)
        => !listed ? Decision.NotListed
            : !exists ? Decision.Missing
            : size > MaxBytes ? Decision.TooBig
            : Decision.Send;

    /// <summary>true = pode tentar agora (e anota a tentativa). O mesmo pedido so a cada 10 min.</summary>
    public static bool ShouldTry(IDictionary<string, DateTime> tried, string sha, DateTime nowUtc)
    {
        if (tried.TryGetValue(sha, out var last) && nowUtc - last < RetryGap && nowUtc >= last) return false;
        tried[sha] = nowUtc;
        if (tried.Count > 500)
            foreach (var old in tried.Where(kv => nowUtc - kv.Value >= RetryGap).Select(kv => kv.Key).ToList())
                tried.Remove(old);
        return true;
    }

    /// <summary>Nome no cabecalho X-AC-Name: so o nome do arquivo (sem a pasta), escapado (cabecalho HTTP e ASCII).</summary>
    public static string HeaderName(string? path)
    {
        var n = SignatureMatcher.FileName(path);
        if (n.Length > 120) n = n[..120];
        return Uri.EscapeDataString(n);
    }

    /// <summary>SHA-256 em hex minusculo.</summary>
    public static string Sha256Hex(byte[] data)
        => Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(data)).ToLowerInvariant();

    public static byte[] Gzip(byte[] data)
    {
        using var ms = new MemoryStream();
        using (var gz = new GZipStream(ms, CompressionLevel.Optimal, leaveOpen: true))
            gz.Write(data, 0, data.Length);
        return ms.ToArray();
    }
}
