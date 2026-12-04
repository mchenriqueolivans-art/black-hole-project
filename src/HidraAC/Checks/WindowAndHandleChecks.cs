using System.Drawing;
using System.Runtime.InteropServices;
using System.Text;
using HidraAC.Core;
using HidraAC.Platform;

namespace HidraAC.Checks;

/// <summary>Uma janela de primeiro nivel com o que as regras precisam.</summary>
public sealed record WindowInfo(IntPtr Handle, int Pid, string Title, string Class, bool Visible, uint ExStyle, uint Affinity, Rectangle Bounds)
{
    /// <summary>
    /// Estilos extras lidos na varredura (opacidade e DWMWA_CLOAKED). Quando ninguem preencheu, deriva do
    /// ExStyle sozinho: regra de painel continua funcionando em teste que monta WindowInfo na mao.
    /// </summary>
    public WindowStyles Styles
        => _styles ?? new WindowStyles(ExStyle, null, false);

    internal WindowStyles? _styles { get; init; }
}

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
                    Rectangle.FromLTRB(r.Left, r.Top, r.Right, r.Bottom))
                {
                    _styles = new WindowStyles(ex, ReadAlpha(h), ReadCloaked(h)),
                });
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

    /// <summary>Opacidade 0..255 quando layered com LWA_ALPHA; null quando a transparencia e por cor-chave.</summary>
    private static int? ReadAlpha(IntPtr h)
    {
        try
        {
            return Native.GetLayeredWindowAttributes(h, out _, out var alpha, out var flags) && (flags & Native.LwaAlpha) != 0
                ? alpha
                : (int?)null;
        }
        catch
        {
            return null;
        }
    }

    private static bool ReadCloaked(IntPtr h)
    {
        try { return Native.DwmGetWindowAttributeInt(h, 14 /* DWMWA_CLOAKED */, out var v, 4) == 0 && v != 0; }
        catch { return false; }
    }

    /// <summary>
    /// O clique da janela atravessa para baixo? WS_EX_TRANSPARENT diz; sem essa flag, WindowFromPoint no centro
    /// devolve outra janela (painel grande e invisivel ao mouse, tipo ESP de hardware externo).
    /// </summary>
    public static bool ClicksThrough(WindowInfo w)
    {
        if (w.Bounds.IsEmpty || w.Bounds.Width <= 0 || w.Bounds.Height <= 0) return false;
        if ((w.Styles.ExStyle & WindowStyles.Transparent) != 0) return true;
        try
        {
            var under = Native.WindowFromPoint(new System.Drawing.Point(w.Bounds.X + w.Bounds.Width / 2, w.Bounds.Y + w.Bounds.Height / 2));
            if (under == IntPtr.Zero || under == w.Handle) return false;
            Native.GetWindowThreadProcessId(under, out var pid);
            return pid != (uint)w.Pid;
        }
        catch
        {
            return false;
        }
    }
}

/// <summary>
/// WINDOW_HIDDEN_FROM_CAPTURE: janela visivel que some de print/live (WDA_EXCLUDEFROMCAPTURE/WDA_MONITOR).
/// OVERLAY_WINDOW: janela topmost + layered/transparente cobrindo >= 50% do monitor do jogo, de outro processo.
/// CHEAT_PANEL: a MESMA janela avaliada pela nota de evidencia (PanelRules); quando a nota acusa, o
/// OVERLAY_WINDOW dela nao sai — um achado por janela, com os motivos dentro do data.
/// </summary>
public sealed class WindowCaptureCheck : ICheck
{
    private readonly WindowRulesV2.Throttle _throttle = new();
    /// <summary>Conta reaberturas de cada painel entre varreduras (chave = pid + classe de janela).</summary>
    private readonly PanelTracker _panels = new();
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
        var paths = new Dictionary<int, (string Path, SignatureInfo Sig)>();
        (string Path, SignatureInfo Sig) Info(int pid)
        {
            if (paths.TryGetValue(pid, out var v)) return v;
            var p = FileCandidates.ImagePath(pid) ?? "";
            v = (p, p.Length > 0 ? Signer.Inspect(p) : new SignatureInfo("nenhuma", ""));
            paths[pid] = v;
            return v;
        }

        var gamePid = game?.Process.Id ?? -1;
        // Familia do jogo (jogo, launcher confiavel e pasta de instalacao): quem e da casa nao e painel.
        var family = game is null ? GameFamily.None : ProcessTree.FamilyOf(game.Value.Process.Id);
        var candidates = windows.Where(w => w.Visible && w.Pid != ctx.OwnPid && w.Pid != gamePid).ToList();
        _panels.Update(candidates.Select(w => (w.Pid, w.Class, w.Title)));

