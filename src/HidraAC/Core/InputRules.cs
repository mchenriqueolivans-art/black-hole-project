namespace HidraAC.Core;

/// <summary>
/// Cadencia do ponteiro: guarda so o instante de cada movimento de mouse com o jogo em foco (relogio
/// monotonico, sem conta nem consulta). Uma mao humana tem intervalo irregular; macro, script e conversor
/// externo (Cronus/XIM/KMBox) entregam quase o mesmo intervalo todo.
/// </summary>
public sealed class CadenceStats
{
    /// <summary>Janela analisada: os ultimos N movimentos (de ~1 s de jogo movimentado).</summary>
    public const int Capacity = 1024;

    private readonly long[] _ring = new long[Capacity];
    private int _count; // quantos valores validos
    private int _head;  // proxima posicao de escrita

    /// <summary>Grava um instante (Environment.TickCount64 estilo, em ticks do Stopwatch).</summary>
    public void Record(long timestamp)
    {
        _ring[_head] = timestamp;
        _head = (_head + 1) % Capacity;
        if (_count < Capacity) _count++;
    }

    /// <summary>Foto com as estatisticas dos intervalos guardados e zera a janela.</summary>
    public CadenceReport Drain(Func<long> frequency)
    {
        long[] sample;
        int n;
        lock (_ring)
        {
            n = _count;
            sample = new long[n];
            Array.Copy(_ring, sample, n);
            _count = 0;
            _head = 0;
        }
        return Analyze(sample, frequency());
    }

    /// <summary>Logica pura sobre os instantes guardados (ordem cronologica).</summary>
    public static CadenceReport Analyze(long[] stamps, long frequency)
    {
        if (stamps.Length < 2 || frequency <= 0) return new CadenceReport(0, 0, 0, 0, 0);
        var diffs = new List<double>(stamps.Length - 1);
        var maxGap = 0.0;
        for (var i = 1; i < stamps.Length; i++)
        {
            var gap = (stamps[i] - stamps[i - 1]) * 1000.0 / frequency;
            if (gap < 0) continue; // relógio reiniciado ou amostra fora de ordem: descartada
            diffs.Add(gap);
            if (gap > maxGap) maxGap = gap;
        }
        if (diffs.Count == 0) return new CadenceReport(0, 0, 0, 0, 0);
        var mean = diffs.Average();
        var variance = diffs.Sum(d => (d - mean) * (d - mean)) / diffs.Count;
        var stdev = Math.Sqrt(variance);
        return new CadenceReport(stamps.Length, mean, stdev, mean <= 0 ? 0 : stdev * 100 / mean, maxGap);
    }
}

/// <param name="Samples">Movimentos na janela analisada.</param>
/// <param name="MeanMs">Intervalo medio entre movimentos.</param>
/// <param name="StdevMs">Desvio-padrao do intervalo.</param>
/// <param name="CvPercent">Desvio em % da media: baixo = regular demais para mao humana.</param>
/// <param name="MaxGapMs">Maior intervalo da janela (pausa no meio do movimento).</param>
public sealed record CadenceReport(int Samples, double MeanMs, double StdevMs, double CvPercent, double MaxGapMs);

/// <summary>Regras puras da cadencia (INPUT_REGULARITY).</summary>
public static class CadenceRules
{
    /// <summary>Poucos movimentos = nada confiável (jogou 2 s e fechou).</summary>
    public const int MinSamples = 150;
    /// <summary>Intervalo medio fora desta faixa: ou é ruído de contagem, ou é input lento/de pausa.</summary>
    public const double MinMeanMs = 1.5;
    public const double MaxMeanMs = 200;
    /// <summary>Critérios que geram high só quando a cadencia é praticamente de metrônomo.</summary>
    public const double MetronomeCvPercent = 3.0;
    /// <summary>Desvio até aqui ainda é "regular demais" para mao humana: media = 4%, alto = 12%.</summary>
    public const double RegularCvPercent = 8.0;

    /// <summary>null = cadencia normal de mao. Ordem: sem amostra -> fora da faixa -> notas.</summary>
    public static string? Severity(CadenceReport r)
    {
        if (r.Samples < MinSamples) return null;
        if (r.MeanMs < MinMeanMs || r.MeanMs > MaxMeanMs) return null;
        if (r.CvPercent <= MetronomeCvPercent) return HidraAC.Core.Severity.High;
        if (r.CvPercent <= RegularCvPercent) return HidraAC.Core.Severity.Medium;
        return null;
    }

    public static string Detail(CadenceReport r)
        => $"intervalo {r.MeanMs:F1} ms, desvio {r.StdevMs:F1} ms ({r.CvPercent:F1}% em {r.Samples} movimentos; maior pausa {r.MaxGapMs:F0} ms)";
}

