namespace HidraAC.Core;

/// <summary>Aparelho PnP presente (instance id tipo USB\VID_2341&amp;PID_8036\..., nome amigavel e classe).</summary>
public sealed record PnpDevice(string InstanceId, string Name, Guid ClassGuid);

public static class DeviceClasses
{
    public static readonly Guid Mouse = new("4d36e96f-e325-11ce-bfc1-08002be10318");
    public static readonly Guid Keyboard = new("4d36e96b-e325-11ce-bfc1-08002be10318");
    public const int MaxMice = 2;

    /// <summary>Aparelhos acompanhados entre varreduras: barramentos USB, HID e PCI.</summary>
    public static bool IsTracked(string? instanceId)
        => instanceId is not null
           && (instanceId.StartsWith("USB\\", StringComparison.OrdinalIgnoreCase)
               || instanceId.StartsWith("HID\\", StringComparison.OrdinalIgnoreCase)
               || instanceId.StartsWith("PCI\\", StringComparison.OrdinalIgnoreCase));

    private static readonly System.Text.RegularExpressions.Regex HwKey = new(
        @"(VID|VEN)_[0-9A-F]{4}(&PID_[0-9A-F]{4}|&DEV_[0-9A-F]{4})?",
        System.Text.RegularExpressions.RegexOptions.IgnoreCase | System.Text.RegularExpressions.RegexOptions.CultureInvariant);

    /// <summary>
    /// Chave do aparelho fisico: VID/PID (ou VEN/DEV) do instance id; sem isso, o proprio id.
    /// Um mouse HID costuma aparecer em varias "colecoes" (COL01, COL02...) e conta uma vez so.
    /// </summary>
    public static string PhysicalKey(string instanceId)
    {
        var m = HwKey.Match(instanceId ?? "");
        return m.Success ? m.Value.ToUpperInvariant() : (instanceId ?? "").ToUpperInvariant();
    }

    /// <summary>Quantos mouses fisicos distintos estao presentes.</summary>
    public static int CountMice(IEnumerable<PnpDevice> devices)
        => devices.Where(d => d.ClassGuid == Mouse).Select(d => PhysicalKey(d.InstanceId)).Distinct().Count();

    public static string Describe(PnpDevice d)
        => string.IsNullOrWhiteSpace(d.Name) ? d.InstanceId : $"{d.Name} ({d.InstanceId})";
}

/// <summary>
/// Guarda os aparelhos USB/HID/PCI vistos. A primeira chamada so grava a base;
/// as seguintes devolvem o que apareceu e o que sumiu desde a varredura anterior.
/// </summary>
public sealed class DeviceTracker
{
    private Dictionary<string, PnpDevice>? _known;
    private readonly object _lock = new();

    public bool HasBaseline { get { lock (_lock) return _known is not null; } }

    public (List<PnpDevice> Added, List<PnpDevice> Removed) Update(IEnumerable<PnpDevice> present)
    {
        var current = new Dictionary<string, PnpDevice>(StringComparer.OrdinalIgnoreCase);
        foreach (var d in present)
        {
            if (DeviceClasses.IsTracked(d.InstanceId)) current[d.InstanceId] = d;
        }

        lock (_lock)
        {
            if (_known is null)
            {
                _known = current;
                return (new(), new());
            }
            var added = current.Values.Where(d => !_known.ContainsKey(d.InstanceId)).ToList();
            var removed = _known.Values.Where(d => !current.ContainsKey(d.InstanceId)).ToList();
            _known = current;
            return (added, removed);
        }
    }
}
