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

    /// <summary>Posicao na ordem das janelas (EnumWindows, de cima para baixo; 0 = a de cima). -1 = desconhecida.</summary>
    public int ZOrder { get; init; } = -1;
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
        var z = 0; // EnumWindows entrega de cima para baixo: o indice e a ordem das janelas (z-order)
        EnumProc cb = (h, _) =>
        {
            var zOrder = z++;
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
                    _styles = ReadStyles(h, ex),
                    ZOrder = zOrder,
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

    /// <summary>Estilos extras: opacidade, DWMWA_CLOAKED e o tipo da transparencia (mesma leitura de antes).</summary>
    private static WindowStyles ReadStyles(IntPtr h, uint ex)
    {
        var (alpha, kind) = ReadAlpha(h, ex);
        return new WindowStyles(ex, alpha, ReadCloaked(h)) { LayerKind = kind };
    }

    /// <summary>
    /// Opacidade 0..255 quando layered com LWA_ALPHA; null quando a transparencia e por cor-chave. Junto, o tipo
    /// da transparencia (WindowStyles.KindFrom) com o mesmo GetLayeredWindowAttributes.
    /// </summary>
    private static (int? Alpha, string Kind) ReadAlpha(IntPtr h, uint ex)
    {
        try
        {
            var ok = Native.GetLayeredWindowAttributes(h, out _, out var alpha, out var flags);
            return (ok && (flags & Native.LwaAlpha) != 0 ? alpha : (int?)null, WindowStyles.KindFrom(ex, ok, flags));
        }
        catch
        {
            return (null, WindowStyles.KindFrom(ex, false, 0));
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

    /// <summary>
    /// Mesmo que <see cref="ClicksThrough(WindowInfo)"/>, conferindo a ordem das janelas: WS_EX_TRANSPARENT =
    /// "estilo"; WindowFromPoint de outro processo = "inferido" (atingida abaixo), "desabilitada" (WS_DISABLED: o
    /// WindowFromPoint pula a janela) ou "tapada" (atingida acima). Fechamento do ramo (1.14.0): os tres contam, como
    /// o <see cref="ClicksThrough(WindowInfo)"/> do main; o tipo vai so em data.painel.click_through_fonte. Senao "nao".
    /// </summary>
    public static bool ClicksThrough(WindowInfo w, IReadOnlyDictionary<IntPtr, int> z, out string fonte)
    {
        fonte = "nao";
        if (w.Bounds.IsEmpty || w.Bounds.Width <= 0 || w.Bounds.Height <= 0) return false;
        if ((w.Styles.ExStyle & WindowStyles.Transparent) != 0)
        {
            fonte = "estilo";
            return true;
        }
        try
        {
            var under = Native.WindowFromPoint(new System.Drawing.Point(w.Bounds.X + w.Bounds.Width / 2, w.Bounds.Y + w.Bounds.Height / 2));
            if (under == IntPtr.Zero || under == w.Handle) return false;
            Native.GetWindowThreadProcessId(under, out var pid);
            if (pid == (uint)w.Pid) return false;
            var root = Native.GetAncestor(under, Native.GaRoot);
            var hitZ = root != IntPtr.Zero && z.TryGetValue(root, out var hz) ? hz : -1;
            bool enabled;
            try { enabled = Native.IsWindowEnabled(w.Handle); }
            catch { enabled = true; }
            fonte = PanelRules.InferredClickThroughKind(w.ZOrder, hitZ, enabled);
            return true;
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
/// OVERLAY_WINDOW dela nao sai — um achado por janela, com os motivos dentro do data. Janela escondida da captura
/// sai como WINDOW_HIDDEN_FROM_CAPTURE junto do CHEAT_PANEL (PanelRules.Decide e a unica copia da regra).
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
        var gameHwnd = IntPtr.Zero;
        if (game is not null)
        {
            try
            {
                var gh = game.Value.Process.MainWindowHandle;
                gameHwnd = gh;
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

        // Inicio de cada processo dono de janela candidata (UMA vez por varredura): pid reaproveitado nao herda
        // o "reabriu" de outro processo. 0 = nao deu para ler (a chave antiga continua funcionando).
        var candidatePids = candidates.Select(w => w.Pid).ToHashSet();
        var startTicks = new Dictionary<int, long>();
        foreach (var p in ctx.Processes)
        {
            try
            {
                if (!candidatePids.Contains(p.Id) || startTicks.ContainsKey(p.Id)) continue;
                long ticks;
                try { ticks = p.StartTime.ToUniversalTime().Ticks; }
                catch { ticks = 0; }
                startTicks[p.Id] = ticks;
            }
            catch
            {
                // saiu
            }
        }
        long StartOf(int pid) => startTicks.TryGetValue(pid, out var t) ? t : 0;
        _panels.Update(candidates.Select(w => (w.Pid, StartOf(w.Pid), w.Class, w.Title)), DateTime.UtcNow);

        // Ordem das janelas (data.painel.acima_do_jogo; a nota segue a regra do main, ver PanelRules).
        var zByHandle = new Dictionary<IntPtr, int>();
        foreach (var win in windows) zByHandle.TryAdd(win.Handle, win.ZOrder);
        // Fechamento do ramo: o z do jogo e o da janela VISIVEL mais de cima do PID do jogo (o MainWindowHandle pode ser
        // a janela errada quando o jogo tem varias de primeiro nivel); sem nenhuma, o MainWindowHandle como antes.
        var gameZ = PanelRules.GameZ(windows.Where(x => x.Pid == gamePid && x.Visible).Select(x => x.ZOrder),
            gameHwnd != IntPtr.Zero && zByHandle.TryGetValue(gameHwnd, out var gz) ? gz : -1);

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
            // O desconto de lista do painel exige tambem o assinante esperado do overlay embutido (as listas da
            // politica do site seguem a regra de antes). Piso: nunca abaixo do OVERLAY_WINDOW por classe.
            PanelEvidence? ev = null;
            string? panelSev = null;
            string? piso = null;
            if (gameMonitor is { } gmPanel)
            {
                var listedSignedPanel = allow == AllowState.ListedSigned
                    && (WindowRules.Allowed(proc, ctx.Policy.ModuleAllowlist, ctx.Policy.OverlayAllowlist)
                        || FalseAlarmRules.PublisherMatches(proc, sig.Name));
                ev = Evidence(w, proc, path, sig, allow, listedSignedPanel, gmPanel, family, ctx.Policy,
                    StartOf(w.Pid), gameZ, zByHandle);
                if (PanelRules.Severity(ev) is { } rawSev)
                {
                    panelSev = PanelRules.WithFloor(rawSev, PanelRules.LegacyFloor(ev));
                    if (PanelRules.FloorRank(panelSev) > PanelRules.FloorRank(rawSev)) piso = "classe";
                }
            }

            var hidden = WindowRules.IsHiddenFromCapture(w.Affinity);
            var isMenuClass = WindowRulesV2.IsImGuiClass(w.Class) || WindowRulesV2.IsCefClass(w.Class);
            var isOverlay = gameMonitor is { } gm0 && WindowRules.IsOverlay(w.ExStyle, w.Bounds, gm0);
            // Classe tipica de menu: CEF high so sem assinatura valida; ImGui/GLFW sem assinatura high so sobre o
            // monitor do jogo (senao medium).
            var onGame = gameMonitor is { } gmc && WindowRules.Coverage(w.Bounds, gmc) > 0;
            var legacyClassSev = isMenuClass ? FalseAlarmRules.ClassSeverity(w.Class, sig.Status, onGame) : null;
            var hiddenSev = hidden ? WindowRulesV2.HiddenSeverity(sig.Status, path) : "";

            // Uma regra so (PanelRules.Decide): escondida da captura sai SEMPRE, inclusive junto do CHEAT_PANEL.
            foreach (var (_, sev, kind) in PanelRules.DecideKinds(panelSev, legacyClassSev, hidden, hiddenSev, isMenuClass, isOverlay, allow))
            {
                switch (kind)
                {
                    case "hidden":
                        list.Add(_throttle.Gate("hidden", proc, w.Class, MonoClock.Now, () =>
                        {
                            var (path, sig) = Info(w.Pid);
                            return Finding.Create(FindingCodes.WindowHiddenFromCapture, WindowRulesV2.HiddenSeverity(sig.Status, path), "Janela escondida do print",
                                    $"\"{Text.Truncate(w.Title, 120)}\" ({proc}, pid {w.Pid})", ctx.NowUtc)
                                .With(("processo", proc), ("pid", w.Pid), ("caminho", path), ("assinatura", sig.Status), ("assinante", sig.Name),
                                    ("titulo", Text.Truncate(w.Title, 80)), ("classe", w.Class), ("captura", "escondida"),
                                    ("retangulo", $"{w.Bounds.X},{w.Bounds.Y},{w.Bounds.Width}x{w.Bounds.Height}"), ("afinidade", (long)w.Affinity));
                        }));
                        break;
                    case "panel" when ev is not null:
                        // Anti-spam por severidade: subir de medium para high nao fica preso 30 min no objeto antigo.
                        list.Add(_throttle.Gate("panel:" + sev, proc, w.Class, MonoClock.Now, () => PanelFinding(ctx, w, ev, sev, piso)));
                        break;
                    case "overlay-class":
                        list.Add(_throttle.Gate("overlay-class", proc, w.Class, MonoClock.Now, () =>
                            Finding.Create(FindingCodes.OverlayWindow, sev, "Janela de menu (ImGui/GLFW/CEF)",
                                    $"classe {w.Class}: \"{Text.Truncate(w.Title, 120)}\" ({proc}, pid {w.Pid})", ctx.NowUtc)
                                .With(("processo", proc), ("pid", w.Pid), ("caminho", path), ("assinatura", sig.Status), ("assinante", sig.Name),
                                    ("titulo", Text.Truncate(w.Title, 80)), ("classe", w.Class), ("captura", WindowRules.CaptureText(w.Affinity)),
                                    ("monitor_do_jogo", onGame))
                                .With(listData)));
                        break;
                    case "overlay" when gameMonitor is { } gm:
                        list.Add(_throttle.Gate("overlay", proc, w.Class, MonoClock.Now, () =>
                        {
                            var (path, sig) = Info(w.Pid);
                            return Finding.Create(FindingCodes.OverlayWindow, Severity.Low, "Janela por cima do jogo",
                                    $"\"{Text.Truncate(w.Title, 120)}\" ({proc}, pid {w.Pid}) cobre {WindowRules.Coverage(w.Bounds, gm):P0} do monitor do jogo", ctx.NowUtc)
                                .With(("processo", proc), ("pid", w.Pid), ("caminho", path), ("assinatura", sig.Status), ("assinante", sig.Name),
                                    ("titulo", Text.Truncate(w.Title, 80)), ("classe", w.Class), ("captura", WindowRules.CaptureText(w.Affinity)))
                                .With(listData);
                        }));
                        break;
                }
            }
        }
        return list.Distinct().ToList(); // duas janelas do mesmo processo+classe = um achado
    }

    /// <summary>
    /// Evidencia da regra de painel para UMA janela. Exe em pasta suspeita (policy.suspicious_dirs) entra como
    /// pista de "fora do sistema/jogo"; exe ilegivel conta como suspeito tambem (nao e descricao, e falta).
    /// </summary>
    private PanelEvidence Evidence(WindowInfo w, string proc, string path, SignatureInfo sig, AllowState allow, bool listedSignedPanel,
        Rectangle gameMonitor, GameFamily family, Policy policy, long startTicks, int gameZ, IReadOnlyDictionary<IntPtr, int> zByHandle)
    {
        var state = _panels.State(w.Pid, startTicks, w.Class);
        var coverage = gameMonitor.Width > 0 && gameMonitor.Height > 0
            ? Math.Clamp(WindowRules.Coverage(w.Bounds, gameMonitor), 0, 1)
            : 0;
        var outside = path.Length == 0 || SignatureMatcher.InSuspiciousDir(path, policy.SuspiciousDirs, out _);
        var clicks = WindowScanner.ClicksThrough(w, zByHandle, out var clickSource);
        return new PanelEvidence(proc, path, sig.Status, listedSignedPanel, outside, coverage,
            family.Contains(w.Pid, path), state.Reopened, state.ScansSeen)
        {
            WindowClass = w.Class,
            Title = w.Title,
            Bounds = w.Bounds,
            Styles = w.Styles with { ExStyle = w.Styles.ExStyle | (clicks ? WindowStyles.Transparent : 0) },
            WindowsComponent = PanelRules.IsShellHost(proc, path, Environment.GetFolderPath(Environment.SpecialFolder.Windows)) // fechamento: lista fechada do shell
                && sig.Status == "valida" && sig.Name.Contains("Microsoft", StringComparison.OrdinalIgnoreCase),
            AboveGame = PanelRules.IsAboveGame((w.Styles.ExStyle & WindowStyles.Topmost) != 0, w.ZOrder, gameZ),
            ClickThroughSource = clickSource,
            Signer = sig.Name,
            ListedUnsigned = allow == AllowState.ListedUnsigned,
            SignerMatches = FalseAlarmRules.PublisherMapped(proc) ? FalseAlarmRules.PublisherMatches(proc, sig.Name) : null,
        };
    }

    /// <summary>CHEAT_PANEL: nota, cobertura e todos os motivos num so achado (+ data.painel com o detalhe da nota).</summary>
    internal static Finding PanelFinding(ScanContext ctx, WindowInfo w, PanelEvidence ev, string sev, string? piso = null)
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
                ("transparencia", ev.Styles.AlphaText()), ("click_through", ev.Styles.IsClickThrough),
                // Aprimoramento (aditivo): UMA chave nova; com as 4 da fase da partida fecha nas 20 do protocolo.
                ("painel", PanelRules.PanelData(ev, piso)));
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
