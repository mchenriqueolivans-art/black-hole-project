using System.Management;

namespace HidraAC.Platform;

/// <summary>
/// WMI sempre com tempo maximo (10 s por passo da enumeracao): repositorio WMI travado nao pode segurar o app
/// (construtor, varredura, telagem). Estourou = ManagementException (Timedout), tratado por quem chamou.
/// </summary>
public static class Wmi
{
    public static readonly TimeSpan Timeout = TimeSpan.FromSeconds(10);

    public static System.Management.EnumerationOptions Options() => new()
    {
        Timeout = Timeout,
        ReturnImmediately = true,
        Rewindable = false,
    };

    public static ManagementObjectSearcher Searcher(string wql)
        => new(new ManagementScope(@"root\cimv2", Connection()), new ObjectQuery(wql), Options());

    public static ManagementObjectSearcher Searcher(ManagementScope scope, ObjectQuery query)
    {
        scope.Options ??= Connection();
        scope.Options.Timeout = Timeout;
        return new ManagementObjectSearcher(scope, query, Options());
    }

    public static ManagementScope Scope(string path) => new(path, Connection());

    private static ConnectionOptions Connection() => new() { Timeout = Timeout };
}
