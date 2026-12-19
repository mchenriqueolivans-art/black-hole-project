using System.Buffers.Binary;
using System.Text.Json;
using HidraAC.Checks;
using HidraAC.Core;
using HidraAC.Net;

// Testes simples sem framework: `dotnet run --project tests/HidraAC.Tests`. Sai com 1 se algo falhar.

if (args.Length == 2 && args[0] == "--ui-preview") return UiPreview.Render(args[1]);
if (args.Length == 1 && args[0] == "--agent-smoke") return AgentSmoke.Run();
if (args.Length == 1 && args[0] == "--tray-smoke") return TraySmoke.Run();
if (args.Length == 1 && args[0] == "--splash-smoke") return SplashSmoke.Run();
if (args.Length == 1 && args[0] == "--ban-smoke") return BanSmoke.Run();
if (args.Length == 1 && args[0] == "--notice-smoke") return NoticeSmoke.Run();
if (args.Length == 1 && args[0] == "--ui-stress") return UiStress.Run();
if (args.Length >= 1 && args[0] == "--cover-smoke") return CoverSmoke.Run(args.Length > 1 ? args[1] : null);
if (args.Length == 1 && args[0] == "--net-usage-smoke") return R28QuatroFontesTests.NetUsageSmoke();
if (args.Length == 2 && args[0] == "--make-icon")
{
    using var ico = File.Create(args[1]);
    HidraAC.UI.IconFactory.WriteIco(ico, new[] { 16, 24, 32, 48, 64, 256 }); // do emblema (assets/hidra-icon-256.png)
    Console.WriteLine("icone gravado em " + args[1]);
    return 0;
}

var t = new T();

// ---------------------------------------------------------------- codigo de pareamento
t.Group("PairCode");
t.Eq(Norm("abcd-2345"), "ABCD-2345", "minusculo com traco");
t.Eq(Norm("ABCD2345"), "ABCD-2345", "sem traco");
t.Eq(Norm("  abcd 2345 "), "ABCD-2345", "com espacos");
t.Eq(Norm("ab cd-23 45"), "ABCD-2345", "espacos no meio");
t.Eq(Norm("ABCD–2345"), "ABCD-2345", "travessao do Word");
t.Eq(Norm("ABCD-234"), null, "curto demais");
t.Eq(Norm("ABCD-23456"), null, "longo demais");
t.Eq(Norm("ABCD-2340"), null, "0 nao esta no alfabeto");
t.Eq(Norm("ABCI-2345"), null, "I nao esta no alfabeto");
t.Eq(Norm("ABCO-2345"), null, "O nao esta no alfabeto");
t.Eq(Norm(""), null, "vazio");
t.Eq(Norm(null), null, "nulo");

