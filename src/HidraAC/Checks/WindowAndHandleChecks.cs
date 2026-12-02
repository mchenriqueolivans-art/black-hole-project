using System.Drawing;
using System.Runtime.InteropServices;
using System.Text;
using HidraAC.Core;
using HidraAC.Platform;

namespace HidraAC.Checks;

/// <summary>Uma janela de primeiro nivel com o que as regras precisam.</summary>
public sealed record WindowInfo(IntPtr Handle, int Pid, string Title, string Class, bool Visible, uint ExStyle, uint Affinity, Rectangle Bounds);

public static class WindowScanner
{
    private delegate bool EnumProc(IntPtr h, IntPtr l);

    [DllImport("user32.dll")] private static extern bool EnumWindows(EnumProc fn, IntPtr l);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowTextW(IntPtr h, StringBuilder s, int max);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassNameW(IntPtr h, StringBuilder s, int max);
    [DllImport("user32.dll")] private static extern IntPtr GetWindowLongPtrW(IntPtr h, int index);
    [DllImport("user32.dll")] private static extern bool GetWindowDisplayAffinity(IntPtr h, out uint affinity);
    [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr h, out Native.RECT r);

    /// <summary>Todas as janelas de primeiro nivel (visiveis e invisiveis).</summary>
    public static List<WindowInfo> All()
    {
        var list = new List<WindowInfo>();
        EnumProc cb = (h, _) =>
        {
            try
            {
                GetWindowThreadProcessId(h, out var pid);
                var title = new StringBuilder(512);
                GetWindowTextW(h, title, title.Capacity);
                var cls = new StringBuilder(256);
                GetClassNameW(h, cls, cls.Capacity);
                var ex = (uint)(long)GetWindowLongPtrW(h, -20 /* GWL_EXSTYLE */);
                GetWindowDisplayAffinity(h, out var aff);
                GetWindowRect(h, out var r);
                list.Add(new WindowInfo(h, (int)pid, title.ToString(), cls.ToString(), IsWindowVisible(h), ex, aff,
                    Rectangle.FromLTRB(r.Left, r.Top, r.Right, r.Bottom)));
            }
            catch
            {
                // janela sumiu
            }
            return true;
        };
        EnumWindows(cb, IntPtr.Zero);
        GC.KeepAlive(cb);
        return list;
    }
}

/// <summary>
/// WINDOW_HIDDEN_FROM_CAPTURE: janela visivel que some de print/live (WDA_EXCLUDEFROMCAPTURE/WDA_MONITOR).
/// OVERLAY_WINDOW: janela topmost + layered/transparente cobrindo >= 50% do monitor do jogo, de outro processo.
/// </summary>
public sealed class WindowCaptureCheck : ICheck
{
    public string Name => "windows_capture";

    public IEnumerable<Finding> Run(ScanContext ctx)
    {
        var list = new List<Finding>();
        var names = new Dictionary<int, string>();
        foreach (var p in ctx.Processes)
        {
            try { names[p.Id] = p.ProcessName + ".exe"; }
            catch { /* saiu */ }
        }
        var game = GameDetector.Find(ctx.Policy, ctx.Processes);
        Rectangle? gameMonitor = null;
        if (game is not null)
        {
            try
            {
                var gh = game.Value.Process.MainWindowHandle;
                if (gh != IntPtr.Zero) gameMonitor = Screen.FromHandle(gh).Bounds;
            }
            catch
            {
                // jogo sem janela ainda
            }
        }

        var windows = WindowScanner.All();
        ctx.Stats["windows"] = windows.Count;
        foreach (var w in windows.Where(w => w.Visible && w.Pid != ctx.OwnPid))
        {
            var proc = names.TryGetValue(w.Pid, out var n) ? n : "?";
            if (WindowRules.IsHiddenFromCapture(w.Affinity))
            {
                list.Add(Finding.Create(FindingCodes.WindowHiddenFromCapture, Severity.Medium, "Janela escondida do print",
                        $"\"{Text.Truncate(w.Title, 120)}\" ({proc}, pid {w.Pid})", ctx.NowUtc)
                    .With(("processo", proc), ("pid", w.Pid), ("titulo", w.Title), ("classe", w.Class), ("captura", "escondida")));
            }
            if (gameMonitor is { } gm && w.Pid != game!.Value.Process.Id
                && WindowRules.IsOverlay(w.ExStyle, w.Bounds, gm)
                && !WindowRules.Allowed(proc, ctx.Policy.ModuleAllowlist, ctx.Policy.OverlayAllowlist))
            {
                list.Add(Finding.Create(FindingCodes.OverlayWindow, Severity.Low, "Janela por cima do jogo",
                        $"\"{Text.Truncate(w.Title, 120)}\" ({proc}, pid {w.Pid}) cobre {WindowRules.Coverage(w.Bounds, gm):P0} do monitor do jogo", ctx.NowUtc)
                    .With(("processo", proc), ("pid", w.Pid), ("titulo", w.Title), ("classe", w.Class), ("captura", WindowRules.CaptureText(w.Affinity))));
            }
        }
        return list;
    }
}

