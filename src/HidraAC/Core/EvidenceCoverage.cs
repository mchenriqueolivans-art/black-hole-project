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
/// <param name="Falhou">
/// Aprimoramento da 1.13.0: a chave nao foi escrita porque a verificacao que a escreve LANCOU excecao nesta
/// varredura (diferente de "pulada de proposito", que continua fora da conta). Fica fora de vivas/total/fontes da
/// cobertura, mas conta como leitura sem dado para o <c>EVIDENCE_GAP</c>.
/// </param>
/// <param name="Detalhe">Aprimoramento da 1.13.0: texto bruto dos stats que explica o zero (so quando nao viva).</param>
public sealed record Evidence(string Nome, string Chave, bool Viva, long Valor, string? Motivo, bool Falhou = false,
    string? Detalhe = null);

/// <summary>
/// Uma fonte de evidencia declarada. <c>Leitura</c> pega o numero dos stats ja escritos pelos checks
/// (nenhum syscall novo aqui); <c>Motivo</c> explica o zero quando existe razao conhecida.
/// </summary>
public sealed record EvidenceSource(
    string Nome,
    string Chave,
    Func<IDictionary<string, object>, long> Leitura,
    Func<IDictionary<string, object>, string>? Motivo = null,
    bool DependeDoJogo = false,
    string? Verificacao = null,
    Func<IDictionary<string, object>, string?>? Detalhe = null)
{
    // Aprimoramentos da 1.13.0 (ramo aprimora-drael), todos opcionais no fim:
    //  - Verificacao: Name do ICheck que grava a Chave. Se esse check lancou excecao nesta varredura e a chave
    //    ficou ausente, a fonte volta como Falhou (em vez de sumir do historico).
    //  - Detalhe: texto bruto dos stats ja gravados que explica o zero (ex.: "C: sem journal"). Zero syscall.

    /// <summary>Motivo generico quando o zero nao tem explicacao registrada.</summary>
    public const string MotivoPadrao = "a verificacao nao leu nada nesta varredura";

    /// <summary>Avalia a fonte. <c>null</c> quando o check nem escreveu a chave: nao foi consultada nesta leitura.</summary>
    public Evidence? Avaliar(IDictionary<string, object> stats) => Avaliar(stats, null);

    /// <summary>
    /// Aprimoramento da 1.13.0: mesmo que <see cref="Avaliar(IDictionary{string, object})"/>, sabendo quais
    /// verificacoes lancaram excecao nesta varredura (Name do check -&gt; tipo da excecao). Chave ausente com a
    /// <see cref="Verificacao"/> em <paramref name="falhas"/> vira <see cref="Evidence.Falhou"/>; sem isso, igual a antes.
    /// </summary>
    public Evidence? Avaliar(IDictionary<string, object> stats, IReadOnlyDictionary<string, string>? falhas)
    {
        if (!stats.ContainsKey(Chave))
        {
            if (Verificacao is not null && falhas is not null && falhas.TryGetValue(Verificacao, out var tipo))
                return new Evidence(Nome, Chave, false, 0, $"a verificacao {Verificacao} falhou: {tipo}", Falhou: true);
            return null;
        }
        long valor;
        try { valor = Leitura(stats); }
        catch (Exception ex) when (ex is InvalidCastException or FormatException or NullReferenceException or OverflowException) { valor = 0; }
        var viva = valor > 0;

        // Motivo e detalhe sao so explicacao: uma regra quebrada nunca derruba a avaliacao.
        string? motivo = null;
        string? detalhe = null;
        if (!viva)
        {
            try { motivo = Motivo?.Invoke(stats); }
            catch (Exception) { motivo = null; }
            motivo ??= MotivoPadrao;
            try { detalhe = Detalhe?.Invoke(stats); }
            catch (Exception) { detalhe = null; }
        }
        return new Evidence(Nome, Chave, viva, valor, motivo, Detalhe: detalhe);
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

    /// <summary>
    /// Aprimoramento da 1.13.0: avisos de <c>EVIDENCE_GAP</c> por fonte por execucao. A fonte re-arma depois de
    /// <see cref="GapVarreduras"/> leituras boas seguidas; passou do teto, a fonte fica calada ate o app reabrir.
    /// </summary>
    public const int MaxGapsPorFonte = 3;

    /// <summary>
    /// Fechamento do ramo (1.14.0): verificacao que LANCA excecao so vira gap depois de tantas varreduras seguidas
    /// falhando (uma excecao passageira em 2 varreduras e bug/antivirus, nao sinal do jogador).
    /// </summary>
    public const int GapVarredurasFalha = 3;

    /// <summary>
    /// Fechamento do ramo (1.14.0): fontes que sobem e descem por natureza (processo elevado aberto/fechado, evento
    /// que sai da janela de 24 h, servico sem processo naquela hora). Para elas vale o "1 aviso por fonte por execucao"
    /// de antes (sem re-armacao); o teto de <see cref="MaxGapsPorFonte"/> fica para as fontes estaveis.
    /// </summary>
    public static readonly IReadOnlySet<string> FontesQueOscilam =
        new HashSet<string>(StringComparer.Ordinal) { "processos_elevados", "eventos_24h", "threads_dos_servicos" };

    /// <summary>Teto de avisos da fonte nesta execucao: 1 para as que oscilam, <see cref="MaxGapsPorFonte"/> para o resto.</summary>
    public static int MaxGaps(string fonte) => FontesQueOscilam.Contains(fonte) ? 1 : MaxGapsPorFonte;

    private static EvidenceSource Numero(string nome, string chave, string motivo, bool dependeDoJogo = false,
        string? verificacao = null, Func<IDictionary<string, object>, string?>? detalhe = null)
        => new(nome, chave, s => DeNumero(s, chave), _ => motivo, dependeDoJogo, verificacao, detalhe);

    private static EvidenceSource Numero(string nome, string chave, Func<IDictionary<string, object>, string> motivo,
        bool dependeDoJogo = false, string? verificacao = null, Func<IDictionary<string, object>, string?>? detalhe = null)
        => new(nome, chave, s => DeNumero(s, chave), motivo, dependeDoJogo, verificacao, detalhe);

    public static IReadOnlyList<EvidenceSource> Fontes { get; } = new EvidenceSource[]
    {
        // verificacao: = Name do ICheck que grava a chave (aprimoramento da 1.13.0; contrato conferido nos testes R21).
        // Rastro do que ja foi apagado: se o arquivo some ou o PCA e desligado, o HIDRA fica cego para o passado.
        Numero("amcache", "amcache_files", "Amcache.hve ilegivel ou sem execucao registrada", verificacao: "amcache"),
        Numero("pca", "pca_entries", PcaParede, verificacao: "pca", detalhe: PcaDetalhe),
        Numero("prefetch", "prefetch_files", PrefetchParede, verificacao: "prefetch", detalhe: PrefetchDetalhe),
        Numero("bam", "bam_entries", "BAM sem entrada para os executivos vigiados", verificacao: "bam"),
        Numero("drivers", "drivers", "nenhum driver carregado listado", verificacao: "drivers"),
        Numero("modulos_do_hidra", "self_modules", "os modulos do proprio Hidra AC nao foram lidos", verificacao: "self"),
        Numero("janelas", "windows", "nenhuma janela enumerable no desktop", verificacao: "windows_capture"),
        Numero("threads_dos_servicos", "service_processes_checked", "servicos vigiados sem processo ativo",
            verificacao: "service_threads"),
        new EvidenceSource("eventos_24h", "events_24h", Eventos24h, _ => "nenhum evento de burla nas ultimas 24 h",
            Verificacao: "event_integrity"),
        new EvidenceSource("journal_usn", "usn_volumes", JournalsUsn, _ => "journal USN indisponivel nos volumes",
            Verificacao: "usn", Detalhe: UsnDetalhe),
        Numero("aparelhos_pnp", "pnp_devices", "nenhum dispositivo PnP enumerado", verificacao: "devices"),
        Numero("registro_do_mouse", "mouse_reg_values", "HKCU\\Control Panel\\Mouse sem valores para comparar",
            verificacao: "mouse_reg", detalhe: MouseDetalhe),
        Numero("impressoes_digitais", "fingerprints_candidates", "nenhum executavel lido para impressao digital",
            verificacao: "fingerprints"),
        Numero("processos_elevados", "elevated_processes", "nenhum processo elevado fora do Hidra AC", verificacao: "elevated"),
        // App 1.17.0 (v1.19): Uso de dados (SRUM pela API do Windows) e o log Ntfs/Operational (eventos 500/501).
        Numero("uso_de_dados", "data_usage_apps", "servico Uso de dados (DusmSvc) parado ou sem historico",
            verificacao: "data_usage", detalhe: s => Texto(s, "data_usage_erro")),
        Numero("eventos_ntfs", "ntfs_log_ok", "log Microsoft-Windows-Ntfs/Operational desligado ou ilegivel",
            verificacao: "usn", detalhe: s => Texto(s, "ntfs_log")),
        // Depende do jogo existir: fechar o jogo zera isto todo dia, e isso nao e fonte morta.
        Numero("modulos_do_jogo", "game_modules", "jogo fechado ou modulos ilegiveis", dependeDoJogo: true, verificacao: "game"),
    };

    /// <summary>Estado de todas as fontes consultadas nesta leitura, na ordem declarada.</summary>
    public static List<Evidence> Collect(IDictionary<string, object> stats) => Collect(stats, Fontes, null);

    /// <summary>
    /// Aprimoramento da 1.13.0: mesmo que <see cref="Collect(IDictionary{string, object})"/>, incluindo como
    /// <see cref="Evidence.Falhou"/> as fontes cuja verificacao lancou excecao. Com <c>null</c>, identico.
    /// </summary>
    public static List<Evidence> Collect(IDictionary<string, object> stats, IReadOnlyDictionary<string, string>? falhas)
        => Collect(stats, Fontes, falhas);

    /// <summary>Mesma coleta sobre uma lista de fontes injetada (testes e <see cref="EvidenceTracker"/>).</summary>
    internal static List<Evidence> Collect(IDictionary<string, object> stats, IReadOnlyList<EvidenceSource> fontes,
        IReadOnlyDictionary<string, string>? falhas = null)
    {
        var lista = new List<Evidence>();
        foreach (var fonte in fontes)
            if (fonte.Avaliar(stats, falhas) is { } evidencia)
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

    // ---- Aprimoramento da 1.13.0: detalhe bruto da fonte (so le stats ja gravados; vai em data.detalhe_fonte do GAP)

    private static string? PcaDetalhe(IDictionary<string, object> stats)
        => stats.TryGetValue("pca_disable_policy", out var v) && v is not null ? "pca_disable_policy=" + v : null;

    private static string? PrefetchDetalhe(IDictionary<string, object> stats)
        => stats.TryGetValue("enable_prefetcher", out var v) && v is not null ? "EnablePrefetcher=" + v : null;

    private static string? MouseDetalhe(IDictionary<string, object> stats)
        => Texto(stats, "mouse_reg_error") is { Length: > 0 } erro ? erro : null;

    /// <summary>"C::sem journal" (formato do UsnCheck: volume + ':' + estado) vira "C: sem journal"; itens com "; ".</summary>
    private static string? UsnDetalhe(IDictionary<string, object> stats)
    {
        if (!stats.TryGetValue("usn_volumes", out var valor) || valor is not IEnumerable<string> itens) return null;
        var partes = itens.Where(i => !string.IsNullOrEmpty(i)).Select(UsnItem).ToList();
        return partes.Count == 0 ? null : string.Join("; ", partes);
    }

    private static string UsnItem(string item)
    {
        var i = item.IndexOf("::", StringComparison.Ordinal);
        return i < 0 ? item : item[..(i + 1)] + " " + item[(i + 2)..];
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
///   <see cref="EvidenceRules.GapVarreduras"/> varreduras seguidas sem nada (ou com a verificacao lancando excecao).
///   Aprimoramento da 1.13.0: depois do aviso a fonte so re-arma com <see cref="EvidenceRules.GapVarreduras"/> leituras
///   boas seguidas, no maximo <see cref="EvidenceRules.MaxGapsPorFonte"/> avisos por fonte por execucao, e um aviso
///   <c>low</c> ainda aberto sobe UMA vez para <c>medium</c> se a fonte continuar muda quando a partida comeca
///   (<c>data.escalado</c>; nao conta como aviso novo).
///   Fechamento do ramo (1.14.0): a "escalada" sai como <c>info</c> (so dado, sem prova nova nao sobe severidade) e
///   so para causa=zero; causa=falha fica <c>low</c> e exige <see cref="EvidenceRules.GapVarredurasFalha"/>
///   varreduras seguidas; fontes de <see cref="EvidenceRules.FontesQueOscilam"/> avisam 1 vez por execucao.</description></item>
/// </list>
/// </summary>
public sealed class EvidenceTracker
{
    private readonly Dictionary<string, (long Valor, DateTime QuandoUtc)> _vivaAntes = new(StringComparer.Ordinal);
    private readonly Dictionary<string, int> _seguidaSemDados = new(StringComparer.Ordinal);

    /// <summary>
    /// Aprimoramento da 1.13.0 (substitui o antigo "ja avisou"): estado do aviso por fonte. NAO e limpo quando a
    /// fonte deixa de ser consultada: o teto de <see cref="EvidenceRules.MaxGapsPorFonte"/> vale para a execucao inteira.
    /// </summary>
    private readonly Dictionary<string, GapEstado> _gaps = new(StringComparer.Ordinal);
    private bool _coberturaDita;

    private readonly IReadOnlyList<EvidenceSource> _fontes;
    private readonly HashSet<string> _dependeDoJogo;
    private readonly Dictionary<string, string> _verificacao;

    public EvidenceTracker() : this(EvidenceRules.Fontes) { }

    /// <summary>Aprimoramento da 1.13.0: tracker sobre uma lista de fontes injetada (testes).</summary>
    internal EvidenceTracker(IReadOnlyList<EvidenceSource> fontes)
    {
        _fontes = fontes ?? EvidenceRules.Fontes;
        _dependeDoJogo = _fontes.Where(f => f.DependeDoJogo).Select(f => f.Nome).ToHashSet(StringComparer.Ordinal);
        _verificacao = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var f in _fontes)
            if (f.Verificacao is not null) _verificacao[f.Nome] = f.Verificacao;
    }

    private sealed class GapEstado
    {
        public int Avisos;
        public bool Ativo;
        public string Severidade = Severity.Low;
        public DateTime DesdeUtc;
        public int VivasSeguidas;
        public bool Escalado;
        // ultima leitura com dado no momento do aviso (a escalada repete a mesma referencia)
        public long UltimaValor;
        public DateTime UltimaUtc;
        // fechamento do ramo: o aviso aberto foi por excecao do check (causa=falha): nunca escala
        public bool CausaFalha;
    }

    /// <summary>Fontes que ja deram evidencia nesta execucao (para nao acusar quem nunca ligou).</summary>
    public IReadOnlyCollection<string> JaDeuEvidencia => _vivaAntes.Keys;

    /// <summary>Cobreitura ja enviada (1 por execucao).</summary>
    public bool CoberturaDita => _coberturaDita;

    /// <summary>Avalia a leitura corrente e devolve os achados novos (vazio na maioria das varreduras).</summary>
    /// <param name="falhas">
    /// Aprimoramento da 1.13.0: verificacoes que lancaram excecao nesta varredura (Name do check -&gt; tipo da
    /// excecao). <c>null</c> = comportamento identico ao de antes.
    /// </param>
    public List<Finding> Avaliar(GameSnapshot game, IDictionary<string, object> stats, DateTime agoraUtc, int errosDeVerificacao = 0,
        IReadOnlyDictionary<string, string>? falhas = null)
    {
        var agora = EvidenceRules.Collect(stats, _fontes, falhas);
        var lidas = agora.Where(e => !e.Falhou).ToList();
        var saida = new List<Finding>();
        if (lidas.Count > 0 && !_coberturaDita)
        {
            _coberturaDita = true;
            var falharam = agora.Where(e => e.Falhou).ToList();
            saida.Add(Cobertura(lidas, falharam, falhas, agoraUtc, errosDeVerificacao));
        }

        foreach (var e in agora)
        {
            _gaps.TryGetValue(e.Nome, out var estado);
            if (e.Viva)
            {
                _seguidaSemDados.Remove(e.Nome);
                _vivaAntes[e.Nome] = (e.Valor, agoraUtc);
                if (estado is { Ativo: true })
                {
                    estado.VivasSeguidas++;
                    if (estado.VivasSeguidas >= EvidenceRules.GapVarreduras)
                    {
                        // re-armada: voltou a ler de verdade; pode avisar de novo (ate o teto)
                        estado.Ativo = false;
                        estado.Escalado = false;
                        estado.VivasSeguidas = 0;
                    }
                }
                continue;
            }

            // Fonte que so existe com o jogo aberto: jogo fechado nao e fonte morta (vale tambem para a falha).
            if (_dependeDoJogo.Contains(e.Nome) && game.Fase == GamePhases.SemJogo) continue;

            var seq = (_seguidaSemDados.TryGetValue(e.Nome, out var n) ? n : 0) + 1;
            _seguidaSemDados[e.Nome] = seq;

            if (estado is { Ativo: true })
            {
                // aviso ja aberto para esta fonte: a partida comecou com ela ainda muda. Fechamento do ramo (1.14.0):
                // isso NAO e prova nova — sai UMA vez como dado (severidade info, data.escalado), nunca um medium novo,
                // e so para causa=zero (falha interna do Hidra nao e sinal do jogador).
                estado.VivasSeguidas = 0;
                if (!estado.Escalado && estado.Severidade == Severity.Low && !estado.CausaFalha && !e.Falhou && game.EmPartida)
                {
                    estado.Escalado = true;
                    saida.Add(Gap(e, (estado.UltimaValor, estado.UltimaUtc), seq, game, agoraUtc, estado.Avisos,
                        TipoDaFalha(e, falhas), escaladoDesde: estado.DesdeUtc));
                }
                continue;
            }

            // Fechamento do ramo: excecao do check precisa de 3 varreduras seguidas; zero continua com 2.
            if (seq < (e.Falhou ? EvidenceRules.GapVarredurasFalha : EvidenceRules.GapVarreduras)) continue;
            if (!_vivaAntes.TryGetValue(e.Nome, out var antes)) continue;   // nunca deu evidencia: silencio
            if (estado is not null && estado.Avisos >= EvidenceRules.MaxGaps(e.Nome)) continue;   // teto por execucao

            estado ??= _gaps[e.Nome] = new GapEstado();
            estado.Avisos++;
            estado.Ativo = true;
            estado.DesdeUtc = agoraUtc;
            estado.Escalado = false;
            estado.VivasSeguidas = 0;
            estado.UltimaValor = antes.Valor;
            estado.UltimaUtc = antes.QuandoUtc;
            estado.CausaFalha = e.Falhou;
            var gap = Gap(e, antes, seq, game, agoraUtc, estado.Avisos, TipoDaFalha(e, falhas));
            estado.Severidade = gap.Severity;
            saida.Add(gap);
        }

        // Quem nao foi consultado nesta leitura sai do historico (nao conta como morte, nem vivo).
        // Fonte cuja verificacao falhou esta em "agora" (Falhou): conta como consultada e fica no historico.
        var consultadas = agora.Select(a => a.Nome).ToHashSet(StringComparer.Ordinal);
        foreach (var nome in _vivaAntes.Keys.Where(n => !consultadas.Contains(n)).ToList())
            _vivaAntes.Remove(nome);
        foreach (var nome in _seguidaSemDados.Keys.Where(n => !consultadas.Contains(n)).ToList())
            _seguidaSemDados.Remove(nome);
        // a re-armacao exige leituras boas SEGUIDAS de verdade; o teto (Avisos) nao muda
        foreach (var (nome, est) in _gaps)
            if (!consultadas.Contains(nome)) est.VivasSeguidas = 0;

        return saida;
    }

    private string? TipoDaFalha(Evidence e, IReadOnlyDictionary<string, string>? falhas)
    {
        if (!e.Falhou || falhas is null) return null;
        return _verificacao.TryGetValue(e.Nome, out var ver) && falhas.TryGetValue(ver, out var tipo) ? tipo : null;
    }

    private Finding Cobertura(List<Evidence> fontes, List<Evidence> falharam, IReadOnlyDictionary<string, string>? falhas,
        DateTime agoraUtc, int erros)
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
        {
            dados["mortas"] = string.Join(", ", mortas.Select(f => f.Motivo is null ? f.Nome : $"{f.Nome} ({f.Motivo})"));
            // Aprimoramento da 1.13.0: o mesmo por que, estruturado e inteiro (data.mortas e cortado em 300).
            dados["motivos"] = mortas.ToDictionary(f => f.Nome, f => (object?)(f.Motivo ?? EvidenceSource.MotivoPadrao),
                StringComparer.Ordinal);
        }
        if (erros > 0) dados["erros_de_verificacao"] = erros;
        // Aprimoramento da 1.13.0: fontes cuja verificacao lancou excecao (fora de vivas/total/fontes).
        if (falharam.Count > 0)
            dados["falharam"] = falharam.ToDictionary(f => f.Nome, f => (object?)(TipoDaFalha(f, falhas) ?? "Exception"),
                StringComparer.Ordinal);

        return Finding.Create(FindingCodes.EvidenceCoverage, Severity.Info, "Cobertura das fontes de evidencia", detalhe, agoraUtc)
            .WithAll(dados);
    }

    private static Finding Gap(Evidence e, (long Valor, DateTime QuandoUtc) antes, int seq, GameSnapshot game, DateTime agoraUtc,
        int aviso = 1, string? erro = null, DateTime? escaladoDesde = null)
    {
        var emPartida = game.EmPartida;
        string detalhe;
        if (escaladoDesde is { } desde)
        {
            detalhe = $"{e.Nome}: continua sem dado desde {Finding.FormatUtc(desde)}. Agora durante a partida.";
        }
        else
        {
            detalhe = $"{e.Nome}: {antes.Valor} na ultima leitura com dado ({Finding.FormatUtc(antes.QuandoUtc)})"
                + (e.Falhou ? $" e a verificacao falhou em {seq} varreduras seguidas" : $" e zero em {seq} varreduras seguidas")
                + (e.Motivo is null ? "." : ". " + e.Motivo + ".")
                + (emPartida ? " Aconteceu durante a partida." : "");
        }

        var dados = new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["fonte"] = e.Nome,
            ["stat"] = e.Chave,
            ["ultima_leitura"] = antes.Valor,
            ["varreduras_sem_dado"] = seq,
            ["motivo"] = e.Motivo ?? EvidenceSource.MotivoPadrao,
            // Aprimoramentos da 1.13.0 (aditivos):
            ["causa"] = e.Falhou ? "falha" : "zero",
            ["erro"] = e.Falhou ? erro ?? "Exception" : null,
            ["aviso"] = aviso,
            ["detalhe_fonte"] = e.Detalhe,
        };
        if (escaladoDesde is { } d2)
        {
            dados["escalado"] = true;
            dados["continua_desde"] = Finding.FormatUtc(d2);
        }

        // Fechamento do ramo (1.14.0): escalada = so dado (info); causa=falha (excecao do proprio check) fica low mesmo
        // em partida. causa=zero segue a regra de sempre (medium em partida, low fora).
        var severidade = escaladoDesde is not null ? Severity.Info
            : e.Falhou ? Severity.Low
            : emPartida ? Severity.Medium : Severity.Low;
        return Finding.Create(FindingCodes.EvidenceGap, severidade, $"{e.Nome} parou de responder", detalhe, agoraUtc)
            .WithAll(dados);
    }
}
