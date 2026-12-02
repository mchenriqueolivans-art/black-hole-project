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
        var live = HidraAC.Platform.PcInfoCollector.Collect(false);
        t.True(live.Os is not null && live.Build is not null && live.Monitors >= 1 && live.RamGb > 0, "coleta real (WMI/registro) neste PC");
    }
}
