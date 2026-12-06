using System.Buffers.Binary;
using HidraAC.Checks;
using HidraAC.Core;
using HidraAC.Platform;

/// <summary>
/// App 1.17.0 (protocolo v1.19, dono 2026-12-06): as 4 fontes que a telagem concorrente usa - Uso de dados (SRUM pela
/// API do Windows), data de compilacao do PE, eventos 500/501 do Ntfs e nome aleatorio. Tudo pista; nada bane.
/// </summary>
internal static class R28QuatroFontesTests
{
    private static readonly DateTime Now = new(2026, 12, 6, 12, 0, 0, DateTimeKind.Utc);

    public static void Run(T t)
    {
        NomeAleatorio(t);
        Combinar(t);
        DataDeCompilacao(t);
        PoliticaDasDatas(t);
        PeStampMatch(t);
        Ntfs(t);
        UsoDeDados(t);
        NomeAleatorioCheck(t);
        Limpeza(t);
        Contratos(t);
        Relatorio(t);
        Revisao(t);
    }

    // ------------------------------------------------------------------ revisao independente (2026-12-06)

    /// <summary>Os 41 nomes reais de exe/dll/sys deste PC que a 1a versao da regra acusava como aleatorios.</summary>
    private static readonly string[] SiglasReais =
    {
        "bcmpciedhd63.sys", "BdeHdCfgLib.dll", "d3d10sdklayers.dll", "d3d11sdklayers.dll", "d3d12SDKLayers.dll", "EhStorPwdMgr.dll",
        "igfx11cmrt32.dll", "igfx11cmrt64.dll", "igfxcmrt32.dll", "igfxcmrt64.dll", "igfxSDKLib.dll", "IntcSdwBus.sys",
        "libmfxhw32.dll", "libmfxhw64.dll", "localkdcsvc.dll", "mfasfsrcsnk.dll", "mfmjpegdec.dll", "mfmkvsrcsnk.dll",
        "mfmp4srcsnk.dll", "MMCFxCommon.dll", "msdtcVSp1res.dll", "mspdbcmfui.dll", "MTFFuzzyDS.dll", "NDKPerfCmd.exe",
        "NETFXSBS10.exe", "nfscommgmt.dll", "NgcCtnrSvc.dll", "PkgdefMgmt.dll", "PNPXAssocPrx.dll", "rmttpmvscmgrsvr.exe",
        "SbsNclPerf.dll", "tcl9registry13.dll", "tpmvscmgrsvr.exe", "TTPGeckoCppSDK.dll", "UcmTcpciCx.sys", "uwfcfgmgmt.dll",
        "vcpkgsrvui.dll", "vfntlmless.dll", "WFDSConMgr.dll", "WFDSConMgrSvc.dll", "WMALFXGFXDSP.dll",
    };