/// <summary>
/// GAME_HANDLE_ACCESS: outro processo com handle do jogo com direito de escrever/alocar/criar thread.
/// O jogo e aberto SO com PROCESS_QUERY_LIMITED_INFORMATION, para achar o endereco do objeto, e fechado logo.
/// Precisa de admin (SystemExtendedHandleInformation).
/// </summary>
public sealed class GameHandleCheck : ICheck
{
    [DllImport("ntdll.dll")]
    private static extern uint NtQuerySystemInformation(int infoClass, byte[] buffer, int length, out int returned);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(uint access, bool inherit, int pid);

    private const int SystemExtendedHandleInformation = 64;
    private const uint StatusInfoLengthMismatch = 0xC0000004;

    public string Name => "game_handles";

    public IEnumerable<Finding> Run(ScanContext ctx)
    {
        var list = new List<Finding>();
        var game = GameDetector.Find(ctx.Policy, ctx.Processes);
        if (game is null || !ctx.IsAdmin) return list;
        var gamePid = game.Value.Process.Id;
        string gameExe;
        try { gameExe = game.Value.Process.ProcessName + ".exe"; }
        catch { return list; }

        foreach (var (pid, access) in Accessors(gamePid))
        {
            string name;
            try
            {
                using var p = System.Diagnostics.Process.GetProcessById(pid);
                name = p.ProcessName + ".exe";
            }
            catch
            {
                continue;
            }
            if (HandleRules.IgnoredOwner(name, pid, ctx.OwnPid, gamePid, ctx.Policy.HandleAllowlist)) continue;
            var path = FileCandidates.ImagePath(pid) ?? "";
            var si = path.Length > 0 ? Signer.Inspect(path) : new SignatureInfo("nenhuma", "");
            var accessText = HandleRules.AccessText(access);
            list.Add(Finding.Create(FindingCodes.GameHandleAccess, si.Status == "valida" ? Severity.Medium : Severity.High,
                    "Acesso ao processo do jogo", $"{name} (pid {pid}) -> {gameExe}: {accessText}", ctx.NowUtc)
                .With(("processo", name), ("pid", pid), ("caminho", path), ("acesso", accessText), ("assinatura", si.Status), ("alvo", gameExe)));
        }
        return list;
    }

    /// <summary>Processos (pid, direitos) com handle suspeito para o processo do jogo.</summary>
    public static List<(int Pid, uint Access)> Accessors(int gamePid)
    {
        var result = new List<(int, uint)>();
        var mine = OpenProcess(0x1000 /* PROCESS_QUERY_LIMITED_INFORMATION: nunca VM_READ/VM_WRITE */, false, gamePid);
        if (mine == IntPtr.Zero) return result;
        byte[] buf;
        int len;
        try
        {
            (buf, len) = QueryHandles();
        }
        finally
        {
            Native.CloseHandle(mine); // fecha logo: o endereco do objeto ja foi lido junto com a tabela
        }
        if (len == 0) return result;
        var self = Environment.ProcessId;
        ulong gameObject = 0;
        foreach (var e in HandleRules.ParseTable(buf, len))
        {
            if (e.Pid == self && e.Handle == (ulong)mine)
            {
                gameObject = e.Object;
                break;
            }
        }
        if (gameObject == 0) return result;
        var seen = new Dictionary<int, uint>();
        foreach (var e in HandleRules.ParseTable(buf, len))
        {
            if (e.Object != gameObject || e.Pid == self || e.Pid == gamePid || !HandleRules.Suspicious(e.Access)) continue;
            seen[e.Pid] = seen.TryGetValue(e.Pid, out var a) ? a | e.Access : e.Access;
        }
        result.AddRange(seen.Select(kv => (kv.Key, kv.Value)));
        return result;
    }

    private static (byte[] Buffer, int Length) QueryHandles()
    {
        var size = 4 * 1024 * 1024;
        while (size <= 256 * 1024 * 1024)
        {
            var buf = new byte[size];
            var st = NtQuerySystemInformation(SystemExtendedHandleInformation, buf, buf.Length, out var ret);
            if (st == 0) return (buf, ret > 0 ? Math.Min(ret, buf.Length) : buf.Length);
            if (st != StatusInfoLengthMismatch) return (buf, 0);
            size = Math.Max(size * 2, ret + 1024 * 1024);
        }
        return (Array.Empty<byte>(), 0);
    }
}
