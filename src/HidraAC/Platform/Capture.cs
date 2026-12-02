using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.Runtime.InteropServices;
using HidraAC.Core;

namespace HidraAC.Platform;

public sealed record CaptureResult(byte[] Jpeg, int Monitors, bool Black, string Methods, int Width, int Height);

/// <summary>
/// Print de TODOS os monitores numa imagem so, na posicao real de cada um. Metodo principal: DXGI Desktop
/// Duplication (enxerga jogo em tela cheia); reserva: GDI. Imagem preta = tenta o outro metodo.
/// Marca d'agua no canto inferior direito e numero de cada monitor no canto superior esquerdo do pedaco.
/// </summary>
public static class ScreenCapture
{
    public const int MaxBytes = 3 * 1024 * 1024;

    public static CaptureResult CaptureAll(string? playerName, string? gameName)
    {
        var screens = Screen.AllScreens;
        if (screens.Length == 0) throw new InvalidOperationException("nenhum monitor");

        Dictionary<string, Bitmap> dxgi;
        try { dxgi = DxgiCapture.CaptureAll(); }
        catch (Exception ex)
        {
            Log.Warn("DXGI falhou; usando GDI", ex);
            dxgi = new(StringComparer.OrdinalIgnoreCase);
        }

        var pieces = new List<Bitmap>();
        var methods = new List<string>();
        var anyBlack = false;
        try
        {
            foreach (var s in screens)
            {
                dxgi.Remove(s.DeviceName, out var d);
                Bitmap chosen;
                string method;
                Log.Info($"captura {s.DeviceName}: dxgi={(d is null ? "nao" : (IsBlack(d) ? "preto" : "ok"))}");
                if (d is not null && !IsBlack(d))
                {
                    chosen = d;
                    method = "dxgi";
                }
                else
                {
                    Bitmap? g = null;
                    try { g = Gdi(s.Bounds); }
                    catch (Exception ex) { Log.Warn("GDI falhou em " + s.DeviceName, ex); }
                    if (g is not null && (d is null || !IsBlack(g)))
                    {
                        d?.Dispose();
                        chosen = g;
                        method = "gdi";
                    }
                    else if (d is not null)
                    {
                        g?.Dispose();
                        chosen = d;
                        method = "dxgi";
                    }
                    else
                    {
                        chosen = new Bitmap(Math.Max(1, s.Bounds.Width), Math.Max(1, s.Bounds.Height), PixelFormat.Format24bppRgb);
                        method = "nenhum";
                    }
                    if (IsBlack(chosen)) anyBlack = true;
                }
                pieces.Add(chosen);
                methods.Add(method);
            }

            var rects = screens.Select(s => new MonitorRect(s.Bounds.X, s.Bounds.Y, s.Bounds.Width, s.Bounds.Height)).ToList();
            var layout = PrintLayoutCalc.Compute(rects);
            using var canvas = Compose(layout, pieces, Watermark.Text(playerName, DateTime.Now, gameName));
            var jpeg = EncodeUnderLimit(canvas);
            return new CaptureResult(jpeg, screens.Length, anyBlack, string.Join(",", methods), layout.Width, layout.Height);
        }
        finally
        {
            foreach (var p in pieces) p.Dispose();
            foreach (var left in dxgi.Values) left.Dispose();
        }
    }

    private static Bitmap Gdi(Rectangle bounds)
    {
        var bmp = new Bitmap(bounds.Width, bounds.Height, PixelFormat.Format24bppRgb);
        using var g = Graphics.FromImage(bmp);
        g.CopyFromScreen(bounds.Left, bounds.Top, 0, 0, bounds.Size, CopyPixelOperation.SourceCopy);
        return bmp;
    }

    /// <summary>Amostra uma grade 48x48 de pixels.</summary>
    public static bool IsBlack(Bitmap bmp)
    {
        const int grid = 48;
        var samples = new List<(byte, byte, byte)>(grid * grid);
        for (var gy = 0; gy < grid; gy++)
        {
            for (var gx = 0; gx < grid; gx++)
            {
                var x = (int)((gx + 0.5) * bmp.Width / grid);
                var y = (int)((gy + 0.5) * bmp.Height / grid);
                var c = bmp.GetPixel(Math.Min(x, bmp.Width - 1), Math.Min(y, bmp.Height - 1));
                samples.Add((c.R, c.G, c.B));
            }
        }
        return BlackDetector.IsBlack(samples);
    }

