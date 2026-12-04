using System.Buffers.Binary;
using System.Diagnostics;
using HidraAC.Checks;
using HidraAC.Core;
using HidraAC.Platform;

/// <summary>
/// Aprimoramentos aditivos do Raw Input da 1.10.0 (ramo aprimora-drael): WM_INPUT lido de verdade (DispatchMessageW +
/// GetRawInputData + parser com deslocamento certo), teclado fora do ponteiro, anel da cadencia em ordem e sem corrida,
/// cadencia por aparelho, contexto de polling, simultaneidade em janelas de 250 ms, INPUT_DEVICE_CLONE e saude do raw
/// input. Nada existente mudou de nome, tipo ou severidade.
/// </summary>
internal static class R18RawTests
{
    private static byte[] RawBuf(int ptr, uint type, long dev, ushort flags = 0, ushort buttons = 0, int dx = 0, int dy = 0)
    {
        var hdr = 8 + 2 * ptr;
        var b = new byte[hdr + (type == 1 ? 16 : 24)];
        BinaryPrimitives.WriteUInt32LittleEndian(b, type);
        BinaryPrimitives.WriteUInt32LittleEndian(b.AsSpan(4), (uint)b.Length);
        if (ptr == 8) BinaryPrimitives.WriteInt64LittleEndian(b.AsSpan(8), dev);
        else BinaryPrimitives.WriteInt32LittleEndian(b.AsSpan(8), (int)dev);
        if (type == 0)
        {
            BinaryPrimitives.WriteUInt16LittleEndian(b.AsSpan(hdr), flags);
            BinaryPrimitives.WriteUInt16LittleEndian(b.AsSpan(hdr + 4), buttons);
            BinaryPrimitives.WriteInt32LittleEndian(b.AsSpan(hdr + 12), dx);
            BinaryPrimitives.WriteInt32LittleEndian(b.AsSpan(hdr + 16), dy);
        }
        return b;
    }

    /// <summary>Janela so de mensagem deste processo: o "jogo em foco" dos testes (pid = o nosso).</summary>
    private static IntPtr GameWindow()
        => Native.CreateWindowExW(0, "STATIC", "", 0, 0, 0, 0, 0, Native.MessageOnlyParent, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero);

    private static readonly IntPtr OtherWindow = new(0x7FFF_FFF0); // nao existe: pid 0, nunca o jogo

    private static long Ms(long t0, double ms) => t0 + (long)(ms * Stopwatch.Frequency / 1000.0);

    public static void Run(T t)
    {
        // ------------------------------------------------------------- (1) parser do RAWINPUT
        t.Group("R18 raw: RAWINPUT com o deslocamento certo (x64 e x86)");
        var e64 = RawInputParser.Parse(RawBuf(8, 0, 0x1234, 1, 0x0001, -7, 3), 8);
        t.True(e64.Valid, "x64 valido");
        t.Eq((e64.Type, e64.Device, e64.MouseFlags, e64.ButtonFlags, e64.DX, e64.DY), (0u, 0x1234L, (ushort)1, (ushort)1, -7, 3), "x64: campos certos");
        var e32 = RawInputParser.Parse(RawBuf(4, 0, 0x1234, 1, 0x0001, -7, 3), 4);
        t.True(e32.Valid, "x86 valido");
        t.Eq((e32.Type, e32.Device, e32.MouseFlags, e32.ButtonFlags, e32.DX, e32.DY), (0u, 0x1234L, (ushort)1, (ushort)1, -7, 3), "x86: campos certos");
        t.Eq(RawInputParser.HeaderSize(8), 24, "cabecalho x64 = 24 (usFlags NAO fica no offset 16)");
        t.Eq(RawInputParser.HeaderSize(4), 16, "cabecalho x86 = 16");
        t.False(RawInputParser.Parse(new byte[10], 8).Valid, "buffer de 10 bytes: invalido sem excecao");
        t.False(RawInputParser.Parse(RawBuf(8, 2, 5), 8).Valid, "dwType 2 (HID): invalido");
        t.False(RawInputParser.Parse(RawBuf(8, 0, 5), 6).Valid, "ptrSize 6: invalido");
        t.False(RawInputParser.Parse(RawBuf(8, 0, 5).AsSpan(0, 30), 8).Valid, "mouse cortado no meio: invalido");
        t.False(RawInputParser.Parse(ReadOnlySpan<byte>.Empty, 8).Valid, "vazio: invalido");
        var kb = RawInputParser.Parse(RawBuf(8, 1, 0x99), 8);
        t.True(kb.Valid && kb.Type == 1 && kb.Device == 0x99 && kb.DX == 0 && kb.ButtonFlags == 0, "teclado: Type=1, sem campos de mouse");
        t.Eq(RawInputParser.Parse(RawBuf(4, 1, 0x99), 4).Type, 1u, "teclado x86");
        t.Eq(RawInputParser.ClampDelta(65535), (short)32767, "absoluto 65535 limitado a 32767");
        t.Eq(RawInputParser.ClampDelta(-70000), (short)-32767, "negativo limitado");

        // Falha do RegisterRawInputDevices: raw input nao diz que esta ligado.
        using (var mon = new InputMonitor { RegisterOverride = () => false })
        {
            if (mon.Start())
            {
                t.False(mon.RawRegistered, "registro recusado");
                t.False(mon.RawInputActive, "registro recusado: input_raw = false");
                mon.Dispose();
            }
            else Console.WriteLine("   (hooks indisponiveis nesta maquina: teste do registro recusado pulado)");
        }
        using (var mon = new InputMonitor())
        {
            t.False(mon.RawInputActive, "monitor nunca ligado: raw input desligado");
        }

        var win = GameWindow();
        var pid = Environment.ProcessId;
        try
        {
            KeyboardAndPointer(t, win, pid);
            CadenceRing(t);
            PerDevice(t, win, pid);
            Context(t);
            Windows(t, win, pid);
            Clones(t, win, pid);
            Health(t, win, pid);
        }
        finally
        {
            if (win != IntPtr.Zero) Native.DestroyWindow(win);
        }
    }

