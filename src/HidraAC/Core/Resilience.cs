namespace HidraAC.Core;

/// <summary>Resultado de um salto do relogio do vigia.</summary>
/// <param name="GapSeconds">Tempo acordado que o vigia ficou parado (sem contar sono do PC).</param>
/// <param name="Sleep">true = o PC dormiu/hibernou (nao e congelamento).</param>
public sealed record FreezeEvent(long GapSeconds, bool Sleep);

/// <summary>
/// APP_SUSPENDED (v1.7): um vigia bate a cada 1 s numa thread propria. Se entre duas batidas passaram mais de 20 s
/// no relogio comum (GetTickCount64, que conta o sono) E tambem no relogio "unbiased" (QueryUnbiasedInterruptTime,
/// que NAO conta o sono), o PC estava acordado e o processo do Hidra foi congelado. Se so o comum saltou, o PC
/// dormiu. Relogios injetaveis (testes).
/// </summary>
public sealed class FreezeDetector
{
    public const long DefaultThresholdMs = 20_000;
    private readonly long _thresholdMs;
    private long? _lastBiased, _lastUnbiased;

    public FreezeDetector(long thresholdMs = DefaultThresholdMs) => _thresholdMs = thresholdMs;

    /// <summary>Uma batida. null = normal (ou primeira batida).</summary>
    public FreezeEvent? Tick(long biasedMs, long unbiasedMs)
    {
        var lb = _lastBiased;
        var lu = _lastUnbiased;
        _lastBiased = biasedMs;
        _lastUnbiased = unbiasedMs;
        if (lb is null || lu is null) return null;
        var gap = biasedMs - lb.Value;
        var awake = unbiasedMs - lu.Value;
        if (gap <= _thresholdMs && awake <= _thresholdMs) return null;
        if (awake > _thresholdMs) return new FreezeEvent(awake / 1000, false);
        return new FreezeEvent(gap / 1000, true);
    }

    /// <summary>high so com o jogo aberto no intervalo; sem jogo = info (Modern Standby de notebook congela apps).</summary>
    public static Finding Finding(FreezeEvent e, bool gameOpen, DateTime nowUtc)
        => Core.Finding.Create(FindingCodes.AppSuspended, gameOpen ? Severity.High : Severity.Info,$"Processo do Hidra AC ficou congelado {e.GapSeconds} s",
                gameOpen ? "com o jogo aberto" : "sem jogo aberto", nowUtc)
            .With(("gap_s", e.GapSeconds), ("game_open", gameOpen), ("sleep", false));
}

/// <summary>
/// HEARTBEAT_GAP (v1.7): os envios falharam (rede/5xx/429) por mais de 45 s sem o processo ter congelado.
/// Ao voltar a conexao, devolve o achado info. Tempo no relogio unbiased (sono do PC nao conta).
/// </summary>
public sealed class ConnectionGap
{
    public const long MinGapMs = 45_000;
    private long? _firstFailMs;
    private int _failures;
    private string _lastError = "";
    private bool _frozen;

    public int Failures => _failures;

    public void Fail(long unbiasedMs, string? error)
    {
        _firstFailMs ??= unbiasedMs;
        _failures++;
        if (!string.IsNullOrWhiteSpace(error)) _lastError = Text.Truncate(error, 200);
    }

    /// <summary>O vigia viu congelamento durante a sequencia de falhas: quem conta e o APP_SUSPENDED.</summary>
    public void MarkFrozen()
    {
        if (_firstFailMs is not null) _frozen = true;
    }

    /// <summary>Envio deu certo. Devolve HEARTBEAT_GAP se ficou mais de 45 s sem conexao (e nao congelou).</summary>
    public Finding? Success(long unbiasedMs, DateTime nowUtc)
    {
        var first = _firstFailMs;
        var failures = _failures;
        var error = _lastError;
        var frozen = _frozen;
        _firstFailMs = null;
        _failures = 0;
        _lastError = "";
        _frozen = false;
        if (first is null || frozen) return null;
        var gapMs = unbiasedMs - first.Value;
        if (gapMs <= MinGapMs) return null;
        var gapS = gapMs / 1000;
        return Finding.Create(FindingCodes.HeartbeatGap, Severity.Info, $"Sem conexão por {gapS} s", $"{failures} envio(s) falharam", nowUtc)
            .With(("gap_s", gapS), ("failures", failures), ("last_error", error));
    }
}

/// <summary>Espera entre tentativas depois de 429/5xx/rede: 5, 10, 20, 40, 60, 60... s (teto 60).</summary>
public static class Backoff
{
    public const int CapSeconds = 60;

