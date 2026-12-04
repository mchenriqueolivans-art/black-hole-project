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
    // Aprimoramento: passo (lLastX/lLastY) de cada movimento, paralelo ao instante. So vira contexto agregado
    // (CadenceContext); deltas brutos nunca saem do PC.
    private readonly short[] _dx = new short[Capacity];
    private readonly short[] _dy = new short[Capacity];
    private int _count; // quantos valores validos
    private int _head;  // proxima posicao de escrita

    /// <summary>Grava um instante (Environment.TickCount64 estilo, em ticks do Stopwatch).</summary>
    public void Record(long timestamp) => Record(timestamp, 0, 0);

    /// <summary>Grava instante + passo do movimento. Mesmo lock do Drain: sem corrida entre gravar e drenar.</summary>
    public void Record(long timestamp, short dx, short dy)
    {
        lock (_ring)
        {
            _ring[_head] = timestamp;
            _dx[_head] = dx;
            _dy[_head] = dy;
            _head = (_head + 1) % Capacity;
            if (_count < Capacity) _count++;
        }
    }

    /// <summary>Foto com as estatisticas dos intervalos guardados e zera a janela.</summary>
    public CadenceReport Drain(Func<long> frequency)
    {
        long[] sample;
        short[] dx, dy;
        int n;
        lock (_ring)
        {
            n = _count;
            sample = new long[n];
            dx = new short[n];
            dy = new short[n];
            // Ordem cronologica: o mais velho fica em (_head - _count); depois de dar a volta no anel, copia
            // em duas partes (start..fim, 0..resto) para o intervalo 1023->0 nao virar negativo nem se perder.
            var start = (_head - _count + Capacity) % Capacity;
            var first = Math.Min(n, Capacity - start);
            Array.Copy(_ring, start, sample, 0, first);
            Array.Copy(_dx, start, dx, 0, first);
            Array.Copy(_dy, start, dy, 0, first);
            if (n > first)
            {
                Array.Copy(_ring, 0, sample, first, n - first);
                Array.Copy(_dx, 0, dx, first, n - first);
                Array.Copy(_dy, 0, dy, first, n - first);
            }
            _count = 0;
            _head = 0;
        }
        var f = frequency();
        return Analyze(sample, f) with { Context = Context(sample, dx, dy, f) };
    }

    /// <summary>USB HID: intervalos de polling comuns (1000/500/250/125/100 Hz).</summary>
    public static readonly double[] UsbPollingMs = { 1, 2, 4, 8, 10 };

    /// <summary>
    /// Contexto para a revisao humana (nao muda a severidade): polling estimado pela mediana dos intervalos,
    /// passo repetido/vertical fixo e o maior trecho continuo de movimento.
    /// </summary>
    public static CadenceContext Context(long[] stamps, short[] dx, short[] dy, long frequency)
    {
        var empty = new CadenceContext(0, false, 0, 0, 0);
        if (stamps is null || stamps.Length < 2 || frequency <= 0) return empty;
        var n = stamps.Length;
        var gaps = new double[n - 1];
        var valid = new List<double>(n - 1);
        for (var i = 1; i < n; i++)
        {
            gaps[i - 1] = (stamps[i] - stamps[i - 1]) * 1000.0 / frequency;
            if (gaps[i - 1] >= 0) valid.Add(gaps[i - 1]);
        }
        if (valid.Count == 0) return empty;
        valid.Sort();
        var mid = valid.Count / 2;
        var median = valid.Count % 2 == 1 ? valid[mid] : (valid[mid - 1] + valid[mid]) / 2;
        var hz = median <= 0 ? 0 : (int)Math.Round(1000 / median, MidpointRounding.AwayFromZero);
        var usb = median > 0 && UsbPollingMs.Any(p => Math.Abs(median - p) <= 0.05 * p);

        int pairs = 0, repeated = 0, vertical = 0;
        var m = Math.Min(n, Math.Min(dx?.Length ?? 0, dy?.Length ?? 0));
        for (var i = 1; i < m; i++)
        {
            if (dx![i] == 0 && dy![i] == 0) continue;
            pairs++;
            if (dx[i - 1] == dx[i] && dy![i - 1] == dy[i]) repeated++;
            if (dx[i - 1] == 0 && dx[i] == 0 && dy![i] != 0 && dy[i - 1] == dy[i]) vertical++;
        }
        double Pct(int x) => pairs == 0 ? 0 : Math.Round(x * 100.0 / pairs, 1);

        var limit = Math.Max(3 * median, 20);
        double run = 0, best = 0;
        foreach (var g in gaps)
        {
            if (g >= 0 && g <= limit)
            {
                run += g;
                if (run > best) best = run;
            }
            else run = 0;
        }
        return new CadenceContext(hz, usb, Pct(repeated), Pct(vertical), best);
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
        return new CadenceReport(stamps.Length, mean, stdev, mean <= 0 ? 0 : stdev * 100 / mean, maxGap) { Intervals = diffs.Count };
    }
}