    // ------------------------------------------------------------- (2) teclado nao e ponteiro; evento vazio nao conta
    private static void KeyboardAndPointer(T t, IntPtr win, int pid)
    {
        t.Group("R18 raw: teclado nao conta como aparelho de ponteiro");
        t.True(win != IntPtr.Zero, "janela de teste criada");
        var pol = Policy.BuiltIn().Signatures.Devices;
        Signature? Match(string key) => SignatureMatcher.BestMatch(new[] { key }, pol);
        var t0 = Stopwatch.GetTimestamp();

        using (var mon = new InputMonitor { GamePid = pid })
        {
            for (var i = 0; i < 50; i++)
            {
                mon.SimulateRaw(1, "VID_1209&PID_2100", @"\\?\HID#VID_1209&PID_2100&MI_00#1#{884b96c3}", 0, 0, 0, false, Ms(t0, i * 10), win);
                mon.SimulateRaw(0, "VID_046D&PID_C08B", @"\\?\HID#VID_046D&PID_C08B&MI_00#1#{378de44c}", 3, -1, 0, false, Ms(t0, i * 10 + 5), win);
            }
            mon.DrainRaw();
            var tr = mon.Activity.Drain();
            t.Eq(tr.Count, 2, "teclado e mouse aparecem no trafego");
            t.Eq(tr.Count(x => x.Moving), 1, "so o mouse mexeu o ponteiro");
            t.True(HardwareInputRules.Severity(tr, Match) is null, "teclado de hobby (VID_1209) + mouse: nada de INPUT_SECOND_DEVICE");
            t.Eq(tr.Single(x => x.Key == "VID_1209&PID_2100").KeyboardEvents, 50L, "eventos de teclado contados como teclado");
            t.Eq(tr.Single(x => x.Key == "VID_1209&PID_2100").MouseEvents, 0L, "e nenhum como mouse");
        }

        using (var mon = new InputMonitor { GamePid = pid })
        {
            for (var i = 0; i < 300; i++) mon.SimulateRaw(1, "VID_046D&PID_C52B", "", 0, 0, 0, false, Ms(t0, i * 33), win);
            mon.DrainRaw();
            t.Eq(mon.DrainCadence().Samples, 0, "300 teclas a cada 33 ms nao entram na cadencia");
        }

        using (var mon = new InputMonitor { GamePid = pid })
        {
            for (var i = 0; i < 20; i++) mon.SimulateRaw(0, "VID_2341&PID_8036", "", 0, 0, 0x1, false, Ms(t0, i * 50), win);
            mon.DrainRaw();
            var tr = mon.Activity.Drain();
            t.True(tr.Single().ButtonEvents > 0, "so clique: ButtonEvents contado");
            t.True(tr.Single().Moving, "clique sozinho de um segundo aparelho continua contando (triggerbot de hardware)");
            t.Eq(mon.DrainCadence().Samples, 0, "clique nao entra na cadencia");
        }

        using (var mon = new InputMonitor { GamePid = pid })
        {
            for (var i = 0; i < 20; i++) mon.SimulateRaw(0, "VID_1532&PID_0084", "", 0, 0, 0, false, Ms(t0, i * 50), win);
            mon.DrainRaw();
            t.Eq(mon.Activity.Drain().Count, 0, "evento de mouse vazio (dx=dy=0, sem botao) nao aparece");
        }

        using (var mon = new InputMonitor { GamePid = pid })
        {
            mon.SimulateRaw(0, "VID_04F3&PID_3140", "", 0, 0, 0, true, Ms(t0, 1), win);
            mon.DrainRaw();
            t.True(mon.Activity.Drain().Single().Moving, "movimento absoluto (touchpad) conta como ponteiro");
            t.Eq(mon.DrainCadence().Samples, 0, "absoluto nao entra na cadencia (como antes)");
        }

        var legacy = new InputActivityLog();
        legacy.Record("K", "", true, 1);
        t.Eq(legacy.Traffic()[0].ButtonEvents, 0L, "assinatura antiga do Record continua (sem botao)");
    }

