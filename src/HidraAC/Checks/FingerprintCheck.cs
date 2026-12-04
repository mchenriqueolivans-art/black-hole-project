using System.Diagnostics;
using HidraAC.Core;
using HidraAC.Platform;

namespace HidraAC.Checks;

/// <summary>
/// Assinaturas aprendidas (v1.3): SHA-256 dos executaveis do conjunto (processos fora de C:\Windows, drivers
/// nao-Microsoft, DLLs do jogo, Downloads/Desktop/Temp), HASH_MATCH contra signatures.hashes e STRING_MATCH
/// (textos dentro de executaveis sem assinatura ou de pasta de usuario). Prioridade baixa e teto de ~15 s por
/// varredura; o que nao couber fica para a proxima. A politica e lida a cada varredura, entao assinaturas novas
/// da staff valem na hora, sem reiniciar.
/// </summary>
public sealed class FingerprintCheck : ICheck
{
    private readonly FingerprintCache _cache;
    public string Name => "fingerprints";

    public FingerprintCheck(FingerprintCache cache) => _cache = cache;

    public IEnumerable<Finding> Run(ScanContext ctx)
    {
        var thread = Thread.CurrentThread;
        var oldPriority = thread.Priority;
        try
        {
            thread.Priority = ThreadPriority.Lowest;
            return RunInner(ctx);
        }
        finally
        {
            thread.Priority = oldPriority;
        }
    }

