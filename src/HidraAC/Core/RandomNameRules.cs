using System.Text.RegularExpressions;

namespace HidraAC.Core;

/// <summary>Nota do nome: aleatorio (5+ pontos), a nota e os motivos que somaram.</summary>
public sealed record RandomNameResult(bool Random, int Score, string Reasons)
{
    public static readonly RandomNameResult No = new(false, 0, "");
}

/// <summary>
/// Nome de executavel sem sentido (app 1.17.0, protocolo v1.19): loaders de cheat costumam sair com nome de letras
/// sorteadas a cada download ("aD2T54IRZJ0nDjkP.exe", "GlyqSiKhaWxoyZQR.exe"). E uma pista FRACA: so vira achado
/// somada a outras (assinatura, pasta, execucao, rede, apagado...) e nunca passa de medium.
/// <para>Nao depende de maiuscula/minuscula para decidir (o SRUM entrega o nome em minusculas e o Prefetch em
/// maiusculas): a caixa so soma 1 ponto quando o nome tem as duas.</para>
/// </summary>
public static class RandomNameRules
{
    public const int MinLength = 10;
    public const int MaxLength = 40;
    public const int Threshold = 5;
    public const int MaxFindings = 8;
    public const int MaxNames = 3000;

    private static readonly HashSet<string> Extensions = new(StringComparer.OrdinalIgnoreCase) { "exe", "dll", "scr", "sys" };

    private static readonly Regex Alnum = new("^[A-Za-z0-9]+$", RegexOptions.CultureInvariant);

    /// <summary>Pedacos CamelCase: Palavra, palavra, SIGLA (sem engolir a maiuscula da palavra seguinte) ou digitos.</summary>
    private static readonly Regex CasePieces = new("[A-Z]?[a-z]+|[A-Z]+(?![a-z])|[0-9]+", RegexOptions.CultureInvariant);

