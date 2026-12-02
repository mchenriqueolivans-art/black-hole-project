using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using HidraAC.Checks;
using HidraAC.Core;

namespace HidraAC.Platform;

/// <summary>
/// Pecas do comando "teste-menu" (so quando a staff manda): aperta uma tecla (desce e sobe na mesma chamada; a
/// soltura e garantida), fotografa as janelas e faz miniaturas dos prints para comparar.
/// Limite conhecido: nao da para saber se o jogador esta digitando no chat do jogo naquele instante.
/// </summary>
public static class MenuProber
{
    [StructLayout(LayoutKind.Explicit, Size = 40)]
    private struct INPUT
    {
        [FieldOffset(0)] public int Type;      // 1 = teclado
        [FieldOffset(8)] public ushort Vk;
        [FieldOffset(10)] public ushort Scan;
        [FieldOffset(12)] public uint Flags;
        [FieldOffset(16)] public uint Time;
        [FieldOffset(24)] public IntPtr Extra;
    }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern uint SendInput(uint count, INPUT[] inputs, int size);

    [DllImport("user32.dll")]
    private static extern uint MapVirtualKeyW(uint code, uint mapType);

    private const uint KeyUp = 0x2, Extended = 0x1;

    /// <summary>Um toque: KEYDOWN + KEYUP. Se algo falhar no meio, manda o KEYUP de novo (nunca fica tecla presa).</summary>
    public static void Tap(ushort vk)
    {
        var scan = (ushort)MapVirtualKeyW(vk, 0);
        var flags = MenuProbeRules.IsExtended(vk) ? Extended : 0u;
        var down = new INPUT { Type = 1, Vk = vk, Scan = scan, Flags = flags };
        var up = new INPUT { Type = 1, Vk = vk, Scan = scan, Flags = flags | KeyUp };
        var sent = 0u;
        try
        {
            sent = SendInput(2, new[] { down, up }, Marshal.SizeOf<INPUT>());
        }
        finally
        {
            if (sent < 2) SendInput(1, new[] { up }, Marshal.SizeOf<INPUT>()); // garante a soltura
        }
    }

