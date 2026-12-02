using HidraAC.Core;

/// <summary>Rodada 8: informacoes completas do PC (v1.5).</summary>
internal static class R8Tests
{
    public static void Run(T t)
    {
        t.Group("v1.5: informacoes completas do PC");
        const string vdf = """
        "users"
        {
            "76561198000000001"
            {
                "AccountName"		"conta_um"
                "PersonaName"		"DEFEAT \"o brabo\""
                "RememberPassword"		"1"
                "MostRecent"		"1"
                "Timestamp"		"1764645000"
            }
            "76561198000000002"
            {
                "AccountName"		"conta_dois"
                "Timestamp"		"0"
            }
        }
        """;
        var users = PcInfoV15.ParseLoginUsers(vdf);
        t.Eq(users.Count, 2, "loginusers.vdf: 2 contas");
        t.Eq((users[0].Id, users[0].Name, users[0].LastLogin), ("76561198000000001", "DEFEAT \"o brabo\"", "2025-12-02T03:10:00Z"), "SteamID64, PersonaName (com aspas) e ultimo login");
        t.Eq((users[1].Name, users[1].LastLogin), ("conta_dois", (string?)null), "sem PersonaName usa AccountName; timestamp 0 = sem data");
        t.Eq(PcInfoV15.ParseLoginUsers("lixo { } \"x\"").Count, 0, "vdf ruim = vazio");

        t.True(PcInfoV15.IsVpnAdapter("Ethernet 2", "TAP-Windows Adapter V9"), "TAP");
        t.True(PcInfoV15.IsVpnAdapter("NordLynx", "NordLynx Tunnel"), "NordLynx");
        t.True(PcInfoV15.IsVpnAdapter("CloudflareWARP", "Cloudflare WARP Interface Tunnel"), "Cloudflare WARP");
        t.True(PcInfoV15.IsVpnAdapter("Radmin VPN", "Famatech Radmin VPN Ethernet Adapter"), "Radmin");
        t.True(PcInfoV15.IsVpnAdapter("ZeroTier One [abc]", "ZeroTier Virtual Port"), "ZeroTier");
        t.True(PcInfoV15.IsVpnAdapter("wg0", "WireGuard Tunnel"), "WireGuard");
        t.True(PcInfoV15.IsVpnAdapter("x", "Wintun Userspace Tunnel"), "Wintun");
        t.False(PcInfoV15.IsVpnAdapter("Wi-Fi", "Realtek 8821CE Wireless LAN 802.11ac PCI-E NIC"), "Wi-Fi comum");
        t.False(PcInfoV15.IsVpnAdapter("vEthernet (Default Switch)", "Hyper-V Virtual Ethernet Adapter"), "Hyper-V nao e VPN");

        t.Eq(PcInfoV15.ParseWmiDate("20260728002655.000000-180"), new DateTime(2026, 7, 28, 3, 26, 55, DateTimeKind.Utc), "data WMI com fuso -180 min");
        t.Eq(PcInfoV15.ParseWmiDate("20261201202217.500000+000"), new DateTime(2026, 12, 1, 20, 22, 17, 500, DateTimeKind.Utc), "data WMI UTC com microssegundos");
        t.Eq(PcInfoV15.ParseWmiDate("20260929000000.000000+060"), new DateTime(2026, 9, 28, 23, 0, 0, DateTimeKind.Utc), "data WMI com fuso +60");
        t.Eq(PcInfoV15.ParseWmiDate("lixo"), null, "data ruim");
        t.Eq(PcInfoV15.IsoFromWmi("20260728002655.000000-180"), "2026-07-28T03:26:55Z", "ISO");

        t.Eq(PcInfoV15.GpuVendor("NVIDIA GeForce RTX 3070", "NVIDIA"), "NVIDIA", "fabricante NVIDIA");
        t.Eq(PcInfoV15.GpuVendor("AMD Radeon RX 6600", "Advanced Micro Devices, Inc."), "AMD", "fabricante AMD");
        t.Eq(PcInfoV15.GpuVendor("Intel(R) Iris(R) Xe Graphics", "Intel Corporation"), "Intel", "fabricante Intel");
        t.Eq(PcInfoV15.DiskType(4, 17), "NVMe", "NVMe pelo barramento");
        t.Eq(PcInfoV15.DiskType(4, 11), "SSD", "SSD SATA");
        t.Eq(PcInfoV15.DiskType(3, 11), "HDD", "HDD");
        t.Eq(PcInfoV15.DiskType(0, 11), null, "tipo desconhecido omitido");
        t.Eq(PcInfoV15.RoundGb1(8UL * 1024 * 1024 * 1024), 8.0, "8 GB de VRAM");

        var now = new DateTime(2026, 12, 2, 12, 0, 0, DateTimeKind.Utc);
        t.True(PcInfoSchedule.Due(null, now, TimeSpan.FromMinutes(10)), "pc no 1o sinal");
        t.False(PcInfoSchedule.Due(now.AddMinutes(-9), now, TimeSpan.FromMinutes(10)), "nao em todo sinal");
        t.True(PcInfoSchedule.Due(now.AddMinutes(-10), now, TimeSpan.FromMinutes(10)), "de novo a cada 10 min");

        var pc = new PcInfo
        {
            Os = "Windows 11 Pro", Edition = "Professional 24H2", Build = "26100.2605", InstallDate = "2026-01-01T00:00:00Z",
            SystemModel = "Dell Inc. Inspiron 15 3520", CpuCores = 10, CpuThreads = 12, ScanMs = 812, Vpn = false,
            Gpus = new() { new PcGpu { Name = "NVIDIA GeForce RTX 3070", Vendor = "NVIDIA", VramGb = 8, Driver = "32.0.15.6094", DriverDate = "2026-10-01" } },
            Disks = new() { new PcDisk { Model = "Samsung 980", SizeGb = 1000, Type = "NVMe" } },
            Screens = new() { new PcScreen { Name = "DELL S2721DGF", Resolution = "2560x1440", Hz = 165, Primary = true } },
            Adapters = new() { new PcAdapter { Name = "Wi-Fi", Vpn = false, Up = true } },
            Steam = new() { new PcSteam { Id = "76561198000000001", Name = "x", LastLogin = "2026-12-01T00:00:00Z" } },
            ServicesStart = new() { new PcService { Name = "SysMain", Started = "2026-12-01T23:22:30Z", State = "rodando" } },
        };
        var json = Json.Serialize(new HeartbeatRequest { Seq = 1, BootId = "b", Pc = pc });
        foreach (var piece in new[]
                 {
                     "\"edition\":\"Professional 24H2\"", "\"install_date\":\"2026-01-01T00:00:00Z\"", "\"system_model\":\"Dell Inc. Inspiron 15 3520\"",
                     "\"cpu_cores\":10", "\"cpu_threads\":12", "\"gpus\":[{\"name\":\"NVIDIA GeForce RTX 3070\",\"vendor\":\"NVIDIA\",\"vram_gb\":8,\"driver\":\"32.0.15.6094\",\"driver_date\":\"2026-10-01\"}]",
                     "\"disks\":[{\"model\":\"Samsung 980\",\"size_gb\":1000,\"type\":\"NVMe\"}]",
                     "\"screens\":[{\"name\":\"DELL S2721DGF\",\"resolution\":\"2560x1440\",\"hz\":165,\"primary\":true}]",
                     "\"adapters\":[{\"name\":\"Wi-Fi\",\"vpn\":false,\"up\":true}]", "\"vpn\":false",
                     "\"steam\":[{\"id\":\"76561198000000001\",\"name\":\"x\",\"last_login\":\"2026-12-01T00:00:00Z\"}]",
                     "\"services_start\":[{\"name\":\"SysMain\",\"started\":\"2026-12-01T23:22:30Z\",\"state\":\"rodando\"}]", "\"scan_ms\":812",
                 })
            t.True(json.Contains(piece), "JSON v1.5: " + piece.Split(':')[0]);
        t.False(json.Contains("\"last_boot\""), "campo nao lido fica de fora");
        var copy = pc.Clone();
        copy.ScanMs = 1;
        t.Eq(pc.ScanMs, 812L, "copia para o sinal nao mexe no cache");

        var live = HidraAC.Platform.PcInfoCollector.Collect(false);
        t.True(live.SystemModel is not null && live.CpuThreads > 0 && live.Gpus is { Count: > 0 } && live.Disks is { Count: > 0 } && live.Screens is { Count: > 0 },
            "coleta real: modelo, CPU, GPU, discos e telas");
    }
}