    // ------------------------------------------------------------- (3) anel em ordem cronologica e sem corrida
    private static void CadenceRing(T t)
    {
        t.Group("R18 raw: anel da cadencia em ordem e sem corrida");
        var steps = new long[] { 10, 20, 30, 40 };
        var all = new List<long>();
        long acc = 0;
        var ring = new CadenceStats();
        for (var i = 0; i < CadenceStats.Capacity + 137; i++)
        {
            acc += steps[i % 4];
            all.Add(acc);
            ring.Record(acc);
        }
        var drained = ring.Drain(() => 1000);
        var expected = CadenceStats.Analyze(all.Skip(all.Count - CadenceStats.Capacity).ToArray(), 1000);
        t.True(Math.Abs(drained.MeanMs - expected.MeanMs) < 1e-6, $"media igual a dos ultimos 1024 em ordem ({drained.MeanMs} x {expected.MeanMs})");
        t.True(Math.Abs(drained.CvPercent - expected.CvPercent) < 1e-6, "Cv igual");
        t.Eq(drained.Intervals, 1023, "1023 intervalos (nenhum negativo, o 1023->0 nao se perde)");
        t.Eq(drained.Samples, CadenceStats.Capacity, "Samples continua o tamanho da janela");
        t.Eq(CadenceStats.Analyze(new long[] { 100, 50, 300 }, 1000).Intervals, 1, "intervalo negativo fora da conta");

        var race = new CadenceStats();
        var reports = new System.Collections.Concurrent.ConcurrentBag<CadenceReport>();
        Exception? erro = null;
        var writer = Task.Run(() =>
        {
            for (var i = 0; i < 200_000; i++) race.Record(Stopwatch.GetTimestamp());
        });
        var reader = Task.Run(() =>
        {
            try
            {
                while (!writer.IsCompleted) reports.Add(race.Drain(() => Stopwatch.Frequency));
                reports.Add(race.Drain(() => Stopwatch.Frequency));
            }
            catch (Exception ex)
            {
                erro = ex;
            }
        });
        Task.WaitAll(writer, reader);
        t.True(erro is null, "Record x Drain ao mesmo tempo: nenhuma excecao" + (erro is null ? "" : " -> " + erro.Message));
        t.True(reports.All(r => r.Samples <= CadenceStats.Capacity), "nenhum relatorio passa da capacidade");
        t.True(reports.All(r => r.Intervals <= Math.Max(0, r.Samples - 1)), "intervalos <= amostras - 1");
        t.True(reports.Where(r => r.Samples >= 2).All(r => r.Intervals == r.Samples - 1), "instantes monotonicos: nenhum intervalo negativo (ordem certa)");
    }