    /// <summary>
    /// Todas as janelas de primeiro nivel com processo e assinatura (cache por pid), menos as do proprio Hidra
    /// (ownPid: a tela de cobertura nunca conta como "janela nova"). 'sigCache' pode ser reaproveitado entre chamadas
    /// do mesmo teste (conferir assinatura e lento).
    /// </summary>
    public static List<WindowSnap> Snapshot(int ownPid, Dictionary<int, (string Path, string Sig)>? sigCache = null)
    {
        var names = new Dictionary<int, string>();
        var sigs = sigCache ?? new Dictionary<int, (string Path, string Sig)>();
        var list = new List<WindowSnap>();
        foreach (var w in WindowScanner.All())
        {
            if (w.Pid == ownPid) continue;
            if (!names.TryGetValue(w.Pid, out var exe))
            {
                try
                {
                    using var p = System.Diagnostics.Process.GetProcessById(w.Pid);
                    exe = p.ProcessName + ".exe";
                }
                catch
                {
                    exe = "?";
                }
                names[w.Pid] = exe;
            }
            if (!sigs.TryGetValue(w.Pid, out var ps))
            {
                var path = FileCandidates.ImagePath(w.Pid) ?? "";
                ps = (path, path.Length == 0 ? "nenhuma" : Signer.Inspect(path).Status);
                sigs[w.Pid] = ps;
            }
            list.Add(new WindowSnap((long)w.Handle, w.Pid, exe, w.Title, w.Class, w.Visible, w.ExStyle, w.Affinity, w.Bounds, ps.Sig, ps.Path));
        }
        return list;
    }

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);

    /// <summary>Pid do processo dono da janela em primeiro plano (0 = nenhuma).</summary>
    public static int ForegroundPid()
    {
        var h = GetForegroundWindow();
        if (h == IntPtr.Zero) return 0;
        GetWindowThreadProcessId(h, out var pid);
        return (int)pid;
    }

    /// <summary>
    /// Traz o jogo para a frente e confere: true so se a janela em primeiro plano e mesmo do jogo (a tecla vai para
    /// ele e nao para o chat do Discord/navegador).
    /// </summary>
    public static async Task<bool> EnsureGameFocusAsync(int gamePid, CancellationToken ct)
    {
        if (ForegroundPid() == gamePid) return true;
        FocusGame(gamePid);
        await Task.Delay(250, ct).ConfigureAwait(false);
        return ForegroundPid() == gamePid;
    }

    [DllImport("user32.dll")]
    private static extern bool SetForegroundWindow(IntPtr h);

    /// <summary>Traz a janela do jogo para a frente (as teclas vao para ela). false = nao deu.</summary>
    public static bool FocusGame(int gamePid)
    {
        try
        {
            using var p = System.Diagnostics.Process.GetProcessById(gamePid);
            var h = p.MainWindowHandle;
            return h != IntPtr.Zero && SetForegroundWindow(h);
        }
        catch
        {
            return false;
        }
    }

    [DllImport("user32.dll")]
    private static extern bool IsIconic(IntPtr h);

    [DllImport("user32.dll")]
    private static extern bool ShowWindow(IntPtr h, int cmd);

    /// <summary>Janela principal do jogo minimizada (ex.: tela cheia exclusiva que perdeu o foco)?</summary>
    public static bool IsGameMinimized(int gamePid)
    {
        try
        {
            using var p = System.Diagnostics.Process.GetProcessById(gamePid);
            var h = p.MainWindowHandle;
            return h != IntPtr.Zero && IsIconic(h);
        }
        catch
        {
            return false;
        }
    }

    /// <summary>Desminimiza o jogo (se preciso) e traz para a frente. false = nao deu.</summary>
    public static bool RestoreGame(int gamePid)
    {
        try
        {
            using var p = System.Diagnostics.Process.GetProcessById(gamePid);
            var h = p.MainWindowHandle;
            if (h == IntPtr.Zero) return false;
            if (IsIconic(h)) ShowWindow(h, 9 /* SW_RESTORE */);
            return SetForegroundWindow(h);
        }
        catch
        {
            return false;
        }
    }

    /// <summary>Retangulo (pixels fisicos) do monitor onde esta a janela do jogo, ou null.</summary>
    public static Rectangle? GameMonitor(int gamePid)
    {
        try
        {
            using var p = System.Diagnostics.Process.GetProcessById(gamePid);
            var h = p.MainWindowHandle;
            if (h == IntPtr.Zero) return null;
            return Screen.FromHandle(h).Bounds;
        }
        catch
        {
            return null;
        }
    }

    /// <summary>Area do monitor do jogo no print composto (fracoes), ou null.</summary>
    public static (double X, double Y, double W, double H)? GameArea(int gamePid)
    {
        try
        {
            using var p = System.Diagnostics.Process.GetProcessById(gamePid);
            var h = p.MainWindowHandle;
            if (h == IntPtr.Zero) return null;
            var gm = Screen.FromHandle(h).Bounds;
            var rects = Screen.AllScreens.Select(s => new MonitorRect(s.Bounds.X, s.Bounds.Y, s.Bounds.Width, s.Bounds.Height)).ToList();
            return MenuProbeRules.GameArea(rects, new MonitorRect(gm.X, gm.Y, gm.Width, gm.Height));
        }
        catch
        {
            return null;
        }
    }

    /// <summary>
    /// Miniatura RGB (3 bytes por pixel) de um JPEG, com largura fixa (160 px) e altura proporcional. 'area' recorta
    /// antes (fracoes 0..1 da imagem: so o monitor do jogo).
    /// </summary>
    public static byte[] Thumbnail(byte[] jpeg, (double X, double Y, double W, double H)? area = null, int width = 160)
    {
        using var ms = new MemoryStream(jpeg);
        using var src = new Bitmap(ms);
        var (ax, ay, aw, ah) = area ?? (0, 0, 1, 1);
        var crop = Rectangle.Intersect(new Rectangle(0, 0, src.Width, src.Height), new Rectangle(
            (int)(ax * src.Width), (int)(ay * src.Height), Math.Max(1, (int)(aw * src.Width)), Math.Max(1, (int)(ah * src.Height))));
        if (crop.Width <= 0 || crop.Height <= 0) crop = new Rectangle(0, 0, src.Width, src.Height);
        var height = Math.Max(1, crop.Height * width / Math.Max(1, crop.Width));
        using var small = new Bitmap(width, height, PixelFormat.Format24bppRgb);
        using (var g = Graphics.FromImage(small))
        {
            g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBilinear;
            g.DrawImage(src, new Rectangle(0, 0, width, height), crop, GraphicsUnit.Pixel);
        }
        var data = small.LockBits(new Rectangle(0, 0, width, height), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
        try
        {
            var rgb = new byte[width * height * 3];
            for (var y = 0; y < height; y++)
                Marshal.Copy(data.Scan0 + y * data.Stride, rgb, y * width * 3, width * 3);
            return rgb;
        }
        finally
        {
            small.UnlockBits(data);
        }
    }
}