    public static int Seconds(int consecutiveFailures)
    {
        if (consecutiveFailures <= 0) return 0;
        var n = Math.Min(consecutiveFailures - 1, 10);
        return (int)Math.Min(CapSeconds, 5L << n);
    }
}

/// <summary>
/// Limites do servidor (v1.7) por PC e por hora: 120 prints, 400 achados novos, 12 telagens, 20.000 arquivos
/// distintos. O app fica bem abaixo (o excesso vira APP_FLOOD contra o jogador).
/// </summary>
public static class RateLimits
{
    public const int ServerPrintsPerHour = 120;
    public const int ServerFindingsPerHour = 400;
    public const int ServerReportsPerHour = 12;
    public const int ServerDistinctFiles = 20_000;

    /// <summary>Teto do app para todos os prints (pedido + periodico + achado + teste de menu).</summary>
    public const int PrintsPerHour = 100;
    /// <summary>Teto para os prints automaticos (periodico + achado): sobra espaco para os pedidos da staff.</summary>
    public const int AutoPrintsPerHour = 70;
    public const int FindingsPerHour = 300;
    public const int ReportsPerHour = 10;
    /// <summary>Arquivos distintos por execucao em /api/ac/arquivos.</summary>
    public const int DistinctFilesPerRun = 15_000;
}

/// <summary>Janela deslizante de 1 hora (relogio injetavel).</summary>
public sealed class HourlyBudget
{
    private readonly Queue<DateTime> _uses = new();
    private readonly object _lock = new();

    public int Used(DateTime nowUtc)
    {
        lock (_lock)
        {
            Trim(nowUtc);
            return _uses.Count;
        }
    }

    /// <summary>Reserva 'count' usos se couber no limite. false = nao manda agora.</summary>
    public bool TryTake(DateTime nowUtc, int limit, int count = 1)
    {
        lock (_lock)
        {
            Trim(nowUtc);
            if (_uses.Count + count > limit) return false;
            for (var i = 0; i < count; i++) _uses.Enqueue(nowUtc);
            return true;
        }
    }

    /// <summary>O envio nao saiu/foi recusado: devolve os 'count' usos mais recentes.</summary>
    public void Refund(int count)
    {
        lock (_lock)
        {
            if (count <= 0 || _uses.Count == 0) return;
            var keep = _uses.Take(Math.Max(0, _uses.Count - count)).ToList();
            _uses.Clear();
            foreach (var u in keep) _uses.Enqueue(u);
        }
    }

    private void Trim(DateTime nowUtc)
    {
        while (_uses.Count > 0 && nowUtc - _uses.Peek() >= TimeSpan.FromHours(1)) _uses.Dequeue();
    }
}

/// <summary>
/// Contadores do heartbeat (rodada 12): por tipo (achados, prints, arquivos, relatorios), quantos o app tentou
/// mandar (sent) e quantos o servidor aceitou (acked) desde que o app abriu. Sent - acked alto = envio sumindo.
/// </summary>
public sealed class SendCounters
{
    public const string Findings = "achados", Prints = "prints", Files = "arquivos", Reports = "relatorios";
    public static readonly string[] Kinds = { Findings, Prints, Files, Reports };
    private readonly Dictionary<string, SendCounter> _c = Kinds.ToDictionary(k => k, _ => new SendCounter());

    /// <summary>Uma tentativa de 'count' itens; ok = o servidor aceitou.</summary>
    public void Note(string kind, int count, bool ok)
    {
        if (count <= 0) return;
        lock (_c)
        {
            if (!_c.TryGetValue(kind, out var c)) return;
            c.Sent += count;
            if (ok) c.Acked += count;
        }
    }

    public Dictionary<string, SendCounter> Snapshot()
    {
        lock (_c) return _c.ToDictionary(kv => kv.Key, kv => new SendCounter { Sent = kv.Value.Sent, Acked = kv.Value.Acked });
    }
}

/// <summary>
/// Relogio monotonico para TODO intervalo (agendas, limites por hora, "1 a cada 2 min"): voltar o relogio do Windows
/// nao trava nada. Ancora fixa + Environment.TickCount64; DateTime.UtcNow fica so para carimbar (observed_at).
/// </summary>
public static class MonoClock
{
    private static readonly DateTime Origin = new(2000, 1, 1, 0, 0, 0, DateTimeKind.Utc);

    public static DateTime Now => Origin.AddMilliseconds(Environment.TickCount64);
}