    // ------------------------------------------------------------- (4) cadencia por aparelho
    private static void PerDevice(T t, IntPtr win, int pid)
    {
        t.Group("R18 raw: cadencia por aparelho (a misturada continua)");
        const long freq = 1_000_000;
        var rnd = new Random(42);
        var events = new List<(long Stamp, string Key)>();
        long a = 0;
        for (var i = 0; i < 400; i++)
        {
            a += rnd.Next(1, 31) * 1000L;
            events.Add((a, "VID_046D&PID_C08B"));
        }
        for (var i = 0; i < 300; i++) events.Add((i * 4000L + 500, "VID_2508&PID_0032"));
        events.Sort((x, y) => x.Stamp.CompareTo(y.Stamp));
        var global = new CadenceStats();
        var byKey = new Dictionary<string, CadenceStats>();
        foreach (var (s, k) in events)
        {
            global.Record(s, 1, 1);
            if (!byKey.TryGetValue(k, out var st)) byKey[k] = st = new CadenceStats();
            st.Record(s, 1, 1);
        }
        var gRep = global.Drain(() => freq);
        var per = byKey.Select(kv => (kv.Key, kv.Value.Drain(() => freq))).ToList();
        t.True(CadenceRules.Severity(gRep) is null, $"misturado: humano dilui o conversor (Cv {gRep.CvPercent:F0}%)");
        t.Eq(CadenceRules.Severity(per.Single(p => p.Key == "VID_2508&PID_0032").Item2), Severity.High, "o conversor sozinho: high");
        using (var ctx = new ScanContext { Policy = Policy.BuiltIn(), NowUtc = DateTime.UtcNow })
        {
            var f = InputCheck.RegularityFinding(ctx, gRep, per);
            t.True(f is not null && f.Severity == Severity.High, "INPUT_REGULARITY sai pelo aparelho");
            t.Eq(f!.Data!["dispositivo"], (object)"VID_2508&PID_0032", "data.dispositivo = chave do conversor");
            t.Eq(f.Data["aparelhos_analisados"], (object)2, "data.aparelhos_analisados");
            t.Eq(f.Data["amostras"], (object)300, "dados do relatorio escolhido");
            t.True(new[] { "amostras", "intervalo_medio_ms", "desvio_ms", "cv_pct", "maior_pausa_ms" }.All(f.Data.ContainsKey), "5 campos de sempre");
            t.True(InputCheck.RegularityFinding(ctx, gRep, Array.Empty<(string, CadenceReport)>()) is null, "sem os aparelhos: como antes, nada");

            // Um aparelho so: mesma severidade e mesmos dados do caminho antigo (so o misturado).
            var casos = new Dictionary<string, long[]>
            {
                ["metro"] = Enumerable.Range(0, 300).Select(i => i * 6000L).ToArray(),
                ["quase"] = Enumerable.Range(0, 300).Select(i => i / 2 * 13000L + (i % 2) * 6000L).ToArray(),
                ["humano"] = Humano(),
                ["lento"] = Enumerable.Range(0, 300).Select(i => i * 500_000L).ToArray(),
            };
            foreach (var (nome, stamps) in casos)
            {
                var g = new CadenceStats();
                var d = new CadenceStats();
                foreach (var s in stamps) { g.Record(s, 2, 0); d.Record(s, 2, 0); }
                var gr = g.Drain(() => freq);
                var dr = d.Drain(() => freq);
                var antigo = InputCheck.RegularityFinding(ctx, gr, Array.Empty<(string, CadenceReport)>());
                var novo = InputCheck.RegularityFinding(ctx, gr, new List<(string, CadenceReport)> { ("VID_1&PID_1", dr) });
                t.Eq(novo?.Severity, antigo?.Severity, $"{nome}: severidade igual a do caminho antigo");
                t.Eq(novo?.Detail, antigo?.Detail, $"{nome}: detail igual");
                if (antigo is not null)
                    t.True(new[] { "amostras", "intervalo_medio_ms", "desvio_ms", "cv_pct", "maior_pausa_ms" }
                        .All(k => Equals(novo!.Data![k], antigo.Data![k])), $"{nome}: os 5 campos iguais");
            }
        }

        using (var mon = new InputMonitor { GamePid = pid })
        {
            var t0 = Stopwatch.GetTimestamp();
            for (var k = 0; k < 6; k++)
            for (var i = 0; i < 5; i++)
                mon.SimulateRaw(0, $"VID_00{k}0&PID_000{k}", "", 1, 0, 0, false, Ms(t0, k * 100 + i), win);
            mon.DrainRaw();
            var porAparelho = mon.DrainCadencePerDevice();
            t.Eq(porAparelho.Count, CadenceRules.MaxDevices, "so 4 aparelhos com cadencia propria");
            t.Eq(mon.LastCadenceOverflow, 2, "excedentes = 2");
            t.Eq(mon.DrainCadence().Samples, 30, "a misturada continua com todos os movimentos");
            t.Eq(mon.DrainCadencePerDevice().Count, 0, "drain zera");
            t.Eq(mon.LastCadenceOverflow, 0, "excedentes zerados");
        }
        var pick = CadenceRules.Pick(Array.Empty<(string, CadenceReport)>());
        t.True(pick.Severity is null && pick.Device == CadenceRules.Mixed, "sem candidatos: nada");
    }

    private static long[] Humano()
    {
        var seed = 12345;
        long h = 0;
        var list = new List<long>();
        for (var i = 0; i < 400; i++)
        {
            seed = (seed * 1103515245 + 12345) & 0x7fffffff;
            h += (1 + seed % 30) * 1000L;
            list.Add(h);
        }
        return list.ToArray();
    }