    private static Bitmap Compose(PrintLayout layout, IReadOnlyList<Bitmap> pieces, string watermark)
    {
        var canvas = new Bitmap(layout.Width, layout.Height, PixelFormat.Format24bppRgb);
        using var g = Graphics.FromImage(canvas);
        g.Clear(Color.Black);
        g.InterpolationMode = InterpolationMode.HighQualityBilinear;
        g.PixelOffsetMode = PixelOffsetMode.HighQuality;
        g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;

        var fontPx = Math.Clamp(layout.Width / 110f, 12f, 22f);
        using var font = new Font("Segoe UI", fontPx, FontStyle.Bold, GraphicsUnit.Pixel);
        using var shade = new SolidBrush(Color.FromArgb(170, 0, 0, 0));
        using var tag = new SolidBrush(Color.FromArgb(220, 139, 92, 246));

        foreach (var p in layout.Placements)
        {
            g.DrawImage(pieces[p.Source], new Rectangle(p.X, p.Y, p.Width, p.Height));
            // faixinha com o numero do monitor
            var label = p.Number.ToString();
            var sz = g.MeasureString(label, font);
            var box = new RectangleF(p.X + 6, p.Y + 6, sz.Width + 12, sz.Height + 4);
            g.FillRectangle(tag, box);
            g.DrawString(label, font, Brushes.White, box.X + 6, box.Y + 2);
        }

        // marca d'agua no canto inferior direito
        var wsz = g.MeasureString(watermark, font);
        var wbox = new RectangleF(layout.Width - wsz.Width - 22, layout.Height - wsz.Height - 14, wsz.Width + 14, wsz.Height + 6);
        if (wbox.X < 0) wbox.X = 0;
        g.FillRectangle(shade, wbox);
        g.DrawString(watermark, font, Brushes.White, wbox.X + 7, wbox.Y + 3);
        return canvas;
    }

