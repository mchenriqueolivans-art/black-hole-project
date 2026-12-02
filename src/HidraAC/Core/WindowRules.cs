using System.Drawing;

namespace HidraAC.Core;

/// <summary>Regras puras de janelas (v1.4).</summary>
public static class WindowRules
{
    public const uint WdaNone = 0, WdaMonitor = 1, WdaExcludeFromCapture = 0x11;
    public const uint WsExTopmost = 0x8, WsExTransparent = 0x20, WsExLayered = 0x80000;

    /// <summary>Janela que some de print/live (GetWindowDisplayAffinity).</summary>
    public static bool IsHiddenFromCapture(uint affinity) => affinity is WdaMonitor or WdaExcludeFromCapture;

    public static string CaptureText(uint affinity) => IsHiddenFromCapture(affinity) ? "escondida" : "normal";

    /// <summary>Quanto da area do monitor a janela cobre (0..1).</summary>
    public static double Coverage(Rectangle window, Rectangle monitor)
    {
        var i = Rectangle.Intersect(window, monitor);
        if (i.IsEmpty || monitor.Width <= 0 || monitor.Height <= 0) return 0;
        return (double)i.Width * i.Height / ((double)monitor.Width * monitor.Height);
    }

    /// <summary>OVERLAY_WINDOW: topmost + layered/transparente cobrindo >= 50% do monitor do jogo.</summary>
    public static bool IsOverlay(uint exStyle, Rectangle window, Rectangle gameMonitor)
        => (exStyle & WsExTopmost) != 0
           && (exStyle & (WsExLayered | WsExTransparent)) != 0
           && Coverage(window, gameMonitor) >= 0.5;

    /// <summary>Processo esta numa lista de permissao (trecho do nome, sem diferenciar maiusculas)?</summary>
    public static bool Allowed(string processName, params IEnumerable<string>[] lists)
        => lists.SelectMany(l => l).Any(a => !string.IsNullOrWhiteSpace(a) && processName.Contains(a.Trim(), StringComparison.OrdinalIgnoreCase));
}

/// <summary>Regras puras dos handles abertos para o processo do jogo (v1.4).</summary>
public static class HandleRules
{
    public const uint CreateThread = 0x2, VmOperation = 0x8, VmRead = 0x10, VmWrite = 0x20, AllAccess = 0x1FFFFF;

    /// <summary>Processos do sistema que sempre tem handle de outros processos.</summary>
    public static readonly string[] SystemOwners = { "csrss", "lsass", "svchost", "wininit", "services", "smss", "system", "registry", "msmpeng", "audiodg" };

    public static bool Suspicious(uint granted)
        => (granted & AllAccess) == AllAccess || (granted & (VmWrite | VmOperation | CreateThread)) != 0;

    /// <summary>"VM_WRITE|VM_OPERATION|CREATE_THREAD" ou "ALL_ACCESS".</summary>
    public static string AccessText(uint granted)
    {
        if ((granted & AllAccess) == AllAccess) return "ALL_ACCESS";
        var parts = new List<string>();
        if ((granted & VmWrite) != 0) parts.Add("VM_WRITE");
        if ((granted & VmOperation) != 0) parts.Add("VM_OPERATION");
        if ((granted & CreateThread) != 0) parts.Add("CREATE_THREAD");
        if ((granted & VmRead) != 0) parts.Add("VM_READ");
        return string.Join("|", parts);
    }

    /// <summary>
    /// Dono que nunca conta: o proprio Hidra, o jogo, System, os do sistema (SystemOwners) e anti-cheats. A
    /// handle_allowlist NAO entra aqui: desde a 1.6.0 ela so vale com assinatura valida (FalseAlarmRules.Allow).
    /// </summary>
    public static bool IgnoredOwner(string processName, int ownerPid, int selfPid, int gamePid)
        => ownerPid == selfPid || ownerPid == gamePid || ownerPid <= 4
           || SystemOwners.Any(s => SignatureMatcher.StripExe(processName).Equals(s, StringComparison.OrdinalIgnoreCase))
           || BehaviorRules.IsAntiCheat(processName);

    /// <summary>
    /// Le a tabela SYSTEM_HANDLE_INFORMATION_EX (x64: cabecalho de 16 bytes + entradas de 40 bytes):
    /// Object, UniqueProcessId, HandleValue, GrantedAccess.
    /// </summary>
    public static IEnumerable<(ulong Object, int Pid, ulong Handle, uint Access)> ParseTable(byte[] buf, int length)
    {
        if (length < 16) yield break;
        var count = (long)BitConverter.ToUInt64(buf, 0);
        for (long i = 0; i < count; i++)
        {
            var o = 16 + i * 40;
            if (o + 40 > length) yield break;
            yield return (BitConverter.ToUInt64(buf, (int)o), (int)BitConverter.ToUInt64(buf, (int)o + 8),
                BitConverter.ToUInt64(buf, (int)o + 16), BitConverter.ToUInt32(buf, (int)o + 24));
        }
    }
}