    // ------------------------------------------------------------- (5) contexto de polling e de passo
    private static void Context(T t)
    {
        t.Group("R18 raw: contexto do INPUT_REGULARITY (so dados novos)");
        const long freq = 1_000_000;
        var rnd = new Random(7);
        var usb = new CadenceStats();
        for (var i = 0; i < 600; i++)
            usb.Record(i * 2000L + rnd.Next(-100, 101), (short)rnd.Next(-20, 21), (short)rnd.Next(-20, 21));
        var u = usb.Drain(() => freq).Context!;
        t.True(u.BateComPollingUsb, "2 ms com jitter: bate com polling USB");
        // Com jitter a mediana anda uns microssegundos (1000/1,996 = 501): o estimado fica a ±1 Hz do nominal.
        t.True(Math.Abs(u.PollingHzEstimado - 500) <= 1, $"~500 Hz com jitter ({u.PollingHzEstimado})");
        var exato = new CadenceStats();
        for (var i = 0; i < 600; i++) exato.Record(i * 2000L, 1, 1);
        t.Eq(exato.Drain(() => freq).Context!.PollingHzEstimado, 500, "500 Hz sem jitter");
        t.True(u.DeltaRepetidoPct < 10, $"passo aleatorio quase nunca repete ({u.DeltaRepetidoPct}%)");
        t.True(u.MaiorTrechoContinuoMs > 1000, "trecho continuo longo");

        var macro = new CadenceStats();
        for (var i = 0; i < 600; i++) macro.Record(i * 6300L, 0, 3);
        var mrep = macro.Drain(() => freq);
        var m = mrep.Context!;
        t.False(m.BateComPollingUsb, "6,3 ms nao e polling USB");
        t.True(m.DeltaRepetidoPct >= 99, $"passo (0,+3) sempre igual ({m.DeltaRepetidoPct}%)");
        t.True(m.DeltaVerticalFixoPct >= 99, $"puxada vertical fixa ({m.DeltaVerticalFixoPct}%)");
        t.Eq(CadenceRules.Severity(mrep), Severity.High, "a nota continua vindo so do tempo");

        // Regressao: a severidade dos relatorios ja testados nao muda com os dados novos.
        foreach (var stamps in new[]
                 {
                     Enumerable.Range(0, 300).Select(i => i * 6000L).ToArray(),
                     Enumerable.Range(0, 300).Select(i => i / 2 * 13000L + (i % 2) * 6000L).ToArray(),
                     Humano(),
                     Enumerable.Range(0, 300).Select(i => i * 500_000L).ToArray(),
                 })
        {
            var s = new CadenceStats();
            foreach (var x in stamps) s.Record(x, 5, 5);
            t.Eq(CadenceRules.Severity(s.Drain(() => freq)), CadenceRules.Severity(CadenceStats.Analyze(stamps, freq)), "severidade igual com e sem contexto");
        }

        var vazio = CadenceStats.Context(Array.Empty<long>(), Array.Empty<short>(), Array.Empty<short>(), freq);
        t.Eq(vazio, new CadenceContext(0, false, 0, 0, 0), "vazio: zeros");
        t.Eq(CadenceStats.Context(new long[] { 5 }, new short[] { 1 }, new short[] { 1 }, freq), new CadenceContext(0, false, 0, 0, 0), "1 instante: zeros");
        t.Eq(CadenceStats.Context(new long[] { 5, 9 }, null!, null!, freq).DeltaRepetidoPct, 0d, "sem deltas: sem excecao");
        t.True(CadenceStats.Analyze(new long[] { 1, 2, 3 }, 1000).Context is null, "Analyze puro nao inventa contexto");
    }

