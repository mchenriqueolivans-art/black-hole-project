using System.Globalization;
using System.Text.RegularExpressions;

namespace HidraAC.Core;

/// <summary>
/// Estado de UMA fonte de evidencia numa varredura (v1.15). O anti-cheat relata o que viu; isto relata
/// de onde ele consegue ver. Fonte morta = o check rodou e nao achou nada, ou nao leu nada.
/// </summary>
/// <param name="Nome">Nome curto que vai para o site (ex.: "amcache").</param>
/// <param name="Chave">Chave em <c>ctx.Stats</c> de onde o numero vem.</param>
/// <param name="Viva">Leu algo nesta varredura (valor &gt; 0).</param>
/// <param name="Valor">O numero lido (0 quando vazia).</param>
/// <param name="Motivo">Por que esta vazia, quando isso tem explicacao conhecida.</param>
public sealed record Evidence(string Nome, string Chave, bool Viva, long Valor, string? Motivo);

/// <summary>
/// Uma fonte de evidencia declarada. <c>Leitura</c> pega o numero dos stats ja escritos pelos checks
/// (nenhum syscall novo aqui); <c>Motivo</c> explica o zero quando existe razao conhecida.
/// </summary>
public sealed record EvidenceSource(
    string Nome,
    string Chave,
    Func<IDictionary<string, object>, long> Leitura,
    Func<IDictionary<string, object>, string>? Motivo = null,
    bool DependeDoJogo = false)
{
    /// <summary>Motivo generico quando o zero nao tem explicacao registrada.</summary>
    public const string MotivoPadrao = "a verificacao nao leu nada nesta varredura";

    /// <summary>Avalia a fonte. <c>null</c> quando o check nem escreveu a chave: nao foi consultada nesta leitura.</summary>
    public Evidence? Avaliar(IDictionary<string, object> stats)
    {
        if (!stats.ContainsKey(Chave)) return null;
        long valor;
        try { valor = Leitura(stats); }
        catch (Exception ex) when (ex is InvalidCastException or FormatException or NullReferenceException) { valor = 0; }
        var viva = valor > 0;
        return new Evidence(Nome, Chave, viva, valor, viva ? null : Motivo?.Invoke(stats) ?? MotivoPadrao);
    }
}

/// <summary>
/// Lista das fontes que importam para dizer "eu estava olhando" (v1.15). Logica pura: recebe o dicionario
/// de stats e devolve o estado de cada fonte, entao roda igual no app e nos testes.
/// </summary>
public static class EvidenceRules
{
    /// <summary>Varreduras seguidas sem nada antes de acusar a fonte como muda (evita gripe de 1 leitura).</summary>
    public const int GapVarreduras = 2;

    private static EvidenceSource Numero(string nome, string chave, string motivo, bool dependeDoJogo = false)
        => new(nome, chave, s => DeNumero(s, chave), _ => motivo, dependeDoJogo);

    private static EvidenceSource Numero(string nome, string chave, Func<IDictionary<string, object>, string> motivo,
        bool dependeDoJogo = false)
        => new(nome, chave, s => DeNumero(s, chave), motivo, dependeDoJogo);

    public static IReadOnlyList<EvidenceSource> Fontes { get; } = new EvidenceSource[]
    {
        // Rastro do que ja foi apagado: se o arquivo some ou o PCA e desligado, o HIDRA fica cego para o passado.
        Numero("amcache", "amcache_files", "Amcache.hve ilegivel ou sem execucao registrada"),
        Numero("pca", "pca_entries", PcaParede),
        Numero("prefetch", "prefetch_files", PrefetchParede),
        Numero("bam", "bam_entries", "BAM sem entrada para os executivos vigiados"),
        Numero("drivers", "drivers", "nenhum driver carregado listado"),
        Numero("modulos_do_hidra", "self_modules", "os modulos do proprio Hidra AC nao foram lidos"),
        Numero("janelas", "windows", "nenhuma janela enumerable no desktop"),
        Numero("threads_dos_servicos", "service_processes_checked", "servicos vigiados sem processo ativo"),
        new EvidenceSource("eventos_24h", "events_24h", Eventos24h, _ => "nenhum evento de burla nas ultimas 24 h"),
        new EvidenceSource("journal_usn", "usn_volumes", JournalsUsn, _ => "journal USN indisponivel nos volumes"),
        Numero("aparelhos_pnp", "pnp_devices", "nenhum dispositivo PnP enumerado"),
        Numero("registro_do_mouse", "mouse_reg_values", "HKCU\\Control Panel\\Mouse sem valores para comparar"),
        Numero("impressoes_digitais", "fingerprints_candidates", "nenhum executavel lido para impressao digital"),
        Numero("processos_elevados", "elevated_processes", "nenhum processo elevado fora do Hidra AC"),
        // Depende do jogo existir: fechar o jogo zera isto todo dia, e isso nao e fonte morta.
        Numero("modulos_do_jogo", "game_modules", "jogo fechado ou modulos ilegiveis", dependeDoJogo: true),
    };

