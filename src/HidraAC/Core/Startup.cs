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
    {
        var exec = new XElement(Ns + "Exec", new XElement(Ns + "Command", exePath));
        if (!string.IsNullOrWhiteSpace(arguments)) exec.Add(new XElement(Ns + "Arguments", arguments));
        var doc = new XDocument(
            new XElement(Ns + "Task", new XAttribute("version", "1.2"),
                new XElement(Ns + "RegistrationInfo",
                    new XElement(Ns + "Description", "Hidra AC - anti-cheat do campeonato BLACK HOLE")),
                new XElement(Ns + "Triggers",
                    new XElement(Ns + "LogonTrigger",
                        new XElement(Ns + "Enabled", "true"),
                        new XElement(Ns + "UserId", userId))),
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

    public static IReadOnlyList<string> CreateArgs(string xmlPath) => new[] { "/Create", "/TN", TaskName, "/XML", xmlPath, "/F" };
    public static IReadOnlyList<string> DeleteArgs() => new[] { "/Delete", "/TN", TaskName, "/F" };
    public static IReadOnlyList<string> QueryArgs() => new[] { "/Query", "/TN", TaskName, "/XML" };

    /// <summary>A tarefa existente aponta para outro exe/argumentos (ou e ilegivel)? Entao recria.</summary>
    public static bool NeedsUpdate(string? existingXml, string exePath, string arguments)
    {
        if (string.IsNullOrWhiteSpace(existingXml)) return true;
        try
        {
            var doc = XDocument.Parse(existingXml.Trim());
            var exec = doc.Descendants(Ns + "Exec").FirstOrDefault();
            var cmd = exec?.Element(Ns + "Command")?.Value.Trim().Trim('"') ?? "";
            var args = exec?.Element(Ns + "Arguments")?.Value.Trim() ?? "";
            var runLevel = doc.Descendants(Ns + "RunLevel").FirstOrDefault()?.Value ?? "";
            return !string.Equals(cmd, exePath, StringComparison.OrdinalIgnoreCase)
                   || !string.Equals(args, arguments.Trim(), StringComparison.Ordinal)
                   || !string.Equals(runLevel, "HighestAvailable", StringComparison.Ordinal);
        }
        catch (System.Xml.XmlException)
        {
            return true;
        }
    }
}
