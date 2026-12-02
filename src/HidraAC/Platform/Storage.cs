using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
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

/// <summary>Print da tela principal em JPEG (largura maxima 1600, ate 2 MB).</summary>
public static class ScreenCapture
{
    public const int MaxWidth = 1600;
    public const int MaxBytes = 2 * 1024 * 1024;

    public static byte[] CapturePrimaryJpeg()
    {
        var screen = Screen.PrimaryScreen ?? throw new InvalidOperationException("sem tela principal");
        var b = screen.Bounds;
        using var full = new Bitmap(b.Width, b.Height, PixelFormat.Format24bppRgb);
        using (var g = Graphics.FromImage(full))
        {
            g.CopyFromScreen(b.Left, b.Top, 0, 0, b.Size, CopyPixelOperation.SourceCopy);
        }

        var (w, h) = ImageMath.FitWidth(b.Width, b.Height, MaxWidth);
        Bitmap img = full;
        Bitmap? scaled = null;
        if (w != b.Width)
        {
            scaled = new Bitmap(w, h, PixelFormat.Format24bppRgb);
            using var g = Graphics.FromImage(scaled);
            g.InterpolationMode = InterpolationMode.HighQualityBilinear;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            g.DrawImage(full, 0, 0, w, h);
            img = scaled;
        }
        try
        {
            foreach (var q in new long[] { 60, 45, 30 })
            {
                var bytes = Encode(img, q);
                if (bytes.Length <= MaxBytes) return bytes;
            }
            throw new InvalidOperationException("print grande demais");
        }
        finally
        {
            scaled?.Dispose();
        }
    }

    private static byte[] Encode(Bitmap img, long quality)
    {
        var codec = ImageCodecInfo.GetImageEncoders().First(c => c.FormatID == ImageFormat.Jpeg.Guid);
        using var ps = new EncoderParameters(1);
        ps.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, quality);
        using var ms = new MemoryStream();
        img.Save(ms, codec, ps);
        return ms.ToArray();
    }
}