/// <param name="Samples">Movimentos na janela analisada.</param>
/// <param name="MeanMs">Intervalo medio entre movimentos.</param>
/// <param name="StdevMs">Desvio-padrao do intervalo.</param>
/// <param name="CvPercent">Desvio em % da media: baixo = regular demais para mao humana.</param>
/// <param name="MaxGapMs">Maior intervalo da janela (pausa no meio do movimento).</param>
public sealed record CadenceReport(int Samples, double MeanMs, double StdevMs, double CvPercent, double MaxGapMs)
{
    /// <summary>Intervalos usados na conta (os negativos ficam de fora). So informativo: a regra usa Samples.</summary>
    public int Intervals { get; init; }

    /// <summary>Contexto de polling/passo (so no Drain; null no Analyze puro). So limita a nota (teto low do polling USB, 1.14.0).</summary>
    public CadenceContext? Context { get; init; }
}

/// <summary>Contexto do INPUT_REGULARITY para a revisao humana (1.14.0: polling USB + deltas variados limitam a nota a low; nunca sobe).</summary>
/// <param name="PollingHzEstimado">round(1000 / mediana dos intervalos); 0 quando a mediana e 0.</param>
/// <param name="BateComPollingUsb">Mediana a ±5% de 1, 2, 4, 8 ou 10 ms (mouse USB em tracking continuo).</param>
/// <param name="DeltaRepetidoPct">% dos movimentos com o mesmo (dx,dy) do anterior (sobre os movimentos != (0,0)).</param>
/// <param name="DeltaVerticalFixoPct">% com dx = 0 nos dois e o mesmo dy != 0 (puxada de recoil fixa).</param>
/// <param name="MaiorTrechoContinuoMs">Maior soma de intervalos seguidos, cada um ≤ max(3×mediana, 20 ms).</param>
public sealed record CadenceContext(int PollingHzEstimado, bool BateComPollingUsb, double DeltaRepetidoPct,
    double DeltaVerticalFixoPct, double MaiorTrechoContinuoMs);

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

    /// <summary>
    /// null = cadencia normal de mao. Ordem: sem amostra -> fora da faixa -> notas -> teto do polling USB
    /// (<see cref="ExplainedByUsbPolling"/>). Sem contexto (Analyze puro) e igual a <see cref="RawSeverity"/>.
    /// </summary>
    public static string? Severity(CadenceReport r)
    {
        var raw = RawSeverity(r);
        if (raw is null || !ExplainedByUsbPolling(r.Context)) return raw;
        return HidraAC.Core.Severity.Low;
    }

    /// <summary>A nota so pelos limiares de sempre (sem o teto do polling USB). Limiares nao mudaram.</summary>
    public static string? RawSeverity(CadenceReport r)
    {
        if (r.Samples < MinSamples) return null;
        if (r.MeanMs < MinMeanMs || r.MeanMs > MaxMeanMs) return null;
        if (r.CvPercent <= MetronomeCvPercent) return HidraAC.Core.Severity.High;
        if (r.CvPercent <= RegularCvPercent) return HidraAC.Core.Severity.Medium;
        return null;
    }

    /// <summary>
    /// Fechamento do ramo (1.14.0): passo repetido ou vertical fixo abaixo disto (em %) = os deltas variam como mao.
    /// </summary>
    public const double FixedStepPct = 25.0;

    /// <summary>
    /// A regularidade se explica so pelo polling do USB? Mouse comum de 125/250/500 Hz em rastreio continuo entrega o
    /// intervalo do polling com Cv baixo (metrônomo do proprio USB). Com a mediana batendo no polling E os deltas
    /// variando (passo repetido e vertical fixo baixos), o INPUT_REGULARITY fica no maximo <c>low</c> enquanto nao ha
    /// validacao em campo — antes deste ramo o WM_INPUT nem chegava ao HandleRawInput (sem DispatchMessageW), entao
    /// isto nao enfraquece nada que ja rodava. Passo repetido ou vertical fixo alto (macro/recoil) mantem a nota.
    /// </summary>
    public static bool ExplainedByUsbPolling(CadenceContext? c)
        => c is { BateComPollingUsb: true } && c.DeltaRepetidoPct < FixedStepPct && c.DeltaVerticalFixoPct < FixedStepPct;

    public static string Detail(CadenceReport r)
        => $"intervalo {r.MeanMs:F1} ms, desvio {r.StdevMs:F1} ms ({r.CvPercent:F1}% em {r.Samples} movimentos; maior pausa {r.MaxGapMs:F0} ms)";

    /// <summary>data.dispositivo quando quem venceu foi a cadencia de todos os aparelhos juntos (a de sempre).</summary>
    public const string Mixed = "misturado";

    /// <summary>Teto de aparelhos com cadencia propria (5 aneis de 8 KB com o misturado).</summary>
    public const int MaxDevices = 4;

    private static int SevRank(string? s) => s is null ? 0 : HidraAC.Core.Severity.Rank(s) + 1;

    /// <summary>
    /// Escolhe UM relatorio entre a cadencia misturada (o PRIMEIRO candidato) e a de cada aparelho:
    /// maior severidade; no empate, menor Cv; no empate total, o primeiro (o misturado). Limiares iguais.
    /// </summary>
    public static (string Device, CadenceReport Report, string? Severity) Pick(IEnumerable<(string Device, CadenceReport Report)> candidates)
    {
        (string Device, CadenceReport Report, string? Severity)? best = null;
        foreach (var (device, report) in candidates)
        {
            if (report is null) continue;
            var sev = Severity(report);
            if (best is null)
            {
                best = (device, report, sev);
                continue;
            }
            var b = best.Value;
            var cmp = SevRank(sev).CompareTo(SevRank(b.Severity));
            if (cmp > 0 || (cmp == 0 && report.CvPercent < b.Report.CvPercent)) best = (device, report, sev);
        }
        return best ?? (Mixed, new CadenceReport(0, 0, 0, 0, 0), null);
    }
}

