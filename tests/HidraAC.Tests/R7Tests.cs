using HidraAC.Core;

/// <summary>Rodada 7: protocolo v1.4.</summary>
internal static class R7Tests
{
    public static void Run(T t)
    {
        t.Group("v1.4: pc no 1o sinal e paused");
        t.Eq(PcInfoRules.CleanOs("Microsoft Windows 11 Pro"), "Windows 11 Pro", "tira 'Microsoft '");
        t.Eq(PcInfoRules.CleanOs(""), null, "vazio = omitido");
        t.Eq(PcInfoRules.JoinNonEmpty(new[] { "NVIDIA RTX 4070", null, " ", "NVIDIA RTX 4070", "Intel UHD" }), "NVIDIA RTX 4070 + Intel UHD", "GPUs sem repetir");
        t.Eq(PcInfoRules.RoundGb(34_359_738_368UL, binary: true), 32, "RAM 32 GiB");
        t.Eq(PcInfoRules.RoundGb(1_000_204_886_016UL, binary: false), 1000, "disco 1000 GB");
        var hb = new HeartbeatRequest { Seq = 1, BootId = "b", Pc = new PcInfo { Os = "Windows 11 Pro", RamGb = 32, Monitors = 2, WindowsUserIsAdmin = true } };
        var json = Json.Serialize(hb);
        t.True(json.Contains("\"pc\":{\"os\":\"Windows 11 Pro\",\"ram_gb\":32,\"monitors\":2,\"windows_user_is_admin\":true}"), "pc no sinal, so o que foi lido");
        t.False(Json.Serialize(new HeartbeatRequest()).Contains("\"pc\""), "sinais seguintes sem pc");
        t.Eq(Json.Deserialize<HeartbeatResponse>("""{"ok":true,"paused":true}""")!.Paused, true, "paused=true lido");
        t.Eq(Json.Deserialize<HeartbeatResponse>("""{"ok":true}""")!.Paused, null, "sem paused = segue normal");
        t.Group("v1.4: data estruturado nos achados");
        var f = Finding.Create("PROCESS_MATCH", "high", "Cheat Engine", "cheatengine.exe (pid 4)")
            .With(("processo", "cheatengine.exe"), ("pid", 4), ("caminho", null), ("assinante", ""), ("titulo", new string('x', 400)), ("elevado", true));
        t.Eq(f.Data!.Keys.OrderBy(k => k).ToList(), new List<string> { "elevado", "pid", "processo", "titulo" }, "nulo/vazio nao entra");
        t.Eq(((string)f.Data["titulo"]).Length, 300, "texto ate 300");
        var many = Finding.Create("X", "low", "l", "d");
        for (var i = 0; i < 30; i++) many.With(("k" + i, i));
        t.Eq(many.Data!.Count, 20, "ate 20 chaves");
        var js = Json.Serialize(f);
        t.True(js.Contains("\"data\":{\"processo\":\"cheatengine.exe\",\"pid\":4,") && js.Contains("\"elevado\":true"), "data no JSON com numero e bool");
        t.False(Json.Serialize(Finding.Create("X", "low", "l", "d")).Contains("\"data\""), "sem data: campo omitido");
        t.Eq(f.DedupeKey, Finding.Create("PROCESS_MATCH", "high", "Cheat Engine", "cheatengine.exe (pid 4)").DedupeKey, "data nao muda a deduplicacao");
        var sys = HidraAC.Platform.Signer.Inspect(Path.Combine(Environment.SystemDirectory, "kernel32.dll"));
        t.Eq(sys.Status, "valida", "assinatura valida (Windows)");
        t.Eq(HidraAC.Platform.Signer.Inspect(Environment.ProcessPath!).Status, "nenhuma", "exe de teste: nenhuma");
        t.Eq(HidraAC.Platform.Signer.Inspect(@"C:\nao\existe.exe").Status, "nenhuma", "arquivo que nao existe: nenhuma");

        var live = HidraAC.Platform.PcInfoCollector.Collect(false);
        t.True(live.Os is not null && live.Build is not null && live.Monitors >= 1 && live.RamGb > 0, "coleta real (WMI/registro) neste PC");
    }
}
