namespace HidraAC.Core;

/// <summary>
/// Controla o que ja foi enviado nesta execucao (code+label+detail).
/// "Sent" so e marcado depois de o servidor aceitar; se o envio falhar, tenta de novo na proxima varredura.
/// "Seen" marca a primeira vez que o achado apareceu (usado para o print automatico de achado high).
/// </summary>
public sealed class FindingDeduper
{
    private readonly HashSet<string> _sent = new(StringComparer.Ordinal);
    private readonly HashSet<string> _seen = new(StringComparer.Ordinal);
    private readonly object _lock = new();

    public IReadOnlyList<Finding> Unsent(IEnumerable<Finding> findings)
    {
        lock (_lock)
        {
            var batch = new HashSet<string>(StringComparer.Ordinal);
            var result = new List<Finding>();
            foreach (var f in findings)
            {
                var key = f.DedupeKey;
                if (_sent.Contains(key) || !batch.Add(key)) continue;
                result.Add(f);
            }
            return result;
        }
    }

    public void MarkSent(IEnumerable<Finding> findings)
    {
        lock (_lock)
        {
            foreach (var f in findings) _sent.Add(f.DedupeKey);
        }
    }

    /// <summary>Devolve os achados nunca vistos antes nesta execucao e os marca como vistos.</summary>
    public IReadOnlyList<Finding> FirstSeen(IEnumerable<Finding> findings)
    {
        lock (_lock)
        {
            var result = new List<Finding>();
            foreach (var f in findings)
            {
                if (_seen.Add(f.DedupeKey)) result.Add(f);
            }
            return result;
        }
    }

    public int SentCount { get { lock (_lock) return _sent.Count; } }
}