    /// <summary>Estado de todas as fontes consultadas nesta leitura, na ordem declarada.</summary>
    public static List<Evidence> Collect(IDictionary<string, object> stats)
    {
        var lista = new List<Evidence>();
        foreach (var fonte in Fontes)
            if (fonte.Avaliar(stats) is { } evidencia)
                lista.Add(evidencia);
        return lista;
    }

    /// <summary>Nomes das fontes mortas, na ordem declarada.</summary>
    public static IEnumerable<string> Mortas(IEnumerable<Evidence> evidencias)
        => evidencias.Where(e => !e.Viva).Select(e => e.Nome);

    private static string PcaParede(IDictionary<string, object> stats)
    {
        var politica = Texto(stats, "pca_disable_policy");
        return politica is not null && politica.Split('/').Any(v => v.Trim() == "1")
            ? "DisablePCA=1: o Windows parou de anotar aplicativo e driver"
            : "nenhum arquivo PCA na janela da politica";
    }

    private static string PrefetchParede(IDictionary<string, object> stats)
    {
        var enable = Texto(stats, "enable_prefetcher");
        return enable == "0" ? "EnablePrefetcher=0 e nenhum .pf na pasta" : "nenhum arquivo .pf na pasta";
    }

    private static long Eventos24h(IDictionary<string, object> stats)
    {
        // Gravado como "system=N security4616=M": soma tudo que vier como "=N".
        var texto = Texto(stats, "events_24h") ?? "";
        var total = 0L;
        foreach (Match m in RegraEventos.Matches(texto))
            if (long.TryParse(m.Groups[1].Value, NumberStyles.Integer, NumberFormatInfo.InvariantInfo, out var n)) total += n;
        return total;
    }

    private static readonly System.Text.RegularExpressions.Regex RegraEventos = new("=(\\d+)");

    private static long JournalsUsn(IDictionary<string, object> stats)
        => stats.TryGetValue("usn_volumes", out var valor) && valor is IEnumerable<string> itens
            ? itens.Count(i => i.EndsWith(":ok", StringComparison.Ordinal))
            : 0;

    /// <summary>Numero de uma chave de stats, aceitando int/long/double/string/bool (checks gravam formas diferentes).</summary>
    public static long DeNumero(IDictionary<string, object> stats, string chave)
        => stats.TryGetValue(chave, out var valor) ? De(valor) : 0;

    public static long De(object? valor) => valor switch
    {
        null => 0,
        bool b => b ? 1 : 0,
        int i => i,
        long l => l,
        short sh => sh,
        byte b => b,
        uint u => u,
        double d => (long)d,
        float f => (long)f,
        decimal m => (long)m,
        string s when long.TryParse(s, NumberStyles.Integer, NumberFormatInfo.InvariantInfo, out var n) => n,
        _ => 0,
    };

    private static string? Texto(IDictionary<string, object> stats, string chave)
        => stats.TryGetValue(chave, out var valor) ? valor as string : null;

    /// <summary>Fontes que so existem com o jogo aberto (fechar o jogo nao é fonte morta).</summary>
    public static IEnumerable<string> DependeDoJogo => Fontes.Where(f => f.DependeDoJogo).Select(f => f.Nome);
}

/// <summary>
/// Memoria entre duas varreduras (v1.15). Dois achados saidam daqui:
/// <list type="bullet">
///   <item><description><c>EVIDENCE_COVERAGE</c>: uma vez por execucao, com quantas fontes estavam lendo e quais estavam mortas;</description></item>
///   <item><description><c>EVIDENCE_GAP</c>: uma fonte que JA deu evidencia e para de dar, depois de
///   <see cref="EvidenceRules.GapVarreduras"/> varreduras seguidas sem nada (no maximo 1 aviso por fonte).</description></item>
/// </list>
/// </summary>
public sealed class EvidenceTracker
{
    private readonly Dictionary<string, (long Valor, DateTime QuandoUtc)> _vivaAntes = new(StringComparer.Ordinal);
    private readonly Dictionary<string, int> _seguidaSemDados = new(StringComparer.Ordinal);
    private readonly HashSet<string> _gapDito = new(StringComparer.Ordinal);
    private bool _coberturaDita;

    /// <summary>Fontes que ja deram evidencia nesta execucao (para nao acusar quem nunca ligou).</summary>
    public IReadOnlyCollection<string> JaDeuEvidencia => _vivaAntes.Keys;

