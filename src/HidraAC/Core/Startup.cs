using System.Text;
using System.Xml.Linq;

namespace HidraAC.Core;

public enum ElevationDecision
{
    /// <summary>Ja e administrador, ou modo que nao precisa (selftest / build de teste).</summary>
    Continue,
    /// <summary>Relancar o proprio exe com "runas" (UAC) e sair.</summary>
    Relaunch,
    /// <summary>Ja tentou elevar (--elevado) e continua sem admin: segue com verificacao reduzida, sem laco.</summary>
    ContinueWithoutAdmin,
}

/// <summary>Regras puras da autoelevacao e da linha de comando.</summary>
public static class Elevation
{
    public const string ElevatedFlag = "--elevado";

    public static ElevationDecision Decide(bool isAdmin, bool selfTest, bool testManifestBuild, bool alreadyTried)
    {
        if (isAdmin || selfTest || testManifestBuild) return ElevationDecision.Continue;
        return alreadyTried ? ElevationDecision.ContinueWithoutAdmin : ElevationDecision.Relaunch;
    }

    /// <summary>Argumentos do relancamento: os mesmos + --elevado (uma vez so).</summary>
    public static IReadOnlyList<string> RelaunchArgs(IEnumerable<string> args)
        => args.Where(a => !a.Equals(ElevatedFlag, StringComparison.OrdinalIgnoreCase)).Append(ElevatedFlag).ToList();

    /// <summary>Junta argumentos numa linha de comando do Windows (regras do CommandLineToArgvW).</summary>
    public static string JoinCommandLine(IEnumerable<string> args) => string.Join(" ", args.Select(Quote));

    public static string Quote(string arg)
    {
        if (arg.Length > 0 && arg.IndexOfAny(new[] { ' ', '\t', '"' }) < 0) return arg;
        var sb = new StringBuilder("\"");
        var slashes = 0;
        foreach (var c in arg)
        {
            if (c == '\\') { slashes++; continue; }
            if (c == '"') { sb.Append('\\', slashes * 2 + 1).Append('"'); slashes = 0; continue; }
            sb.Append('\\', slashes).Append(c);
            slashes = 0;
        }
        sb.Append('\\', slashes * 2).Append('"');
        return sb.ToString();
    }
}

/// <summary>
/// Tarefa agendada "Hidra AC": abre no logon do usuario, com privilegios mais altos (sem UAC), sem limite de
/// tempo e sem parar na bateria. Aqui so a montagem (XML e argumentos do schtasks.exe), testavel sem criar nada.
/// </summary>
public static class AutostartTask
{
    public const string TaskName = "Hidra AC";
    private static readonly XNamespace Ns = "http://schemas.microsoft.com/windows/2004/02/mit/task";

    /// <summary>Argumentos da acao: vazio no servidor padrao; senao "--server url".</summary>
    public static string ActionArguments(Uri server)
    {
        var def = new Uri(ServerUrl.Default + "/");
        return Uri.Compare(server, def, UriComponents.SchemeAndServer, UriFormat.Unescaped, StringComparison.OrdinalIgnoreCase) == 0
            ? ""
            : "--server " + Elevation.Quote(server.GetLeftPart(UriPartial.Authority));
    }

    public static string BuildXml(string exePath, string arguments, string userId)
        => Build(exePath, arguments, userId, "Hidra AC - anti-cheat do campeonato BLACK HOLE",
            new XElement(Ns + "LogonTrigger", new XElement(Ns + "Enabled", "true"), new XElement(Ns + "UserId", userId)));

    /// <summary>
    /// Guarda: repete a cada 1 min, sem fim, chamando "HidraAC.exe --guard" (abre o Hidra se ele caiu com o jogo aberto).
    /// E outra tarefa porque o Agendador nao permite acao diferente por gatilho.
    /// </summary>
    public static string BuildGuardXml(string exePath, string arguments, string userId, DateTime startLocal)
        => Build(exePath, (arguments + " --guard").Trim(), userId, "Hidra AC - guarda (reabre o Hidra se cair com o jogo aberto)",
            new XElement(Ns + "TimeTrigger",
                new XElement(Ns + "Repetition", new XElement(Ns + "Interval", "PT1M"), new XElement(Ns + "StopAtDurationEnd", "false")),
                new XElement(Ns + "StartBoundary", startLocal.ToString("yyyy-MM-dd'T'HH:mm:ss", System.Globalization.CultureInfo.InvariantCulture)),
                new XElement(Ns + "Enabled", "true")));