/// <summary>Tráfego de um aparelho de entrada numa varredura (Raw Input: hDevice -> caminho do dispositivo).</summary>
public sealed record DeviceTraffic(string Key, string DevPath, long MouseEvents, long KeyboardEvents)
{
    public long Total => MouseEvents + KeyboardEvents;

    /// <summary>Aparelho que moveu o ponteiro (mouse/trackpad/conversor): é dele que se fala no achado.</summary>
    public bool Moving => MouseEvents > 0;

    public bool Signed(string status) => status == "valida";

    /// <summary>Eventos de mouse que foram SO clique/roda (sem movimento). Ja estao dentro de MouseEvents.</summary>
    public long ButtonEvents { get; init; }

    /// <summary>Unidades fisicas (ContainerId / no USB) que moveram o ponteiro com esta chave VID/PID (teto 4).</summary>
    public int Units { get; init; }

    /// <summary>Janelas de 250 ms em que duas unidades DESTA chave mexeram o ponteiro juntas.</summary>
    public long UnitSimultaneousWindows { get; init; }

    /// <summary>Fechamento do ramo (1.14.0): eventos de movimento ABSOLUTO (ja dentro de MouseEvents).</summary>
    public long AbsoluteEvents { get; init; }

    /// <summary>Eventos com movimento RELATIVO de verdade (nem so clique/roda, nem absoluto).</summary>
    public long RelativeMoves => Math.Max(0, MouseEvents - ButtonEvents - AbsoluteEvents);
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
        public long Buttons;
        public long Absolute;
        public HashSet<string>? Units;
        public long UnitWindows;
    }

    private readonly Dictionary<string, Counter> _byKey = new(StringComparer.OrdinalIgnoreCase);
    private readonly object _lock = new();

    /// <summary>Janela de simultaneidade: dois aparelhos com ponteiro dentro dos mesmos 250 ms = "ao mesmo tempo".</summary>
    public const int WindowMs = 250;
    /// <summary>Tetos: chaves por janela, unidades por chave e chave+unidade por janela.</summary>
    public const int MaxWindowKeys = 8;
    public const int MaxUnitsPerKey = 4;
    public const int MaxWindowUnits = 16;

    private long _winStart;
    private readonly HashSet<string> _winKeys = new(StringComparer.OrdinalIgnoreCase);
    private readonly HashSet<string> _winUnits = new(StringComparer.OrdinalIgnoreCase); // "chave|unidade"
    private long _windowsWithMove, _windowsSimultaneous;
    private (long ComMovimento, long Simultaneas) _lastWindows;

    public void Record(string key, string devPath, bool mouse, long minute, bool button = false)
        => Record(key, devPath, mouse, minute, button, absolute: false);

    /// <param name="absolute">
    /// Fechamento do ramo (1.14.0): evento de movimento ABSOLUTO (mesa digitalizadora, ponteiro de VM, tela de toque).
    /// Conta em MouseEvents como antes e tambem em <see cref="DeviceTraffic.AbsoluteEvents"/>.
    /// </param>
    public void Record(string key, string devPath, bool mouse, long minute, bool button, bool absolute)
    {
        lock (_lock)
        {
            if (!_byKey.TryGetValue(key, out var c)) _byKey[key] = c = new Counter();
            c.DevPath = devPath;
            if (mouse)
            {
                c.Mouse++;
                if (button) c.Buttons++;
                if (absolute) c.Absolute++;
            }
            else c.Keyboard++;
        }
    }

    /// <summary>
    /// Evento de PONTEIRO (mouse com movimento ou clique, ja filtrado pelo foco; teclado nunca). O(1) por evento,
    /// chamado na thread de entrada (DrainRaw), nunca dentro do WM_INPUT.
    /// </summary>
    public void RecordPointer(string key, long stamp, long frequency) => RecordPointer(key, stamp, frequency, null);

    /// <param name="unit">Unidade fisica do aparelho (null = desconhecida: nunca conta como unidade).</param>
    public void RecordPointer(string key, long stamp, long frequency, string? unit)
    {
        if (frequency <= 0 || key is null) return;
        var span = WindowMs * frequency / 1000;
        lock (_lock)
        {
            if (_winKeys.Count > 0 && stamp - _winStart >= span) CloseWindow();
            if (_winKeys.Count == 0) _winStart = stamp;
            if (_winKeys.Count < MaxWindowKeys) _winKeys.Add(key);
            if (unit is { Length: > 0 })
            {
                if (_winUnits.Count < MaxWindowUnits) _winUnits.Add(key + "|" + unit);
                if (_byKey.TryGetValue(key, out var c))
                {
                    c.Units ??= new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                    if (c.Units.Count < MaxUnitsPerKey) c.Units.Add(unit);
                }
            }
        }
    }

    /// <summary>Fecha a janela aberta (chamar com _lock): conta movimento, simultaneidade e unidades por chave.</summary>
    private void CloseWindow()
    {
        if (_winKeys.Count == 0) return;
        _windowsWithMove++;
        if (_winKeys.Count >= 2) _windowsSimultaneous++;
        if (_winUnits.Count >= 2)
        {
            foreach (var g in _winUnits.GroupBy(u => u[..u.IndexOf('|')], StringComparer.OrdinalIgnoreCase))
                if (g.Count() >= 2 && _byKey.TryGetValue(g.Key, out var c)) c.UnitWindows++;
        }
        _winKeys.Clear();
        _winUnits.Clear();
    }

    public List<DeviceTraffic> Traffic()
    {
        lock (_lock)
            return _byKey.Select(kv => new DeviceTraffic(kv.Key, kv.Value.DevPath, kv.Value.Mouse, kv.Value.Keyboard)
                {
                    ButtonEvents = kv.Value.Buttons,
                    AbsoluteEvents = kv.Value.Absolute,
                    Units = kv.Value.Units?.Count ?? 0,
                    UnitSimultaneousWindows = kv.Value.UnitWindows,
                })
                .Where(t => t.Total > 0)
                .OrderByDescending(t => t.Total)
                .ToList();
    }

    /// <summary>
    /// Foto E ZERA: cada varredura fala so do que os aparelhos fizeram desde a anterior. A janela de 250 ms aberta
    /// e fechada e contada aqui (nunca atravessa duas varreduras); a foto das janelas fica para DrainWindows().
    /// </summary>
    public List<DeviceTraffic> Drain()
    {
        lock (_lock)
        {
            CloseWindow();
            var t = Traffic();
            _lastWindows = (_windowsWithMove, _windowsSimultaneous);
            _windowsWithMove = 0;
            _windowsSimultaneous = 0;
            _byKey.Clear();
            return t;
        }
    }

    /// <summary>Janelas de 250 ms do ultimo Drain(): com movimento de ponteiro e com ≥ 2 aparelhos. Zera a foto.</summary>
    public (long ComMovimento, long Simultaneas) DrainWindows()
    {
        lock (_lock)
        {
            var w = _lastWindows;
            _lastWindows = (0, 0);
            return w;
        }
    }

    public void Clear()
    {
        lock (_lock)
        {
            _byKey.Clear();
            _winKeys.Clear();
            _winUnits.Clear();
            _windowsWithMove = 0;
            _windowsSimultaneous = 0;
        }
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
        var moving = traffic.Where(t => CountsAsPointer(t, match)).ToList();
        if (moving.Count < SecondDeviceAt) return null;
        var best = moving.Select(t => (Traffic: t, Sig: Key(t, match))).Where(x => x.Sig is not null)
            .OrderByDescending(x => HidraAC.Core.Severity.Rank(x.Sig!.Severity)).FirstOrDefault();
        if (best.Sig is not null) return best.Sig.Severity;
        return moving.Count >= ThreeDevicesAt ? HidraAC.Core.Severity.Medium : HidraAC.Core.Severity.Low;
    }

    /// <summary>
    /// Fechamento do ramo (1.14.0): o aparelho entra na CONTA de "dois aparelhos movendo o ponteiro"? So com movimento
    /// RELATIVO de verdade. Fica fora: so clique/roda (macro de teclado gamer manda botao pela colecao de mouse) e
    /// movimento absoluto (mesa digitalizadora, ponteiro de VM). Aparelho da lista de assinaturas (KMBox/Cronus...)
    /// conta sempre, mesmo so com clique. Antes deste ramo o WM_INPUT nem chegava aqui (sem DispatchMessageW).
    /// </summary>
    public static bool CountsAsPointer(DeviceTraffic t, Func<string, Signature?> match)
        => t.Moving && (t.RelativeMoves > 0 || Key(t, match) is not null);

    /// <summary>data.fora_da_conta (aditivo): quem mexeu o ponteiro mas nao entrou na conta (so clique ou absoluto).</summary>
    public static string OutOfCount(IReadOnlyList<DeviceTraffic> traffic, Func<string, Signature?> match)
        => Text.Truncate(string.Join(", ", traffic.Where(t => t.Moving && !CountsAsPointer(t, match))
            .Select(t => t.Key + (t.AbsoluteEvents > 0 ? " (absoluto)" : " (so clique)"))), 300);

    private static Signature? Key(DeviceTraffic t, Func<string, Signature?> match)
        => match(t.Key) ?? (t.DevPath.Length > 0 ? match(t.DevPath) : null);

    /// <summary>data.dispositivos: "VID_258A&amp;PID_002A (mouse), VID_2508&amp;PID_0032 (Cronus)".</summary>
    public static string Describe(IReadOnlyList<DeviceTraffic> traffic, Func<string, Signature?> label)
        => string.Join(", ", traffic.Where(t => t.Moving)
            .Select(t => $"{t.Key}{(label(t.Key) is { } s ? " (" + s.Label + ")" : "")}"));

    /// <summary>Só os que mexeram o ponteiro — o resto (teclado parado) nao muda a conclusao.</summary>
    public static List<DeviceTraffic> MovingOnly(IReadOnlyList<DeviceTraffic> traffic) => traffic.Where(t => t.Moving).ToList();

    /// <summary>
    /// data.eventos (aditivo): "VID_258A&amp;PID_002A:812 mov/3 cliques; VID_2508&amp;PID_0032:44 mov". So quem mexeu
    /// o ponteiro, do maior Total para o menor; mov = MouseEvents - ButtonEvents; cliques so quando houver.
    /// </summary>
    public static string DescribeEvents(IReadOnlyList<DeviceTraffic> traffic)
        => Text.Truncate(string.Join("; ", traffic.Where(t => t.Moving).OrderByDescending(t => t.Total)
            .Select(t => $"{t.Key}:{Math.Max(0, t.MouseEvents - t.ButtonEvents)} mov" + (t.ButtonEvents > 0 ? $"/{t.ButtonEvents} cliques" : ""))), 300);

    /// <summary>data.tipos (aditivo): "bluetooth", "touchpad", "usb" ou "desconhecido", pelo caminho do aparelho.</summary>
    public static string DeviceType(string? devPath)
    {
        var p = devPath ?? "";
        if (p.Length == 0) return "desconhecido";
        var bare = p.StartsWith(@"\\?\", StringComparison.Ordinal) ? p[4..] : p;
        if (DeviceClasses.BluetoothHid.Any(g => p.Contains(g, StringComparison.OrdinalIgnoreCase))
            || bare.StartsWith("BTH", StringComparison.OrdinalIgnoreCase))
            return "bluetooth";
        if (DeviceClasses.TouchpadWords.Any(w => p.Contains(w, StringComparison.OrdinalIgnoreCase))
            || (bare.StartsWith("HID", StringComparison.OrdinalIgnoreCase) && !p.Contains("VID_", StringComparison.OrdinalIgnoreCase)))
            return "touchpad";
        if (p.Contains("VID_", StringComparison.OrdinalIgnoreCase)) return "usb";
        return "desconhecido";
    }

    /// <summary>
    /// INPUT_DEVICE_CLONE: a mesma chave VID/PID mexeu o ponteiro vinda de ≥ 2 unidades fisicas (Arduino/Pico com
    /// VID/PID clonado do mouse do jogador). Unidade desconhecida nunca conta.
    /// </summary>
    public static List<(string Key, int Units, long JanelasSimultaneas)> Clones(IReadOnlyList<DeviceTraffic> traffic)
        => traffic.Where(t => t.Moving && t.Units >= 2)
            .Select(t => (t.Key, t.Units, t.UnitSimultaneousWindows))
            .ToList();

    /// <summary>low; medium so se as duas unidades mexeram juntas (mesma janela de 250 ms). Nunca high.</summary>
    public static string CloneSeverity(long janelasSimultaneas)
        => janelasSimultaneas > 0 ? HidraAC.Core.Severity.Medium : HidraAC.Core.Severity.Low;

    /// <summary>
    /// Fechamento do ramo (1.14.0): so vira achado INPUT_DEVICE_CLONE o clone com simultaneidade de verdade (as duas
    /// unidades mexeram na mesma janela de 250 ms). Sem simultaneidade e o caso do jogador que trocou o mouse de porta
    /// USB/hub/KVM no meio da varredura (instance id derivado da porta) ou de dois mouses baratos com o mesmo chip:
    /// vai so como dado (<see cref="ClonesAsData"/>, stats <c>clone_sem_simultaneidade</c>).
    /// </summary>
    public static List<(string Key, int Units, long JanelasSimultaneas)> ClonesToReport(IReadOnlyList<DeviceTraffic> traffic)
        => Clones(traffic).Where(c => c.JanelasSimultaneas > 0).ToList();

    /// <summary>"VID_x&amp;PID_y:2" dos clones sem simultaneidade (so dado; "" quando nao ha).</summary>
    public static string ClonesAsData(IReadOnlyList<DeviceTraffic> traffic)
        => Text.Truncate(string.Join(", ", Clones(traffic).Where(c => c.JanelasSimultaneas <= 0)
            .Select(c => c.Key + ":" + c.Units.ToString(System.Globalization.CultureInfo.InvariantCulture))), 300);
}
/// <summary>
/// Saude do Raw Input entre duas varreduras (counters raw_*; nenhum achado sai disto).
/// </summary>
/// <param name="Eventos">WM_INPUT lidos com sucesso (antes do filtro do jogo).</param>
/// <param name="EventosJogo">Eventos com a janela do jogo em foco.</param>
/// <param name="SemAparelho">hDevice = 0 com o jogo em foco (o Windows nao disse de qual aparelho veio).</param>
/// <param name="Registrado">RegisterRawInputDevices aceitou o registro.</param>
/// <param name="DescartadosFila">Eventos jogados fora porque a fila estava cheia.</param>
public sealed record RawHealth(long Eventos, long EventosJogo, long SemAparelho, bool Registrado, long DescartadosFila);