    /// <summary>Cobreitura ja enviada (1 por execucao).</summary>
    public bool CoberturaDita => _coberturaDita;

    /// <summary>Avalia a leitura corrente e devolve os achados novos (vazio na maioria das varreduras).</summary>
    public List<Finding> Avaliar(GameSnapshot game, IDictionary<string, object> stats, DateTime agoraUtc, int errosDeVerificacao = 0)
    {
        var agora = EvidenceRules.Collect(stats);
        var saida = new List<Finding>();
        if (agora.Count > 0 && !_coberturaDita)
        {
            _coberturaDita = true;
            saida.Add(Cobertura(agora, agoraUtc, errosDeVerificacao));
        }

        foreach (var e in agora)
        {
            if (e.Viva)
            {
                _seguidaSemDados.Remove(e.Nome);
                _vivaAntes[e.Nome] = (e.Valor, agoraUtc);
                continue;
            }

            // Fonte que so existe com o jogo aberto: jogo fechado nao e fonte morta.
            if (EvidenceRules.DependeDoJogo.Contains(e.Nome) && game.Fase == GamePhases.SemJogo) continue;

            var seq = (_seguidaSemDados.TryGetValue(e.Nome, out var n) ? n : 0) + 1;
            _seguidaSemDados[e.Nome] = seq;
            if (seq < EvidenceRules.GapVarreduras) continue;
            if (!_vivaAntes.TryGetValue(e.Nome, out var antes)) continue;   // nunca deu evidencia: silencio
            if (!_gapDito.Add(e.Nome)) continue;                            // 1 aviso por fonte por execucao
            saida.Add(Gap(e, antes, seq, game, agoraUtc));
        }

        // Quem nao foi consultado nesta leitura sai do historico (nao conta como morte, nem vivo).
        var consultadas = agora.Select(a => a.Nome).ToHashSet(StringComparer.Ordinal);
        foreach (var nome in _vivaAntes.Keys.Where(n => !consultadas.Contains(n)).ToList())
            _vivaAntes.Remove(nome);
        foreach (var nome in _seguidaSemDados.Keys.Where(n => !consultadas.Contains(n)).ToList())
            _seguidaSemDados.Remove(nome);

        return saida;
    }

    private static Finding Cobertura(List<Evidence> fontes, DateTime agoraUtc, int erros)
    {
        var vivas = fontes.Count(f => f.Viva);
        var mortas = fontes.Where(f => !f.Viva).ToList();
        var detalhe = $"{vivas} de {fontes.Count} fontes de evidencia lendo nesta execucao";
        if (mortas.Count > 0) detalhe += "; sem leitura nesta varredura: " + string.Join(", ", EvidenceRules.Mortas(fontes));
        if (erros > 0) detalhe += $"; {erros} erro(s) de verificacao";

        var dados = new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["vivas"] = vivas,
            ["total"] = fontes.Count,
            ["fontes"] = fontes.ToDictionary(f => f.Nome, f => f.Viva ? (object?)f.Valor : null),
        };
        if (mortas.Count > 0)
            dados["mortas"] = string.Join(", ", mortas.Select(f => f.Motivo is null ? f.Nome : $"{f.Nome} ({f.Motivo})"));
        if (erros > 0) dados["erros_de_verificacao"] = erros;

        return Finding.Create(FindingCodes.EvidenceCoverage, Severity.Info, "Cobertura das fontes de evidencia", detalhe, agoraUtc)
            .WithAll(dados);
    }

    private static Finding Gap(Evidence e, (long Valor, DateTime QuandoUtc) antes, int seq, GameSnapshot game, DateTime agoraUtc)
    {
        var emPartida = game.EmPartida;
        var detalhe = $"{e.Nome}: {antes.Valor} na ultima leitura com dado ({Finding.FormatUtc(antes.QuandoUtc)})"
            + $" e zero em {seq} varreduras seguidas"
            + (e.Motivo is null ? "." : ". " + e.Motivo + ".")
            + (emPartida ? " Aconteceu durante a partida." : "");

        return Finding.Create(FindingCodes.EvidenceGap, emPartida ? Severity.Medium : Severity.Low,
                $"{e.Nome} parou de responder", detalhe, agoraUtc)
            .WithAll(new Dictionary<string, object?>(StringComparer.Ordinal)
            {
                ["fonte"] = e.Nome,
                ["stat"] = e.Chave,
                ["ultima_leitura"] = antes.Valor,
                ["varreduras_sem_dado"] = seq,
                ["motivo"] = e.Motivo ?? EvidenceSource.MotivoPadrao,
            });
    }
}