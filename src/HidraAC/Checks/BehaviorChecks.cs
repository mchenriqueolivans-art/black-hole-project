using System.Runtime.InteropServices;
using HidraAC.Core;
using HidraAC.Platform;

namespace HidraAC.Checks;

/// <summary>MASQUERADE: processo com nome de software conhecido (politica masquerade) fora do lugar ou sem a assinatura do fabricante.</summary>
public sealed class MasqueradeCheck : ICheck
{
    public string Name => "masquerade";

    public IEnumerable<Finding> Run(ScanContext ctx)
    {
        var list = new List<Finding>();
        if (ctx.Policy.Masquerade.Count == 0) return list;
        foreach (var p in ctx.Processes)
        {
            string name;
            try { name = p.ProcessName + ".exe"; }
            catch { continue; }
            var rule = ctx.Policy.Masquerade.FirstOrDefault(m => m.Name.Equals(name, StringComparison.OrdinalIgnoreCase));
            if (rule is null) continue;
            var path = FileCandidates.ImagePath(p.Id);
            if (path is null) continue;
            // signer vazio = nao confere assinante (svchost/explorer: so a pasta); so verifica a assinatura se precisa.
            var si = string.IsNullOrWhiteSpace(rule.Signer) ? null : Signer.Inspect(path);
            var reason = BehaviorRules.MasqueradeReason(rule, path, si?.Status ?? "", si?.Name ?? "");
            if (reason is null) continue;
            si ??= Signer.Inspect(path);
            list.Add(Finding.Create(FindingCodes.Masquerade, Severity.High, $"Disfarçado de {rule.Name}", $"{path} ({reason})", ctx.NowUtc)
                .With(("processo", name), ("pid", p.Id), ("caminho", path), ("assinatura", si.Status), ("assinante", si.Name), ("motivo", reason)));
        }
        return list;
    }
}

/// <summary>ELEVATED_PROCESS: processo elevado que nao deveria (elevated_watch) ou elevado sem assinatura fora das pastas do sistema.</summary>
public sealed class ElevatedProcessCheck : ICheck
{
    public string Name => "elevated";

    public IEnumerable<Finding> Run(ScanContext ctx)
    {
        var list = new List<Finding>();
        var roots = new[]
        {
            Environment.GetFolderPath(Environment.SpecialFolder.Windows),
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
        }.Where(r => !string.IsNullOrEmpty(r)).ToArray();
        var gamePids = GameDetector.FindAll(ctx.Policy, ctx.Processes).Select(g => g.Process.Id).ToHashSet();
        var checkedCount = 0;
        foreach (var p in ctx.Processes)
        {
            if (p.Id <= 4) continue;
            string name;
            try { name = p.ProcessName + ".exe"; }
            catch { continue; }
            var elevated = TokenInfo.IsElevated(p.Id);
            if (elevated != true) continue;
            checkedCount++;
            var path = FileCandidates.ImagePath(p.Id) ?? "";
            var si = path.Length > 0 ? Signer.Inspect(path) : new SignatureInfo("nenhuma", "");
            var sev = BehaviorRules.ElevatedSeverity(name, path, si.Status, ctx.Policy.ElevatedWatch, roots, gamePids.Contains(p.Id), p.Id == ctx.OwnPid);
            if (sev is null) continue;
            list.Add(Finding.Create(FindingCodes.ElevatedProcess, sev, "Processo elevado", $"{name} (pid {p.Id}): {path}", ctx.NowUtc)
                .With(("processo", name), ("pid", p.Id), ("caminho", path), ("assinatura", si.Status), ("assinante", si.Name), ("elevado", true)));
        }
        ctx.Stats["elevated_processes"] = checkedCount;
        return list;
    }
}

/// <summary>Elevacao/integridade do token de um processo (so PROCESS_QUERY_LIMITED_INFORMATION + TOKEN_QUERY).</summary>
public static class TokenInfo
{
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(uint access, bool inherit, int pid);

    [DllImport("advapi32.dll", SetLastError = true)]
    private static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);

    [DllImport("advapi32.dll", SetLastError = true)]
    private static extern bool GetTokenInformation(IntPtr token, int infoClass, IntPtr info, int length, out int returned);

    [DllImport("advapi32.dll")]
    private static extern IntPtr GetSidSubAuthorityCount(IntPtr sid);

    [DllImport("advapi32.dll")]
    private static extern IntPtr GetSidSubAuthority(IntPtr sid, uint index);

    /// <summary>true = elevado ou integridade High/System; false = normal; null = nao deu para ler.</summary>
    public static bool? IsElevated(int pid)
    {
        var h = OpenProcess(0x1000, false, pid);
        if (h == IntPtr.Zero) return null;
        try
        {
            if (!OpenProcessToken(h, 0x0008 /* TOKEN_QUERY */, out var tok)) return null;
            try
            {
                var buf = Marshal.AllocHGlobal(256);
                try
                {
                    if (GetTokenInformation(tok, 20 /* TokenElevation */, buf, 4, out _) && Marshal.ReadInt32(buf) != 0) return true;
                    if (!GetTokenInformation(tok, 25 /* TokenIntegrityLevel */, buf, 256, out _)) return false;
                    var sid = Marshal.ReadIntPtr(buf);
                    var count = Marshal.ReadByte(GetSidSubAuthorityCount(sid));
                    if (count == 0) return false;
                    var rid = (uint)Marshal.ReadInt32(GetSidSubAuthority(sid, (uint)(count - 1)));
                    return rid >= 0x3000; // SECURITY_MANDATORY_HIGH_RID
                }
                finally
                {
                    Marshal.FreeHGlobal(buf);
                }
            }
            finally
            {
                Native.CloseHandle(tok);
            }
        }
        finally
        {
            Native.CloseHandle(h);
        }
    }
}