    private static void Revisao(T t)
    {
        t.Group("Revisao: data do apphost gerado pelo SDK e stubs");
        PeStampInfo S(uint ts, string? stub = null) => new(ts, 34404, false, false, stub);
        t.False(PeStampRules.Usable(S(0x6ADA0000), Now), "exe gerado do apphost 8.0.33 (0x6ADA0000, data REAL do HidraAC.exe) nunca");
        t.False(PeStampRules.Usable(S(0x6A630000), Now), "16 bits de baixo zerados (apps Dell 0x6A630000) nunca");
        t.False(PeStampRules.Usable(S(0x693C0000), Now), "16 bits de baixo zerados (Visual Studio 0x693C0000) nunca");
        t.True(PeStampRules.Usable(S(0x6ADA0001), Now), "0x6ADA0001 (nao zerado) continua valendo");
        t.True(PeStampRules.IsCommon(0x6ADA0000) && PeStampRules.IsCommon(0x6ADA71A9) && !PeStampRules.IsCommon(TsVbr), "IsCommon");
        var pol = Policy.Parse("""{"signatures":{"pe_timestamps":[{"ts":1792671744,"label":"loader C#"},{"ts":1733412345,"label":"ok"}]}}""");
        t.Eq(pol.Signatures.PeTimestamps.Select(x => x.Label).ToList(), new List<string> { "ok" }, "politica com a data 0x6ADA0000 (1792671744): descartada");
        foreach (var (kind, marker) in new (string, byte[])[]
                 {
                     ("dotnet_host", PeStamp.StubMarkers.First(m => m.Kind == "dotnet_host").Marker),
                     ("pyinstaller", new byte[] { (byte)'M', (byte)'E', (byte)'I', 0x0c, 0x0b, 0x0a, 0x0b, 0x0e }),
                     ("autohotkey", System.Text.Encoding.Unicode.GetBytes(">AUTOHOTKEY SCRIPT<")),
                     ("autoit", System.Text.Encoding.ASCII.GetBytes("AU3!EA06")),
                     ("nsis", System.Text.Encoding.ASCII.GetBytes("NullsoftInst")),
                     ("inno", System.Text.Encoding.ASCII.GetBytes("rDlPtS")),
                     ("sfx_7z", new byte[] { (byte)'7', (byte)'z', 0xBC, 0xAF, 0x27, 0x1C }),
                     ("sfx_rar", new byte[] { (byte)'R', (byte)'a', (byte)'r', (byte)'!', 0x1A, 0x07 }),
                     ("electron", System.Text.Encoding.ASCII.GetBytes("electron.asar")),
                 })
        {
            var file = Pe(true, TsVbr).Concat(new byte[100]).Concat(marker).Concat(new byte[50]).ToArray();
            t.True(PeStamp.TryRead(file, out var st) && st.Stub == kind && !PeStampRules.Usable(st, Now), $"stub {kind}: data do stub nao vale");
        }
        t.True(PeStamp.TryRead(Pe(true, TsVbr), out var limpo) && limpo.Stub is null && PeStampRules.Usable(limpo, Now), "PE sem marca de stub: vale");
        var fr = new FileReport { Sha256 = "a" };
        fr.SetStamp(S(TsVbr, "pyinstaller"), Now);
        t.False(Json.Serialize(fr).Contains("pe_ts"), "stub: pe_ts nao vai ao site");
        var hidraExe = Path.Combine(AppContext.BaseDirectory, "HidraAC.Tests.exe");
        if (File.Exists(hidraExe) && PeStamp.TryRead(File.ReadAllBytes(hidraExe), out var real))
            t.True(real.Stub == "dotnet_host" && !PeStampRules.Usable(real, DateTime.UtcNow), $"exe .NET de verdade deste build (0x{real.Ts:X8}): host .NET, nunca vale");

        t.Group("Revisao: 501 antigos com o mesmo id nao viram apagamento");
        var ids = new Dictionary<string, ulong?>(StringComparer.OrdinalIgnoreCase) { ["C:"] = 0xB };
        var idx = new[] { 70.0, 40.0, 10.0 }.Select(h => EventInfo.Parse(Xml(501, Ago(h), "SearchIndexer.", "C:", "0xa"))).ToList();
        var r3 = EventRules.NtfsJournal(idx, ids, Now, out var ign3);
        t.True(r3.Count <= 1, "3 x 501 do SearchIndexer com id A e diario atual B: no maximo 1 achado");
        t.True(r3.Count == 1 && (int)r3[0].Data!["horas"] == 10 && r3[0].Severity == Severity.Low, "o achado e o do 501 MAIS RECENTE (sistema: low)");
        t.Eq(ign3, 2, "os 501 anteriores (o diario sobreviveu a eles) contam em ntfs_ignorados");
        var terceiro = new[] { 30.0, 20.0 }.Select(h => EventInfo.Parse(Xml(501, Ago(h), "backup.exe", "C:", "0xa"))).ToList();
        var r4 = EventRules.NtfsJournal(terceiro, ids, Now, out _);
        t.True(r4.Count == 1 && r4[0].Detail.Contains(Text.ShortUtc(Now.AddHours(-20))), "programa de terceiros: so o ultimo 501 do id vira achado");
        var sobreviveu = new List<EventInfo>
        {
            EventInfo.Parse(Xml(501, Ago(30), "outro.exe", "C:", "0xa")),
            EventInfo.Parse(Xml(500, Ago(29), "System", "C:", "0xa")),
        };
        t.Eq(EventRules.NtfsJournal(sobreviveu, ids, Now, out _).Count(f => f.Code == FindingCodes.NtfsUsnDeleted), 0,
            "evento mais novo com o MESMO id (500) prova que o diario sobreviveu: 501 nao vale");
        var apagouERecriou = new List<EventInfo>
        {
            EventInfo.Parse(Xml(501, Ago(5), "SearchIndexer.", "C:", "0xa")),
            EventInfo.Parse(Xml(501, Finding.FormatUtc(Now.AddHours(-2)), "limpador.exe", "C:", "0xa")),
            EventInfo.Parse(Xml(500, Finding.FormatUtc(Now.AddHours(-2).AddMinutes(1)), "limpador.exe", "C:", "0xb")),
        };
        var r5 = EventRules.NtfsJournal(apagouERecriou, ids, Now, out _).Where(f => f.Code == FindingCodes.NtfsUsnDeleted).ToList();
        t.True(r5.Count == 1 && (string)r5[0].Data!["processo"] == "limpador.exe" && (string)r5[0].Data!["recriado_por"] == "limpador.exe",
            "501 seguido de 500 com id novo: atribuido ao 501 mais proximo (limpador), nao ao SearchIndexer");

        t.Group("Revisao: existencia com tres respostas");
        t.Eq(ExistenceRules.FromError(ExistenceRules.ErrorAccessDenied, true, true), null, "acesso negado: desconhecido (nao e apagado)");
        t.Eq(ExistenceRules.FromError(ExistenceRules.ErrorFileNotFound, true, true), false, "nao encontrado e a pasta existe: apagado");
        t.Eq(ExistenceRules.FromError(ExistenceRules.ErrorFileNotFound, false, null), null, "nao encontrado sem saber da pasta: desconhecido");
        t.Eq(ExistenceRules.FromError(ExistenceRules.ErrorPathNotFound, true, false), false, "pasta inteira sumiu na unidade do Windows: apagado");
        t.Eq(ExistenceRules.FromError(ExistenceRules.ErrorPathNotFound, false, false), null,
            "pasta nao existe em OUTRA unidade (HarddiskVolumeN pode ter mudado de letra): desconhecido");
        t.Eq(ExistenceRules.FromError(ExistenceRules.ErrorSharingViolation, false, null), true, "arquivo em uso: existe");
        t.Eq(ExistenceRules.FromError(21, false, null), null, "unidade nao pronta: desconhecido");
        t.True(ExistenceRules.IsOtherProfile(@"C:\Users\Irmao\AppData\Roaming\Spotify\Spotify.exe", @"C:\Users\Jogador"), "perfil de outra conta");
        t.False(ExistenceRules.IsOtherProfile(@"C:\Users\Jogador\Downloads\a.exe", @"C:\Users\Jogador\"), "perfil atual");
        t.False(ExistenceRules.IsOtherProfile(@"C:\Users\Public\a.exe", @"C:\Users\Jogador"), "Public nao e outra conta");
        t.False(ExistenceRules.IsOtherProfile(@"D:\Jogos\a.exe", @"C:\Users\Jogador"), "fora de Users");
        t.Eq(FileProbe.Exists(Path.Combine(AppContext.BaseDirectory, "HidraAC.Tests.dll")), true, "FileProbe: arquivo que existe");
        t.Eq(FileProbe.Exists(Path.Combine(AppContext.BaseDirectory, "nao-existe-" + Guid.NewGuid().ToString("N") + ".exe")), false,
            "FileProbe: arquivo que nao existe numa pasta que existe");
        t.Eq(FileProbe.Exists("Microsoft.WindowsStore_8wekyb3d8bbwe"), null, "FileProbe: id que nao e caminho");

        const long Mb = 1024 * 1024;
        var policy = Policy.Parse("{}");
        var apps = new List<NetUsageApp>
        {
            App(@"C:\Users\Irmao\AppData\Roaming\Spotify\Spotify.exe", "Spotify.exe", 80 * Mb, "24h", b24: 80 * Mb),
            App(@"E:\Jogos\Launcher\x.exe", "x.exe", 80 * Mb, "24h", b24: 80 * Mb),
        };
        var semAcesso = new DataUsageCheck(_ => new NetUsageReader.Snapshot(apps, 1, 5, null, Now), _ => null);
        using (var ctxA = new ScanContext { Policy = policy, NowUtc = Now })
            t.Eq(semAcesso.Run(ctxA).Count(), 0, "existencia desconhecida (sem acesso/outra conta/unidade trocada): nenhum DATA_USAGE_GONE");

        t.Group("Revisao: leitura do Uso de dados que falhou");
        var lento = new DataUsageCheck(_ => new NetUsageReader.Snapshot(new(), 0, 5000, "consulta demorou", Now));
        using (var ctxL = new ScanContext { Policy = policy, NowUtc = Now })
        {
            lento.Run(ctxL).ToList();
            t.True(!ctxL.Stats.ContainsKey("data_usage_apps") && (string)ctxL.Stats["data_usage_erro"] == "consulta demorou",
                "tempo/lentidao: sem data_usage_apps (nao vira EVIDENCE_GAP), so o erro");
            t.False(EvidenceRules.Collect(ctxL.Stats).Any(e => e.Nome == "uso_de_dados"), "cobertura: uso_de_dados nao consultada (nao e 'parada')");
        }
        var boa = new NetUsageReader.Snapshot(apps, 1, 900, null, Now.AddMinutes(-15));
        var falha = new NetUsageReader.Snapshot(new(), 0, 10000, "tempo esgotado", Now);
        t.True(NetUsageReader.IsFailed(falha) && NetUsageReader.IsTransientFailure(falha) && !NetUsageReader.IsFailed(boa), "IsFailed / IsTransientFailure");
        var fb = NetUsageReader.Fallback(boa, falha, Now);
        t.True(fb.Apps.Count == 2 && fb.Error == "tempo esgotado" && fb.ReadAtUtc == boa.ReadAtUtc, "falha devolve a ultima leitura boa (com o erro anotado)");
        t.True(ReferenceEquals(NetUsageReader.Fallback(boa with { ReadAtUtc = Now.AddHours(-2) }, falha, Now), falha), "leitura boa velha demais: devolve a falha");
        t.True(ReferenceEquals(NetUsageReader.Fallback(null, falha, Now), falha), "sem leitura boa: a falha");
        t.False(NetUsageReader.IsTransientFailure(new NetUsageReader.Snapshot(new(), 0, 3, "api ausente", Now)), "api ausente nao e passageiro (continua gravando 0)");

        t.Group("Revisao: nome aleatorio - siglas de software e pistas de contexto");
        var falsos = SiglasReais.Where(n => RandomNameRules.Evaluate(n).Random || RandomNameRules.Evaluate(n.ToLowerInvariant()).Random).ToList();
        t.True(falsos.Count == 0, "41 nomes reais com siglas (deste PC): nenhum acusado" + (falsos.Count == 0 ? "" : ": " + string.Join(", ", falsos)));
        foreach (var n in new[] { "aD2T54IRZJ0nDjkP.exe", "GlyqSiKhaWxoyZQR.exe", "glyqsikhawxoyzqr.exe" })
            t.True(RandomNameRules.Evaluate(n).Random, "cheat real continua acusado: " + n);
        var rn = RandomNameRules.Evaluate("aD2T54IRZJ0nDjkP.exe");
        t.Eq(RandomNameRules.Combine(rn, null, new[] { "apagado", "pasta_usuario" }, 0), null,
            "apagado + pasta_usuario (so contexto, ex.: Amcache antigo): nada");
        t.Eq(RandomNameRules.Combine(rn, null, new[] { "apagado", "pasta_usuario", "rodou_48h" }, 0), Severity.Low,
            "apagado + contexto + rodou_48h: low (precisa de 2 pistas independentes para medium)");
        t.Eq(RandomNameRules.Combine(rn, null, new[] { "apagado", "rodou_48h", "usou_rede" }, 2), Severity.Medium, "apagado + rodou + rede: medium");
        var cands = new List<RandomNameCheck.Candidate>
        {
            new() { Path = @"C:\Users\x\Downloads\Xk3Lm9Qp2ZrTbW7v.exe", Name = "Xk3Lm9Qp2ZrTbW7v.exe" }, // Amcache antigo, apagado
            new() { Path = @"C:\Users\Outro\Downloads\Qp2ZrTbW7vXk3Lm9.exe", Name = "Qp2ZrTbW7vXk3Lm9.exe", Ran48h = true }, // sem acesso
        };
        var rc = RandomNameCheck.Evaluate(cands, policy, Now, p => p.Contains("Outro") ? null : false, _ => "nenhuma", null, out _);
        t.True(rc.All(f => !f.Detail.Contains("Xk3Lm9Qp2ZrTbW7v")), "Amcache antigo apagado sem execucao nem rede: nada");
        t.True(rc.All(f => !((string)f.Data!["pistas"]).Contains("apagado")), "existencia desconhecida nao vira pista 'apagado'");
    }


    // ------------------------------------------------------------------ nome aleatorio

    private static readonly string[] Reais =
    {
        // dos exemplos da politica e do plano
        "SteamWebHelper", "RiotClientServices", "VALORANT-Win64-Shipping", "EpicGamesLauncher", "nvcontainer", "MicrosoftEdgeUpdate",
        "OneDriveStandaloneUpdater", "unins000", "vc_redist.x64", "msedgewebview2", "CrashReportClient", "UnityCrashHandler64",
        "BEService_x64", "EasyAntiCheat_EOS", "GoogleUpdate", "AdobeARM", "7zFM", "HidraAC-Iniciar",
        "3f2a9c1b0d4e5f60718293a4", "a3f9e0c1b2d34e5f", "0123456789abcdef0123", "{0F7E2A9B-1C3D-4E5F-8A9B-0C1D2E3F4A5B}",
        "0F7E2A9B1C3D4E5F8A9B0C1D2E3F4A5B", "is-K5JQ2", "setup_x64_v3", "setupHelperA1B2", "nsis7z", "tmp4F2A9C", "~DF3A2B1C9D",
        "_iu14D2N", "dotnet-install", "vcredist2013x64", "VC_redist", "20240611123045", "unins001",
        // Windows
        "CompPkgSrv", "RuntimeBroker", "ShellExperienceHost", "StartMenuExperienceHost", "SearchHost", "SearchIndexer",
        "TextInputHost", "ApplicationFrameHost", "SecurityHealthSystray", "SecurityHealthService", "SystemSettings",
        "PhoneExperienceHost", "WidgetService", "smartscreen", "MoUsoCoreWorker", "SgrmBroker", "TrustedInstaller",
        "WmiPrvSE", "backgroundTaskHost", "UserOOBEBroker", "LockApp", "taskhostw", "dllhost", "sihost", "ctfmon",
        "fontdrvhost", "WUDFHost", "dasHost", "audiodg", "MpCmdRun", "MsMpEng", "NisSrv", "MpDefenderCoreService",
        "SecHealthUI", "GameBarPresenceWriter", "GameBar", "XboxPcAppFT", "XboxGameBarWidgets", "gamingservices",
        "gamingservicesnet", "WindowsTerminal", "OpenConsole", "powershell", "explorer", "msiexec", "spoolsv", "SppExtComObj",
        "WindowsPackageManagerServer", "AppInstaller", "MicrosoftEdge", "msedge", "OneDrive", "FileCoAuth", "Teams", "msteams",
        "OfficeClickToRun", "SDXHelper", "WINWORD", "EXCEL", "OUTLOOK", "POWERPNT", "ONENOTE", "AggregatorHost", "WerFault",
        "DataExchangeHost", "CrossDeviceResume", "CrossDeviceService", "PerfWatson2", "VBCSCompiler", "MSBuild",
        "ServiceHub", "devenv", "testhost", "vstest", "Microsoft.ServiceHub.Controller", "msedgewebview2",
        // drivers e hardware
        "RtkAudUService64", "RAVBg64", "WavesSvc64", "NahimicSvc64", "DTSAPO4Service64", "IntelCpHDCPSvc", "IntelCpHeciSvc",
        "igfxEM", "RstMwService", "jhi_service", "esif_uf", "ZeroConfigService", "SynTPEnh", "ETDCtrl", "HPAudioSwitch",
        "AcPowerNotification", "ArmouryCrate", "ArmouryCrateService", "asus_framework", "LightingService", "AMDRSServ",
        "RadeonSoftware", "atiesrxx", "atieclxx", "nvsphelper64", "NVIDIAWebHelper", "NVDisplayContainer", "nvcplui",
        "NVIDIAShare", "NVIDIABroadcast", "iCUE", "LGHUB", "lghub_agent", "RazerCentralService", "RazerSynapse",
        "SteelSeriesGG", "SteelSeriesEngine", "CorsairService", "MSIAfterburner", "RTSS", "EncoderServer", "RTSSHooksLoader64",
        // jogos e launchers
        "steam", "steamservice", "gameoverlayui", "RiotClientUxRender", "RiotClientCrashHandler", "LeagueClient",
        "LeagueClientUx", "LeagueClientUxRender", "vgc", "vgtray", "FortniteClient-Win64-Shipping", "FortniteLauncher",
        "EpicWebHelper", "EpicOnlineServices", "EADesktop", "EABackgroundService", "Origin", "OriginWebHelperService",
        "UbisoftConnect", "UplayWebCore", "upc", "GalaxyClient", "Battle.net", "BlizzardError", "Agent", "FACEIT",
        "faceitservice", "GenshinImpact", "YuanShen", "r5apex", "cs2", "javaw", "Minecraft", "MinecraftLauncher",
        "RobloxPlayerBeta", "RobloxPlayerLauncher", "RobloxStudioBeta", "eldenring", "start_protected_game", "GTA5",
        "PlayGTAV", "RockstarService", "SocialClubHelper", "FiveM", "FiveM_b2944_GTAProcess", "CitizenFX", "Overwolf",
        "OverwolfBrowser", "Medal", "MedalEncoder", "obs64", "obs-browser-page", "Streamlabs", "Discord", "DiscordPTB",
        "DiscordCanary", "Spotify", "SpotifyWebHelper", "WhatsApp", "Telegram", "Zoom", "AnyDesk", "TeamViewer",
        "TeamViewer_Service", "parsecd", "Rainmeter", "wallpaper32", "wallpaper64", "PowerToys", "PowerToysRunner",
        "AutoHotkey", "AutoHotkeyU64", "Everything", "QuickLook", "Listary", "WinRAR", "Bandizip", "qbittorrent",
        "uTorrent", "BitTorrent", "IDMan", "JDownloader2", "Lightshot", "ShareX", "Greenshot", "voicemeeter",
        "VoicemeeterPro", "Code", "node", "esbuild", "python", "pythonw", "git", "GitHubDesktop", "Postman", "Docker",
        "chrome", "firefox", "opera", "brave", "vivaldi", "BraveCrashHandler64", "pingsender", "maintenanceservice",
        "plugin-container", "crashpad_handler", "acrotray", "AdobeCollabSync", "AdobeIPCBroker", "CCXProcess",
        "Dropbox", "GoogleDriveFS", "googledrivesync", "MBAMService", "mbamtray", "AvastUI", "NortonSecurity",
        "ccSvcHst", "Malwarebytes", "KeePassXC", "Bitwarden", "Notion", "Obsidian", "Figma", "Slack", "Signal",
        "HidraAC", "HermesOptimizer", "BlackHoleLauncher",
        // siglas e CamelCase curto (pedacos de 1-2 letras de verdade)
        "mDNSResponder", "IAStorDataMgrSvc", "IAStorIcon", "XboxPcAppFT", "TbtP2pShortcutService", "QtWebEngineProcess",
        "IObitUnlocker", "LogiOptionsMgr", "AdskAccessUIHost", "GoogleCrashHandler64", "iTunesHelper", "AppleMobileDeviceService",
        "RtkNGUI64", "SnagitEditor", "CCleaner64", "PDFXEdit", "FoxitPDFReader", "MSPCManager", "HPPrintScanDoctor",
        "LGHUBUpdater", "DellSupportAssist", "NVIDIAoverlay", "AMDRSSrcExt", "RadeonSettings", "cncmd", "EpicGamesLauncherHelper",
        "WinStore.App", "PhotosApp", "XtuService", "ICEsoundService64", "KillerNetworkService", "ROGLiveService", "AsusUpdateCheck",
        "LenovoVantageService", "HPTouchpointAnalyticsClient", "DDVDataCollector", "GoogleDriveFS", "VsHub", "DbxSvc",
    };

    private static string Exe(string stem) => stem + ".exe";

    private static void NomeAleatorio(T t)
    {
        t.Group("Nome aleatorio: os nomes reais de cheat");
        foreach (var n in new[] { "aD2T54IRZJ0nDjkP", "GlyqSiKhaWxoyZQR" })
        {
            foreach (var forma in new[] { n, n.ToLowerInvariant(), n.ToUpperInvariant() })
            {
                var r = RandomNameRules.Evaluate(Exe(forma));
                t.True(r.Random, $"{forma}.exe acusado (nota {r.Score}: {r.Reasons})");
            }
        }
        t.True(RandomNameRules.Evaluate("aD2T54IRZJ0nDjkP.dll").Random, "dll tambem conta");
        t.False(RandomNameRules.Evaluate("aD2T54IRZJ0nDjkP.txt").Random, "txt nao conta");
        t.False(RandomNameRules.Evaluate("aD2T54IRZJ0nDjkP").Random, "sem extensao nao conta");
        t.False(RandomNameRules.Evaluate("aD2T5.exe").Random, "curto demais (menos de 10)");
        t.False(RandomNameRules.Evaluate("aD2T54IRZJ0nDjkP.exe", new[] { "ad2t54" }).Random, "random_name_allow da politica tira o nome");

        t.Group("Nome aleatorio: 500 nomes sorteados (Random 1000)");
        var rnd = new Random(1000);
        const string alfabeto = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
        int acusados = 0;
        var perdidos = new List<string>();
        for (var i = 0; i < 500; i++)
        {
            var len = rnd.Next(12, 25);
            var s = new string(Enumerable.Range(0, len).Select(_ => alfabeto[rnd.Next(alfabeto.Length)]).ToArray());
            if (RandomNameRules.Evaluate(Exe(s)).Random) acusados++;
            else if (perdidos.Count < 5) { var rr = RandomNameRules.Evaluate(Exe(s)); perdidos.Add($"{s} ({rr.Score}: {rr.Reasons})"); }
        }
        t.True(acusados >= 475, $"95% ou mais acusados ({acusados}/500; exemplos que passaram: {string.Join(", ", perdidos)})");

        t.Group("Nome aleatorio: nomes reais (zero acusado)");
        t.True(Reais.Length >= 200, $"lista com ~200 nomes reais ({Reais.Length})");
        var falsos = Reais.Where(n => RandomNameRules.Evaluate(Exe(n)).Random).ToList();
        t.True(falsos.Count == 0, "nenhum nome real acusado" + (falsos.Count == 0 ? "" : ": " + string.Join(", ", falsos.Select(f => f + " (" + RandomNameRules.Evaluate(Exe(f)).Reasons + ")"))));
        // tambem em minusculas (SRUM) e maiusculas (Prefetch)
        var falsosCaixa = Reais.Where(n => RandomNameRules.Evaluate(Exe(n.ToLowerInvariant())).Random || RandomNameRules.Evaluate(Exe(n.ToUpperInvariant())).Random).ToList();
        t.True(falsosCaixa.Count == 0, "nenhum nome real acusado em minusculas/maiusculas" + (falsosCaixa.Count == 0 ? "" : ": " + string.Join(", ", falsosCaixa)));
    }

    private static void Combinar(T t)
    {
        t.Group("Nome aleatorio: combinado com outras pistas");
        var r = RandomNameRules.Evaluate("aD2T54IRZJ0nDjkP.exe");
        t.Eq(RandomNameRules.Combine(r, "nenhuma", Array.Empty<string>(), 0), null, "sem pista nenhuma: nao sai");
        t.Eq(RandomNameRules.Combine(r, "valida", new[] { "pasta_usuario", "rodou_48h", "usou_rede" }, 500), null, "assinado: nunca sai");
        t.Eq(RandomNameRules.Combine(r, "nenhuma", new[] { "pasta_usuario" }, 0), Severity.Low, "existe sem assinatura + 1 pista = low");
        t.Eq(RandomNameRules.Combine(r, "nenhuma", new[] { "pasta_usuario", "rodou_48h" }, 0), Severity.Medium, "2 pistas = medium");
        t.Eq(RandomNameRules.Combine(r, null, new[] { "apagado" }, 0), null, "apagado sozinho (assinatura desconhecida) precisa de 2 pistas");
        t.Eq(RandomNameRules.Combine(r, null, new[] { "apagado", "pasta_usuario", "usou_rede", "rodou_48h", "data_de_familia", "injetor" }, 999),
            Severity.Medium, "todas as pistas: teto medium (nunca high)");
        t.Eq(RandomNameRules.Combine(r, "nenhuma", new[] { "usou_rede" }, 12), Severity.Medium, "rede de 10 MB+ = medium");
        t.Eq(RandomNameRules.Combine(r, "nenhuma", new[] { "data_de_familia" }, 0), Severity.Medium, "data de familia = medium");
        t.Eq(RandomNameRules.Combine(RandomNameRules.Evaluate("SteamWebHelper.exe"), "nenhuma", new[] { "pasta_usuario", "rodou_48h" }, 0), null,
            "nome com sentido: nunca sai");
        t.Eq(RandomNameRules.PistasText("nenhuma", new[] { "usou_rede", "pasta_usuario" }), "sem_assinatura,pasta_usuario,usou_rede", "pistas em ordem fixa");
    }

    // ------------------------------------------------------------------ data de compilacao

    private const uint TsVbr = 1733412345; // 2024-12-05

    /// <summary>PE do PeSample com data, entrada de debug (REPRO ou outra) e diretorio CLR opcionais.</summary>
    private static byte[] Pe(bool is64, uint ts, int? debugType = null, bool clr = false)
    {
        var file = PeSample.Build(is64, new[] { "LoadLibraryA" }, Array.Empty<string>());
        BinaryPrimitives.WriteUInt32LittleEndian(file.AsSpan(0x88), ts);
        var opt = 0x84 + 20;
        var dirs = opt + (is64 ? 112 : 96);
        if (debugType is int dt)
        {
            const int inSec = 0xE00;
            BinaryPrimitives.WriteUInt32LittleEndian(file.AsSpan(0x200 + inSec + 12), (uint)dt);
            BinaryPrimitives.WriteUInt32LittleEndian(file.AsSpan(dirs + 6 * 8), 0x1000 + inSec);
            BinaryPrimitives.WriteUInt32LittleEndian(file.AsSpan(dirs + 6 * 8 + 4), 28);
        }
        if (clr)
        {
            BinaryPrimitives.WriteUInt32LittleEndian(file.AsSpan(dirs + 14 * 8), 0x1F00);
            BinaryPrimitives.WriteUInt32LittleEndian(file.AsSpan(dirs + 14 * 8 + 4), 72);
        }
        return file;
    }

    private static void DataDeCompilacao(T t)
    {
        t.Group("Data de compilacao: leitura do cabecalho");
        t.True(PeStamp.TryRead(Pe(true, TsVbr), out var s64) && s64.Ts == TsVbr && s64.Machine == 34404 && s64.Repro == false && !s64.Managed,
            "PE32+ (x64): data, Machine 34404, sem REPRO, nao .NET");
        t.True(PeStamp.TryRead(Pe(false, TsVbr), out var s32) && s32.Ts == TsVbr && s32.Machine == 332, "PE32 (x86): Machine 332");
        t.True(PeStamp.TryRead(Pe(true, TsVbr, debugType: 16), out var rep) && rep.Repro == true, "debug REPRO (tipo 16) visto");
        t.True(PeStamp.TryRead(Pe(true, TsVbr, debugType: 2), out var cv) && cv.Repro == false, "debug CodeView (tipo 2) nao e REPRO");
        t.True(PeStamp.TryRead(Pe(true, TsVbr, clr: true), out var net) && net.Managed, "diretorio CLR = assembly .NET");
        t.False(PeStamp.TryRead(Pe(true, TsVbr).AsSpan(0, 0x90), out _), "cortado antes do COFF: nao le");
        t.True(PeStamp.TryRead(Pe(true, TsVbr, debugType: 16).AsSpan(0, 0x400), out var cut) && cut.Ts == TsVbr && cut.Repro is null,
            "cortado antes do debug: le a data e REPRO fica desconhecido");
        t.False(PeStamp.TryRead(new byte[] { 0x4D, 0x5A, 1, 2 }, out _), "lixo com MZ: nao le");
        t.False(PeStamp.TryRead(Array.Empty<byte>(), out _), "vazio: nao le");

        t.Group("Data de compilacao: quando a data vale");
        PeStampInfo S(uint ts, bool? repro = false, bool managed = false) => new(ts, 34404, repro, managed);
        t.True(PeStampRules.Usable(S(TsVbr), Now), "data normal vale");
        t.False(PeStampRules.Usable(S(0), Now), "0 nunca");
        t.False(PeStampRules.Usable(S(0xFFFFFFFF), Now), "0xFFFFFFFF nunca");
        t.False(PeStampRules.Usable(S(0x2A425E19), Now), "0x2A425E19 (Delphi) nunca");
        t.False(PeStampRules.Usable(S(1000000000), Now), "antes de 2005 nunca");
        t.False(PeStampRules.Usable(S((uint)new DateTimeOffset(Now.AddDays(3)).ToUnixTimeSeconds()), Now), "mais de 2 dias no futuro nunca");
        t.True(PeStampRules.Usable(S((uint)new DateTimeOffset(Now.AddDays(1)).ToUnixTimeSeconds()), Now), "1 dia no futuro (fuso/relogio) vale");
        t.False(PeStampRules.Usable(S(TsVbr, repro: true), Now), "REPRO (hash, nao data) nunca");
        t.True(PeStampRules.Usable(S(TsVbr, repro: null), Now), "REPRO desconhecido nao derruba");
        t.False(PeStampRules.Usable(S(TsVbr, managed: true), Now), ".NET nunca");
        t.False(PeStampRules.Usable(S(0x6ADA71A9), Now), "apphost.exe CRU do .NET 8.0.33 (lista de bloqueio) nunca");
        t.False(PeStampRules.Usable(S(0x6ADA0000), Now), "exe que o SDK gera do apphost 8.0.33 (0x6ADA0000, 16 bits de baixo zerados) nunca");
        t.False(PeStampRules.Usable(null, Now), "sem leitura nao vale");

        t.Group("Data de compilacao: data comum neste PC e Machine");
        var comum = PeStampRules.LocalCommon(new[] { (TsVbr, "a", false), (TsVbr, "b", false), (TsVbr, "c", false), (TsVbr + 1, "d", false), (TsVbr + 2, "e", true) });
        t.True(comum.Contains(TsVbr), "mesma data em 3 arquivos diferentes = comum");
        t.False(comum.Contains(TsVbr + 1), "1 arquivo so nao e comum");
        t.True(comum.Contains(TsVbr + 2), "data de arquivo assinado = comum");
        t.False(PeStampRules.LocalCommon(new[] { (TsVbr, "a", false), (TsVbr, "a", false), (TsVbr, "A", false) }).Contains(TsVbr), "mesmo SHA repetido conta 1");
        t.True(PeStampRules.MachineMatches(0, 332), "maq 0 = qualquer");
        t.True(PeStampRules.MachineMatches(34404, 34404), "maq igual");
        t.False(PeStampRules.MachineMatches(34404, 332), "maq diferente nao casa");

        t.Group("Data de compilacao: FileReport (pe_ts/pe_maq/pe_repro)");
        var fr = new FileReport { Sha256 = "a" };
        fr.SetStamp(S(TsVbr), Now);
        var json = Json.Serialize(fr);
        t.True(json.Contains("\"pe_ts\":" + TsVbr) && json.Contains("\"pe_maq\":34404") && !json.Contains("pe_repro"), "data boa: pe_ts + pe_maq, sem pe_repro");
        var fr2 = new FileReport { Sha256 = "a" };
        fr2.SetStamp(S(TsVbr, repro: true), Now);
        var json2 = Json.Serialize(fr2);
        t.True(json2.Contains("\"pe_repro\":true") && !json2.Contains("pe_ts"), "REPRO: pe_repro true e sem pe_ts");
        t.False(Json.Serialize(new FileReport { Sha256 = "a" }).Contains("pe_maq"), "sem leitura: nenhum campo novo");
        var fr3 = new FileReport { Sha256 = "a" };
        fr3.SetStamp(S(0), Now);
        t.True(Json.Serialize(fr3).Contains("pe_maq") && !Json.Serialize(fr3).Contains("pe_ts"), "data 0: so pe_maq");

        var cache = new FingerprintCache();
        var e = new FingerprintEntry { File = new FileCandidate(@"C:\Users\x\Downloads\a.exe", 10, Now, "downloads"), Sha256 = new string('a', 64), Signer = "", Stamp = S(TsVbr, repro: null) };
        cache.Add(e);
        cache.AttachStamp(e, S(TsVbr, repro: true), Now);
        var pend = cache.TakePending(10).Single();
        t.True(pend.PeRepro == true && pend.PeTs is null, "AttachStamp (arquivo inteiro) corrige o arquivo que esta na fila");
    }

    private static void PoliticaDasDatas(T t)
    {
        t.Group("Politica: pe_timestamps, data_usage_days, random_name_allow");
        var p = Policy.Parse("""
        { "version":"t", "data_usage_days": 90, "random_name_allow":["glyq", "", "ab"],
          "signatures": { "pe_timestamps": [
            {"ts":1733412345,"maq":34404,"label":"Familia Vbr","severity":"high"},
            {"ts":1733412345,"maq":34404,"label":"repetida","severity":"low"},
            {"ts":1733412345,"maq":0,"label":"Vbr qualquer","severity":"low"},
            {"ts":0,"label":"zero"},
            {"ts":708992537,"label":"delphi"},
            {"ts":1789000000000,"label":"futuro"},
            {"ts":1792700841,"label":"apphost"},
            {"ts":1600000000,"label":"","severity":"info"} ] } }
        """);
        var pt = p.Signatures.PeTimestamps;
        t.Eq(pt.Count, 3, "invalidos, lista de bloqueio e repetido (ts,maq) fora");
        t.Eq(pt[0].Severity, Severity.Medium, "high da politica vira medium");
        t.Eq(pt[0].Label, "Familia Vbr", "label mantido");
        t.True(pt.Any(x => x.Maq == 0 && x.Label == "Vbr qualquer"), "maq 0 fica (qualquer Machine)");
        t.True(pt.Any(x => x.Ts == 1600000000 && x.Severity == Severity.Low && x.Label.Length > 0), "info vira low; label vazio ganha nome padrao");
        t.Eq(p.DataUsageDays, 60, "data_usage_days limitado a 60");
        t.Eq(p.RandomNameAllow, new List<string> { "glyq" }, "random_name_allow sem vazio nem curto");
        var semCampos = Policy.Parse("""{"version":"x"}""");
        t.True(semCampos.Signatures.PeTimestamps.Count == 0 && semCampos.DataUsageDays == 30 && semCampos.RandomNameAllow.Count == 0,
            "politica antiga (sem os campos): vazio, 30 dias");
        var muitas = Enumerable.Range(0, 700).Select(i => $"{{\"ts\":{1600000000 + i},\"label\":\"f{i}\"}}");
        t.Eq(Policy.Parse("{\"signatures\":{\"pe_timestamps\":[" + string.Join(",", muitas) + "]}}").Signatures.PeTimestamps.Count, 500, "teto de 500");
    }

    private static FingerprintEntry Entry(string path, string source, uint ts, string sha, string signer = "", ushort maq = 34404)
        => new() { File = new FileCandidate(path, 1000, Now, source), Sha256 = sha, Signer = signer, Stamp = new PeStampInfo(ts, maq, false, false) };

    private static void PeStampMatch(T t)
    {
        t.Group("PE_STAMP_MATCH: data de familia salva (pista)");
        var policy = Policy.Parse("""{"signatures":{"pe_timestamps":[{"ts":1733412345,"maq":34404,"label":"Familia Vbr","severity":"high"}]}}""");
        var entries = new List<FingerprintEntry>
        {
            Entry(@"C:\Users\x\Downloads\aD2T54IRZJ0nDjkP.exe", "downloads", TsVbr, new string('1', 64)),
            Entry(@"D:\Jogos\ferramenta.exe", "process", TsVbr + 5, new string('2', 64)),
            Entry(@"C:\Users\x\Desktop\x86.exe", "desktop", TsVbr, new string('3', 64), maq: 332),
        };
        using var ctx = new ScanContext { Policy = policy, NowUtc = Now };
        var hashes = new Dictionary<string, HashSignature>(StringComparer.OrdinalIgnoreCase);
        var r = FingerprintCheck.StampMatches(ctx, entries, hashes, _ => "nenhuma");
        t.Eq(r.Count, 1, "so o x64 com a data da familia (x86 com maq 34404 na politica nao casa)");
        var f = r[0];
        t.Eq(f.Code, FindingCodes.PeStampMatch, "codigo");
        t.Eq(f.Severity, Severity.Medium, "sem assinatura + Downloads + nome aleatorio = medium (nunca high)");
        t.Eq(f.Detail, @"C:\Users\x\Downloads\aD2T54IRZJ0nDjkP.exe", "detail = caminho exato (dedupe por arquivo e cofre)");
        t.True(f.Label.StartsWith("Pista:") && f.Label.Contains("Familia Vbr"), "label diz que e pista e qual familia");
        t.Eq(f.Data!["ts"], (object)(long)TsVbr, "data.ts");
        t.Eq(f.Data!["compilado_utc"], (object)"2024-12-05T15:25:45Z", "data.compilado_utc em ISO");
        t.True(((string)f.Data!["motivos"]).Contains("nome_aleatorio") && ((string)f.Data!["motivos"]).Contains("pasta_usuario"), "motivos");
        t.True(ctx.StampHits!.Contains(@"C:\Users\x\Downloads\aD2T54IRZJ0nDjkP.exe"), "ctx.StampHits para o nome aleatorio");
        t.Eq(ctx.Stats["pe_stamp_matches"], (object)1, "stat pe_stamp_matches");

        using var ctx2 = new ScanContext { Policy = policy, NowUtc = Now };
        t.Eq(FingerprintCheck.StampMatches(ctx2, entries, hashes, _ => "valida").Count, 0, "assinatura valida: nada");
        using var ctx3 = new ScanContext { Policy = policy, NowUtc = Now };
        var h2 = new Dictionary<string, HashSignature>(StringComparer.OrdinalIgnoreCase) { [new string('1', 64)] = new HashSignature { Sha256 = new string('1', 64) } };
        t.Eq(FingerprintCheck.StampMatches(ctx3, entries, h2, _ => "nenhuma").Count, 0, "SHA ja marcado: e HASH_MATCH, nao repete");
        var comuns = entries.Concat(new[]
        {
            Entry(@"C:\Users\x\Downloads\b.exe", "downloads", TsVbr, new string('4', 64)),
            Entry(@"C:\Users\x\Downloads\c.exe", "downloads", TsVbr, new string('5', 64)),
        }).ToList();
        using var ctx4 = new ScanContext { Policy = policy, NowUtc = Now };
        t.Eq(FingerprintCheck.StampMatches(ctx4, comuns, hashes, _ => "nenhuma").Count, 0, "mesma data em 3+ arquivos deste PC: comum, nada");
        var assinado = entries.Concat(new[] { Entry(@"C:\Program Files\x\y.exe", "process", TsVbr, new string('6', 64), signer: "Empresa") }).ToList();
        using var ctx5 = new ScanContext { Policy = policy, NowUtc = Now };
        t.Eq(FingerprintCheck.StampMatches(ctx5, assinado, hashes, _ => "nenhuma").Count, 0, "mesma data num arquivo assinado: comum, nada");

        var low = Policy.Parse("""{"signatures":{"pe_timestamps":[{"ts":1733412350,"maq":0,"label":"F","severity":"low"}]}}""");
        using var ctx6 = new ScanContext { Policy = low, NowUtc = Now };
        var r6 = FingerprintCheck.StampMatches(ctx6, entries, hashes, _ => "nenhuma");
        t.True(r6.Count == 1 && r6[0].Severity == Severity.Low, "politica low: fica low (processo rodando, nome comum)");
        using var ctx7 = new ScanContext { Policy = Policy.Parse("{}"), NowUtc = Now };
        t.Eq(FingerprintCheck.StampMatches(ctx7, entries, hashes, _ => "nenhuma").Count, 0, "site antigo (sem pe_timestamps): nunca dispara");
        t.Eq(PeStampRules.SeverityOf(false, "module", false, false, false, "medium"), Severity.Low, "sem pista: low");
        t.Eq(PeStampRules.SeverityOf(false, "rastro", false, false, false, "high"), Severity.Medium, "rastro: medium; high da politica nao passa de medium");
    }

    // ------------------------------------------------------------------ Ntfs 500/501

    private static string Xml(int id, string when, string proc, string vol, string journal, string? max = null)
        => $"<Event xmlns='http://schemas.microsoft.com/win/2004/08/events/event'><System><Provider Name='Microsoft-Windows-Ntfs' Guid='{{3ff37a1c-a68d-4d6e-8c9b-f79e8b16c482}}'/><EventID>{id}</EventID><Version>0</Version><Level>4</Level><Task>0</Task><Opcode>0</Opcode><Keywords>0x4000000000200000</Keywords><TimeCreated SystemTime='{when}'/><EventRecordID>12878</EventRecordID><Correlation/><Execution ProcessID='6344' ThreadID='8168'/><Channel>Microsoft-Windows-Ntfs/Operational</Channel><Computer>PC</Computer><Security UserID='S-1-5-18'/></System><EventData><Data Name='ProcessName'>{proc}</Data><Data Name='VolumeCorrelationId'>{{91279b2f-df01-445c-a316-e0ea866d8a04}}</Data><Data Name='VolumeNameLength'>2</Data><Data Name='VolumeName'>{vol}</Data><Data Name='JournalId'>{journal}</Data><Data Name='CurrentUsn'>0x0</Data>{(max is null ? "" : $"<Data Name='MaximumSize'>{max}</Data>")}</EventData></Event>";

    private static string Ago(double hours) => Finding.FormatUtc(Now.AddHours(-hours));

    private static void Ntfs(T t)
    {
        t.Group("Ntfs 500/501: diario USN");
        var ids = new Dictionary<string, ulong?>(StringComparer.OrdinalIgnoreCase) { ["C:"] = 0x01dd1e38235471b8, ["D:"] = 0x1d0000000000002 };
        // XML real deste PC (SearchIndexer, mesmo id do diario atual): nada
        var real = EventInfo.Parse(Xml(501, "2026-12-05T16:00:36.7444305Z", "SearchIndexer.", "C:", "0x1dd1e38235471b8"));
        t.Eq(EventRules.NtfsJournal(new[] { real }, ids, Now, out var ign).Count, 0, "SearchIndexer. com o MESMO id do diario: sem achado");
        t.Eq(ign, 1, "conta em ntfs_ignorados");

        var fs2h = EventInfo.Parse(Xml(501, Ago(2), "fsutil.exe", "D:", "0x1d0000000000001"));
        var r = EventRules.NtfsJournal(new[] { fs2h }, ids, Now, out _);
        t.True(r.Count == 1 && r[0].Code == FindingCodes.NtfsUsnDeleted && r[0].Severity == Severity.High, "fsutil.exe efetivo ha 2 h: high (sem auto-ban)");
        t.True(r[0].Detail.StartsWith("D: por fsutil.exe em " + Text.ShortUtc(Now.AddHours(-2))) && r[0].Detail.Contains("0x1d0000000000001") && r[0].Detail.Contains("0x1d0000000000002"),
            "detail: volume, processo, ShortUtc e os dois ids");
        t.Eq(r[0].Data!["efetivo"], (object)"sim", "data.efetivo");
        t.Eq(r[0].Data!["horas"], (object)2, "data.horas");

        var fs30h = EventInfo.Parse(Xml(501, Ago(30), "fsutil.exe", "D:", "0x1d0000000000001"));
        t.Eq(EventRules.NtfsJournal(new[] { fs30h }, ids, Now, out _).Single().Severity, Severity.Medium, "fsutil.exe efetivo ha 30 h: medium");
        var svc = EventInfo.Parse(Xml(501, Ago(5), "svchost.exe", "D:", "0x1d0000000000001"));
        t.Eq(EventRules.NtfsJournal(new[] { svc }, ids, Now, out _).Single().Severity, Severity.Low, "svchost efetivo: low");
        var outro = EventInfo.Parse(Xml(501, Ago(5), "limpador.exe", "D:", "0x1d0000000000001"));
        t.Eq(EventRules.NtfsJournal(new[] { outro }, ids, Now, out _).Single().Severity, Severity.Medium, "programa fora do sistema efetivo: medium");

        var semVol = EventInfo.Parse(Xml(501, Ago(1), "fsutil.exe", "E:", "0x1"));
        var rv = EventRules.NtfsJournal(new[] { semVol }, ids, Now, out _).Single();
        t.True(rv.Severity == Severity.Medium && (string)rv.Data!["efetivo"] == "nao_conferido", "volume nao conferido: no maximo medium");
        var semVolSistema = EventInfo.Parse(Xml(501, Ago(1), "SearchIndexer.", "E:", "0x1"));
        t.Eq(EventRules.NtfsJournal(new[] { semVolSistema }, ids, Now, out _).Count, 0, "volume nao conferido + processo do sistema: nada");
        var semDiario = new Dictionary<string, ulong?>(StringComparer.OrdinalIgnoreCase) { ["D:"] = null };
        var rs = EventRules.NtfsJournal(new[] { fs2h }, semDiario, Now, out _).Single();
        t.True(rs.Detail.Contains("sem di\u00e1rio") && rs.Severity == Severity.High, "volume sem diario agora: efetivo");

        var recria = EventInfo.Parse(Xml(500, Finding.FormatUtc(Now.AddHours(-2).AddMinutes(3)), "fsutil.exe", "D:", "0x1d0000000000002", "0x2000000"));
        var par = EventRules.NtfsJournal(new[] { fs2h, recria }, ids, Now, out _);
        t.True(par.Count == 1 && (string)par[0].Data!["recriado_por"] == "fsutil.exe" && par[0].Data!.ContainsKey("recriado_utc"),
            "501 + 500 em 10 min: um achado so, com recriado_por/recriado_utc");
        var so500 = EventRules.NtfsJournal(new[] { recria }, ids, Now, out _);
        t.True(so500.Count == 1 && so500[0].Code == FindingCodes.NtfsUsnCreated && so500[0].Severity == Severity.Low && (string)so500[0].Data!["tamanho_max"] == "0x2000000",
            "500 sozinho por fsutil: NTFS_USN_CREATED low");
        var so500Sistema = EventInfo.Parse(Xml(500, Ago(1), "System", "C:", "0x1dd1e38235471b8"));
        t.Eq(EventRules.NtfsJournal(new[] { so500Sistema }, ids, Now, out _).Count, 0, "500 do sistema: nada");

        t.True(EventRules.IsNtfsSystemProc("TrustedInstall"), "nome cortado em 14 (TrustedInstall) = TrustedInstaller.exe");
        t.True(EventRules.IsNtfsSystemProc("SearchIndexer."), "SearchIndexer. (cortado)");
        t.False(EventRules.IsNtfsSystemProc("SystemSettings"), "SystemSettings nao e o processo System");
        t.False(EventRules.IsNtfsSystemProc("fsutil.exe"), "fsutil nao e do sistema");
        var muitos = Enumerable.Range(0, 15).Select(i => EventInfo.Parse(Xml(501, Ago(i + 1), "limpador.exe", "D:", "0x1d00000000000" + (10 + i)))).ToList();
        t.Eq(EventRules.NtfsJournal(muitos, ids, Now, out _).Count, EventRules.NtfsMaxFindings, "teto de 10");
        var mesmoMinuto = new[] { fs2h, EventInfo.Parse(Xml(501, Ago(2), "fsutil.exe", "D:", "0x1d0000000000001")) };
        t.Eq(EventRules.NtfsJournal(mesmoMinuto, ids, Now, out _).Count, 1, "mesmo volume/id/minuto: um achado");
        t.Eq(ReportSources.NtfsMessage(recria), "Processo=fsutil.exe; Volume=D:; Diario=0x1d0000000000002; Usn=0x0; Maximo=0x2000000", "mensagem da telagem");
    }

    // ------------------------------------------------------------------ uso de dados

    private static NetUsageApp App(string? dos, string name, long total, string janela = "7d", long b24 = 0, long? b7 = null)
        => new(@"\device\harddiskvolume3\" + (dos ?? name).Substring(dos is null ? 0 : 3).ToLowerInvariant(), dos, name, total / 10, total - total / 10, janela, b24, b7 ?? total, 1);

    private static void UsoDeDados(T t)
    {
        t.Group("Uso de dados: caminho de dispositivo");
        var map = new List<(string, string)> { (@"\Device\HarddiskVolume3", "C:"), (@"\Device\HarddiskVolume1", "D:") };
        t.Eq(DevicePaths.ToDos(@"\device\harddiskvolume3\users\x\downloads\glyqsikhawxoyzqr.exe", map), @"C:\users\x\downloads\glyqsikhawxoyzqr.exe", "minusculas do SRUM viram C:");
        t.Eq(DevicePaths.ToDos(@"\Device\HarddiskVolume1\a.exe", map), @"D:\a.exe", "outro volume");
        t.Eq(DevicePaths.ToDos(@"\Device\HarddiskVolume10\a.exe", map), null, "HarddiskVolume10 nao confunde com o 1");
        t.Eq(DevicePaths.ToDos(@"Microsoft.WindowsStore_8wekyb3d8bbwe", map), null, "id de app da loja: sem caminho");
        t.Eq(DevicePaths.ToDos(@"C:\x\a.exe", map), @"C:\x\a.exe", "ja DOS volta igual");

        t.Group("Uso de dados: ruido e pasta de usuario");
        foreach (var p in new[]
                 {
                     @"C:\Windows\System32\svchost.exe", @"C:\Program Files\Google\Chrome\Application\chrome.exe",
                     @"C:\Program Files (x86)\Steam\steam.exe", @"C:\Users\x\AppData\Local\Microsoft\Teams\current\Teams.exe",
                     @"C:\Program Files\WindowsApps\x\y.exe", @"C:\ProgramData\Package Cache\{a}\setup.exe",
                     @"C:\Users\x\.nuget\packages\a\b.exe", @"D:\SteamLibrary\steamapps\common\x\x.exe", @"C:\Riot Games\VALORANT\live\v.exe",
                     @"C:\Users\x\AppData\Local\Discord\app-1.0.9035\Discord.exe",
                     @"C:\Users\x\AppData\Local\Temp\{0F7E2A9B-1C3D-4E5F-8A9B-0C1D2E3F4A5B}\x.exe", @"C:\Users\x\AppData\Local\Temp\is-K5JQ2.tmp\x.exe",
                 })
            t.True(DataUsageRules.IsNoisy(p), "ruido: " + p);
        foreach (var p in new[] { @"C:\Users\x\AppData\Local\Temp\Rar$EXa1.234\loader.exe", @"C:\Users\x\AppData\Local\Temp\a.exe", @"C:\Users\x\Downloads\a.exe" })
            t.False(DataUsageRules.IsNoisy(p), "NAO e ruido: " + p);
        t.True(DataUsageRules.IsUserDir(@"C:\Users\x\Downloads\a.exe", "C:"), "Users = usuario");
        t.True(DataUsageRules.IsUserDir(@"D:\a.exe", "C:"), "outra unidade = usuario");
        t.True(DataUsageRules.IsUserDir(@"C:\ProgramData\x\a.exe", "C:"), "ProgramData fora de Microsoft = usuario");
        t.False(DataUsageRules.IsUserDir(@"C:\ProgramData\Microsoft\a.exe", "C:"), "ProgramData\\Microsoft nao");
        t.False(DataUsageRules.IsUserDir(@"C:\Tools\a.exe", "C:"), "raiz da unidade do sistema nao");

        t.Group("Uso de dados: DATA_USAGE_GONE / DATA_USAGE_MATCH");
        var policy = Policy.Parse("""{"signatures":{"processes":[{"match":"vbrloader","label":"Loader Vbr","severity":"high"}]}}""");
        const long Mb = 1024 * 1024;
        var apps = new List<NetUsageApp>
        {
            App(@"C:\Users\x\Downloads\glyqsikhawxoyzqr.exe", "glyqsikhawxoyzqr.exe", 269 * Mb, "7d", b24: 0),
            App(@"C:\Users\x\Downloads\programa.exe", "programa.exe", 5 * Mb, "7d"),
            App(@"C:\Users\x\Desktop\grande.exe", "grande.exe", 80 * Mb, "24h", b24: 80 * Mb),
            App(@"C:\Users\x\Downloads\pequeno.exe", "pequeno.exe", Mb / 2),
            App(@"C:\Program Files\x\apagado.exe", "apagado.exe", 50 * Mb),
            App(@"C:\Users\x\Downloads\existe.exe", "existe.exe", 50 * Mb),
            App(@"C:\Users\x\AppData\Local\Temp\vbrloader.exe", "vbrloader.exe", 2 * Mb),
            App(null, "Microsoft.WindowsStore_8wekyb3d8bbwe", 900 * Mb),
        };
        var reported = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var r = DataUsageRules.Evaluate(apps, policy, Now, p => p.Contains("existe.exe") || p.Contains("vbrloader"), _ => "nenhuma",
            n => RandomNameRules.Evaluate(n).Random, reported, "C:");
        Finding? F(string nome) => r.FirstOrDefault(f => f.Detail.EndsWith(nome, StringComparison.OrdinalIgnoreCase));
        t.True(F("glyqsikhawxoyzqr.exe") is { Code: FindingCodes.DataUsageGone, Severity: Severity.Medium }, "apagado + nome aleatorio = medium");
        t.Eq(F("glyqsikhawxoyzqr.exe")!.Data!["nome_aleatorio"], (object)true, "data.nome_aleatorio");
        t.Eq(F("glyqsikhawxoyzqr.exe")!.Data!["mb"], (object)269.0, "data.mb");
        t.True(F("programa.exe") is { Code: FindingCodes.DataUsageGone, Severity: Severity.Low }, "apagado + pasta de usuario = low");
        t.True(F("grande.exe") is { Severity: Severity.Medium }, "mais de 50 MB em 24 h = medium");
        t.True(F("pequeno.exe") is null, "menos de 1 MB: nada");
        t.True(F("apagado.exe") is null, "Program Files (ruido): nada");
        t.True(F("existe.exe") is null, "ainda existe: nao e GONE");
        var m = F("vbrloader.exe");
        t.True(m is { Code: FindingCodes.DataUsageMatch, Severity: Severity.Medium, Label: "Loader Vbr" }, "nome de cheat com rede: MATCH, high da assinatura vira medium");
        t.Eq(m!.Data!["existe"], (object)true, "data.existe");
        t.Eq(m.Data!["assinatura"], (object)"nenhuma", "data.assinatura quando existe");
        t.True(r.All(f => f.Severity != Severity.High), "nunca high");
        t.True(r.All(f => f.Detail.Length > 3 && f.Detail[1] == ':'), "detail = caminho DOS exato");
        var deNovo = DataUsageRules.Evaluate(apps, policy, Now, p => p.Contains("existe.exe") || p.Contains("vbrloader"), _ => "nenhuma",
            n => RandomNameRules.Evaluate(n).Random, reported, "C:");
        t.Eq(deNovo.Count, 0, "cada caminho uma vez por execucao");
        var atualizado = new List<NetUsageApp>
        {
            App(@"C:\Users\x\AppData\Local\prog\2.1.330\abc\prog.exe", "prog.exe", 20 * Mb),
            App(@"C:\Users\x\AppData\Local\prog\2.1.334\def\prog.exe", "prog.exe", 20 * Mb),
        };
        t.Eq(DataUsageRules.Evaluate(atualizado, policy, Now, p => p.Contains("2.1.334"), _ => "nenhuma", _ => false, null, "C:").Count, 0,
            "versao antiga apagada e a nova (mesmo nome) existe: atualizacao, nao GONE");
        t.Eq(DataUsageRules.Evaluate(atualizado, policy, Now, _ => false, _ => "nenhuma", _ => false, null, "C:").Count, 2,
            "todas as versoes sumiram: GONE");
        var muitos = Enumerable.Range(0, 30).Select(i => App($@"C:\Users\x\Downloads\p{i}.exe", $"p{i}.exe", 5 * Mb)).ToList();
        t.Eq(DataUsageRules.Evaluate(muitos, policy, Now, _ => false, _ => null, _ => false, null, "C:").Count, DataUsageRules.MaxFindings, "teto de 10");
        t.Eq(DataUsageRules.Windows(30).Select(w => w.Name).ToList(), new List<string> { "2h", "24h", "7d", "30d" }, "janelas padrao");
        t.Eq(DataUsageRules.Windows(1).Select(w => w.Name).ToList(), new List<string> { "2h", "24h" }, "1 dia: so 2h e 24h");

        t.Group("Uso de dados: DataUsageCheck com leitura falsa");
        var snap = new NetUsageReader.Snapshot(apps, 2, 12, null, Now);
        var check = new DataUsageCheck(_ => snap);
        using var ctx = new ScanContext { Policy = policy, NowUtc = Now };
        check.Run(ctx).ToList();
        t.True(ctx.DataUsage is { Count: 8 } && (int)ctx.Stats["data_usage_apps"] == 8, "ctx.DataUsage e stat data_usage_apps");
        var vazio = new DataUsageCheck(_ => new NetUsageReader.Snapshot(new(), 0, 3, "api ausente", Now));
        using var ctx2 = new ScanContext { Policy = policy, NowUtc = Now };
        t.Eq(vazio.Run(ctx2).Count(), 0, "API ausente: nada");
        t.True((int)ctx2.Stats["data_usage_apps"] == 0 && (string)ctx2.Stats["data_usage_erro"] == "api ausente", "stat zero + erro (vira fonte sem leitura)");
    }

    private static void NomeAleatorioCheck(T t)
    {
        t.Group("RANDOM_NAME_EXE: candidatos das leituras");
        var policy = Policy.Parse("{}");
        RandomNameCheck.Candidate C(string? path, string name, bool? exists = null, bool ran = false, long net = 0, bool fam = false)
            => new() { Path = path, Name = name, Exists = exists, Ran48h = ran, NetBytes = net, FamilyStamp = fam };
        var list = new List<RandomNameCheck.Candidate>
        {
            C(@"C:\Users\x\Downloads\aD2T54IRZJ0nDjkP.exe", "aD2T54IRZJ0nDjkP.exe", exists: true, ran: true),
            C(@"C:\Users\x\Downloads\GlyqSiKhaWxoyZQR.exe", "GlyqSiKhaWxoyZQR.exe", exists: false, net: 269L * 1024 * 1024),
            C(@"C:\Program Files\x\Qw8rT5yU2iO9pZ3x.exe", "Qw8rT5yU2iO9pZ3x.exe", exists: true, ran: true),
            C(@"C:\Users\x\Downloads\SteamWebHelper.exe", "SteamWebHelper.exe", exists: true, ran: true),
            C(null, "XK9QZ2WJ7VP4MRT8.EXE", ran: true),
            C(@"C:\Users\x\Downloads\assinadoQw8rT5yU2i.exe", "Zx8rT5yU2iO9pZ3k.exe", exists: true, ran: true),
        };
        var reported = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var r = RandomNameCheck.Evaluate(list, policy, Now, _ => true, p => p.Contains("assinado") ? "valida" : "nenhuma", reported, out var n);
        Finding? F(string s) => r.FirstOrDefault(f => f.Detail.Contains(s, StringComparison.OrdinalIgnoreCase));
        t.True(F("aD2T54IRZJ0nDjkP") is { Severity: Severity.Medium }, "existe sem assinatura + Downloads + rodou = medium");
        t.True(F("GlyqSiKhaWxoyZQR") is { Severity: Severity.Medium }, "apagado + Downloads + 269 MB de rede = medium");
        t.Eq(F("GlyqSiKhaWxoyZQR")!.Data!["assinatura"], (object)"desconhecida", "apagado: assinatura desconhecida");
        t.True(((string)F("GlyqSiKhaWxoyZQR")!.Data!["pistas"]).Contains("apagado,") || ((string)F("GlyqSiKhaWxoyZQR")!.Data!["pistas"]).Contains("usou_rede,apagado"), "pistas listadas");
        t.True(F("Qw8rT5yU2iO9pZ3x") is null, "Program Files (ruido): nada");
        t.True(F("SteamWebHelper") is null, "nome com sentido: nada");
        t.True(F("XK9QZ2WJ7VP4MRT8") is null, "so o nome do Prefetch (1 pista, assinatura desconhecida): nada");
        t.True(F("Zx8rT5yU2iO9pZ3k") is null && F("assinado") is null, "assinado: nada");
        t.True(r.All(f => f.Severity != Severity.High && f.Label.StartsWith("Pista:")), "nunca high; rotulo diz pista");
        t.Eq(RandomNameCheck.Evaluate(list, policy, Now, _ => true, p => p.Contains("assinado") ? "valida" : "nenhuma", reported, out _).Count, 0, "um aviso por caminho por execucao");
        var muitos = Enumerable.Range(0, 20).Select(i =>
        {
            var rnd = new Random(i);
            var s = new string(Enumerable.Range(0, 16).Select(_ => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[rnd.Next(32)]).ToArray()) + ".exe";
            return C(@"C:\Users\x\Downloads\" + s, s, exists: true, ran: true);
        }).ToList();
        t.True(RandomNameCheck.Evaluate(muitos, policy, Now, _ => true, _ => "nenhuma", null, out _).Count <= RandomNameRules.MaxFindings, "teto de 8");
    }

    private static void Limpeza(T t)
    {
        t.Group("Rajada de limpeza: 501 e USN_JOURNAL_RESET sao o mesmo ato");
        var reset = Finding.Create(FindingCodes.UsnJournalReset, Severity.High, "Journal USN recriado", "D: journal USN recriado", Now);
        var ev501 = Finding.Create(FindingCodes.NtfsUsnDeleted, Severity.High, "Di\u00e1rio USN apagado (evento 501)", "D: por fsutil.exe", Now);
        t.Eq(CleanupBurst.KindOf(ev501), CleanupBurst.KindOf(reset), "mesmo texto de limpeza");
        var burst = new CleanupBurst();
        burst.Observe(Array.Empty<Finding>(), Now, false, false); // linha de base
        t.Eq(burst.Observe(new[] { reset, ev501 }, Now.AddMinutes(1), false, false), null, "os dois juntos nao formam rajada");
    }

    private static void Contratos(T t)
    {
        t.Group("Contratos: fontes novas e codigos");
        var nomes = Scanner.DefaultChecks().Select(c => c.Name).ToList();
        t.True(nomes.Contains("data_usage") && nomes.Contains("random_names"), "checks novos no Scanner");
        t.True(nomes.IndexOf("data_usage") < nomes.IndexOf("fingerprints") && nomes.IndexOf("fingerprints") < nomes.IndexOf("random_names"),
            "ordem: Uso de dados -> impressoes digitais -> nome aleatorio");
        t.True(nomes.IndexOf("bam") < nomes.IndexOf("fingerprints") && nomes.IndexOf("prefetch") < nomes.IndexOf("random_names"), "BAM/Prefetch antes");
        var uso = EvidenceRules.Fontes.Single(f => f.Nome == "uso_de_dados");
        var ntfs = EvidenceRules.Fontes.Single(f => f.Nome == "eventos_ntfs");
        t.True(uso.Chave == "data_usage_apps" && uso.Verificacao == "data_usage", "uso_de_dados: chave e verificacao = Name do check");
        t.True(ntfs.Chave == "ntfs_log_ok" && ntfs.Verificacao == "usn", "eventos_ntfs: chave e verificacao = Name do UsnCheck");
        var morto = ntfs.Avaliar(new Dictionary<string, object> { ["ntfs_log_ok"] = 0, ["ntfs_log"] = "log desligado" });
        t.True(morto is { Viva: false, Detalhe: "log desligado" }, "log desligado: fonte sem leitura, com o motivo no detalhe");
        var codes = new[] { FindingCodes.DataUsageMatch, FindingCodes.DataUsageGone, FindingCodes.PeStampMatch, FindingCodes.NtfsUsnDeleted, FindingCodes.NtfsUsnCreated, FindingCodes.RandomNameExe };
        t.Eq(codes.Distinct().Count(), 6, "6 codigos novos");
        var banSrc = AcharArquivo("src/HidraAC/Core/BanLogic.cs");
        t.True(banSrc is not null && !codes.Any(c => banSrc.Contains(c)) && !banSrc.Contains("DataUsage") && !banSrc.Contains("PeStamp") && !banSrc.Contains("RandomName") && !banSrc.Contains("NtfsUsn"),
            "nenhum codigo novo entra no BanLogic");
    }

    private static void Relatorio(T t)
    {
        t.Group("Telagem: secao uso_dados");
        const long Mb = 1024 * 1024;
        // pasta que existe (a do teste), arquivo que nao existe: existe=false de verdade
        var apagado = Path.Combine(AppContext.BaseDirectory, "glyqsikhawxoyzqr.exe");
        var apps = new List<NetUsageApp>
        {
            App(apagado, "glyqsikhawxoyzqr.exe", 269 * Mb),
            new(@"Microsoft.WindowsStore_8wekyb3d8bbwe", null, "Microsoft.WindowsStore_8wekyb3d8bbwe", 1, 2, "30d", 0, 3, 1),
            App(@"C:\Users\OutraConta\Downloads\a.exe", "a.exe", 2 * Mb),
        };
        var rows = ReportSources.UsageRows(apps, Policy.Parse("{}"), null);
        t.True(rows.Count == 3 && (string)rows[0]["caminho"] == apagado && (bool)rows[0]["nome_aleatorio"] && !(bool)rows[0]["existe"],
            "linha com caminho DOS, nome_aleatorio e existe");
        t.True((string)rows[2]["caminho"] == "Microsoft.WindowsStore_8wekyb3d8bbwe" && !rows[2].ContainsKey("existe"), "app da loja: id cru, sem existe");
        if (!SystemProbe.IsAdmin())
            t.False(rows[1].ContainsKey("existe"), "sem admin, perfil de outra conta: existe desconhecido (nao 'false')");
        t.Eq(ReportRows.Max["uso_dados"], 1000, "teto de 1000 linhas");

        var rep = new ScreenshareReport();
        var big = Enumerable.Range(0, 4000).Select(i => ReportRows.Row(("caminho", $@"C:\Users\x\Downloads\{Guid.NewGuid():N}{i}.exe"), ("nome", "x"), ("enviados", (long)i), ("recebidos", (long)i * 7))).ToList();
        rep.Sections.Extra["uso_dados"] = big;
        var full = ReportBuilder.GzipUnderLimit(rep, int.MaxValue);
        ReportBuilder.GzipUnderLimit(rep, full.Length / 3);
        t.True(rep.Truncated.TryGetValue("uso_dados", out var tr) && tr && big.Count < 4000, "relatorio grande: uso_dados entra no corte (Extra)");
    }

    private static string? AcharArquivo(string rel)
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null)
        {
            var p = Path.Combine(dir.FullName, rel);
            if (File.Exists(p)) return File.ReadAllText(p);
            dir = dir.Parent;
        }
        return null;
    }

    // ------------------------------------------------------------------ fumaca manual

    /// <summary>--net-usage-smoke: os 10 programas que mais usaram rede (comparar com a PowerShell / Configuracoes).</summary>
    public static int NetUsageSmoke()
    {
        var snap = NetUsageReader.Get(30, force: true);
        Console.WriteLine($"perfis={snap.Profiles} programas={snap.Apps.Count} ms={snap.Ms} erro={snap.Error ?? "-"}");
        foreach (var a in snap.Apps.Take(10))
            Console.WriteLine($"{DataUsageRules.Mb(a.Total),10:0.0} MB  janela={a.Janela,-4} perfis={a.Perfis}  {a.CaminhoDos ?? a.CaminhoDispositivo}");
        var apagados = snap.Apps.Count(a => a.CaminhoDos is { } p && !File.Exists(p));
        Console.WriteLine($"programas que nao existem mais no disco: {apagados}");
        // O que as regras acusariam neste PC (sem assinaturas de cheat: so DATA_USAGE_GONE e o nome aleatorio)
        var achados = DataUsageRules.Evaluate(snap.Apps, Policy.Parse("{}"), DateTime.UtcNow, File.Exists,
            p => Signer.Inspect(p).Status, n => RandomNameRules.Evaluate(n).Random);
        Console.WriteLine($"achados do Uso de dados neste PC: {achados.Count}");
        foreach (var f in achados) Console.WriteLine($"  {f.Code} {f.Severity}  {f.Detail}");
        var aleatorios = snap.Apps.Where(a => RandomNameRules.Evaluate(a.Nome).Random).ToList();
        Console.WriteLine($"nomes aleatorios no Uso de dados: {aleatorios.Count}");
        foreach (var a in aleatorios.Take(20)) Console.WriteLine($"  {a.Nome} ({RandomNameRules.Evaluate(a.Nome).Reasons})");
        return snap.Apps.Count > 0 ? 0 : 1;
    }
}