    private static string Build(string exePath, string arguments, string userId, string description, XElement trigger)
    {
        // Comando entre aspas: "C:\Program Files\HidraAC\HidraAC.exe" (espaco no caminho nunca vira C:\Program.exe).
        var exec = new XElement(Ns + "Exec", new XElement(Ns + "Command", "\"" + exePath.Trim('"') + "\""));
        if (!string.IsNullOrWhiteSpace(arguments)) exec.Add(new XElement(Ns + "Arguments", arguments));
        var doc = new XDocument(
            new XElement(Ns + "Task", new XAttribute("version", "1.2"),
                new XElement(Ns + "RegistrationInfo",
                    new XElement(Ns + "Description", description)),
                new XElement(Ns + "Triggers", trigger),
                new XElement(Ns + "Principals",
                    new XElement(Ns + "Principal", new XAttribute("id", "Author"),
                        new XElement(Ns + "UserId", userId),
                        new XElement(Ns + "LogonType", "InteractiveToken"),
                        new XElement(Ns + "RunLevel", "HighestAvailable"))),
                new XElement(Ns + "Settings",
                    new XElement(Ns + "MultipleInstancesPolicy", "IgnoreNew"),
                    new XElement(Ns + "DisallowStartIfOnBatteries", "false"),
                    new XElement(Ns + "StopIfGoingOnBatteries", "false"),
                    new XElement(Ns + "AllowHardTerminate", "true"),
                    new XElement(Ns + "StartWhenAvailable", "true"),
                    new XElement(Ns + "IdleSettings",
                        new XElement(Ns + "StopOnIdleEnd", "false"),
                        new XElement(Ns + "RestartOnIdle", "false")),
                    new XElement(Ns + "AllowStartOnDemand", "true"),
                    new XElement(Ns + "Enabled", "true"),
                    new XElement(Ns + "Hidden", "false"),
                    new XElement(Ns + "ExecutionTimeLimit", "PT0S"),
                    new XElement(Ns + "Priority", "7")),
                new XElement(Ns + "Actions", new XAttribute("Context", "Author"), exec)));
        return "<?xml version=\"1.0\" encoding=\"UTF-16\"?>\r\n" + doc.Root!.ToString();
    }

    public static IReadOnlyList<string> CreateArgs(string xmlPath, string? name = null) => new[] { "/Create", "/TN", name ?? TaskName, "/XML", xmlPath, "/F" };
    public static IReadOnlyList<string> DeleteArgs(string? name = null) => new[] { "/Delete", "/TN", name ?? TaskName, "/F" };
    public static IReadOnlyList<string> QueryArgs(string? name = null) => new[] { "/Query", "/TN", name ?? TaskName, "/XML" };
    public const string GuardTaskName = "Hidra AC Guarda";

    /// <summary>
    /// A tarefa existente aponta para outro comando/argumentos (ou e ilegivel)? Entao recria. 'exePath' e o comando
    /// esperado (<see cref="InstallRules.TaskCommand"/>): tarefa antiga que abre o HidraAC.exe direto migra para o
    /// lancador quando ele chega, e volta para o exe se um pacote sem lancador o deixar faltando.
    /// </summary>
    public static bool NeedsUpdate(string? existingXml, string exePath, string arguments)
    {
        if (string.IsNullOrWhiteSpace(existingXml)) return true;
        try
        {
            var doc = XDocument.Parse(existingXml.Trim());
            var exec = doc.Descendants(Ns + "Exec").FirstOrDefault();
            var raw = exec?.Element(Ns + "Command")?.Value.Trim() ?? "";
            var cmd = raw.Trim('"');
            var args = exec?.Element(Ns + "Arguments")?.Value.Trim() ?? "";
            var runLevel = doc.Descendants(Ns + "RunLevel").FirstOrDefault()?.Value ?? "";
            return !raw.StartsWith('"') // tarefa antiga sem aspas: recria
                   || !string.Equals(cmd, exePath, StringComparison.OrdinalIgnoreCase)
                   || !string.Equals(args, arguments.Trim(), StringComparison.Ordinal)
                   || !string.Equals(runLevel, "HighestAvailable", StringComparison.Ordinal);
        }
        catch (System.Xml.XmlException)
        {
            return true;
        }
    }
}
