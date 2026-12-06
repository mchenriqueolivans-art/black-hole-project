using System.Runtime.InteropServices;
using HidraAC.Core;

namespace HidraAC.Platform;

/// <summary>
/// App 1.17.0: "o arquivo existe?" com tres respostas. File.Exists devolve false tanto para "nao existe" quanto para
/// "sem permissao"/"unidade fora"/"caminho invalido", e isso virava "apagado". Aqui so e false quando o Windows diz
/// que o arquivo nao esta la (ver <see cref="ExistenceRules"/>); na duvida, null.
/// </summary>
public static class FileProbe
{
    [StructLayout(LayoutKind.Sequential)]
    private struct Win32FileAttributeData
    {
        public uint Attributes;
        public uint CreatedLow, CreatedHigh, AccessedLow, AccessedHigh, WrittenLow, WrittenHigh; // FILETIME = 2 DWORD (alinhamento 4)
        public uint SizeHigh, SizeLow;
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true, EntryPoint = "GetFileAttributesExW")]
    private static extern bool GetFileAttributesEx(string name, int level, out Win32FileAttributeData data);

    private static readonly Lazy<bool> Elevated = new(() =>
    {
        try { return SystemProbe.IsAdmin(); }
        catch { return false; }
    });

    /// <summary>true = existe; false = o Windows confirma que nao esta la; null = nao deu para saber.</summary>
    public static bool? Exists(string? path)
    {
        var p = path ?? "";
        if (!ExistenceRules.LooksLikeDosPath(p)) return null;
        // Sem admin, o perfil de OUTRA conta do Windows nao e confiavel (acesso negado pode parecer "nao existe").
        if (!Elevated.Value && ExistenceRules.IsOtherProfile(p, Environment.GetFolderPath(Environment.SpecialFolder.UserProfile)))
            return null;
        int err;
        try
        {
            if (GetFileAttributesEx(p, 0, out var data)) return (data.Attributes & 0x10) == 0; // 0x10 = pasta
            err = Marshal.GetLastWin32Error();
        }
        catch
        {
            return null;
        }
        var system = (Environment.GetEnvironmentVariable("SystemDrive") ?? "C:").TrimEnd('\\');
        return ExistenceRules.FromError(err, p.StartsWith(system, StringComparison.OrdinalIgnoreCase), ParentExists(p));
    }

    private static bool? ParentExists(string path)
    {
        try
        {
            var dir = Path.GetDirectoryName(path);
            if (string.IsNullOrEmpty(dir)) return null;
            return GetFileAttributesEx(dir, 0, out var d) ? (d.Attributes & 0x10) != 0 : null;
        }
        catch
        {
            return null;
        }
    }

    /// <summary>Para quem so aceita bool: na duvida, considera que existe (nunca acusa "apagado" sem certeza).</summary>
    public static bool ExistsOrUnknown(string? path) => Exists(path) ?? true;
}