    private List<Finding> RunInner(ScanContext ctx)
    {
        var sw = Stopwatch.StartNew();
        var findings = new List<Finding>();
        var strings = ctx.Policy.Signatures.Strings;
        var stringsKey = StringScanner.ListKey(strings);
        var hashes = ctx.Policy.Signatures.Hashes.ToDictionary(h => h.Sha256, StringComparer.OrdinalIgnoreCase);
        var candidates = FileCandidates.Collect(ctx, ctx.NowUtc);
        int hashedNow = 0, rescanned = 0, skipped = 0, fileErrors = 0;

        foreach (var c in candidates)
        {
            if (sw.Elapsed > FingerprintRules.ScanBudget)
            {
                skipped++;
                continue;
            }
            try
            {
                if (_cache.TryGet(c, out var entry))
                {
                    // Lista de textos mudou (staff cadastrou texto novo): procura de novo so nos que entram.
                    if (strings.Count > 0 && entry.StringsKey != stringsKey && FingerprintRules.ScanStrings(entry.Signer, c.Source))
                    {
                        entry.StringHits = FileHasher.ScanOnly(c.Path, new StringScanner(strings.Select(s => s.Match))).ToList();
                        entry.StringsKey = stringsKey;
                        rescanned++;
                    }
                }
                else
                {
                    if (hashedNow >= FingerprintRules.MaxNewHashesPerScan)
                    {
                        skipped++;
                        continue;
                    }
                    var signer = Signer.Get(c.Path);
                    var scanStrings = strings.Count > 0 && FingerprintRules.ScanStrings(signer, c.Source);
                    var (sha, hits) = FileHasher.HashAndScan(c.Path, scanStrings ? new StringScanner(strings.Select(s => s.Match)) : null);
                    entry = new FingerprintEntry
                    {
                        File = c,
                        Sha256 = sha,
                        Signer = signer,
                        StringsKey = scanStrings ? stringsKey : null,
                        StringHits = hits.ToList(),
                    };
                    _cache.Add(entry);
                    hashedNow++;
                }

                // INJECTOR_IMPORTS: so em executavel SEM assinatura valida; le a tabela de importacao do arquivo uma vez.
                if (entry.InjectionApis is null)
                {
                    var status = Signer.Inspect(c.Path).Status;
                    PeImports.Result? pe = null;
                    if (status != "valida")
                    {
                        try { pe = PeImports.Parse(File.ReadAllBytes(c.Path)); }
                        catch (IOException) { pe = null; }
                    }
                    entry.InjectionApis = pe is null ? Array.Empty<string>() : PeImports.InjectionApis(pe.Functions);
                    // v1.14: guarda a assinatura estrutural do PE mesmo sem injecao (serve para o FINGERPRINT_NEAR).
                    if (pe is not null) entry.Pe = PeProfileRules.Of(pe, c.Size);
                }
                if (entry.InjectionApis.Count > 0)
                {
                    var si = Signer.Inspect(c.Path);
                    findings.Add(Finding.Create(FindingCodes.InjectorImports, BehaviorRules.InjectorSeverity(c.Source), "Injetor (importações)",
                            $"{c.Path}: {string.Join(", ", entry.InjectionApis)}", ctx.NowUtc)
                        .With(("caminho", c.Path), ("sha256", entry.Sha256), ("apis", string.Join(",", entry.InjectionApis)), ("assinatura", si.Status)));
                }

                if (hashes.TryGetValue(entry.Sha256, out var hs))
                {
                    var si = Signer.Inspect(c.Path);
                    findings.Add(Finding.Create(FindingCodes.HashMatch, hs.Severity, hs.Label, c.Path, ctx.NowUtc)
                        .With(("caminho", c.Path), ("sha256", entry.Sha256), ("assinatura", si.Status), ("assinante", si.Name)));
                }
                foreach (var hit in entry.StringHits)
                {
                    var sig = strings.FirstOrDefault(s => s.Match.Equals(hit, StringComparison.OrdinalIgnoreCase));
                    if (sig is null) continue; // texto saiu da lista
                    findings.Add(Finding.Create(FindingCodes.StringMatch, sig.Severity, sig.Label, $"{c.Path}: \"{hit}\"", ctx.NowUtc)
                        .With(("caminho", c.Path), ("sha256", entry.Sha256), ("motivo", hit), ("assinatura", Signer.Inspect(c.Path).Status)));
                }
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                // arquivo em uso exclusivo ou sumiu: tenta na proxima varredura
            }
            catch (Exception ex)
            {
                // arquivo estranho (PE truncado etc.): so este arquivo fica de fora; o resto da varredura segue
                fileErrors++;
                if (fileErrors <= 3) Log.Warn($"impressao digital: {c.Path} falhou: {ex.GetType().Name}");
            }
        }

        ctx.SoftErrors += fileErrors;

        // v1.14: o cheat recompilado/renomeado nao bate mais no SHA-256. Compara as importacoes entre os
        // arquivos sem assinatura ja lidos (cache inclui os de varreduras anteriores desta execucao).
        var subjects = _cache.Entries()
            .Where(e => e.Pe is not null)
            .OrderBy(e => SourceRank(e.File.Source))
            .ThenBy(e => e.File.Path, StringComparer.Ordinal)
            .Select(e => new PeSubject(e.File.Path, e.File.Size, e.Sha256, e.File.Source, e.Pe!))
            .ToList();
        var near = PeProfileRules.FindPairs(subjects);
        foreach (var pair in near)
        {
            findings.Add(Finding.Create(FindingCodes.FingerprintNear, PeProfileRules.SeverityOf(pair),
                    "Cheat recompilado ou renomeado",
                    $"{pair.Left.Path} quase igual a {pair.Right.Path} ({pair.Score}% das importacoes iguais, {PeProfileRules.Reason(pair)})", ctx.NowUtc)
                .With(("caminho", pair.Left.Path), ("parecido_com", pair.Right.Path), ("similaridade", pair.Score),
                    ("apis_comuns", pair.SharedFunctions), ("apis_a", pair.Left.Profile.FunctionCount),
                    ("apis_b", pair.Right.Profile.FunctionCount), ("bytes_a", pair.Left.Size), ("bytes_b", pair.Right.Size),
                    ("sha_a", pair.Left.Sha256), ("sha_b", pair.Right.Sha256), ("origem_a", pair.Left.Source), ("origem_b", pair.Right.Source),
                    ("perfil", pair.Left.Profile.Id),
                    ("motivo", PeProfileRules.Reason(pair))));
        }

        // v1.15: chave plana para a cobertura de evidencia (o bloco abaixo continua feedando o --selftest).
        ctx.Stats["fingerprints_candidates"] = candidates.Count;

        ctx.Stats["fingerprints"] = new
        {
            Candidates = candidates.Count,
            HashedNow = hashedNow,
            StringsRescanned = rescanned,
            LeftForNextScan = skipped,
            FileErrors = fileErrors,
            Cached = _cache.Count,
            PendingUpload = _cache.PendingCount,
            Ms = (long)sw.Elapsed.TotalMilliseconds,
            // v1.14
            NearCandidates = subjects.Count,
            NearPairs = near.Count,
        };
        return findings;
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
}
