namespace HidraAC.Core;

/// <summary>Resultado de conferir um processo numa lista de permissao (overlay/handle/module allowlist).</summary>
public enum AllowState
{
    /// <summary>Nome fora das listas: fluxo normal.</summary>
    NotListed,
    /// <summary>Nome na lista E exe com assinatura valida: nao acusa.</summary>
    ListedSigned,
    /// <summary>Nome na lista mas SEM assinatura valida (pode ser cheat com nome de Discord): fluxo normal + data.lista.</summary>
    ListedUnsigned,
}

/// <summary>Regras puras da rodada 12 contra alarme falso (OVERLAY_WINDOW, GAME_HANDLE_ACCESS, MODULE_SUSPICIOUS_DIR, WINDOW_MATCH).</summary>
public static class FalseAlarmRules
{
    /// <summary>Texto de data.lista quando o nome bate com a lista mas o exe nao tem assinatura valida.</summary>
    public const string ListedUnsignedText = "nome na lista, sem assinatura";

    /// <summary>
    /// Overlays conhecidos (trecho do nome do processo), somados a overlay_allowlist da politica: NVIDIA/GeForce,
    /// Discord, Steam, Xbox Game Bar, OBS, RTSS/Afterburner, Medal, Overwolf, AMD. So valem com assinatura valida.
    /// </summary>
    public static readonly string[] KnownOverlays =
    {
        "nvcontainer", "nvidia share", "nvidia overlay", "nvoawrappercache", "nvsphelper", "geforce",
        "discord",
        "steam", "gameoverlayui",
        "gamebar", "xboxgamebar", "gamebarftserver", "xboxpcappft",
        "obs64", "obs32",
        "rtss", "msiafterburner", "encoderserver",
        "medal",
        "overwolf",
        "amdrsserv", "amdow", "radeonsoftware", "amddvr", "atieclxx",
    };

    /// <summary>Assinante que o Signer devolve para exe do catalogo do Windows (nao se forja sem admin).</summary>
    public const string CatalogSignerName = "Microsoft Windows (catálogo)";

    /// <summary>
    /// CHEAT_PANEL (aprimoramento): trecho da lista EMBUTIDA de overlays -> trechos esperados no nome do assinante
    /// (minusculas). So os casos seguros; obs64/obs32, rtss, msiafterburner, encoderserver e medal ficam sem
    /// mapeamento e mantem a regra de hoje (qualquer assinatura valida).
    /// </summary>
    public static readonly (string Name, string[] Signers)[] KnownOverlayPublishers =
    {
        ("discord", new[] { "discord" }),
        ("steam", new[] { "valve" }), ("gameoverlayui", new[] { "valve" }),
        ("nvcontainer", new[] { "nvidia" }), ("nvidia share", new[] { "nvidia" }), ("nvidia overlay", new[] { "nvidia" }),
        ("nvoawrappercache", new[] { "nvidia" }), ("nvsphelper", new[] { "nvidia" }), ("geforce", new[] { "nvidia" }),
        ("gamebar", new[] { "microsoft" }), ("xboxgamebar", new[] { "microsoft" }), ("gamebarftserver", new[] { "microsoft" }),
        ("xboxpcappft", new[] { "microsoft" }),
        ("amdrsserv", new[] { "advanced micro devices" }), ("amdow", new[] { "advanced micro devices" }),
        ("radeonsoftware", new[] { "advanced micro devices" }), ("amddvr", new[] { "advanced micro devices" }),
        ("atieclxx", new[] { "advanced micro devices" }),
        ("overwolf", new[] { "overwolf" }),
    };

    /// <summary>O nome do processo bate em algum trecho mapeado em <see cref="KnownOverlayPublishers"/>?</summary>
    public static bool PublisherMapped(string proc)
        => KnownOverlayPublishers.Any(k => proc.Contains(k.Name, StringComparison.OrdinalIgnoreCase));