    // ------------------------------------------------------------- (6) simultaneidade em janelas de 250 ms
    private static void Windows(T t, IntPtr win, int pid)
    {
        t.Group("R18 raw: INPUT_SECOND_DEVICE com janelas de 250 ms (so dados novos)");
        var pol = Policy.BuiltIn().Signatures.Devices;
        Signature? Match(string key) => SignatureMatcher.BestMatch(new[] { key }, pol);

        var log = new InputActivityLog();
        for (long s = 0; s <= 5000; s += 8) { log.Record("VID_046D&PID_C08B", "", true, 1); log.RecordPointer("VID_046D&PID_C08B", s, 1000); }
        for (long s = 6000; s <= 10000; s += 8) { log.Record("VID_045E&PID_00B5", "", true, 1); log.RecordPointer("VID_045E&PID_00B5", s, 1000); }
        var tr = log.Drain();
        var (com, sim) = log.DrainWindows();
        t.Eq(sim, 0L, "trocou de mouse no meio: nenhuma janela simultanea");
        t.True(com > 0, $"janelas com movimento ({com})");
        t.Eq(HardwareInputRules.Severity(tr, Match), Severity.Low, "severidade igual a de hoje (low)");
        t.Eq(log.DrainWindows(), (0L, 0L), "DrainWindows zera");

        var both = new InputActivityLog();
        for (long s = 0; s < 2000; s += 8)
        {
            both.Record("A", "", true, 1); both.RecordPointer("A", s, 1000);
            both.Record("B", "", true, 1); both.RecordPointer("B", s + 4, 1000);
        }
        both.Drain();
        var (com2, sim2) = both.DrainWindows();
        t.True(com2 > 0 && sim2 == com2, $"intercalados a cada 4 ms: toda janela e simultanea ({sim2}/{com2})");

        var desc = HardwareInputRules.DescribeEvents(new List<DeviceTraffic>
        {
            new("VID_2508&PID_0032", "", 44, 0),
            new("VID_258A&PID_002A", "", 815, 0) { ButtonEvents = 3 },
            new("TECLADO", "", 0, 900),
        });
        t.Eq(desc, "VID_258A&PID_002A:812 mov/3 cliques; VID_2508&PID_0032:44 mov", "eventos por aparelho, do maior para o menor");

        t.Eq(HardwareInputRules.DeviceType(@"\\?\HID#{00001124-0000-1000-8000-00805f9b34fb}_VID&0002046d_PID&b015#9&1#{4d1e55b2}"), "bluetooth", "HID classico por Bluetooth");
        t.Eq(HardwareInputRules.DeviceType(@"\\?\HID#VID_046D&PID_C08B&MI_00#7&1#{378de44c}"), "usb", "USB");
        t.Eq(HardwareInputRules.DeviceType(@"\\?\HID#ELAN0501&Col01#5&1#{378de44c}"), "touchpad", "HID sem VID (I2C) = touchpad");
        t.Eq(HardwareInputRules.DeviceType(@"\\?\ROOT#RDP_MOU#0000#{378de44c}"), "desconhecido", "RDP");
        t.Eq(HardwareInputRules.DeviceType(""), "desconhecido", "sem caminho");

        using (var mon = new InputMonitor { GamePid = pid })
        {
            var t0 = Stopwatch.GetTimestamp();
            for (var i = 0; i < 100; i++) mon.SimulateRaw(1, "VID_1", "", 0, 0, 0, false, Ms(t0, i * 4), win);
            for (var i = 0; i < 100; i++) mon.SimulateRaw(1, "VID_2", "", 0, 0, 0, false, Ms(t0, i * 4 + 2), win);
            mon.DrainRaw();
            mon.Activity.Drain();
            t.Eq(mon.Activity.DrainWindows(), (0L, 0L), "teclado nunca abre janela");
        }
    }