// ---------------------------------------------------------------- assinaturas
t.Group("SignatureMatcher");
var sigs = new List<Signature>
{
    new() { Match = "cheatengine", Label = "Cheat Engine", Severity = "high" },
    new() { Match = "", Label = "vazio", Severity = "high" },
    new() { Match = "   ", Label = "branco", Severity = "high" },
};
t.Eq(SignatureMatcher.Matches("CheatEngine-x86_64", sigs).Count(), 1, "trecho sem diferenciar maiusculas");
t.Eq(SignatureMatcher.Matches("notepad", sigs).Count(), 0, "nao bate");
t.Eq(SignatureMatcher.Matches("", sigs).Count(), 0, "texto vazio nunca bate");
t.Eq(SignatureMatcher.Matches("qualquer", new[] { new Signature { Match = "" } }).Count(), 0, "assinatura vazia e ignorada");
t.Eq(SignatureMatcher.Matches("CHEATENGINE-X86_64.EXE-1A2B3C4D.pf", sigs).Single().Label, "Cheat Engine", "nome de .pf");
t.Eq(SignatureMatcher.StripExe("SuperHero.EXE"), "SuperHero", "tira .exe");
t.Eq(SignatureMatcher.StripExe("SuperHero"), "SuperHero", "sem .exe fica igual");
var sh = new GameDef { Id = "superhero", Name = "Super Hero", Exe = new() { "SuperHero.exe" } };
t.True(SignatureMatcher.IsGameExe("superhero", sh), "jogo: ProcessName sem .exe");
t.True(SignatureMatcher.IsGameExe("SUPERHERO.exe", sh), "jogo: com .exe e maiusculas");
t.False(SignatureMatcher.IsGameExe("SuperHeroLauncher", sh), "jogo: nome inteiro, nao trecho");
t.Eq(SignatureMatcher.FileName(@"\Device\HarddiskVolume3\Users\x\Downloads\cheatengine.exe"), "cheatengine.exe", "nome do arquivo no caminho BAM");
t.True(SignatureMatcher.InSuspiciousDir(@"C:\Users\x\AppData\Local\Temp\inj.dll", new[] { @"\AppData\Local\Temp\" }, out _), "pasta suspeita");
t.True(SignatureMatcher.InSuspiciousDir(@"c:\users\x\downloads\a.dll", new[] { @"\Downloads\" }, out _), "pasta suspeita sem maiusculas");
t.False(SignatureMatcher.InSuspiciousDir(@"C:\Windows\System32\kernel32.dll", new[] { @"\Downloads\" }, out _), "pasta normal");

// ---------------------------------------------------------------- aparelhos (cabo)
t.Group("Devices");
var devSigs = Policy.BuiltIn().Signatures.Devices;
t.Eq(devSigs.Count, 13, "politica embutida tem 13 assinaturas de aparelho");
t.Eq(SignatureMatcher.MatchesAny(new[] { @"USB\VID_2341&PID_8036\5&1A2B3C&0&2", "Arduino Leonardo" }, devSigs).Single().Label, "Arduino (pode emular mouse/teclado)", "Arduino por VID");
t.Eq(SignatureMatcher.BestMatch(new[] { @"usb\vid_2508&pid_0032\abc", "" }, devSigs)!.Label, "Titan Two se passando por controle", "trecho mais longo ganha no mesmo VID");
t.Eq(SignatureMatcher.BestMatch(new[] { @"usb\vid_2508&pid_8000\abc", "" }, devSigs)!.Label, "ConsoleTuner/Cronus (família Titan/CronusMax)", "Cronus sem maiusculas");
t.Eq(SignatureMatcher.MatchesAny(new[] { @"PCI\VEN_10EE&DEV_7021&SUBSYS_000710EE&REV_00\4&2", "Xilinx" }, devSigs).Single().Label, "Dispositivo PCI Xilinx/AMD FPGA (possível DMA)", "FPGA por VEN");
t.Eq(SignatureMatcher.MatchesAny(new[] { @"USB\VID_046D&PID_C52B\6&1", "Logitech Unifying" }, devSigs).Count(), 0, "mouse comum nao bate");
t.Eq(SignatureMatcher.MatchesAny(new[] { @"USB\VID_1234&PID_0001\1", "KMBox Net" },
    new[] { new Signature { Match = "kmbox", Label = "KMBox" } }).Count(), 1, "bate pelo nome amigavel");
t.Eq(SignatureMatcher.MatchesAny(new[] { @"USB\VID_2341&PID_8036\1", "Arduino VID_2341" }, devSigs).Count(), 1, "id e nome batendo contam uma vez");
t.Eq(DeviceClasses.PhysicalKey(@"HID\VID_258A&PID_002A&MI_01&COL08\7&F76102C&0&0007"), "VID_258A&PID_002A", "chave fisica VID/PID");
t.Eq(DeviceClasses.PhysicalKey(@"HID\VEN_04F3&COL01\5&4B13DEE&0&0000"), "VEN_04F3", "chave fisica VEN");
t.Eq(DeviceClasses.PhysicalKey(@"PCI\VEN_10EE&DEV_7021&SUBSYS_1\4"), "VEN_10EE&DEV_7021", "chave fisica PCI");
t.Eq(DeviceClasses.PhysicalKey(@"ACPI\PNP0F13\4&1"), @"ACPI\PNP0F13\4&1", "sem VID usa o id inteiro");
t.True(DeviceClasses.IsTracked(@"USB\VID_1\x") && DeviceClasses.IsTracked(@"hid\x") && DeviceClasses.IsTracked(@"PCI\VEN_1"), "USB/HID/PCI acompanhados");
t.False(DeviceClasses.IsTracked(@"ACPI\PNP0A08\0") || DeviceClasses.IsTracked(@"SWD\MMDEVAPI\x"), "ACPI/SWD nao");

var mouse = DeviceClasses.Mouse;
var baseDevs = new List<PnpDevice>
{
    new(@"HID\VID_1D57&PID_FA60&MI_01\7&1C0ED69D&0&0000", "Mouse HID", mouse),
    new(@"HID\VID_1D57&PID_FA60&MI_01&COL02\7&1", "Mouse HID", mouse),
    new(@"ACPI\PNP0A08\0", "PCI Express Root", Guid.Empty),
};
var tracker = new DeviceTracker();
var now = new DateTime(2026, 12, 1, 22, 10, 0, DateTimeKind.Utc);
var pol = Policy.BuiltIn();
var r1 = DeviceCheck.Evaluate(baseDevs, pol, tracker, now);
t.Eq(r1.Count, 0, "primeira varredura so grava a base (e colecoes do mesmo mouse contam 1)");
var withArduino = baseDevs.Append(new PnpDevice(@"USB\VID_2341&PID_8036\5&1", "Arduino Leonardo", Guid.Empty)).ToList();
var r2 = DeviceCheck.Evaluate(withArduino, pol, tracker, now);
t.True(r2.Any(f => f.Code == FindingCodes.DeviceMatch && f.Label.StartsWith("Arduino") && f.Severity == "medium"), "DEVICE_MATCH Arduino");
t.True(r2.Any(f => f.Code == FindingCodes.DeviceConnected && f.Severity == "low" && f.Detail.Contains("VID_2341")), "DEVICE_CONNECTED low");
var r3 = DeviceCheck.Evaluate(baseDevs, pol, tracker, now);
t.True(r3.Any(f => f.Code == FindingCodes.DeviceRemoved && f.Severity == "info"), "DEVICE_REMOVED info");
var threeMice = baseDevs.Concat(new[]
{
    new PnpDevice(@"HID\VID_2508&PID_0001\1", "Mouse HID", mouse),
    new PnpDevice(@"HID\VID_1A86&PID_E026\1", "Mouse HID", mouse),
}).ToList();
t.Eq(DeviceClasses.CountMice(threeMice), 3, "3 mouses fisicos");
t.True(DeviceCheck.Evaluate(threeMice, pol, new DeviceTracker(), now).Any(f => f.Code == FindingCodes.DeviceMultipleMice && f.Severity == "low"), "DEVICE_MULTIPLE_MICE com 3");

// ---------------------------------------------------------------- hwid
t.Group("HwidHash");
t.Eq(HwidHash.Hash("abc"), "22bff791a904f01be4a2f864be82d0757a13afa20e23311de711506a6fa4a594", "sha256(\"hidra:abc\")");
t.Eq(HwidHash.Hash("  abc  "), HwidHash.Hash("abc"), "apara antes de hashear");
t.Eq(HwidHash.Hash(""), "", "vazio vira \"\"");
t.Eq(HwidHash.Hash(null), "", "nulo vira \"\"");
t.True(HwidHash.Hash("x").All(c => c is >= '0' and <= '9' or >= 'a' and <= 'f') && HwidHash.Hash("x").Length == 64, "hex minusculo de 64");
t.True(HwidHash.IsGenericBoardUuid("00000000-0000-0000-0000-000000000000"), "placa generica 0000");
t.True(HwidHash.IsGenericBoardUuid("FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF"), "placa generica FFFF");
t.True(HwidHash.IsGenericBoardUuid("ffffffff-1234-5678-9abc-def012345678"), "placa FFFFFFFF-...");
t.True(HwidHash.IsGenericBoardUuid("03000200-0400-0500-0006-000700080009"), "placa padrao 03000200-...");
t.True(HwidHash.IsGenericBoardUuid("11111111-1111-1111-1111-111111111111"), "mesmo digito repetido");
t.True(HwidHash.IsGenericBoardUuid(""), "vazia");
t.False(HwidHash.IsGenericBoardUuid("4C4C4544-0042-3510-8058-B4C04F4A3732"), "placa real");
t.Eq(HwidHash.Hash(HwidHash.CleanBoard("4C4C4544-0042-3510-8058-B4C04F4A3732")), "e66929b4093fa0e17d568a8d5df4c58a29061d1517065ec7bc37e4d9cdc247e6", "hash da placa real");
t.Eq(HwidHash.Hash(HwidHash.CleanBoard("03000200-0400-0500-0006-000700080009")), "", "placa generica manda \"\"");

// ---------------------------------------------------------------- deduplicacao
t.Group("FindingDeduper");
var d = new FindingDeduper();
var fa = Finding.Create("PROCESS_MATCH", "high", "Cheat Engine", "cheatengine-x86_64.exe (pid 4312)");
var fa2 = Finding.Create("PROCESS_MATCH", "high", "Cheat Engine", "cheatengine-x86_64.exe (pid 4312)");
var fb = Finding.Create("PROCESS_MATCH", "high", "Cheat Engine", "cheatengine-x86_64.exe (pid 999)");
t.Eq(d.Unsent(new[] { fa, fa2, fb }).Count, 2, "repetido no mesmo lote conta 1");
d.MarkSent(new[] { fa });
t.Eq(d.Unsent(new[] { fa2, fb }).Count, 1, "ja enviado nao volta");
t.Eq(d.Unsent(new[] { fb }).Single().Detail, fb.Detail, "pid diferente e outro achado");
t.Eq(d.FirstSeen(new[] { fa, fb }).Count, 2, "primeira vez visto");
t.Eq(d.FirstSeen(new[] { fa2, fb }).Count, 0, "segunda vez nao");
t.Eq(Enumerable.Range(0, 120).Select(i => i).Chunk(50).Count(), 3, "lotes de 50");

// ---------------------------------------------------------------- achados
t.Group("Finding");
var longF = Finding.Create("X", "HIGH", new string('l', 500), new string('d', 500), new DateTime(2026, 12, 1, 22, 10, 0, DateTimeKind.Utc));
t.Eq(longF.Detail.Length, 300, "detail ate 300");
t.Eq(longF.Severity, "high", "severidade minuscula");
t.Eq(longF.ObservedAt, "2026-12-01T22:10:00Z", "observed_at ISO UTC");
t.Eq(Severity.Normalize("critico"), "medium", "severidade desconhecida vira medium");
t.Eq(AgentStates.From(new[] { Finding.Create("GAME_MODULES_UNREADABLE", "info", "a", "b") }), "protegido", "so info = protegido");
t.Eq(AgentStates.From(new[] { Finding.Create("NOT_ADMIN", "medium", "a", "b") }), "alerta", "medium = alerta");
t.Eq(AgentStates.OpenCount(new[] { Finding.Create("A", "info", "a", "b"), Finding.Create("B", "low", "a", "b") }), 1, "findings_open ignora info");

// ---------------------------------------------------------------- BAM
t.Group("BamParser");
var epoch = new byte[] { 0x00, 0x80, 0x3E, 0xD5, 0xDE, 0xB1, 0x9D, 0x01 };
t.Eq(BamParser.ParseLastRun(epoch), new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc), "FILETIME LE de 1970-01-01");
var when = new DateTime(2026, 12, 1, 22, 10, 0, DateTimeKind.Utc);
var buf = new byte[24];
BinaryPrimitives.WriteInt64LittleEndian(buf, when.ToFileTimeUtc());
t.Eq(BamParser.ParseLastRun(buf), when, "24 bytes, primeiros 8 = FILETIME");
t.Eq(BamParser.ParseLastRun(new byte[4]), null, "menos de 8 bytes");
t.Eq(BamParser.ParseLastRun(new byte[8]), null, "zero = sem data");
t.Eq(BamParser.ParseLastRun(null), null, "nulo");
t.Eq(BamParser.ParseLastRun(new byte[] { 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0x7F }), null, "fora do intervalo");

// ---------------------------------------------------------------- servidor e versao
t.Group("ServerUrl / VersionUtil / CliOptions");
t.Eq(Url("https://blackholecup.com.br"), "https://blackholecup.com.br/", "https padrao");
t.Eq(Url("https://blackholecup.com.br/hidra?x=1"), "https://blackholecup.com.br/", "so esquema+host");
t.Eq(Url("http://127.0.0.1:8911"), "http://127.0.0.1:8911/", "http local com porta");
t.Eq(Url("http://localhost:8911/"), "http://localhost:8911/", "http localhost");
t.Eq(Url("http://blackholecup.com.br"), null, "http remoto recusado");
t.Eq(Url("http://127.0.0.1.evil.com"), null, "truque de host recusado");
t.Eq(Url("ftp://127.0.0.1"), null, "ftp recusado");
t.Eq(Url("https://user:pw@host.com"), null, "userinfo recusado");
t.Eq(Url("lixo"), null, "lixo recusado");
t.False(VersionUtil.IsOutdated("1.0.0", "1.0.0"), "mesma versao");
t.True(VersionUtil.IsOutdated("1.0.0", "1.0.1"), "abaixo do minimo");
t.False(VersionUtil.IsOutdated("1.2.0", "1.1.9"), "acima do minimo");
t.False(VersionUtil.IsOutdated("1.0.0", ""), "sem minimo");
t.True(VersionUtil.IsOutdated("1.0.0", "2"), "minimo so com major");
var o1 = CliOptions.Parse(new[] { "--server", "http://127.0.0.1:8911", "--selftest" });
t.True(o1.SelfTest && o1.Server == "http://127.0.0.1:8911", "--server url --selftest");
t.Eq(CliOptions.Parse(new[] { "--server=https://x.com" }).Server, "https://x.com", "--server=url");
t.False(CliOptions.Parse(Array.Empty<string>()).SelfTest, "padrao = bandeja");
t.Eq(ImageMath.FitWidth(3840, 2160, 1600), (1600, 900), "4K -> 1600x900");
t.Eq(ImageMath.FitWidth(1280, 720, 1600), (1280, 720), "menor que 1600 nao aumenta");

// ---------------------------------------------------------------- servicos
t.Group("ServiceDefaults");
t.Eq(ServiceDefaults.StartName(2), "auto", "2 = auto");
t.Eq(ServiceDefaults.StartName(3), "manual", "3 = manual");
t.Eq(ServiceDefaults.StartName(4), "disabled", "4 = disabled");
t.Eq(ServiceDefaults.StartName(null), "unknown", "sem valor = unknown");
t.Eq(ServiceDefaults.NormalStartFor("SSDPSRV"), "demand", "SSDPSRV manual");
t.Eq(ServiceDefaults.NormalStartFor("DusmSvc"), "auto", "DusmSvc automatico");
t.Eq(ServiceDefaults.NormalStartFor("DiagTrack"), "auto", "DiagTrack automatico");
t.True(ServiceDefaults.IsSafeName("SysMain"), "nome seguro");
t.False(ServiceDefaults.IsSafeName("SysMain & del x"), "nome com espaco/&");
t.False(ServiceDefaults.IsSafeName(@"..\..\x"), "nome com barra");
t.Eq(ServiceDefaults.RequiredNames.Length, 8, "8 servicos obrigatorios");

// ---------------------------------------------------------------- politica
t.Group("Policy");
const string policyJson = """
{ "version":"2026.12.01-1",
  "min_app_version":"1.0.0",
  "heartbeat_seconds":15, "scan_seconds":60, "print_minutes":3,
  "prefetch_min_files":10,
  "required_services":[{"name":"PcaSvc","label":"PcaSvc"},{"name":"DPS","label":"DPS"},{"name":"DusmSvc","label":"DusmSvc"},
    {"name":"EventLog","label":"EventLog"},{"name":"SysMain","label":"SysMain"},{"name":"SSDPSRV","label":"SSDPSRV"},
    {"name":"CDPSvc","label":"CDPSvc"},{"name":"DiagTrack","label":"DiagTrack"}],
  "games":[{"id":"superhero","name":"Super Hero","exe":["SuperHero.exe"]}],
  "suspicious_dirs":["\\AppData\\Local\\Temp\\","\\Downloads\\","\\Desktop\\"],
  "signatures":{
    "processes":[{"match":"cheatengine","label":"Cheat Engine","severity":"high"}],
    "windows":[{"match":"cheat engine","label":"Cheat Engine","severity":"high"}],
    "drivers":[{"match":"dbk64","label":"Driver do Cheat Engine","severity":"high"}],
    "modules":[{"match":"speedhack","label":"Speedhack","severity":"high"}],
    "devices":[{"match":"VID_2341","label":"Arduino","severity":"medium"}] } }
""";
var p = Policy.Parse(policyJson);
t.Eq(p.Version, "2026.12.01-1", "version");
t.Eq(p.MinAppVersion, "1.0.0", "min_app_version");
t.Eq((p.HeartbeatSeconds, p.ScanSeconds, p.PrintMinutes, p.PrefetchMinFiles), (15, 60, 3, 10), "intervalos");
t.Eq(p.RequiredServices.Count, 8, "8 servicos");
t.Eq(p.Games.Single().Exe.Single(), "SuperHero.exe", "games[].exe");
t.Eq(p.SuspiciousDirs[0], @"\AppData\Local\Temp\", "suspicious_dirs com barras");
t.Eq(p.Signatures.Modules.Single().Label, "Speedhack", "signatures.modules");
t.Eq(p.Signatures.Devices.Single().Match, "VID_2341", "signatures.devices");
var pEmpty = Policy.Parse("""{"version":"v","heartbeat_seconds":1,"scan_seconds":0,"required_services":null,"signatures":{"processes":[{"match":"","label":"x"},{"match":"abcd","severity":"bad"}]}}""");
t.Eq(pEmpty.HeartbeatSeconds, 5, "batimento minimo 5 s");
t.Eq(pEmpty.ScanSeconds, 60, "scan 0 vira padrao 60");
t.Eq(pEmpty.RequiredServices.Count, 8, "sem servicos usa os 8 padrao");
t.Eq(pEmpty.Signatures.Processes.Count, 1, "assinatura vazia removida");
t.Eq(pEmpty.Signatures.Processes[0].Severity, "medium", "severidade ruim vira medium");
t.Eq(pEmpty.Signatures.Processes[0].Label, "abcd", "label vazio vira o match");
t.Eq(pEmpty.Signatures.Devices.Count, 0, "sem devices = lista vazia");
var builtIn = Policy.BuiltIn();
t.Eq(builtIn.RequiredServices.Select(s => s.Name), ServiceDefaults.RequiredNames, "politica embutida = 8 servicos da regra");

// ---------------------------------------------------------------- DTOs x exemplos do PROTOCOLO.md
t.Group("Protocolo (ida e volta)");
RoundTrip<PairRequest>("""
{ "code":"ABCD-2345",
  "hwid":{"machine":"aa","board":"","disk":"cc"},
  "device_name":"PC-DO-JOGADOR",
  "app_version":"1.0.0",
  "build_hash":"ff" }
""", exact: true, "parear (pedido)");
RoundTrip<PairResponse>("""
{"ok":true,"token":"0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef","player":{"discord_id":"123","name":"Fulano"},"policy":
""" + policyJson + "}", exact: false, "parear (resposta)");
var pr = Json.Deserialize<PairResponse>("""{"ok":true,"token":"t","player":{"discord_id":"123","name":"Fulano"},"policy":""" + policyJson + "}")!;
t.Eq(pr.Player!.DiscordId, "123", "player.discord_id");
t.Eq(pr.Policy!.Games.Single().Id, "superhero", "policy dentro do parear");
RoundTrip<PolicyResponse>("""{"ok":true,"policy":""" + policyJson + "}", exact: false, "politica");
RoundTrip<HeartbeatRequest>("""
{ "seq":12, "boot_id":"6f1c3f1e-0000-4000-8000-000000000000",
  "state":"protegido",
  "game":{"id":"superhero","running":true},
  "services":[{"name":"SysMain","running":true,"start":"auto"}],
  "findings_open":0, "app_version":"1.0.0", "build_hash":"ab", "debugger":false,
  "admin":true, "monitors":2, "scan_errors":0 }
""", exact: true, "sinal (pedido)");
RoundTrip<HeartbeatRequest>("""
{ "seq":1, "boot_id":"b", "state":"parado", "game":{"id":null,"running":false}, "services":[],
  "findings_open":2, "app_version":"1.0.0", "build_hash":"", "debugger":true, "admin":false, "monitors":1, "scan_errors":0 }
""", exact: true, "sinal com game.id null");
RoundTrip<HeartbeatResponse>("""{"ok":true,"next_seconds":15,"policy_version":"2026.12.01-1","command":null}""", exact: true, "sinal (resposta, command null)");
var hb = Json.Deserialize<HeartbeatResponse>("""{"ok":true,"next_seconds":15,"policy_version":"x","command":"print"}""")!;
t.Eq((hb.NextSeconds, hb.Command), ((int?)15, "print"), "command print");
RoundTrip<FindingsRequest>("""
{ "boot_id":"b", "findings":[
  {"code":"PROCESS_MATCH","severity":"high","label":"Cheat Engine",
   "detail":"cheatengine-x86_64.exe (pid 4312)","observed_at":"2026-12-01T22:10:00Z"} ] }
""", exact: true, "achados (pedido)");
RoundTrip<FindingsResponse>("""{"ok":true,"accepted":1}""", exact: true, "achados (resposta)");
RoundTrip<PrintResponse>("""{"ok":true,"id":123}""", exact: true, "print (resposta)");
RoundTrip<ExitRequest>("""{"boot_id":"b"}""", exact: true, "sair (pedido)");
RoundTrip<ErrorResponse>("""{"ok":false,"error":"invalid_code","message":"texto para a pessoa"}""", exact: true, "erro");
var err = new ApiResult<PairResponse> { Status = 400, Error = "invalid_code" };
t.Eq(ErrorText.For(err), "Código inválido ou vencido. Pegue outro no launcher, em HIDRA SECURITY.", "mensagem de codigo invalido");
t.Eq(ErrorText.For(new ApiResult<PairResponse> { Status = 403, Error = "banned", Message = "Banido até 10 Dez" }), "Banido até 10 Dez", "usa a mensagem do servidor");
t.True(ErrorText.For(new ApiResult<PairResponse> { Status = 0 }).StartsWith("Sem conexão"), "rede");
t.True(new ApiResult<HeartbeatResponse> { Status = 409 }.Stale, "409 = stale");
t.True(new ApiResult<HeartbeatResponse> { Status = 401, Error = "revoked" }.Revoked && !new ApiResult<HeartbeatResponse> { Status = 401 }.Revoked, "401 = revoked (so com o erro do servidor)");
t.True(new ApiResult<HeartbeatResponse> { Status = 426, Error = "outdated" }.Outdated && !new ApiResult<HeartbeatResponse> { Status = 426 }.Outdated, "426 = outdated (so com o erro do servidor)");

V11Tests.Run(t);
R5Tests.Run(t);
R6Tests.Run(t);
R7Tests.Run(t);
R8Tests.Run(t);
R9Tests.Run(t);
R10Tests.Run(t);
R11Tests.Run(t);
R12Tests.Run(t);
R13Tests.Run(t);
WindowPlacementTests.Run(t);
R14Tests.Run(t);
R15Tests.Run(t);
R16Tests.Run(t);
R17Tests.Run(t);
R18Tests.Run(t);
R18RawTests.Run(t);
R19Tests.Run(t);
R19AprimoraTests.Run(t);
VisualTests.Run(t);
R20Tests.Run(t);
R20AprimoraTests.Run(t);
R21Tests.Run(t);
R22VigiaTests.Run(t);
R23FechamentoTests.Run(t);
R24CofreTests.Run(t);
R25AtualizacaoTests.Run(t);
R26SegurancaTests.Run(t);
R27LancadorTests.Run(t);
R28QuatroFontesTests.Run(t);

return t.Finish();

static string? Norm(string? s) => PairCode.TryNormalize(s, out var c) ? c : null;
static string? Url(string s) => ServerUrl.TryParse(s, true, out var u, out _) ? u!.ToString() : null; // regras do build de teste

void RoundTrip<TDto>(string exampleJson, bool exact, string name)
{
    try
    {
        var dto = Json.Deserialize<TDto>(exampleJson);
        var back = Json.Serialize(dto);
        using var expected = JsonDocument.Parse(exampleJson);
        using var actual = JsonDocument.Parse(back);
        var diff = JsonCompare.Diff(expected.RootElement, actual.RootElement, exact, "$");
        t.True(diff is null, name + (diff is null ? "" : " -> " + diff));
    }
    catch (Exception ex)
    {
        t.True(false, name + " -> " + ex.Message);
    }
}

internal static class JsonCompare
{
    /// <summary>null se igual. exact=false: tudo do exemplo precisa existir igual (campos extras na saida podem).</summary>
    public static string? Diff(JsonElement e, JsonElement a, bool exact, string path)
    {
        if (e.ValueKind != a.ValueKind) return $"{path}: tipo {e.ValueKind} != {a.ValueKind}";
        switch (e.ValueKind)
        {
            case JsonValueKind.Object:
                foreach (var prop in e.EnumerateObject())
                {
                    if (!a.TryGetProperty(prop.Name, out var av)) return $"{path}.{prop.Name}: faltando";
                    var d = Diff(prop.Value, av, exact, $"{path}.{prop.Name}");
                    if (d is not null) return d;
                }
                if (exact)
                {
                    foreach (var prop in a.EnumerateObject())
                        if (!e.TryGetProperty(prop.Name, out _)) return $"{path}.{prop.Name}: sobrando";
                }
                return null;
            case JsonValueKind.Array:
                var ea = e.EnumerateArray().ToList();
                var aa = a.EnumerateArray().ToList();
                if (ea.Count != aa.Count) return $"{path}: {ea.Count} itens != {aa.Count}";
                for (var i = 0; i < ea.Count; i++)
                {
                    var d = Diff(ea[i], aa[i], exact, $"{path}[{i}]");
                    if (d is not null) return d;
                }
                return null;
            case JsonValueKind.Number:
                return e.GetDecimal() == a.GetDecimal() ? null : $"{path}: {e} != {a}";
            case JsonValueKind.String:
                return e.GetString() == a.GetString() ? null : $"{path}: \"{e}\" != \"{a}\"";
            default:
                return null;
        }
    }
}

internal sealed class T
{
    private int _pass, _fail;
    private string _group = "";

    public void Group(string name)
    {
        _group = name;
        Console.WriteLine($"-- {name}");
    }

    public void True(bool cond, string name)
    {
        if (cond) _pass++;
        else
        {
            _fail++;
            Console.WriteLine($"FALHOU [{_group}] {name}");
        }
    }

    public void False(bool cond, string name) => True(!cond, name);

    public void Eq<TV>(TV actual, TV expected, string name)
    {
        bool ok = actual is System.Collections.IEnumerable ae and not string && expected is System.Collections.IEnumerable ee and not string
            ? ae.Cast<object?>().SequenceEqual(ee.Cast<object?>())
            : EqualityComparer<TV>.Default.Equals(actual, expected);
        True(ok, ok ? name : $"{name}: esperado <{expected}> veio <{actual}>");
    }

    public int Finish()
    {
        Console.WriteLine();
        Console.WriteLine($"Resultado: {_pass} passaram, {_fail} falharam");
        return _fail == 0 ? 0 : 1;
    }
}