        foreach (var w in candidates)
        {
            var proc = names.TryGetValue(w.Pid, out var n) ? n : "?";
            var (path, sig) = Info(w.Pid);
            // Lista (embutida + overlay_allowlist + module_allowlist) so vale com assinatura VALIDA do exe; nome na
            // lista sem assinatura segue o fluxo normal com data.lista.
            var allow = FalseAlarmRules.Allow(proc, () => sig.Status,
                FalseAlarmRules.KnownOverlays, ctx.Policy.ModuleAllowlist, ctx.Policy.OverlayAllowlist);
            var listData = FalseAlarmRules.ListData(allow);

            // Painel por evidencia: nota 0..10. Bateu => CHEAT_PANEL e nada de OVERLAY_WINDOW para a mesma janela.
            if (gameMonitor is { } gmPanel)
            {
                var ev = Evidence(w, proc, path, sig.Status, allow, gmPanel, family, ctx.Policy);
                if (PanelRules.Severity(ev) is { } panelSev)
                {
                    list.Add(_throttle.Gate("panel", proc, w.Class, MonoClock.Now, () => PanelFinding(ctx, w, ev, panelSev)));
                    continue;
                }
            }

            if (WindowRules.IsHiddenFromCapture(w.Affinity))
            {
                list.Add(_throttle.Gate("hidden", proc, w.Class, MonoClock.Now, () =>
                {
                    var (path, sig) = Info(w.Pid);
                    return Finding.Create(FindingCodes.WindowHiddenFromCapture, WindowRulesV2.HiddenSeverity(sig.Status, path), "Janela escondida do print",
                            $"\"{Text.Truncate(w.Title, 120)}\" ({proc}, pid {w.Pid})", ctx.NowUtc)
                        .With(("processo", proc), ("pid", w.Pid), ("caminho", path), ("assinatura", sig.Status), ("assinante", sig.Name),
                            ("titulo", Text.Truncate(w.Title, 80)), ("classe", w.Class), ("captura", "escondida"),
                            ("retangulo", $"{w.Bounds.X},{w.Bounds.Y},{w.Bounds.Width}x{w.Bounds.Height}"), ("afinidade", (long)w.Affinity));
                }));
            }

            var isMenuClass = WindowRulesV2.IsImGuiClass(w.Class) || WindowRulesV2.IsCefClass(w.Class);
            var isOverlay = gameMonitor is { } gm0 && WindowRules.IsOverlay(w.ExStyle, w.Bounds, gm0);
            if (!isMenuClass && !isOverlay) continue;
            if (allow == AllowState.ListedSigned) continue;

            // Classe tipica de menu: CEF high so sem assinatura valida; ImGui/GLFW sem assinatura high so sobre o
            // monitor do jogo (senao medium).
            if (isMenuClass)
            {
                var onGame = gameMonitor is { } gmc && WindowRules.Coverage(w.Bounds, gmc) > 0;
                if (FalseAlarmRules.ClassSeverity(w.Class, sig.Status, onGame) is { } sev)
                    list.Add(_throttle.Gate("overlay-class", proc, w.Class, MonoClock.Now, () =>
                        Finding.Create(FindingCodes.OverlayWindow, sev, "Janela de menu (ImGui/GLFW/CEF)",
                                $"classe {w.Class}: \"{Text.Truncate(w.Title, 120)}\" ({proc}, pid {w.Pid})", ctx.NowUtc)
                            .With(("processo", proc), ("pid", w.Pid), ("caminho", path), ("assinatura", sig.Status), ("assinante", sig.Name),
                                ("titulo", Text.Truncate(w.Title, 80)), ("classe", w.Class), ("captura", WindowRules.CaptureText(w.Affinity)),
                                ("monitor_do_jogo", onGame))
                            .With(listData)));
            }

            if (isOverlay && gameMonitor is { } gm)
            {
                list.Add(_throttle.Gate("overlay", proc, w.Class, MonoClock.Now, () =>
                {
                    var (path, sig) = Info(w.Pid);
                    return Finding.Create(FindingCodes.OverlayWindow, Severity.Low, "Janela por cima do jogo",
                            $"\"{Text.Truncate(w.Title, 120)}\" ({proc}, pid {w.Pid}) cobre {WindowRules.Coverage(w.Bounds, gm):P0} do monitor do jogo", ctx.NowUtc)
                        .With(("processo", proc), ("pid", w.Pid), ("caminho", path), ("assinatura", sig.Status), ("assinante", sig.Name),
                            ("titulo", Text.Truncate(w.Title, 80)), ("classe", w.Class), ("captura", WindowRules.CaptureText(w.Affinity)))
                        .With(listData);
                }));
            }
        }
        return list.Distinct().ToList(); // duas janelas do mesmo processo+classe = um achado
    }

    /// <summary>
    /// Evidencia da regra de painel para UMA janela. Exe em pasta suspeita (policy.suspicious_dirs) entra como
    /// pista de "fora do sistema/jogo"; exe ilegivel conta como suspeito tambem (nao e descricao, e falta).
    /// </summary>
    private PanelEvidence Evidence(WindowInfo w, string proc, string path, string sigStatus, AllowState allow,
        Rectangle gameMonitor, GameFamily family, Policy policy)
    {
        var state = _panels.State(w.Pid, w.Class);
        var coverage = gameMonitor.Width > 0 && gameMonitor.Height > 0
            ? Math.Clamp(WindowRules.Coverage(w.Bounds, gameMonitor), 0, 1)
            : 0;
        var outside = path.Length == 0 || SignatureMatcher.InSuspiciousDir(path, policy.SuspiciousDirs, out _);
        return new PanelEvidence(proc, path, sigStatus, allow == AllowState.ListedSigned, outside, coverage,
            family.Contains(w.Pid, path), state.Reopened, state.ScansSeen)
        {
            WindowClass = w.Class,
            Title = w.Title,
            Bounds = w.Bounds,
            Styles = new WindowStyles(w.Styles.ExStyle | (WindowScanner.ClicksThrough(w) ? WindowStyles.Transparent : 0),
                w.Styles.Alpha, w.Styles.Cloaked),
        };
    }

    /// <summary>CHEAT_PANEL: nota, cobertura e todos os motivos num so achado.</summary>
    private static Finding PanelFinding(ScanContext ctx, WindowInfo w, PanelEvidence ev, string sev)
    {
        var score = PanelRules.Score(ev);
        return Finding.Create(FindingCodes.CheatPanel, sev, "Painel por cima do jogo",
            PanelRules.Detail(ev, ev.Proc, ev.Title), ctx.NowUtc)
            .With(("processo", ev.Proc), ("pid", w.Pid), ("caminho", ev.Path), ("assinatura", ev.SigStatus),
                ("titulo", Text.Truncate(ev.Title, 80)), ("classe", ev.WindowClass),
                ("captura", WindowRules.CaptureText(w.Affinity)), ("nota", $"{score}/10"),
                ("cobertura_janela", PanelRules.WhatCovers(ev)),
                ("motivos", Text.Truncate(string.Join("; ", PanelRules.Reasons(ev)), 200)),
                ("reabriu", ev.Reopened), ("varreduras", ev.ScansSeen),
                ("retangulo", $"{w.Bounds.X},{w.Bounds.Y},{w.Bounds.Width}x{w.Bounds.Height}"),
                ("transparencia", ev.Styles.AlphaText()), ("click_through", ev.Styles.IsClickThrough));
    }

    /// <summary>Quantas janelas visiveis estao escondidas da captura agora (vai no print como X-AC-Hidden-Windows).</summary>
    public static int HiddenNow(int ownPid)
        => WindowScanner.All().Count(w => w.Visible && w.Pid != ownPid && WindowRules.IsHiddenFromCapture(w.Affinity));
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

        var accessors = Accessors(gamePid);
        if (accessors.Count == 0) return list;
        // O pai/launcher do jogo (assinado ou da pasta do jogo) e os exes da pasta do jogo nao contam.
        var family = ProcessTree.FamilyOf(gamePid);
        foreach (var (pid, access) in accessors)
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
            if (HandleRules.IgnoredOwner(name, pid, ctx.OwnPid, gamePid)) continue;
            var path = FileCandidates.ImagePath(pid) ?? "";
            if (family.Contains(pid, path)) continue;
            var si = path.Length > 0 ? Signer.Inspect(path) : new SignatureInfo("nenhuma", "");
            // handle_allowlist so vale com assinatura valida; nome na lista sem assinatura acusa com data.lista.
            var allow = FalseAlarmRules.Allow(name, () => si.Status, ctx.Policy.HandleAllowlist);
            if (allow == AllowState.ListedSigned) continue;
            var accessText = HandleRules.AccessText(access);
            list.Add(Finding.Create(FindingCodes.GameHandleAccess, si.Status == "valida" ? Severity.Medium : Severity.High,
                    "Acesso ao processo do jogo", $"{name} (pid {pid}) -> {gameExe}: {accessText}", ctx.NowUtc)
                .With(("processo", name), ("pid", pid), ("caminho", path), ("acesso", accessText), ("assinatura", si.Status), ("assinante", si.Name), ("alvo", gameExe))
                .With(FalseAlarmRules.ListData(allow)));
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