    // ------------------------------------------------------------- (7) INPUT_DEVICE_CLONE
    private static void Clones(T t, IntPtr win, int pid)
    {
        t.Group("R18 raw: mesmo VID/PID em duas unidades fisicas (INPUT_DEVICE_CLONE)");
        t.Eq(FindingCodes.InputDeviceClone, "INPUT_DEVICE_CLONE", "codigo novo");
        t.Eq(DeviceClasses.InterfacePathToInstanceId(@"\\?\HID#VID_046D&PID_C08B&MI_01&Col01#7&1fd9b0d&0&0000#{378de44c-56ef-11d1-bc8c-00a0c91405dd}"),
            @"HID\VID_046D&PID_C08B&MI_01&COL01\7&1FD9B0D&0&0000", "caminho de interface -> instance id");
        t.True(DeviceClasses.IsVidPidKey("VID_046D&PID_C08B") && !DeviceClasses.IsVidPidKey("ELAN0501") && !DeviceClasses.IsVidPidKey("VEN_10EE&DEV_0666"),
            "so chave VID/PID resolve unidade");

        const string key = "VID_046D&PID_C08B";
        var sep = new InputActivityLog();
        for (long s = 0; s < 1000; s += 8) { sep.Record(key, "", true, 1); sep.RecordPointer(key, s, 1000, "U1"); }
        for (long s = 2000; s < 3000; s += 8) { sep.Record(key, "", true, 1); sep.RecordPointer(key, s, 1000, "U2"); }
        var c1 = HardwareInputRules.Clones(sep.Drain());
        t.Eq(c1.Count, 1, "2 unidades da mesma chave: 1 clone");
        t.Eq(c1[0].Units, 2, "2 unidades");
        t.Eq(HardwareInputRules.CloneSeverity(c1[0].JanelasSimultaneas), Severity.Low, "sem mexer junto: low");

        var junto = new InputActivityLog();
        for (long s = 0; s < 1000; s += 8)
        {
            junto.Record(key, "", true, 1); junto.RecordPointer(key, s, 1000, "U1");
            junto.Record(key, "", true, 1); junto.RecordPointer(key, s + 4, 1000, "U2");
        }
        var c2 = HardwareInputRules.Clones(junto.Drain());
        t.True(c2.Single().JanelasSimultaneas > 0, "as duas unidades na mesma janela de 250 ms");
        t.Eq(HardwareInputRules.CloneSeverity(c2.Single().JanelasSimultaneas), Severity.Medium, "juntas: medium (nunca high)");

        var nula = new InputActivityLog();
        for (long s = 0; s < 500; s += 8) { nula.Record(key, "", true, 1); nula.RecordPointer(key, s, 1000, null); }
        t.Eq(HardwareInputRules.Clones(nula.Drain()).Count, 0, "unidade desconhecida nunca acusa");

        var teto = new InputActivityLog();
        for (var u = 0; u < 6; u++) { teto.Record(key, "", true, 1); teto.RecordPointer(key, u * 1000, 1000, "U" + u); }
        t.Eq(teto.Drain().Single().Units, InputActivityLog.MaxUnitsPerKey, "teto de 4 unidades");

        // Pelo monitor: COL01/COL02 do mesmo mouse = mesma unidade; Arduino clonado = outra unidade.
        using (var mon = new InputMonitor { GamePid = pid, UnitOverride = (d, k) => d == new IntPtr(3) ? "ARDUINO" : "MOUSE" })
        {
            var t0 = Stopwatch.GetTimestamp();
            for (var i = 0; i < 50; i++)
            {
                mon.SimulateRaw(0, key, "", 2, 0, 0, false, Ms(t0, i * 8), win, device: new IntPtr(1));
                mon.SimulateRaw(0, key, "", 2, 0, 0, false, Ms(t0, i * 8 + 2), win, device: new IntPtr(2));
            }
            mon.DrainRaw();
            t.Eq(HardwareInputRules.Clones(mon.Activity.Drain()).Count, 0, "duas colecoes do mesmo mouse: nenhum clone");
            for (var i = 0; i < 50; i++)
            {
                mon.SimulateRaw(0, key, "", 2, 0, 0, false, Ms(t0, 1000 + i * 8), win, device: new IntPtr(1));
                mon.SimulateRaw(0, key, "", 2, 0, 0, false, Ms(t0, 1000 + i * 8 + 4), win, device: new IntPtr(3));
            }
            mon.DrainRaw();
            var tr = mon.Activity.Drain();
            var cl = HardwareInputRules.Clones(tr);
            t.Eq(cl.Count, 1, "Arduino com o VID/PID do mouse: clone");
            using var ctx = new ScanContext { Policy = Policy.BuiltIn(), NowUtc = DateTime.UtcNow };
            var f = InputCheck.CloneFindings(ctx, tr, "SuperHero").Single();
            t.Eq(f.Code, FindingCodes.InputDeviceClone, "achado INPUT_DEVICE_CLONE");
            t.Eq(f.Severity, Severity.Medium, "mexendo juntos: medium");
            t.Eq(f.Data!["chave"], (object)key, "data.chave");
            t.Eq(f.Data["unidades"], (object)2, "data.unidades");
            t.True(f.Data["janelas_simultaneas"] is long j && j > 0, "data.janelas_simultaneas");
            t.True(f.Detail.Contains("2 unidades") && f.Detail.Contains("SuperHero"), "detail");
            var pol = Policy.BuiltIn().Signatures.Devices;
            t.True(HardwareInputRules.Severity(tr, k => SignatureMatcher.BestMatch(new[] { k }, pol)) is null,
                "o INPUT_SECOND_DEVICE continua agrupando por VID/PID (1 aparelho)");
        }

        // Sem monitor e com caminho lixo: nada lanca.
        t.True(DeviceUnits.Resolve(null) is null && DeviceUnits.Resolve("") is null && DeviceUnits.Resolve("lixo") is null,
            "unidade de caminho invalido = null");
        t.True(DeviceUnits.Resolve(@"\\?\HID#VID_FFFF&PID_FFFF#0&0&0#{378de44c-56ef-11d1-bc8c-00a0c91405dd}") is null, "aparelho que nao existe = null");
        var resolvidos = 0;
        var mouses = 0;
        try
        {
            uint n = 0;
            var sz = (uint)System.Runtime.InteropServices.Marshal.SizeOf<Native.RAWINPUTDEVICELIST>();
            Native.GetRawInputDeviceList(null, ref n, sz);
            var list = new Native.RAWINPUTDEVICELIST[Math.Min(n, 64)];
            n = (uint)list.Length;
            var got = n == 0 ? 0 : (int)Native.GetRawInputDeviceList(list, ref n, sz);
            using var probe = new InputMonitor();
            var formatoOk = 0;
            foreach (var d in list.Take(Math.Max(0, got)).Where(d => d.dwType == 0))
            {
                mouses++;
                var (k, path) = probe.DeviceKeyForTest(d.hDevice);
                if (DeviceClasses.IsVidPidKey(k) && DeviceUnits.Resolve(path) is { } unit)
                {
                    resolvidos++;
                    Console.WriteLine($"   (unidade de {k}: {unit})");
                    // Fechamento do ramo: confere o formato de verdade — ContainerId "{GUID}" ou no USB "USB\VID_...".
                    var guidOk = unit.StartsWith('{') && Guid.TryParse(unit, out var g) && g != Guid.Empty && g != DeviceUnits.MachineContainer;
                    var usbOk = unit.StartsWith(@"USB\VID_", StringComparison.Ordinal) && !unit.Contains("&MI_", StringComparison.Ordinal);
                    if (guidOk || usbOk) formatoOk++;
                }
            }
            t.Eq(formatoOk, resolvidos, $"aparelhos reais: {mouses} mouses, {resolvidos} unidades, todas em formato valido ({{GUID}} ou USB\\VID_)");
            t.True(resolvidos <= mouses, "nunca mais unidades que mouses");
        }
        catch (Exception ex)
        {
            t.True(false, "resolver unidade de aparelho real lancou: " + ex.Message);
        }
    }