    /// <summary>JPEG 60 -> 45 -> 30; se ainda passar de 3 MB, reduz a imagem e tenta de novo.</summary>
    private static byte[] EncodeUnderLimit(Bitmap img)
    {
        Bitmap current = img;
        try
        {
            for (var round = 0; round < 4; round++)
            {
                foreach (var q in new long[] { 60, 45, 30 })
                {
                    var bytes = Encode(current, q);
                    if (bytes.Length <= MaxBytes) return bytes;
                }
                var smaller = new Bitmap(current, Math.Max(1, (int)(current.Width * 0.75)), Math.Max(1, (int)(current.Height * 0.75)));
                if (!ReferenceEquals(current, img)) current.Dispose();
                current = smaller;
            }
            throw new InvalidOperationException("print grande demais");
        }
        finally
        {
            if (!ReferenceEquals(current, img)) current.Dispose();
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

/// <summary>
/// DXGI Desktop Duplication por COM cru (vtable), sem pacote externo. Um IDXGIOutputDuplication por monitor;
/// copia o quadro para uma textura "staging" e le os pixels BGRA. Monitor girado (em pe) fica para o GDI.
/// </summary>
public static unsafe class DxgiCapture
{
    private static readonly Guid IidFactory1 = new("770aae78-f26f-4dba-a829-253c83d1b387");
    private static readonly Guid IidOutput1 = new("00cddea8-939b-4b83-a340-a685226666cc");
    private static readonly Guid IidTexture2D = new("6f15aaf2-d208-4e89-9ab4-489535d34f9c");

    private const int WaitTimeout = unchecked((int)0x887A0027);
    private const uint FormatBgra = 87, FormatBgraSrgb = 91;

    [DllImport("dxgi.dll")]
    private static extern int CreateDXGIFactory1(in Guid riid, out IntPtr factory);

    [DllImport("d3d11.dll")]
    private static extern int D3D11CreateDevice(IntPtr adapter, int driverType, IntPtr software, uint flags,
        IntPtr featureLevels, uint numLevels, uint sdkVersion, out IntPtr device, out int featureLevel, out IntPtr context);

    private static IntPtr Slot(IntPtr obj, int i) => Marshal.ReadIntPtr(Marshal.ReadIntPtr(obj), i * IntPtr.Size);

    private static void Release(IntPtr p)
    {
        if (p != IntPtr.Zero) ((delegate* unmanaged<IntPtr, uint>)Slot(p, 2))(p);
    }

    private static int QueryInterface(IntPtr p, Guid iid, out IntPtr result)
    {
        IntPtr r;
        var hr = ((delegate* unmanaged<IntPtr, Guid*, IntPtr*, int>)Slot(p, 0))(p, &iid, &r);
        result = hr >= 0 ? r : IntPtr.Zero;
        return hr;
    }

    /// <summary>Placas de video pelo DXGI: descricao e memoria dedicada (DXGI_ADAPTER_DESC1). Sem adaptador de software.</summary>
    public static List<(string Description, ulong Dedicated)> AdapterMemory()
    {
        var list = new List<(string, ulong)>();
        try
        {
            if (CreateDXGIFactory1(IidFactory1, out var factory) < 0 || factory == IntPtr.Zero) return list;
            var desc = stackalloc byte[320]; // DXGI_ADAPTER_DESC1
            try
            {
                for (uint a = 0; a < 8; a++)
                {
                    IntPtr adapter;
                    if (((delegate* unmanaged<IntPtr, uint, IntPtr*, int>)Slot(factory, 12))(factory, a, &adapter) < 0) break; // EnumAdapters1
                    try
                    {
                        if (((delegate* unmanaged<IntPtr, byte*, int>)Slot(adapter, 10))(adapter, desc) < 0) continue; // GetDesc1
                        var flags = *(uint*)(desc + 304);
                        if ((flags & 2) != 0) continue; // DXGI_ADAPTER_FLAG_SOFTWARE
                        list.Add((new string((char*)desc), *(ulong*)(desc + 272)));
                    }
                    finally
                    {
                        Release(adapter);
                    }
                }
            }
            finally
            {
                Release(factory);
            }
        }
        catch (Exception ex)
        {
            Log.Warn("DXGI: memoria das placas ilegivel", ex);
        }
        return list;
    }

    /// <summary>Chave = nome do monitor (\\.\DISPLAY1), igual ao Screen.DeviceName.</summary>
    public static Dictionary<string, Bitmap> CaptureAll()
    {
        var result = new Dictionary<string, Bitmap>(StringComparer.OrdinalIgnoreCase);
        if (CreateDXGIFactory1(IidFactory1, out var factory) < 0 || factory == IntPtr.Zero) return result;
        var desc = stackalloc byte[96]; // DXGI_OUTPUT_DESC, reusado em cada monitor
        try
        {
            for (uint a = 0; a < 8; a++)
            {
                IntPtr adapter;
                if (((delegate* unmanaged<IntPtr, uint, IntPtr*, int>)Slot(factory, 12))(factory, a, &adapter) < 0) break; // EnumAdapters1
                IntPtr device = IntPtr.Zero, context = IntPtr.Zero;
                try
                {
                    for (uint o = 0; o < 16; o++)
                    {
                        IntPtr output;
                        if (((delegate* unmanaged<IntPtr, uint, IntPtr*, int>)Slot(adapter, 7))(adapter, o, &output) < 0) break; // EnumOutputs
                        try
                        {
                            if (((delegate* unmanaged<IntPtr, byte*, int>)Slot(output, 7))(output, desc) < 0) continue; // GetDesc
                            var name = new string((char*)desc);
                            var attached = *(int*)(desc + 80) != 0;
                            var rotation = *(int*)(desc + 84); // 0 = nao informado, 1 = normal
                            if (!attached || rotation > 1) continue;
                            if (device == IntPtr.Zero)
                            {
                                // D3D_DRIVER_TYPE_UNKNOWN (0) porque o adaptador foi informado; D3D11_SDK_VERSION = 7
                                if (D3D11CreateDevice(adapter, 0, IntPtr.Zero, 0, IntPtr.Zero, 0, 7, out device, out _, out context) < 0)
                                {
                                    device = context = IntPtr.Zero;
                                    break;
                                }
                            }
                            var bmp = CaptureOutput(output, device, context);
                            Log.Info($"DXGI {name}: {(bmp is null ? "sem quadro" : $"{bmp.Width}x{bmp.Height}")}");
                            if (bmp is not null) result[name] = bmp;
                        }
                        catch (Exception ex)
                        {
                            Log.Warn("DXGI: monitor falhou", ex);
                        }
                        finally
                        {
                            Release(output);
                        }
                    }
                }
                finally
                {
                    Release(context);
                    Release(device);
                    Release(adapter);
                }
            }
        }
        finally
        {
            Release(factory);
        }
        return result;
    }

    private static Bitmap? CaptureOutput(IntPtr output, IntPtr device, IntPtr context)
    {
        if (QueryInterface(output, IidOutput1, out var output1) < 0) return null;
        IntPtr dup;
        try
        {
            var hr = ((delegate* unmanaged<IntPtr, IntPtr, IntPtr*, int>)Slot(output1, 22))(output1, device, &dup); // DuplicateOutput
            if (hr < 0)
            {
                Log.Warn($"DXGI DuplicateOutput falhou 0x{hr:X8}");
                return null;
            }
        }
        finally
        {
            Release(output1);
        }

        try
        {
            var info = stackalloc byte[64]; // DXGI_OUTDUPL_FRAME_INFO (LastPresentTime nos 8 primeiros bytes)
            // O 1o quadro depois de DuplicateOutput costuma vir vazio (LastPresentTime = 0): espera um quadro de verdade.
            // Jogo em tela cheia apresenta quadros o tempo todo; desktop parado pode nao ter quadro (o GDI cobre).
            var deadline = Environment.TickCount64 + 1200;
            var lastHr = 0;
            while (Environment.TickCount64 < deadline)
            {
                IntPtr resource = IntPtr.Zero;
                var hr = ((delegate* unmanaged<IntPtr, uint, byte*, IntPtr*, int>)Slot(dup, 8))(dup, 200, info, &resource); // AcquireNextFrame
                lastHr = hr;
                if (hr == WaitTimeout) continue;
                if (hr < 0) break;
                try
                {
                    if (*(long*)info != 0) return CopyFrame(resource, device, context);
                }
                finally
                {
                    Release(resource);
                    ((delegate* unmanaged<IntPtr, int>)Slot(dup, 14))(dup); // ReleaseFrame
                }
            }
            if (lastHr < 0 && lastHr != WaitTimeout) Log.Warn($"DXGI AcquireNextFrame 0x{lastHr:X8}");
            return null;
        }
        finally
        {
            Release(dup);
        }
    }

    private static Bitmap? CopyFrame(IntPtr resource, IntPtr device, IntPtr context)
    {
        if (QueryInterface(resource, IidTexture2D, out var tex) < 0) return null;
        IntPtr staging = IntPtr.Zero;
        try
        {
            // D3D11_TEXTURE2D_DESC = 11 UINTs: Width, Height, MipLevels, ArraySize, Format,
            // SampleDesc.Count, SampleDesc.Quality, Usage, BindFlags, CPUAccessFlags, MiscFlags
            var d = stackalloc uint[11];
            ((delegate* unmanaged<IntPtr, uint*, void>)Slot(tex, 10))(tex, d); // GetDesc
            uint width = d[0], height = d[1], format = d[4];
            if (format != FormatBgra && format != FormatBgraSrgb)
            {
                Log.Warn($"DXGI formato {format} nao suportado");
                return null;
            }

            var s = stackalloc uint[11];
            s[0] = width; s[1] = height; s[2] = 1; s[3] = 1; s[4] = format;
            s[5] = 1; s[6] = 0;          // SampleDesc
            s[7] = 3;                    // D3D11_USAGE_STAGING
            s[8] = 0;                    // BindFlags
            s[9] = 0x20000;              // D3D11_CPU_ACCESS_READ
            s[10] = 0;                   // MiscFlags
            if (((delegate* unmanaged<IntPtr, uint*, IntPtr, IntPtr*, int>)Slot(device, 5))(device, s, IntPtr.Zero, &staging) < 0) return null; // CreateTexture2D

            ((delegate* unmanaged<IntPtr, IntPtr, IntPtr, void>)Slot(context, 47))(context, staging, tex); // CopyResource

            var mapped = stackalloc byte[16]; // D3D11_MAPPED_SUBRESOURCE
            if (((delegate* unmanaged<IntPtr, IntPtr, uint, int, uint, byte*, int>)Slot(context, 14))(context, staging, 0, 1, 0, mapped) < 0) return null; // Map READ
            try
            {
                var src = *(byte**)mapped;
                var pitch = *(uint*)(mapped + 8);
                var bmp = new Bitmap((int)width, (int)height, PixelFormat.Format32bppRgb);
                var bd = bmp.LockBits(new Rectangle(0, 0, (int)width, (int)height), ImageLockMode.WriteOnly, PixelFormat.Format32bppRgb);
                try
                {
                    var rowBytes = width * 4;
                    for (var y = 0; y < height; y++)
                        Buffer.MemoryCopy(src + y * pitch, (byte*)bd.Scan0 + y * bd.Stride, bd.Stride, rowBytes);
                }
                finally
                {
                    bmp.UnlockBits(bd);
                }
                return bmp;
            }
            finally
            {
                ((delegate* unmanaged<IntPtr, IntPtr, uint, void>)Slot(context, 15))(context, staging, 0); // Unmap
            }
        }
        finally
        {
            Release(staging);
            Release(tex);
        }
    }
}
