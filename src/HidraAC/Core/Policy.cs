using System.Text.Json;

namespace HidraAC.Core;

public sealed class Signature
{
    public string Match { get; set; } = "";
    public string Label { get; set; } = "";
    public string Severity { get; set; } = Core.Severity.Medium;
}

public sealed class Signatures
{
    public List<Signature> Processes { get; set; } = new();
    public List<Signature> Windows { get; set; } = new();
    public List<Signature> Drivers { get; set; } = new();
    public List<Signature> Modules { get; set; } = new();
    /// <summary>Aparelhos de hardware (cabo): trecho do instance id PnP ou do nome.</summary>
    public List<Signature> Devices { get; set; } = new();
    /// <summary>v1.3: impressoes digitais SHA-256 de arquivos marcados como cheat.</summary>
    public List<HashSignature> Hashes { get; set; } = new();
    /// <summary>v1.3: textos procurados dentro de executaveis sem assinatura (ou em Downloads/Desktop/Temp).</summary>
    public List<Signature> Strings { get; set; } = new();
    /// <summary>App 1.9.1: palavras de cheat no NOME de arquivos/pastas de Downloads e Area de Trabalho.</summary>
    public List<Signature> FileNames { get; set; } = new();
    /// <summary>
    /// Aprimoramento (pe_profiles): perfis de importacao (pe_imp_id) cadastrados pela staff -> PE_PROFILE_MATCH,
    /// no maximo medium. Ausente = vazio (nada muda).
    /// </summary>
    public List<PeProfileSignature> PeProfiles { get; set; } = new();
    /// <summary>
    /// App 1.17.0 (v1.19): datas de compilacao (TimeDateStamp) de familias salvas pela staff -> PE_STAMP_MATCH (pista,
    /// no maximo medium). Ausente = vazio (o PE_STAMP_MATCH nunca dispara).
    /// </summary>
    public List<PeTimestampSignature> PeTimestamps { get; set; } = new();
}

public sealed class RequiredService
{
    public string Name { get; set; } = "";
    public string Label { get; set; } = "";
    /// <summary>v1.1: gravidade quando DESATIVADO (parado = um nivel abaixo). null = regra da v1.</summary>
    public string? Severity { get; set; }
}

public sealed class GameDef
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public List<string> Exe { get; set; } = new();
}

public sealed class Policy
{
    public string Version { get; set; } = "";
    public string MinAppVersion { get; set; } = "";
    public int HeartbeatSeconds { get; set; } = 15;
    public int ScanSeconds { get; set; } = 60;
    public int PrintMinutes { get; set; } = 3;
    public int PrefetchMinFiles { get; set; } = 10;
    /// <summary>Prints periodicos so com jogo da politica aberto. Ausente = false (compatibilidade).</summary>
    public bool PrintOnlyInGame { get; set; }
    /// <summary>Intervalo dos prints com jogo aberto (minutos). Ausente = usa print_minutes.</summary>
    public double? PrintMinutesInGame { get; set; }
    /// <summary>Intervalo da varredura completa com jogo aberto (segundos). Ausente = usa scan_seconds.</summary>
    public int? ScanSecondsInGame { get; set; }
    /// <summary>Religar sozinho os servicos obrigatorios parados/desativados (precisa de admin). Ausente = false.</summary>
    public bool AutoFixServices { get; set; }
    /// <summary>Janela (horas) do relatorio de telagem para USN/BAM/PCA (v1.2). Padrao 48.</summary>
    public int ReportWindowHours { get; set; } = 48;
    /// <summary>v1.13: janela (horas) do PCA para PCA_MATCH/PCA_DRIVER_BLOCKED. Ausente = 48 (mesma da telagem).</summary>
    public int PcaWindowHours { get; set; } = 48;
    /// <summary>Pastas de log de jogos para o relatorio (ex.: FiveM), com variaveis de ambiente.</summary>
    public List<GameLogDir> GameLogDirs { get; set; } = new();
    /// <summary>v1.4: softwares conhecidos (nome, assinante esperado, pastas esperadas) para MASQUERADE.</summary>
    public List<MasqueradeRule> Masquerade { get; set; } = new();
    /// <summary>v1.4: processos que normalmente nao rodam elevados (ELEVATED_PROCESS).</summary>
    public List<string> ElevatedWatch { get; set; } = new();
    /// <summary>v1.4: overlays conhecidos (OVERLAY_WINDOW nao acusa).</summary>
    public List<string> OverlayAllowlist { get; set; } = new();
    /// <summary>v1.4: processos que podem ter handle do jogo (GAME_HANDLE_ACCESS nao acusa).</summary>
    public List<string> HandleAllowlist { get; set; } = new();
    /// <summary>v1.6: teclas do comando "teste-menu". Ausente/vazia = Insert, Home, End, Delete, F8, RightShift.</summary>
    public List<string> MenuProbeKeys { get; set; } = new();
    public List<RequiredService> RequiredServices { get; set; } = new();
    /// <summary>v1.1: servicos do sistema vigiados alem dos obrigatorios (fora da tela e do botao Ativar).</summary>
    public List<RequiredService> WatchServices { get; set; } = new();
    /// <summary>v1.1: trechos de nome de DLL que nunca geram MODULE_MATCH/MODULE_SUSPICIOUS_DIR.</summary>
    public List<string> ModuleAllowlist { get; set; } = new();
    public List<GameDef> Games { get; set; } = new();
    public List<string> SuspiciousDirs { get; set; } = new();
    public Signatures Signatures { get; set; } = new();
    /// <summary>App 1.17.0 (v1.19): maior janela (dias) consultada no Uso de dados. Padrao 30, de 1 a 60.</summary>
    public int DataUsageDays { get; set; } = 30;
    /// <summary>App 1.17.0 (v1.19): trechos de nome que nunca contam como nome aleatorio (alem da lista embutida).</summary>
    public List<string> RandomNameAllow { get; set; } = new();

