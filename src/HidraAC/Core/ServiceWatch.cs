namespace HidraAC.Core;

/// <summary>O que o religamento precisa saber de um servico obrigatorio.</summary>
public sealed record ServiceSnapshot(string Name, string Label, bool Exists, bool Ok, string? Severity);

/// <summary>Servicos a religar agora e achados de "desligado durante a execucao".</summary>
public sealed record AutoFixPlan(IReadOnlyList<ServiceSnapshot> ToFix, IReadOnlyList<Finding> TurnedOff);

/// <summary>
/// Religamento automatico (auto_fix_services) e deteccao de servico desligado no meio da execucao.
/// Logica pura: quem religa de verdade e o ServiceFixer; aqui so se decide.
/// </summary>
public sealed class ServiceWatch
{
    private readonly HashSet<string> _seenOn = new(StringComparer.OrdinalIgnoreCase);
    /// <summary>Esteve ligado e a ultima amostra veio desligada (falta a 2a seguida para acusar).</summary>
    private readonly HashSet<string> _offOnce = new(StringComparer.OrdinalIgnoreCase);
    private readonly object _lock = new();

    /// <summary>
    /// - Servico ligado: lembra que esteve ligado nesta execucao.
    /// - Servico desligado que ja esteve ligado: SERVICE_TURNED_OFF_DURING_RUN (high, ou menos se a politica pede menos).
    /// - Servico desligado: religar se auto_fix_services e admin. Servico que nao existe: nunca religa.
    /// </summary>
    public AutoFixPlan Evaluate(IEnumerable<ServiceSnapshot> required, bool autoFix, bool isAdmin, string? gameName, DateTime nowUtc)
    {
        var toFix = new List<ServiceSnapshot>();
        var turnedOff = new List<Finding>();
        lock (_lock)
        {
            foreach (var s in required)
            {
                if (s.Ok)
                {
                    _seenOn.Add(s.Name);
                    _offOnce.Remove(s.Name);
                    continue;
                }
                if (!s.Exists)
                {
                    _offOnce.Remove(s.Name);
                    continue;
                }
                if (_seenOn.Contains(s.Name))
                {
                    // Uma amostra so pode ser StartPending/StopPending/reinicio do Windows: espera a proxima.
                    if (_offOnce.Add(s.Name)) continue;
                    _offOnce.Remove(s.Name);
                    _seenOn.Remove(s.Name);
                    var where = string.IsNullOrWhiteSpace(gameName) ? "sem jogo aberto" : $"jogo aberto: {gameName}";
                    turnedOff.Add(Finding.Create(FindingCodes.ServiceTurnedOffDuringRun,
                        ServiceRules.Min(Severity.High, s.Severity ?? Severity.High), s.Label,
                        $"{s.Name}: desligado durante a execução ({where})", nowUtc));
                }
                if (autoFix && isAdmin) toFix.Add(s);
            }
        }
        return new AutoFixPlan(toFix, turnedOff);
    }

    /// <summary>Religado com sucesso: conta como "esteve ligado".</summary>
    public void MarkOn(string name)
    {
        lock (_lock) _seenOn.Add(name);
    }

    /// <summary>SERVICE_RESTORED: info quando religou; medium quando nao deu.</summary>
    public static Finding Restored(string name, string label, bool ok, string reason, DateTime nowUtc)
        => ok
            ? Finding.Create(FindingCodes.ServiceRestored, Severity.Info, label, $"{name}: religado pelo Hidra AC", nowUtc)
            : Finding.Create(FindingCodes.ServiceRestored, Severity.Medium, label, $"{name}: não deu para religar: {reason}", nowUtc);
}