    /// <summary>
    /// O assinante confere com o overlay conhecido que o nome imita? true quando o nome nao bate em nenhum trecho
    /// mapeado (regra de hoje), quando o assinante e o catalogo do Windows, ou quando contem um dos trechos
    /// esperados de algum trecho que bateu. "discord-helper.exe" assinado por outra empresa = false.
    /// </summary>
    public static bool PublisherMatches(string proc, string signerName)
    {
        var hits = KnownOverlayPublishers.Where(k => proc.Contains(k.Name, StringComparison.OrdinalIgnoreCase)).ToList();
        if (hits.Count == 0) return true;
        if (signerName == CatalogSignerName) return true;
        return hits.Any(h => h.Signers.Any(s => signerName.Contains(s, StringComparison.OrdinalIgnoreCase)));
    }

    /// <summary>
    /// Nome na lista so vale com assinatura VALIDA do exe. 'sigStatus' so e chamado quando o nome bate (a
    /// verificacao de assinatura custa caro).
    /// </summary>
    public static AllowState Allow(string processName, Func<string> sigStatus, params IEnumerable<string>[] lists)
    {
        if (!WindowRules.Allowed(processName, lists)) return AllowState.NotListed;
        return sigStatus() == "valida" ? AllowState.ListedSigned : AllowState.ListedUnsigned;
    }

    /// <summary>data.lista do achado (so quando o nome esta na lista sem assinatura).</summary>
    public static (string Key, object? Value)[] ListData(AllowState s)
        => s == AllowState.ListedUnsigned ? new (string, object?)[] { ("lista", ListedUnsignedText) } : Array.Empty<(string, object?)>();

    /// <summary>
    /// OVERLAY_WINDOW por classe de janela. CEF-OSC-WIDGET: high so sem assinatura valida (assinado = low).
    /// ImGui/GLFW: assinado = nada; sem assinatura = high se a janela esta sobre o monitor do jogo, senao medium.
    /// null = nao acusa.
    /// </summary>
    public static string? ClassSeverity(string cls, string sigStatus, bool onGameMonitor)
    {
        if (WindowRulesV2.IsCefClass(cls)) return sigStatus == "valida" ? Severity.Low : Severity.High;
        if (WindowRulesV2.IsImGuiClass(cls))
        {
            if (sigStatus == "valida") return null;
            return onGameMonitor ? Severity.High : Severity.Medium;
        }
        return null;
    }

    /// <summary>
    /// MODULE_SUSPICIOUS_DIR: DLL da pasta do proprio exe do jogo (jogo instalado no Desktop/Downloads) ou com
    /// assinatura valida nao conta. 'sigStatus' so e chamado quando o resto ja indica suspeita.
    /// </summary>
    public static bool ReportModuleDir(string path, string gameDir, Func<string> sigStatus)
        => !GameFamily.InDir(path, gameDir) && sigStatus() != "valida";

    /// <summary>Navegadores e Discord: o titulo da janela e de pagina/conversa (ex.: video "Cheat Engine tutorial").</summary>
    public static readonly string[] TitleOwners =
    {
        "chrome", "msedge", "firefox", "opera", "opera_gx", "brave", "vivaldi", "iexplore", "browser", "arc", "librewolf", "waterfox", "thorium",
        "discord", "discordptb", "discordcanary",
    };

    public static bool IsTitleOwner(string processName)
        => TitleOwners.Any(o => SignatureMatcher.StripExe(processName).Equals(o, StringComparison.OrdinalIgnoreCase));

    /// <summary>WINDOW_MATCH: dono navegador/Discord com assinatura valida = low; senao a gravidade da assinatura.</summary>
    public static string WindowMatchSeverity(string signatureSeverity, string ownerName, Func<string> ownerSigStatus)
        => IsTitleOwner(ownerName) && ownerSigStatus() == "valida" ? Severity.Low : signatureSeverity;

    /// <summary>Assinatura de texto da politica com 'match' menor que isto e descartada (pegaria "aim" em "claim").</summary>
    public const int MinMatchLength = 4;
}
