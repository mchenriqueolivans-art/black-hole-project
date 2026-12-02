


using System.Security.Cryptography;
using System.Text;
using HidraAC.Core;

namespace HidraAC.Platform;

/// <summary>O que fica salvo no PC depois de parear.</summary>
public sealed class DeviceRecord
{
    public string Server { get; set; } = "";
    public string Token { get; set; } = "";
    public string? PlayerName { get; set; }
    public string? DiscordId { get; set; }
    public string SavedAt { get; set; } = "";
    /// <summary>"Abrir junto com o Windows" (tarefa agendada). Ligado por padrao.</summary>
    public bool StartWithWindows { get; set; } = true;
}

/// <summary>Token em %ProgramData%\HidraAC\device.dat, protegido com DPAPI (LocalMachine + entropia).</summary>
public sealed class TokenStore
{
    private static readonly byte[] Entropy = Encoding.UTF8.GetBytes("HidraAC/device.dat/v1/blackhole");
    public string FilePath { get; }

    public TokenStore(string? filePath = null)
    {
        FilePath = filePath ?? Path.Combine(Log.DataDir, "device.dat");
    }

    public DeviceRecord? Load()
    {
        try
        {
            if (!File.Exists(FilePath)) return null;
            var plain = ProtectedData.Unprotect(File.ReadAllBytes(FilePath), Entropy, DataProtectionScope.LocalMachine);
            var rec = Json.Deserialize<DeviceRecord>(Encoding.UTF8.GetString(plain));
            return rec is null || string.IsNullOrWhiteSpace(rec.Token) ? null : rec;
        }
        catch (Exception ex)
        {
            Log.Warn("device.dat ilegivel; sera preciso parear de novo", ex);
            return null;
        }
    }

    public void Save(DeviceRecord rec)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(FilePath)!);
        var plain = Encoding.UTF8.GetBytes(Json.Serialize(rec));
        var data = ProtectedData.Protect(plain, Entropy, DataProtectionScope.LocalMachine);
        var tmp = FilePath + ".tmp";
        File.WriteAllBytes(tmp, data);
        File.Move(tmp, FilePath, overwrite: true);
    }

    public void Delete()
    {
        try
        {
            if (File.Exists(FilePath)) File.Delete(FilePath);
        }
        catch (Exception ex)
        {
            Log.Warn("nao deu para apagar device.dat", ex);
        }
    }
}

