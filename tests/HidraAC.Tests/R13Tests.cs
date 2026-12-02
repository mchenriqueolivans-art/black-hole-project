using System.Text.Json;
using HidraAC;
using HidraAC.Core;
using HidraAC.Platform;

/// <summary>Rodada 13 (1.7.0, protocolo v1.9): teste de menu com cobertura, bloqueio e sem aviso ao jogador.</summary>
internal static class R13Tests
{
    public static void Run(T t)
    {
        t.Group("R13: teto de 30 s");
        t.Eq(ProbeShield.MaxSeconds, 30, "teto = 30 s");
        t.Eq(ProbeShield.Max, TimeSpan.FromSeconds(30), "Max = 30 s");
        t.False(ProbeShield.Expired(1_000, 1_000), "comecou agora: nao passou");
        t.False(ProbeShield.Expired(1_000, 30_999), "29,999 s: nao passou");
        t.True(ProbeShield.Expired(1_000, 31_000), "30 s: passou");
        t.True(ProbeShield.Expired(1_000, 500_000), "muito depois: passou");
        t.True(ProbeShield.Expired(10_000, 9_000), "relogio voltou: solta por seguranca");

        t.Group("R13: mostrar ou nao a cobertura");
        t.True(ProbeShield.CanExclude(19041, true, 0x11), "Windows 10 2004+, chamada ok, afinidade 0x11: mostra");
        t.True(ProbeShield.CanExclude(26100, true, 0x11), "Windows 11: mostra");
        t.False(ProbeShield.CanExclude(18363, true, 0x11), "Windows 10 1909: nao mostra (sairia preta no print)");
        t.False(ProbeShield.CanExclude(26100, false, 0x11), "chamada falhou: nao mostra");
        t.False(ProbeShield.CanExclude(26100, true, 0x01), "afinidade lida = WDA_MONITOR: nao mostra");
        t.False(ProbeShield.CanExclude(26100, true, 0), "afinidade lida = 0: nao mostra");
        t.True(ProbeShield.KeepCover(100, 100, false), "jogo em primeiro plano: cobertura fica");
        t.False(ProbeShield.KeepCover(200, 100, false), "outro programa na frente: cobertura sai");
        t.False(ProbeShield.KeepCover(100, 100, true), "jogo minimizou (tela cheia exclusiva): cobertura sai");
        t.False(ProbeShield.KeepCover(0, 0, false), "sem jogo: cobertura sai");

        t.Group("R13: status da cobertura e do bloqueio");
        t.Eq(ProbeShield.CoverStatus(true, false), "mostrada", "mostrada o teste todo");
        t.Eq(ProbeShield.CoverStatus(true, true), "desligada", "apareceu e saiu no meio");
        t.Eq(ProbeShield.CoverStatus(false, false), "sem_cobertura", "nao apareceu");
        t.Eq(ProbeShield.CoverStatus(false, true), "sem_cobertura", "nao apareceu (dropped sem shown)");
        t.Eq(ProbeShield.BlockStatus(true, false), "ativo", "bloqueado o teste todo");
        t.Eq(ProbeShield.BlockStatus(true, true), "teto_30s", "teto soltou antes do fim");
        t.Eq(ProbeShield.BlockStatus(false, false), "sem_bloqueio", "BlockInput falhou");

        t.Group("R13: campo cobertura no MENU_PROBE");
        var keys = new[] { new KeyProbe("Insert", new(), new(), 0.5, 0.1), KeyProbe.Skipped("Home") };
        var f = MenuProbeRules.BuildFinding(keys, "Jogo", DateTime.UtcNow, ProbeShield.CoverShown, ProbeShield.BlockActive);
        t.Eq(f.Data?["cobertura"], (object)"mostrada", "data.cobertura");
        t.Eq(f.Data?["bloqueio"], (object)"ativo", "data.bloqueio");
        using (var doc = JsonDocument.Parse(Json.Serialize(f)))
        {
            var data = doc.RootElement.GetProperty("data");
            t.Eq(data.GetProperty("cobertura").GetString(), "mostrada", "JSON: data.cobertura");
            t.Eq(data.GetProperty("bloqueio").GetString(), "ativo", "JSON: data.bloqueio");
            t.Eq(data.GetProperty("keys").GetArrayLength(), 2, "JSON: keys continua igual");
        }
        var dropped = MenuProbeRules.BuildFinding(keys, null, DateTime.UtcNow, ProbeShield.CoverDropped, ProbeShield.BlockNone);
        t.Eq(dropped.Data?["cobertura"], (object)"desligada", "data.cobertura desligada");
        t.Eq(dropped.Data?["bloqueio"], (object)"sem_bloqueio", "data.bloqueio sem_bloqueio");
        var old = MenuProbeRules.Data(keys);
        t.False(old.ContainsKey("cobertura") || old.ContainsKey("bloqueio"), "sem informar: campos fora (compativel)");
        t.Eq(MenuProbeRules.Note("Insert"), "teste-menu: Insert", "nota do print por tecla continua igual");

        t.Group("R13: jogador nao e avisado");
        t.True(typeof(Agent).GetEvent("Notice") is null, "Agent nao tem mais o aviso \"A organizacao fez um teste de menu\"");

        t.Group("R13: bloqueio, teclas e desbloqueio na MESMA thread");
        var oldKill = InputLock.KillProcess;
        var kills = 0;
        InputLock.KillProcess = () => Interlocked.Increment(ref kills);
        try
        {
            var calls = new List<(bool Block, int Thread)>();
            bool Fake(bool b)
            {
                lock (calls) calls.Add((b, Environment.CurrentManagedThreadId));
                return true;
            }
            var lk = InputLock.Start(Fake);
            t.True(lk.Blocked && lk.EverBlocked, "bloqueou");
            var tapThread = 0;
            lk.Invoke(() => tapThread = Environment.CurrentManagedThreadId);
            t.True(tapThread != 0 && tapThread == lk.ThreadId, "tecla roda na thread do bloqueio");
            t.True(tapThread != Environment.CurrentManagedThreadId, "nao roda na thread de quem pediu");
            lk.Dispose();
            t.False(lk.Blocked, "Dispose soltou");
            t.False(lk.Capped, "sem teto");
            lock (calls)
            {
                t.True(calls.Count == 2 && calls[0].Block && !calls[1].Block, "BlockInput(true) e depois BlockInput(false)");
                t.True(calls.All(c => c.Thread == tapThread), "block, tecla e unblock na mesma thread");
            }
            lk.Dispose();
            lock (calls) t.Eq(calls.Count, 2, "Dispose 2x nao chama de novo");
            var ran = false;
            lk.Invoke(() => ran = true);
            t.True(ran, "depois de fechado: roda aqui mesmo (sem travar)");

            // Teto: solta sozinho na propria thread, mesmo sem ninguem chamar Release/Dispose.
            var capCalls = new List<(bool Block, int Thread)>();
            var capLock = InputLock.Start(b => { lock (capCalls) capCalls.Add((b, Environment.CurrentManagedThreadId)); return true; }, TimeSpan.FromMilliseconds(300));
            Thread.Sleep(900);
            t.False(capLock.Blocked, "teto soltou sozinho");
            t.True(capLock.Capped, "Capped = true");
            lock (capCalls) t.True(capCalls.Count == 2 && !capCalls[1].Block && capCalls[1].Thread == capCalls[0].Thread, "teto soltou na thread que bloqueou");
            t.Eq(ProbeShield.BlockStatus(capLock.EverBlocked, capLock.Capped), "teto_30s", "status teto_30s");
            capLock.Dispose();

            // BlockInput falhou (sem admin): segue sem bloqueio e as teclas continuam saindo.
            var noAdmin = InputLock.Start(_ => false);
            t.False(noAdmin.Blocked || noAdmin.EverBlocked, "sem admin: nao bloqueou");
            var ran2 = false;
            noAdmin.Invoke(() => ran2 = true);
            t.True(ran2, "sem admin: tecla sai mesmo assim");
            t.Eq(ProbeShield.BlockStatus(noAdmin.EverBlocked, noAdmin.Capped), "sem_bloqueio", "status sem_bloqueio");
            noAdmin.Dispose();

            // BlockInput lancou excecao: nao derruba nada.
            var thrower = InputLock.Start(_ => throw new InvalidOperationException("x"));
            t.False(thrower.Blocked, "BlockInput com erro: sem bloqueio");
            thrower.Dispose();

            // Erro na tecla volta para quem pediu e o bloqueio continua soltando.
            var errLock = InputLock.Start(_ => true);
            var threw = false;
            try { errLock.Invoke(() => throw new InvalidOperationException("tecla")); }
            catch (InvalidOperationException) { threw = true; }
            t.True(threw, "erro da tecla chega em quem pediu");
            errLock.Dispose();
            t.False(errLock.Blocked, "erro na tecla: ainda solta no Dispose");

            Thread.Sleep(3600); // passa do vigia (teto 300 ms + 3 s) do capLock
            t.Eq(kills, 0, "vigia nao encerrou o processo (tudo soltou)");
        }
        finally
        {
            InputLock.KillProcess = oldKill;
        }

        t.Group("R13: vigia encerra se a thread do bloqueio travar");
        var oldKill2 = InputLock.KillProcess;
        var killed = new ManualResetEventSlim(false);
        InputLock.KillProcess = () => killed.Set();
        try
        {
            var stuck = InputLock.Start(_ => true, TimeSpan.FromMilliseconds(100));
            var gate = new ManualResetEventSlim(false);
            // Prende a thread do bloqueio (simula SendInput travado): o laco nao consegue soltar no teto.
            ThreadPool.QueueUserWorkItem(_ => { try { stuck.Invoke(() => gate.Wait(), TimeSpan.FromSeconds(10)); } catch { /* ignora */ } });
            t.True(killed.Wait(TimeSpan.FromSeconds(6)), "teto + 3 s com a thread presa: encerra o processo");
            gate.Set();
            stuck.Dispose();
        }
        finally
        {
            InputLock.KillProcess = oldKill2;
        }

        t.Group("R13: janelas do proprio Hidra nao contam");
        var own = Environment.ProcessId;
        t.False(MenuProber.Snapshot(own).Any(w => w.Pid == own), "Snapshot sem janelas do Hidra");
        var cache = new Dictionary<int, (string Path, string Sig)>();
        var s1 = MenuProber.Snapshot(own, cache);
        t.True(s1.Count == 0 || cache.Count > 0, "cache de assinatura e preenchido e reaproveitavel");
    }
}
