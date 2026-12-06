using HidraAC.Core;
using HidraAC.Platform;

namespace HidraAC.Checks;

/// <summary>
/// App 1.17.0 (protocolo v1.19): executavel com nome de letras sem sentido (RANDOM_NAME_EXE). Pista fraca: so vira
/// achado somada a outras pistas (sem assinatura, pasta de usuario, rodou nas ultimas 48 h, usou rede, apagado,
/// data de compilacao de familia, injetor) e nunca passa de medium. Roda depois do Uso de dados e das impressoes
/// digitais (reaproveita o que eles leram; nenhuma leitura de disco nova alem de File.Exists e da assinatura dos
/// poucos nomes que passam na regra).
/// </summary>
public sealed class RandomNameCheck : ICheck
{
    private readonly FingerprintCache _cache;
    private readonly HashSet<string> _reported = new(StringComparer.OrdinalIgnoreCase);
    public string Name => "random_names";

    public RandomNameCheck(FingerprintCache cache) => _cache = cache;

    public IEnumerable<Finding> Run(ScanContext ctx)
    {
        var thread = Thread.CurrentThread;
        var old = thread.Priority;
        try
        {
            thread.Priority = ThreadPriority.Lowest;
            return Evaluate(Collect(ctx), ctx.Policy, ctx.NowUtc, FileProbe.Exists, path => Signer.Inspect(path).Status, _reported,
                out _, ctx.Stats);
        }
        finally
        {
            thread.Priority = old;
        }
    }

    /// <summary>Um nome candidato (caminho DOS quando ha; senao so o nome, ex.: Prefetch).</summary>
    internal sealed class Candidate
    {
        public string? Path;
        public string Name = "";
        public bool? Exists;
        public bool Ran48h;
        public bool Running;
        public long NetBytes;
        public bool FamilyStamp;
        public bool Injector;
        public bool Text;
        public string? Signature;
    }

    /// <summary>Junta os candidatos das leituras desta varredura (teto de 3000 nomes).</summary>
    internal List<Candidate> Collect(ScanContext ctx)
    {
        var byKey = new Dictionary<string, Candidate>(StringComparer.OrdinalIgnoreCase);
        Candidate Get(string? path, string name)
        {
            var key = path ?? ("nome:" + name);
            if (!byKey.TryGetValue(key, out var c))
            {
                if (byKey.Count >= RandomNameRules.MaxNames) return new Candidate { Path = path, Name = name };
                byKey[key] = c = new Candidate { Path = path, Name = name };
            }
            return c;
        }

        var stringsNow = ctx.Policy.Signatures.Strings.Select(s => s.Match).ToHashSet(StringComparer.OrdinalIgnoreCase);
        foreach (var e in _cache.Entries())
        {
            var c = Get(e.File.Path, SignatureMatcher.FileName(e.File.Path));
            if (e.File.Source == "process") c.Running = true;
            if (e.InjectionApis is { Count: > 0 }) c.Injector = true;
            if (e.StringHits.Any(stringsNow.Contains)) c.Text = true;
        }
        var since = ctx.NowUtc.AddHours(-48);
        foreach (var r in ctx.RecentExecs ?? new())
        {
            var c = Get(r.Path, SignatureMatcher.FileName(r.Path));
            if (r.LastRunUtc is { } w && w >= since) c.Ran48h = true;
        }
        foreach (var a in ctx.DataUsage ?? Array.Empty<NetUsageApp>())
        {
            if (a.CaminhoDos is null) continue;
            var c = Get(a.CaminhoDos, a.Nome);
            c.NetBytes = Math.Max(c.NetBytes, a.Total);
        }
        foreach (var p in ctx.StampHits ?? new()) Get(p, SignatureMatcher.FileName(p)).FamilyStamp = true;

        // Prefetch: so o nome. Se o nome ja tem caminho, soma a pista nele; senao fica candidato so com o nome.
        if (ctx.PrefetchRecent is { Count: > 0 } pf)
        {
            var withPath = byKey.Values.Where(c => c.Path is not null)
                .GroupBy(c => c.Name, StringComparer.OrdinalIgnoreCase)
                .ToDictionary(g => g.Key, g => g.ToList(), StringComparer.OrdinalIgnoreCase);
            foreach (var name in pf)
            {
                if (withPath.TryGetValue(name, out var cs)) foreach (var c in cs) c.Ran48h = true;
                else Get(null, name).Ran48h = true;
            }
        }
        return byKey.Values.ToList();
    }

    /// <summary>Logica (testavel): existencia e assinatura entram por delegato; so chamados para nome aleatorio.</summary>
    internal static List<Finding> Evaluate(List<Candidate> candidates, Policy policy, DateTime nowUtc,
        Func<string, bool?> exists, Func<string, string> signature, ISet<string>? reported, out int randomNames,
        IDictionary<string, object>? stats = null)
    {
        var list = new List<Finding>();
        randomNames = 0;
        var nameByNet = candidates.Where(c => c.NetBytes > 0)
            .GroupBy(c => c.Name, StringComparer.OrdinalIgnoreCase)
            .ToDictionary(g => g.Key, g => g.Max(c => c.NetBytes), StringComparer.OrdinalIgnoreCase);
        foreach (var c in candidates.OrderBy(c => c.Path is null).ThenByDescending(c => c.NetBytes))
        {
            if (list.Count >= RandomNameRules.MaxFindings) break;
            var key = c.Path ?? c.Name;
            if (reported is not null && reported.Contains(key)) continue;
            if (c.Path is not null && DataUsageRules.IsNoisy(c.Path)) continue;
            var eval = RandomNameRules.Evaluate(c.Name, policy.RandomNameAllow);
            if (!eval.Random) continue;
            randomNames++;

            var pistas = new List<string>();
            string? sig = null;
            bool? existe = null;
            if (c.Path is not null)
            {
                // null = nao deu para saber (sem acesso, outra conta, unidade que mudou de letra): nem assinatura nem "apagado"
                existe = c.Exists ?? exists(c.Path);
                if (existe == true) sig = c.Signature ?? signature(c.Path);
                else if (existe == false) pistas.Add("apagado");
                if (DataUsageRules.IsUserDir(c.Path)) pistas.Add("pasta_usuario");
            }
            var net = c.NetBytes > 0 ? c.NetBytes : nameByNet.TryGetValue(c.Name, out var nb) ? nb : 0;
            if (c.Ran48h || c.Running) pistas.Add("rodou_48h");
            if (net >= DataUsageRules.MinBytes) pistas.Add("usou_rede");
            if (c.FamilyStamp) pistas.Add("data_de_familia");
            if (c.Injector) pistas.Add("injetor");
            if (c.Text) pistas.Add("texto");

            var netMb = DataUsageRules.Mb(net);
            var sev = RandomNameRules.Combine(eval, sig, pistas, netMb);
            if (sev is null) continue;
            list.Add(Finding.Create(FindingCodes.RandomNameExe, sev, "Pista: executável com nome sem sentido", c.Path ?? c.Name, nowUtc)
                .With(("nome", c.Name), ("caminho", c.Path), ("nota", eval.Score),
                    ("motivos_nome", eval.Reasons), ("pistas", RandomNameRules.PistasText(sig, pistas)),
                    ("assinatura", sig ?? "desconhecida"), ("existe", existe), ("mb_rede", netMb)));
            reported?.Add(key);
        }
        if (stats is not null)
        {
            stats["random_names_lidos"] = candidates.Count;
            stats["random_names_aleatorios"] = randomNames;
        }
        return list;
    }

}
