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
}

public sealed class RequiredService
{
    public string Name { get; set; } = "";
    public string Label { get; set; } = "";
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
    public List<RequiredService> RequiredServices { get; set; } = new();
    public List<GameDef> Games { get; set; } = new();
    public List<string> SuspiciousDirs { get; set; } = new();
    public Signatures Signatures { get; set; } = new();

    /// <summary>Troca nulos por listas vazias, limita intervalos e normaliza severidades.</summary>
    public Policy Normalize()
    {
        Version ??= "";
        MinAppVersion ??= "";
        HeartbeatSeconds = Math.Clamp(HeartbeatSeconds <= 0 ? 15 : HeartbeatSeconds, 5, 600);
        ScanSeconds = Math.Clamp(ScanSeconds <= 0 ? 60 : ScanSeconds, 10, 3600);
        PrintMinutes = Math.Clamp(PrintMinutes <= 0 ? 3 : PrintMinutes, 1, 240);
        PrefetchMinFiles = Math.Max(0, PrefetchMinFiles);

        RequiredServices = (RequiredServices ?? new())
            .Where(s => s is not null && !string.IsNullOrWhiteSpace(s.Name))
            .Select(s => new RequiredService { Name = s.Name.Trim(), Label = string.IsNullOrWhiteSpace(s.Label) ? s.Name.Trim() : s.Label.Trim() })
            .ToList();
        if (RequiredServices.Count == 0) RequiredServices = ServiceDefaults.Required();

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
        return this;
    }

    private static List<Signature> Clean(List<Signature>? list)
        => (list ?? new())
            .Where(s => s is not null && !string.IsNullOrWhiteSpace(s.Match))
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
        {"name":"PcaSvc","label":"PcaSvc"},
        {"name":"DPS","label":"DPS"},
        {"name":"DusmSvc","label":"DusmSvc"},
        {"name":"EventLog","label":"EventLog"},
        {"name":"SysMain","label":"SysMain"},
        {"name":"SSDPSRV","label":"SSDPSRV"},
        {"name":"CDPSvc","label":"CDPSvc"},
        {"name":"DiagTrack","label":"DiagTrack"}],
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
          {"match":"VID_2341","label":"Arduino","severity":"medium"},
          {"match":"VID_2508","label":"Cronus Zen","severity":"high"},
          {"match":"VEN_10EE","label":"Placa FPGA Xilinx (DMA)","severity":"high"}] } }
    """;
}
