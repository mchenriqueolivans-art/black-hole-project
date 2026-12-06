using System.Runtime.InteropServices;
using System.Text;

namespace HidraAC.Platform;

/// <summary>
/// App 1.17.0: "\Device\HarddiskVolume3\Users\x\a.exe" -> "C:\Users\x\a.exe". QueryDosDevice das letras A-Z, guardado
/// por 10 min (pendrive que entra/sai aparece na proxima leitura). Usado pelo Uso de dados, BAM e Amcache.
/// </summary>
public static class DevicePaths
{
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern uint QueryDosDeviceW(string deviceName, StringBuilder targetPath, uint max);

    private static readonly TimeSpan Ttl = TimeSpan.FromMinutes(10);
    private static readonly object Lock = new();
    private static List<(string Device, string Letter)>? _map;
    private static DateTime _readAt;

    /// <summary>Mapa atual (dispositivo -> "C:"), lido no maximo a cada 10 min.</summary>
    public static IReadOnlyList<(string Device, string Letter)> Map()
    {
        lock (Lock)
        {
            if (_map is not null && DateTime.UtcNow - _readAt < Ttl) return _map;
            var map = new List<(string, string)>();
            var sb = new StringBuilder(1024);
            for (var c = 'A'; c <= 'Z'; c++)
            {
                sb.Clear();
                try
                {
                    if (QueryDosDeviceW(c + ":", sb, (uint)sb.Capacity) == 0) continue;
                }
                catch
                {
                    continue;
                }
                // pode vir uma lista separada por \0; a primeira e o alvo atual
                var target = sb.ToString().Split('\0')[0];
                if (target.StartsWith(@"\Device\", StringComparison.OrdinalIgnoreCase)) map.Add((target, c + ":"));
            }
            _map = map;
            _readAt = DateTime.UtcNow;
            return _map;
        }
    }

    /// <summary>Caminho DOS ou null (sem letra, id de app da loja, caminho ja DOS volta igual).</summary>
    public static string? ToDos(string? path) => ToDos(path, Map());

    /// <summary>Logica pura (testes passam um mapa falso).</summary>
    public static string? ToDos(string? path, IReadOnlyList<(string Device, string Letter)> map)
    {
        var p = (path ?? "").Trim();
        if (p.Length == 0) return null;
        if (p.Length >= 3 && char.IsAsciiLetter(p[0]) && p[1] == ':' && p[2] == '\\') return p;
        if (p.StartsWith(@"\??\", StringComparison.Ordinal) && p.Length > 6 && p[5] == ':') return p[4..];
        if (!p.StartsWith(@"\Device\", StringComparison.OrdinalIgnoreCase)) return null;
        foreach (var (device, letter) in map)
        {
            if (p.Length > device.Length && p[device.Length] == '\\' && p.StartsWith(device, StringComparison.OrdinalIgnoreCase))
                return letter + p[device.Length..];
        }
        return null;
    }
}