    /// <summary>Troca nulos por listas vazias, limita intervalos e normaliza severidades.</summary>
    public Policy Normalize()
    {
        Version ??= "";
        MinAppVersion ??= "";
        HeartbeatSeconds = Math.Clamp(HeartbeatSeconds <= 0 ? 15 : HeartbeatSeconds, 5, 600);
        ScanSeconds = Math.Clamp(ScanSeconds <= 0 ? 60 : ScanSeconds, 10, 3600);
        PrintMinutes = Math.Clamp(PrintMinutes <= 0 ? 3 : PrintMinutes, 1, 240);
        PrefetchMinFiles = Math.Max(0, PrefetchMinFiles);
        if (PrintMinutesInGame is not null)
            PrintMinutesInGame = PrintMinutesInGame <= 0 ? null : Math.Clamp(PrintMinutesInGame.Value, 0.25, 240);
        ReportWindowHours = Math.Clamp(ReportWindowHours <= 0 ? 48 : ReportWindowHours, 1, 24 * 30);
        PcaWindowHours = Math.Clamp(PcaWindowHours <= 0 ? PcaRules.DefaultWindowHours : PcaWindowHours, 1, 24 * 30);
        GameLogDirs = (GameLogDirs ?? new()).Where(d => d is not null && !string.IsNullOrWhiteSpace(d.Dir)).ToList();
        Masquerade = (Masquerade ?? new()).Where(m => m is not null && !string.IsNullOrWhiteSpace(m.Name)).ToList();
        foreach (var m in Masquerade) m.Paths = (m.Paths ?? new()).Where(p => !string.IsNullOrWhiteSpace(p)).ToList();
        ElevatedWatch = CleanList(ElevatedWatch);
        OverlayAllowlist = CleanList(OverlayAllowlist);
        HandleAllowlist = CleanList(HandleAllowlist);
        MenuProbeKeys = MenuProbeRules.CleanKeys(MenuProbeKeys);
        if (ScanSecondsInGame is not null)
            ScanSecondsInGame = ScanSecondsInGame <= 0 ? null : Math.Clamp(ScanSecondsInGame.Value, 10, 3600);

        RequiredServices = CleanServices(RequiredServices);
        if (RequiredServices.Count == 0) RequiredServices = ServiceDefaults.Required();
        WatchServices = CleanServices(WatchServices)
            .Where(w => !RequiredServices.Any(r => string.Equals(r.Name, w.Name, StringComparison.OrdinalIgnoreCase)))
            .ToList();
        ModuleAllowlist = (ModuleAllowlist ?? new()).Where(m => !string.IsNullOrWhiteSpace(m)).Select(m => m.Trim()).ToList();

        Games = (Games ?? new())
            .Where(g => g is not null && !string.IsNullOrWhiteSpace(g.Id))
            .Select(g => new GameDef
            {
                Id = g.Id.Trim(),
                Name = string.IsNullOrWhiteSpace(g.Name) ? g.Id.Trim() : g.Name.Trim(),
                Exe = (g.Exe ?? new()).Where(e => !string.IsNullOrWhiteSpace(e)).Select(e => e.Trim()).ToList(),
            })
            .ToList();
        SuspiciousDirs = (SuspiciousDirs ?? new()).Where(d => !string.IsNullOrWhiteSpace(d)).ToList();

        Signatures ??= new();
        Signatures.Processes = Clean(Signatures.Processes);
        Signatures.Windows = Clean(Signatures.Windows);
        Signatures.Drivers = Clean(Signatures.Drivers);
        Signatures.Modules = Clean(Signatures.Modules);
        Signatures.Devices = Clean(Signatures.Devices);
        Signatures.Strings = Clean(Signatures.Strings);
        Signatures.FileNames = Clean(Signatures.FileNames);
        Signatures.Hashes = (Signatures.Hashes ?? new())
            .Where(h => h is not null && FingerprintRules.NormalizeSha(h.Sha256).Length == 64)
            .Select(h => new HashSignature
            {
                Sha256 = FingerprintRules.NormalizeSha(h.Sha256),
                Label = string.IsNullOrWhiteSpace(h.Label) ? "Arquivo marcado" : h.Label.Trim(),
                Severity = Core.Severity.Normalize(h.Severity),
            })
            .GroupBy(h => h.Sha256).Select(g => g.First())
            .ToList();
        // Aprimoramento: so imp_id de 16 hex (minusculas) e label nao vazio; o resto e ignorado.
        Signatures.PeProfiles = (Signatures.PeProfiles ?? new())
            .Where(p => p is not null && PeProfileSignature.NormalizeImpId(p.ImpId).Length == 16 && !string.IsNullOrWhiteSpace(p.Label))
            .Select(p => new PeProfileSignature
            {
                ImpId = PeProfileSignature.NormalizeImpId(p.ImpId),
                Label = p.Label.Trim(),
                Severity = Core.Severity.Normalize(p.Severity),
            })
            .GroupBy(p => p.ImpId).Select(g => g.First())
            .ToList();
        // App 1.17.0: datas invalidas/comuns fora, severidade no maximo medium, sem repetidos, ate 500.
        Signatures.PeTimestamps = PeTimestampSignature.Clean(Signatures.PeTimestamps, DateTime.UtcNow);
        DataUsageDays = Math.Clamp(DataUsageDays <= 0 ? 30 : DataUsageDays, 1, 60);
        RandomNameAllow = CleanList(RandomNameAllow).Where(s => s.Length >= 3).Take(200).ToList();
        return this;
    }