    // ------------------------------------------------------------- (8) saude do raw input
    private static void Health(T t, IntPtr win, int pid)
    {
        t.Group("R18 raw: saude do Raw Input (counters raw_*)");
        var t0 = Stopwatch.GetTimestamp();
        using (var mon = new InputMonitor { GamePid = pid })
        {
            for (var i = 0; i < 10; i++) mon.SimulateRaw(0, "VID_046D&PID_C08B", "", 1, 1, 0, false, Ms(t0, i), win);
            for (var i = 0; i < 3; i++) mon.SimulateRaw(0, "VID_046D&PID_C08B", "", 1, 1, 0, false, Ms(t0, 20 + i), OtherWindow);
            mon.DrainRaw();
            var h = mon.DrainHealth();
            t.Eq(h.Eventos, 13L, "raw_eventos conta tudo");
            t.Eq(h.EventosJogo, 10L, "raw_eventos_jogo so com o jogo em foco");
            t.Eq(h.SemAparelho, 0L, "nenhum sem aparelho");
            t.False(h.Registrado, "monitor parado: nao registrado");
            var z = mon.DrainHealth();
            t.Eq((z.Eventos, z.EventosJogo, z.SemAparelho, z.DescartadosFila), (0L, 0L, 0L, 0L), "DrainHealth zera");
        }

        using (var mon = new InputMonitor { GamePid = pid })
        {
            mon.SimulateRaw(0, "VID_046D&PID_C08B", "x", 5, 5, 0, false, Ms(t0, 1), win, device: IntPtr.Zero);
            mon.SimulateRaw(0, "VID_046D&PID_C08B", "x", 5, 5, 0, false, Ms(t0, 2), OtherWindow, device: IntPtr.Zero);
            mon.DrainRaw();
            t.Eq(mon.DrainHealth().SemAparelho, 1L, "hDevice 0 com o jogo em foco: raw_sem_aparelho = 1");
            t.Eq(mon.Activity.Traffic().Count, 0, "e nao entra no trafego");
            t.Eq(mon.DrainCadence().Samples, 0, "nem na cadencia");
        }

        using (var mon = new InputMonitor { GamePid = pid })
        {
            for (var i = 0; i < 20_005; i++) mon.SimulateRaw(0, "K", "", 1, 0, 0, false, i, win);
            t.True(mon.DrainHealth().DescartadosFila > 0, "fila cheia: raw_descartados_fila > 0");
            mon.DrainRaw();
        }

        using (var mon = new InputMonitor())
        {
            for (var i = 1; i <= 100; i++) mon.DeviceKeyForTest(new IntPtr(0x7000_0000 + i));
            t.True(mon.DevNameCacheCount <= 64, $"cache de nomes com teto de 64 ({mon.DevNameCacheCount})");
            t.True(mon.DevNameCacheCount > 0, "cache em uso");
        }

        using (var ctx = new ScanContext { Policy = Policy.BuiltIn(), NowUtc = DateTime.UtcNow })
        {
            new InputCheck(null).Run(ctx).ToList();
            t.False(ctx.Stats.Keys.Any(k => k.StartsWith("raw_")), "sem monitor: nenhum counter raw_* e nenhum erro");
        }
    }
}
