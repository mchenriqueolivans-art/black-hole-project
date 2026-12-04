namespace HidraAC.Core;

/// <summary>
/// Token guardado no "Desconectar este PC" (ramo aprimora-drael): o site nao revoga o token quando o jogador
/// desconecta, e o 403 banned vale para conta OU maquina. Com o token guardado, um ban dado DEPOIS de desconectar
/// ainda chega na tela deste PC.
/// </summary>
public sealed class WatchToken
{
    public string Server { get; set; } = "";
    public string Token { get; set; } = "";
    public string? PlayerName { get; set; }
    public string SavedAt { get; set; } = "";
}

/// <summary>O que fazer com uma resposta do GET /api/ac/politica feito com um token de vigia.</summary>
public enum WatchReaction
{
    /// <summary>200: token valido e sem ban (agora). Continua vigiando; se este token tinha banido, liberou.</summary>
    Clear,
    /// <summary>403 {"error":"banned"}: conta ou maquina banida — mesma reacao do HandleFatal banido.</summary>
    Ban,
    /// <summary>401 {"error":"revoked"}: token revogado/substituido — sai da lista.</summary>
    Drop,
    /// <summary>Rede, 5xx, 426, 401/403 sem o erro do servidor (proxy, portal): so tenta de novo.</summary>
    Retry,
}

/// <summary>Regras puras da lista de vigia (testaveis sem rede e sem disco).</summary>
public static class DisconnectWatchRules
{
    /// <summary>No maximo 3 tokens; o mais novo fica (o mais antigo sai).</summary>
    public const int MaxTokens = 3;

    /// <summary>Uma consulta por token a cada 30 s (GET pequeno; nada pesado durante o jogo).</summary>
    public static readonly TimeSpan Every = TimeSpan.FromSeconds(30);

    /// <summary>Campo novo (aditivo) "motivo" do POST /api/ac/sair quando vem do botao "Desconectar este PC".</summary>
    public const string ExitReason = "desconectado";

    /// <summary>Token de aparelho valido para guardar: nao vazio e sem espaco/quebra (vai num cabecalho HTTP).</summary>
    public static bool IsUsable(WatchToken? t)
        => t is not null && !string.IsNullOrWhiteSpace(t.Token) && t.Token.Length <= 512
           && t.Token.All(c => c > ' ' && c < 127);

    /// <summary>
    /// Junta o token novo no fim (mais novo por ultimo). O mesmo token de novo nao duplica: vai para o fim. Acima de
    /// <see cref="MaxTokens"/> sai o mais antigo. Nunca muda a lista recebida.
    /// </summary>
    public static List<WatchToken> Add(IEnumerable<WatchToken>? list, WatchToken token)
    {
        var result = Normalize(list);
        if (!IsUsable(token)) return result;
        result.RemoveAll(t => t.Token == token.Token);
        result.Add(token);
        if (result.Count > MaxTokens) result.RemoveRange(0, result.Count - MaxTokens);
        return result;
    }

    /// <summary>Tira um token (so no 401 revoked). Nunca muda a lista recebida.</summary>
    public static List<WatchToken> Remove(IEnumerable<WatchToken>? list, string? token)
    {
        var result = Normalize(list);
        if (!string.IsNullOrEmpty(token)) result.RemoveAll(t => t.Token == token);
        return result;
    }

    /// <summary>Limpa o que veio do disco: sem token invalido, sem repetido (fica a ultima vez), no maximo 3 (os mais novos).</summary>
    public static List<WatchToken> Normalize(IEnumerable<WatchToken>? list)
    {
        var result = new List<WatchToken>();
        foreach (var t in list ?? Enumerable.Empty<WatchToken>())
        {
            if (!IsUsable(t)) continue;
            result.RemoveAll(x => x.Token == t.Token);
            result.Add(t);
        }
        if (result.Count > MaxTokens) result.RemoveRange(0, result.Count - MaxTokens);
        return result;
    }

    /// <summary>
    /// Decisao para uma resposta do site. Mesmas regras do resto do app: so o "error" do JSON do servidor manda
    /// (401/403 em HTML de proxy contam como falha passageira e nao banem nem apagam nada).
    /// </summary>
    public static WatchReaction React(int status, string? error, bool hasData)
    {
        if (status == 403 && error == "banned") return WatchReaction.Ban;
        if (status == 401 && error == "revoked") return WatchReaction.Drop;
        if (status is >= 200 and < 300 && hasData) return WatchReaction.Clear;
        return WatchReaction.Retry;
    }

    /// <summary>
    /// O vigia consulta nesta fase? Banido (pelo token principal OU por um de vigia) nao: o vigia de liberacao de
    /// sempre ja esta consultando a cada 20 s.
    /// </summary>
    public static bool ShouldCheck(bool phaseBanned) => !phaseBanned;

    /// <summary>
    /// Desconectou/perdeu o token principal: a tarefa "abrir com o Windows" (e a da guarda) fica so se houver token
    /// de vigia E o jogador nao tinha desligado o interruptor. Sem vigia, continua como antes (apaga).
    /// </summary>
    public static bool KeepAutostart(int watchCount, bool startWithWindows) => watchCount > 0 && startWithWindows;
}
