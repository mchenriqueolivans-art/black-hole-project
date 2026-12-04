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

    private static readonly System.Text.RegularExpressions.Regex InterfaceKeyRx = new(
        @"VID_[0-9A-F]{4}&PID_[0-9A-F]{4}(&MI_[0-9A-F]{2})?",
        System.Text.RegularExpressions.RegexOptions.IgnoreCase | System.Text.RegularExpressions.RegexOptions.CultureInvariant);

    internal static readonly string[] TouchpadWords = { "touchpad", "touch pad", "precision", "i2c hid", "trackpad" };
    internal static readonly string[] BluetoothHid =
    {
        "{00001124-0000-1000-8000-00805F9B34FB}", // HID classico
        "{00001812-0000-1000-8000-00805F9B34FB}", // HID sobre Bluetooth LE (HOGP)
    };

    private static readonly System.Text.RegularExpressions.Regex VidPidKeyRx = new(
        @"^VID_[0-9A-F]{4}&PID_[0-9A-F]{4}$",
        System.Text.RegularExpressions.RegexOptions.IgnoreCase | System.Text.RegularExpressions.RegexOptions.CultureInvariant);

    /// <summary>Chave fisica no formato VID_xxxx&amp;PID_yyyy (Bluetooth/RDP/sem VID ficam de fora da unidade fisica).</summary>
    public static bool IsVidPidKey(string? key) => key is not null && VidPidKeyRx.IsMatch(key);

    /// <summary>
    /// Caminho de interface (Raw Input) para instance id, so como plano B do CM_Get_Device_Interface_PropertyW:
    /// tira o "\\?\", corta o ultimo "#{guid}", troca '#' por '\' e poe em maiusculas.
    /// Ex.: \\?\HID#VID_046D&amp;PID_C08B&amp;MI_01&amp;Col01#7&amp;1fd9b0d&amp;0&amp;0000#{guid}
    ///  -> HID\VID_046D&amp;PID_C08B&amp;MI_01&amp;COL01\7&amp;1FD9B0D&amp;0&amp;0000
    /// </summary>
    public static string InterfacePathToInstanceId(string? path)
    {
        var p = (path ?? "").Trim().TrimEnd('\0');
        if (p.StartsWith(@"\\?\", StringComparison.Ordinal) || p.StartsWith(@"\\.\", StringComparison.Ordinal)) p = p[4..];
        var cut = p.LastIndexOf("#{", StringComparison.Ordinal);
        if (cut >= 0) p = p[..cut];
        return p.Replace('#', '\\').ToUpperInvariant();
    }

    /// <summary>Interface USB (VID+PID+MI). Usada para saber se a colecao de mouse e de um teclado.</summary>
    public static string InterfaceKey(string instanceId)
    {
        var m = InterfaceKeyRx.Match(instanceId ?? "");
        return m.Success ? m.Value.ToUpperInvariant() : (instanceId ?? "").ToUpperInvariant();
    }

    /// <summary>Mouse externo: USB (VID_) ou Bluetooth; nunca touchpad (nome ou barramento I2C/ACPI com VEN_).</summary>
    public static bool IsExternalMouseCandidate(PnpDevice d)
    {
        if (d.ClassGuid != Mouse) return false;
        if (TouchpadWords.Any(w => (d.Name ?? "").Contains(w, StringComparison.OrdinalIgnoreCase))) return false;
        var id = d.InstanceId ?? "";
        if (id.StartsWith("ACPI\\", StringComparison.OrdinalIgnoreCase)) return false;
        if (id.Contains("VID_", StringComparison.OrdinalIgnoreCase)) return true;
        return id.StartsWith("BTH", StringComparison.OrdinalIgnoreCase)
               || BluetoothHid.Any(g => id.Contains(g, StringComparison.OrdinalIgnoreCase));
    }

    /// <summary>
    /// Mouses fisicos externos: so USB/Bluetooth, sem touchpad, e sem a colecao de mouse de um teclado
    /// (mesma interface VID+PID+MI que tem uma colecao de teclado). Colecoes do mesmo aparelho contam 1.
    /// </summary>
    public static int CountMice(IEnumerable<PnpDevice> devices) => ExternalMice(devices).Count;

    public static List<string> ExternalMice(IEnumerable<PnpDevice> devices)
    {
        var list = devices.ToList();
        var keyboardInterfaces = list.Where(d => d.ClassGuid == Keyboard)
            .Select(d => InterfaceKey(d.InstanceId)).ToHashSet(StringComparer.OrdinalIgnoreCase);
        return list.Where(IsExternalMouseCandidate)
            .Where(d => !keyboardInterfaces.Contains(InterfaceKey(d.InstanceId)))
            .Select(d => PhysicalKey(d.InstanceId))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();
    }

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