    /// <summary>Nomes gerados por instalador, atualizador ou sistema que parecem sorteados mas nao sao cheat.</summary>
    private static readonly Regex[] Exceptions =
    {
        new(@"^\{?[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}\}?$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant),
        new(@"^[0-9a-f]{12,}$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant),
        new(@"^[0-9]+$", RegexOptions.CultureInvariant),
        new(@"^is-[a-z0-9]{4,6}", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant),
        new(@"^setup", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant),
        new(@"^unins\d+", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant),
        new(@"^nsis", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant),
        new(@"^tmp", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant),
        new(@"^~", RegexOptions.CultureInvariant),
        new(@"^_", RegexOptions.CultureInvariant),
        new(@"^dotnet", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant),
        new(@"^vc_?redist", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant),
    };

    /// <summary>
    /// Palavras (4+ letras) de software, jogos, PT e EN. Qualquer uma dentro do nome = nome com sentido.
    /// Lista embutida e fixa; a politica acrescenta trechos em random_name_allow.
    /// </summary>
    internal static readonly string[] Words =
    {
        // software e sistema
        "steam", "riot", "epic", "game", "games", "launcher", "launch", "update", "updater", "setup", "helper", "service",
        "client", "driver", "crash", "report", "reporter", "install", "installer", "uninstall", "valorant", "discord",
        "chrome", "java", "python", "overlay", "anti", "cheat", "easy", "battle", "eye", "agent", "host", "server",
        "manager", "monitor", "control", "center", "centre", "config", "settings", "setting", "system", "windows", "window",
        "micro", "soft", "microsoft", "google", "adobe", "intel", "nvidia", "radeon", "realtek", "logitech", "razer",
        "corsair", "steelseries", "asus", "lenovo", "dell", "acer", "samsung", "apple", "amazon", "mozilla", "firefox",
        "opera", "brave", "edge", "office", "word", "excel", "outlook", "teams", "zoom", "skype", "spotify", "music",
        "audio", "video", "media", "player", "play", "record", "recorder", "capture", "stream", "streamer", "studio",
        "broadcast", "camera", "voice", "sound", "speaker", "micro", "phone", "mouse", "keyboard", "input", "output",
        "print", "printer", "scan", "scanner", "shell", "power", "process", "runtime", "broker", "worker", "task",
        "tasks", "tray", "notify", "notification", "error", "debug", "test", "tool", "tools", "util", "utility",
        "utils", "assist", "assistant", "remote", "desktop", "screen", "share", "sync", "cloud", "drive", "disk",
        "file", "files", "folder", "explorer", "browser", "web", "view", "viewer", "edit", "editor", "code", "node",
        "compiler", "build", "make", "core", "frame", "framework", "native", "app", "apps", "application", "portable",
        "download", "downloader", "upload", "torrent", "backup", "restore", "recovery", "security", "secure", "guard",
        "defender", "protect", "protection", "shield", "firewall", "network", "net", "wifi", "bluetooth", "connect",
        "connection", "link", "mail", "chat", "message", "messenger", "social", "profile", "account", "login", "auth",
        "license", "store", "market", "shop", "pack", "package", "installer", "patch", "repair", "fixer", "cleaner",
        "clean", "optimizer", "boost", "booster", "turbo", "speed", "fast", "smart", "gaming", "gamer", "arena",
        "league", "legends", "fortnite", "minecraft", "roblox", "counter", "strike", "apex", "overwatch", "warzone",
        "duty", "call", "pubg", "rocket", "genshin", "impact", "fivem", "citizen", "rockstar", "ubisoft", "uplay",
        "origin", "blizzard", "xbox", "playstation", "nintendo", "unity", "unreal", "engine", "shipping", "handler",
        "container", "watch", "watcher", "daemon", "tracker", "logger", "loader", "inject", "injector", "hook",
        "medal", "encoder", "decoder", "render", "renderer", "graphics", "display", "monitor", "battery", "charge",
        "after", "burner", "rivatuner", "wallpaper", "paper", "theme", "skin", "icon", "font", "light", "dark",
        "auto", "hotkey", "macro", "click", "clicker", "timer", "clock", "time", "date", "calc", "calculator",
        "note", "notes", "notepad", "paint", "photo", "image", "picture", "gallery", "camera", "everything", "search",
        "index", "indexer", "quick", "look", "start", "menu", "experience", "widget", "widgets", "terminal", "console",
        "command", "prompt", "script", "power", "toys", "team", "viewer", "desk", "parsec", "virtual", "machine",
        "docker", "wsl", "linux", "kernel", "boot", "bios", "firmware", "flash", "memory", "storage", "health",
        "diagnostic", "diag", "support", "help", "info", "about", "version", "release", "beta", "alpha", "preview",
        "insider", "dev", "developer", "maintenance", "background", "foreground", "service", "services", "plugin",
        "addon", "extension", "module", "library", "loader", "bridge", "proxy", "tunnel", "vpn", "wire", "guard",
        "open", "close", "send", "sender", "receive", "ping", "speed", "test",
        "layer", "layers", "common", "local", "registry", "gecko", "fuzzy", "less", "assoc", "mjpeg", "jpeg",
        // portugues
        "jogo", "jogos", "programa", "atualiza", "instala", "servico", "cliente", "arquivo", "pasta", "imagem",
        "tela", "rede", "teclado", "janela", "sistema", "ajuda", "configura", "painel",
    };

    /// <summary>
    /// Siglas de software (3+ letras) que nao sao palavra mas aparecem em nome de dll/exe/driver de verdade
    /// ("libmfxhw64", "NgcCtnrSvc", "tpmvscmgrsvr", "d3d12SDKLayers"). Nao derrubam o nome sozinhas: so quando cobrem
    /// <see cref="AbbrevCoverage"/> ou mais das letras do nome. Varredura de 13.451 nomes de exe/dll/sys deste PC
    /// (Program Files, AppData, ProgramData, System32, SysWOW64, WinSxS, Prefetch) tinha 41 falsos "aleatorios";
    /// com isto, nenhum (lista nos testes R28).
    /// </summary>
    internal static readonly string[] Abbrevs =
    {
        "sdk", "lib", "mgr", "svc", "srv", "svr", "cfg", "mgmt", "d3d", "igfx", "mfx", "dxgi", "vcpkg", "msdtc", "ntlm",
        "kdc", "tcl", "perf", "cmd", "ctnr", "pkg", "def", "bcm", "pcie", "dhd", "bde", "stor", "pwd", "cmrt", "intc",
        "sdw", "bus", "asf", "src", "snk", "dec", "enc", "mkv", "mp4", "mp3", "mmc", "vsp", "res", "mspdb", "pdb", "cmf",
        "mtf", "ndk", "netfx", "sbs", "nfs", "com", "ngc", "pnp", "pnpx", "prx", "tpm", "vsc", "rmt", "ncl", "ttp", "cpp",
        "ucm", "tcp", "tcpci", "uwf", "wfds", "con", "wma", "lfx", "gfx", "dsp", "dll", "api", "dlg", "msg", "ole", "rpc",
        "wmi", "usb", "hid", "xml", "sql", "ssl", "tls", "http", "ftp", "dns", "gpu", "cpu", "nvme", "ahci", "acpi",
        "uefi", "dxva", "hlsl", "ogl", "dwm", "gdi", "crt", "ucrt", "msvc", "cli", "ctl", "drv", "ext", "fmt", "img",
        "ini", "mfc", "atl", "prn", "sys", "dbg", "evt", "etw", "wdf", "kmdf", "umdf", "hdmi", "nvapi", "amd", "intl",
    };

    /// <summary>Fracao das letras coberta por siglas a partir da qual o nome e de software (nao sorteado).</summary>
    public const double AbbrevCoverage = 0.5;

    /// <summary>Fracao das letras do nome (minusculo) coberta por <see cref="Abbrevs"/>.</summary>
    public static double CoveredByAbbrevs(string lower)
    {
        var covered = new bool[lower.Length];
        foreach (var a in Abbrevs)
        {
            for (var i = lower.IndexOf(a, StringComparison.Ordinal); i >= 0; i = lower.IndexOf(a, i + 1, StringComparison.Ordinal))
                for (var j = i; j < i + a.Length; j++) covered[j] = true;
        }
        int letters = 0, hit = 0;
        for (var i = 0; i < lower.Length; i++)
        {
            if (!char.IsAsciiLetterLower(lower[i])) continue;
            letters++;
            if (covered[i]) hit++;
        }
        return letters == 0 ? 0 : hit / (double)letters;
    }

    /// <summary>~150 pares de letras comuns em PT+EN (o resto conta como par raro).</summary>
    private static readonly HashSet<string> CommonPairs = new(StringComparer.Ordinal)
    {
        "th", "he", "in", "er", "an", "re", "on", "at", "en", "nd", "ti", "es", "or", "te", "of", "ed", "is", "it",
        "al", "ar", "st", "to", "nt", "ng", "se", "ha", "as", "ou", "io", "le", "ve", "co", "me", "de", "hi", "ri",
        "ro", "ic", "ne", "ea", "ra", "ce", "li", "ch", "ll", "be", "ma", "si", "om", "ur", "ca", "el", "ta", "la",
        "ns", "di", "fo", "ho", "pe", "ec", "pr", "no", "ct", "us", "ac", "ot", "il", "tr", "ly", "nc", "et", "ut",
        "ss", "so", "rs", "un", "lo", "wa", "ge", "ie", "wh", "ee", "wi", "em", "ad", "ol", "rt", "po", "we", "na",
        "ul", "ni", "ts", "mo", "ow", "pa", "im", "mi", "ai", "sh", "ir", "su", "id", "os", "iv", "ia", "am", "fi",
        "ci", "vi", "pl", "ig", "tu", "ev", "ld", "ry", "mp", "fe", "bl", "ab", "gh", "ty", "op", "wo", "sa", "ay",
        "ex", "ke", "fr", "oo", "av", "ag", "if", "ap", "gr", "od", "bo", "sp", "rd", "do", "uc", "bu", "ei", "ov",
        "by", "rm", "ep", "tt", "oc", "fa", "ef", "cu", "rn", "sc", "gi", "da", "yo", "cr", "cl", "du", "ga", "qu",
        "ue", "ff", "ba", "ey", "ls", "va", "um", "pp", "ua", "up", "lu", "go", "ru", "ds", "lt", "pi", "rc", "rr",
        "eg", "au", "ck", "ew", "mu", "br", "bi", "pt", "ak", "pu", "ui", "rg", "ki", "rk", "ob", "mm", "fu", "ph",
        "og", "ms", "ye", "ud", "mb", "ip", "ub", "oi", "rl", "gu", "dr", "hr", "cc", "tw", "ft", "wn", "nu", "af",
        "hu", "nn", "eo", "vo", "rv", "xp", "gn", "fl", "ok", "my", "gl", "aw", "ju", "oa", "sy", "sl", "ps", "jo",
        "nh", "lh", "ao", "oe", "ks", "xt", "dl", "nk", "kn", "ys", "sk", "eu",
    };

    private const string Vowels = "aeiou";

    /// <summary>Parte do nome sem extensao, se for exe/dll/scr/sys; senao null.</summary>
    public static string? Stem(string? fileName)
    {
        var n = SignatureMatcher.FileName(fileName);
        var dot = n.LastIndexOf('.');
        if (dot <= 0 || !Extensions.Contains(n[(dot + 1)..])) return null;
        return n[..dot];
    }

    public static RandomNameResult Evaluate(string? fileName, IReadOnlyCollection<string>? allow = null)
    {
        var stem = Stem(fileName);
        if (stem is null || stem.Length < MinLength || stem.Length > MaxLength || !Alnum.IsMatch(stem)) return RandomNameResult.No;
        if (Exceptions.Any(r => r.IsMatch(stem))) return RandomNameResult.No;
        var lower = stem.ToLowerInvariant();
        if (allow is not null && allow.Any(a => a.Length >= 3 && lower.Contains(a.Trim().ToLowerInvariant(), StringComparison.Ordinal)))
            return RandomNameResult.No;
        if (Words.Any(w => w.Length >= 4 && lower.Contains(w, StringComparison.Ordinal))) return RandomNameResult.No;
        if (CoveredByAbbrevs(lower) >= AbbrevCoverage) return RandomNameResult.No;

        var score = 0;
        var reasons = new List<string>();
        var letters = lower.Where(char.IsAsciiLetterLower).ToArray();

        // 1) poucas vogais
        if (letters.Length >= 6)
        {
            var ratio = letters.Count(c => Vowels.Contains(c)) / (double)letters.Length;
            if (ratio < 0.22) { score += 2; reasons.Add("poucas_vogais"); }
            else if (ratio < 0.28) { score += 1; reasons.Add("poucas_vogais"); }
        }

        // 2) pares de letras raros (so pares letra-letra)
        int pairs = 0, rare = 0;
        for (var i = 0; i + 1 < lower.Length; i++)
        {
            if (!char.IsAsciiLetterLower(lower[i]) || !char.IsAsciiLetterLower(lower[i + 1])) continue;
            pairs++;
            if (!CommonPairs.Contains(lower.Substring(i, 2))) rare++;
        }
        if (pairs >= 4)
        {
            var r = rare / (double)pairs;
            if (r >= 0.55) { score += 2; reasons.Add("pares_raros"); }
            else if (r >= 0.40) { score += 1; reasons.Add("pares_raros"); }
        }

        // 3) 4+ consoantes seguidas
        int run = 0, maxRun = 0;
        foreach (var c in lower)
        {
            if (char.IsAsciiLetterLower(c) && !Vowels.Contains(c)) maxRun = Math.Max(maxRun, ++run);
            else run = 0;
        }
        if (maxRun >= 4) { score += 1; reasons.Add("consoantes_seguidas"); }

        // 4) letra<->digito trocando 3+ vezes
        var swaps = 0;
        for (var i = 0; i + 1 < lower.Length; i++)
            if (char.IsAsciiDigit(lower[i]) != char.IsAsciiDigit(lower[i + 1])) swaps++;
        if (swaps >= 3) { score += 2; reasons.Add("letra_digito"); }

        // 5) maiusculas soltas (so quando o nome mistura caixa)
        if (stem.Any(char.IsAsciiLetterUpper) && stem.Any(char.IsAsciiLetterLower))
        {
            var loose = 0;
            for (var i = 0; i < stem.Length; i++)
                if (char.IsAsciiLetterUpper(stem[i]) && (i + 1 >= stem.Length || !char.IsAsciiLetterLower(stem[i + 1]))) loose++;
            if (loose >= 3) { score += 1; reasons.Add("maiusculas_soltas"); }

            // 5b) pedacos curtos: quebrando o nome como CamelCase ("CompPkgSrv" -> Comp|Pkg|Srv), nome de verdade tem
            // pedacos de 3+ letras; caixa sorteada gera muitos pedacos de 1-2 letras ("kPAApOBXvK" -> k|PA|Ap|OB|Xv|K).
            var shortPieces = CasePieces.Matches(stem).Count(m => m.Length <= 2 && !char.IsAsciiDigit(m.Value[0]));
            if (shortPieces >= 4) { score += 2; reasons.Add("pedacos_curtos"); }
            else if (shortPieces >= 3) { score += 1; reasons.Add("pedacos_curtos"); }
        }

        // 6) entropia alta
        if (lower.Length >= 12 && Entropy(lower) >= 3.6) { score += 1; reasons.Add("entropia"); }

        return new RandomNameResult(score >= Threshold, score, string.Join(",", reasons));
    }

    /// <summary>Entropia de Shannon (bits por caractere).</summary>
    public static double Entropy(string s)
    {
        if (s.Length == 0) return 0;
        var counts = s.GroupBy(c => c).Select(g => g.Count());
        return -counts.Sum(n => n / (double)s.Length * Math.Log2(n / (double)s.Length));
    }

    /// <summary>Pistas aceitas pelo Combine (ordem fixa no data.pistas).</summary>
    public static readonly string[] PistaOrder =
        { "sem_assinatura", "pasta_usuario", "rodou_48h", "usou_rede", "apagado", "data_de_familia", "injetor", "texto" };

    /// <summary>Pistas de CONTEXTO: dizem onde o arquivo esta/estava, nao que ele fez algo. Sozinhas nunca bastam.</summary>
    public static readonly IReadOnlySet<string> ContextPistas = new HashSet<string>(StringComparer.Ordinal) { "pasta_usuario", "apagado" };

    /// <summary>
    /// Junta o nome aleatorio com as outras pistas. null = nao vira achado.
    /// <para>Exige assinatura que nao seja valida. Pistas de contexto (pasta_usuario, apagado) nao contam como pista
    /// independente: "apagado" quase sempre vem com "pasta_usuario", e o Amcache lista arquivos antigos que nunca rodaram.</para>
    /// <list type="bullet">
    /// <item>Arquivo que existe sem assinatura: 1 pista qualquer = low.</item>
    /// <item>Assinatura desconhecida (arquivo apagado ou so o nome): exige 1+ pista independente (rodou_48h, usou_rede,
    /// data_de_familia, injetor, texto) e 2+ pistas no total.</item>
    /// <item>medium: 2+ pistas independentes; ou rede de 10 MB+, data de familia ou injetor; ou (arquivo que existe sem
    /// assinatura) 1 independente + contexto. Nunca high.</item>
    /// </list>
    /// </summary>
    /// <param name="signature">valida | invalida | nenhuma | null (desconhecida)</param>
    /// <param name="pistas">pasta_usuario, rodou_48h, usou_rede, apagado, data_de_familia, injetor, texto</param>
    public static string? Combine(RandomNameResult name, string? signature, IReadOnlyCollection<string> pistas, double netMb)
    {
        if (!name.Random || signature == "valida") return null;
        var known = pistas.Where(p => PistaOrder.Contains(p) && p != "sem_assinatura").Distinct().ToList();
        var independent = known.Count(p => !ContextPistas.Contains(p));
        if (signature is null && (independent < 1 || known.Count < 2)) return null;
        if (known.Count < 1) return null;
        var strong = (netMb >= 10 && known.Contains("usou_rede")) || known.Contains("data_de_familia") || known.Contains("injetor");
        var medium = independent >= 2 || strong || (signature is not null && independent >= 1 && known.Count >= 2);
        return medium ? Severity.Medium : Severity.Low;
    }

    /// <summary>"sem_assinatura,pasta_usuario,..." na ordem fixa.</summary>
    public static string PistasText(string? signature, IEnumerable<string> pistas)
    {
        var set = new HashSet<string>(pistas, StringComparer.Ordinal);
        if (signature is "nenhuma" or "invalida") set.Add("sem_assinatura");
        return string.Join(",", PistaOrder.Where(set.Contains));
    }
}