    private static List<RequiredService> CleanServices(List<RequiredService>? list)
        => (list ?? new())
            .Where(s => s is not null && !string.IsNullOrWhiteSpace(s.Name))
            .Select(s => new RequiredService
            {
                Name = s.Name.Trim(),
                Label = string.IsNullOrWhiteSpace(s.Label) ? s.Name.Trim() : s.Label.Trim(),
                Severity = string.IsNullOrWhiteSpace(s.Severity) ? null : Core.Severity.Normalize(s.Severity),
            })
            .ToList();

    private static List<string> CleanList(List<string>? list)
        => (list ?? new()).Where(s => !string.IsNullOrWhiteSpace(s)).Select(s => s.Trim()).ToList();

    /// <summary>Assinaturas de texto: descarta 'match' com menos de 4 caracteres (trecho curto bate em tudo).</summary>
    private static List<Signature> Clean(List<Signature>? list)
        => (list ?? new())
            .Where(s => s is not null && !string.IsNullOrWhiteSpace(s.Match) && s.Match.Trim().Length >= FalseAlarmRules.MinMatchLength)
            .Select(s => new Signature
            {
                Match = s.Match.Trim(),
                Label = string.IsNullOrWhiteSpace(s.Label) ? s.Match.Trim() : s.Label.Trim(),
                Severity = Core.Severity.Normalize(s.Severity),
            })
            .ToList();

    /// <summary>Le um objeto policy (sem o envelope {"ok":true,...}).</summary>
    public static Policy Parse(string json)
        => (JsonSerializer.Deserialize<Policy>(json, Json.Options) ?? throw new JsonException("policy vazia")).Normalize();

    /// <summary>Politica de exemplo embutida (usada no --selftest e enquanto a politica real nao chega).</summary>
    public static Policy BuiltIn() => Parse(BuiltInJson);