/// <summary>Tráfego de um aparelho de entrada numa varredura (Raw Input: hDevice -> caminho do dispositivo).</summary>
public sealed record DeviceTraffic(string Key, string DevPath, long MouseEvents, long KeyboardEvents)
{
    public long Total => MouseEvents + KeyboardEvents;

    /// <summary>Aparelho que moveu o ponteiro (mouse/trackpad/conversor): é dele que se fala no achado.</summary>
    public bool Moving => MouseEvents > 0;

    public bool Signed(string status) => status == "valida";
}

/// <summary>
/// Registra quem se mexeu durante a partida, por aparelho fisico. Conta no Drain da thread de entrada
/// (mesmo padrao do monitor de hooks): dentro do WM_INPUT so entra na fila, nada de consulta pesada.
/// </summary>
public sealed class InputActivityLog
{
    private sealed class Counter
    {
        public string DevPath = "";
        public long Mouse;
        public long Keyboard;
    }

    private readonly Dictionary<string, Counter> _byKey = new(StringComparer.OrdinalIgnoreCase);
    private readonly object _lock = new();

    public void Record(string key, string devPath, bool mouse, long minute)
    {
        lock (_lock)
        {
            if (!_byKey.TryGetValue(key, out var c)) _byKey[key] = c = new Counter();
            c.DevPath = devPath;
            if (mouse) c.Mouse++;
            else c.Keyboard++;
        }
    }

    public List<DeviceTraffic> Traffic()
    {
        lock (_lock)
            return _byKey.Select(kv => new DeviceTraffic(kv.Key, kv.Value.DevPath, kv.Value.Mouse, kv.Value.Keyboard))
                .Where(t => t.Total > 0)
                .OrderByDescending(t => t.Total)
                .ToList();
    }

    /// <summary>Foto E ZERA: cada varredura fala so do que os aparelhos fizeram desde a anterior.</summary>
    public List<DeviceTraffic> Drain()
    {
        var t = Traffic();
        Clear();
        return t;
    }

    public void Clear()
    {
        lock (_lock) _byKey.Clear();
    }
}

/// <summary>
/// Regras do Hardware externo que CONTROLA o jogo (INPUT_SECOND_DEVICE): com o jogo em foco, mais de um
/// aparelho de ponteiro se mexe ao mesmo tempo (touchpad + mouse, KMBox/Cronus no lugar do mouse, teclado
/// virtual). VID/PID conhecido da lista de aparelhos sobe a nota; sem assinatura nenhuma, dois aparelhos ja
/// valem low e tres valem medium (alarme falso de gente usando touchpad+mouse fica em low).
/// </summary>
public static class HardwareInputRules
{
    /// <summary>Aparelhos que se mexeram na mesma varredura para contar como "segundo dispositivo".</summary>
    public const int SecondDeviceAt = 2;
    public const int ThreeDevicesAt = 3;

    /// <param name="traffic">Tráfego da varredura (todos os aparelhos vistos).</param>
    /// <param name="match">Assinatura da politica pelo aparelho (null = nenhuma bateu).</param>
    public static string? Severity(IReadOnlyList<DeviceTraffic> traffic, Func<string, Signature?> match)
    {
        var moving = traffic.Where(t => t.Moving).ToList();
        if (moving.Count < SecondDeviceAt) return null;
        var best = moving.Select(t => (Traffic: t, Sig: Key(t, match))).Where(x => x.Sig is not null)
            .OrderByDescending(x => HidraAC.Core.Severity.Rank(x.Sig!.Severity)).FirstOrDefault();
        if (best.Sig is not null) return best.Sig.Severity;
        return moving.Count >= ThreeDevicesAt ? HidraAC.Core.Severity.Medium : HidraAC.Core.Severity.Low;
    }

    private static Signature? Key(DeviceTraffic t, Func<string, Signature?> match)
        => match(t.Key) ?? (t.DevPath.Length > 0 ? match(t.DevPath) : null);

    /// <summary>data.dispositivos: "VID_258A&amp;PID_002A (mouse), VID_2508&amp;PID_0032 (Cronus)".</summary>
    public static string Describe(IReadOnlyList<DeviceTraffic> traffic, Func<string, Signature?> label)
        => string.Join(", ", traffic.Where(t => t.Moving)
            .Select(t => $"{t.Key}{(label(t.Key) is { } s ? " (" + s.Label + ")" : "")}"));

    /// <summary>Só os que mexeram o ponteiro — o resto (teclado parado) nao muda a conclusao.</summary>
    public static List<DeviceTraffic> MovingOnly(IReadOnlyList<DeviceTraffic> traffic) => traffic.Where(t => t.Moving).ToList();
}