    public const string BuiltInJson = """
    { "version":"builtin-sample",
      "min_app_version":"1.0.0",
      "heartbeat_seconds":15, "scan_seconds":60, "print_minutes":3,
      "prefetch_min_files":10,
      "required_services":[
        {"name":"PcaSvc","label":"PcaSvc","severity":"high"},
        {"name":"DPS","label":"DPS","severity":"high"},
        {"name":"DusmSvc","label":"DusmSvc","severity":"medium"},
        {"name":"EventLog","label":"EventLog","severity":"high"},
        {"name":"SysMain","label":"SysMain","severity":"high"},
        {"name":"SSDPSRV","label":"SSDPSRV","severity":"low"},
        {"name":"CDPSvc","label":"CDPSvc","severity":"medium"},
        {"name":"DiagTrack","label":"DiagTrack","severity":"medium"}],
      "watch_services":[
        {"name":"bam","label":"BAM","severity":"high"},
        {"name":"Schedule","label":"Agendador de Tarefas","severity":"medium"},
        {"name":"DcomLaunch","label":"DcomLaunch","severity":"high"},
        {"name":"CDPUserSvc_*","label":"CDPUserSvc","severity":"medium"}],
      "report_window_hours":48,
      "pca_window_hours":48,
      "game_log_dirs":[{"game":"fivem","dir":"%LOCALAPPDATA%\\FiveM\\FiveM Application Data\\logs"}],
      "module_allowlist":["gameoverlayrenderer","discordhook","graphics-hook","rtsshooks","amdihk","nvspcap","nvinject"],
      "games":[{"id":"superhero","name":"Super Hero","exe":["SuperHero.exe"]}],
      "suspicious_dirs":["\\AppData\\Local\\Temp\\","\\Downloads\\","\\Desktop\\"],
      "signatures":{
        "processes":[
          {"match":"cheatengine","label":"Cheat Engine","severity":"high"},
          {"match":"x64dbg","label":"x64dbg","severity":"high"},
          {"match":"extreme injector","label":"Extreme Injector","severity":"high"}],
        "windows":[{"match":"cheat engine","label":"Cheat Engine","severity":"high"}],
        "drivers":[{"match":"dbk64","label":"Driver do Cheat Engine","severity":"high"}],
        "modules":[{"match":"speedhack","label":"Speedhack","severity":"high"}],
        "devices":[
          {"match":"VEN_10EE&DEV_0666","label":"FPGA Xilinx com ID padrão do pcileech (placa DMA)","severity":"high"},
          {"match":"VEN_10EE","label":"Dispositivo PCI Xilinx/AMD FPGA (possível DMA)","severity":"medium"},
          {"match":"VID_2508","label":"ConsoleTuner/Cronus (família Titan/CronusMax)","severity":"high"},
          {"match":"VID_2341","label":"Arduino (pode emular mouse/teclado)","severity":"medium"},
          {"match":"VID_16C0&PID_047E","label":"Teensy Mouse","severity":"high"},
          {"match":"VID_16C0&PID_0482","label":"Teensy com firmware de mouse/teclado (controle externo)","severity":"high"},
          {"match":"VID_16C0&PID_0487","label":"Teensy HID generico (emula teclado/mouse)","severity":"high"},
          {"match":"VID_16C0&PID_0478","label":"Teensy em modo de controle (KMBox-like)","severity":"high"},
          {"match":"VID_2508&PID_0032","label":"Titan Two se passando por controle","severity":"high"},
          {"match":"VID_1209","label":"pid.codes/KMBox e equivalentes (aparelho de controle)","severity":"high"},
          {"match":"VID_1A86","label":"CH340/CH9102 serial (base de KMBox e firmwares proprios)","severity":"medium"},
          {"match":"VID_239A","label":"Adafruit (Feather/QTPy): pode ser so sensor, nao controle","severity":"low"},
          {"match":"VID_2E8A","label":"Raspberry Pi RP2040/RP2350 (pode emular mouse/teclado)","severity":"medium"}] } }
    """;
}

/// <summary>v1.4 masquerade: {"name":"winrar.exe","signer":"win.rar GmbH","paths":["\Program Files\WinRAR\\"]}.</summary>
public sealed class MasqueradeRule
{
    public string Name { get; set; } = "";
    public string Signer { get; set; } = "";
    public List<string> Paths { get; set; } = new();
}
