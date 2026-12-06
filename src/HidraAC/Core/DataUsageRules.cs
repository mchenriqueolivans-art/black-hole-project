using System.Text.RegularExpressions;

namespace HidraAC.Core;

/// <summary>
/// Um programa na tela "Uso de dados" do Windows (SRUM, lido pela API do proprio Windows). Bytes somados entre os
/// perfis de rede. <c>Janela</c> = a MENOR janela em que o programa aparece ("2h", "24h", "7d", "30d"...).
/// <c>CaminhoDos</c> null = id que nao e caminho de arquivo (app da loja) ou volume sem letra.
/// </summary>
public sealed record NetUsageApp(
    string CaminhoDispositivo,
    string? CaminhoDos,
    string Nome,
    long Enviados,
    long Recebidos,
    string Janela,
    long Bytes24h,
    long Bytes7d,
    int Perfis)
{
    public long Total => Enviados + Recebidos;
}

/// <summary>App 1.17.0: executavel que rodou neste PC (caminho DOS), visto pelo BAM ou pelo Amcache.</summary>
public sealed record RecentExec(string Path, DateTime? LastRunUtc, string Source);

/// <summary>
/// Regras do Uso de dados (app 1.17.0, protocolo v1.19). So pistas: DATA_USAGE_MATCH (nome de cheat que usou
/// rede) e DATA_USAGE_GONE (programa apagado que usou a internet, fora das pastas de programas conhecidos).
/// Nada aqui bane.
/// </summary>
public static class DataUsageRules
{
    public const long MinBytes = 1L * 1024 * 1024;
    public const long GoneMediumBytes24h = 50L * 1024 * 1024;
    public static readonly TimeSpan RefreshEvery = TimeSpan.FromMinutes(10);
    public const int MaxFindings = 10;

    /// <summary>Janelas consultadas: 2 h, 24 h, 7 d e data_usage_days (padrao 30).</summary>
    public static IReadOnlyList<(string Name, TimeSpan Span)> Windows(int days)
    {
        days = Math.Clamp(days <= 0 ? 30 : days, 1, 60);
        var list = new List<(string, TimeSpan)> { ("2h", TimeSpan.FromHours(2)), ("24h", TimeSpan.FromHours(24)) };
        // o nome diz o tamanho real da janela (data_usage_days de 2 a 6 vira "3d" etc.)
        if (days > 1) list.Add((days >= 7 ? "7d" : $"{days}d", TimeSpan.FromDays(Math.Min(7, days))));
        if (days > 7) list.Add(($"{days}d", TimeSpan.FromDays(days)));
        return list;
    }

    private static readonly Regex[] Noise =
    {
        new(@"^[a-z]:\\windows\\", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant),
        new(@"\\program files( \(x86\))?\\", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant),
        new(@"\\windowsapps\\", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant),
        new(@"\\appdata\\local\\microsoft\\", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant),
        new(@"\\package cache\\", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant),
        new(@"\\\.nuget\\|\\npm-cache\\|\\node_modules\\", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant),
        new(@"\\steam(library)?\\|\\steamapps\\|\\riot games\\|\\epic games\\", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant),
        new(@"\\app-\d+\.", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant),
        new(@"\\temp\\\{[0-9a-f-]{36}\}\\", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant),
        new(@"\\temp\\is-[a-z0-9]{4,6}\.tmp\\", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant),
    };

    /// <summary>
    /// Pastas de programas conhecidos/instaladores/caches. Rar$EX e Temp generico NAO sao ruido (e de la que o loader
    /// costuma rodar).
    /// </summary>
    public static bool IsNoisy(string? path)
    {
        var p = path ?? "";
        return p.Length > 0 && Noise.Any(r => r.IsMatch(p));
    }

    /// <summary>Pasta do usuario: X:\Users\*, unidade que nao e a do Windows, ProgramData fora de Microsoft.</summary>
    public static bool IsUserDir(string? path, string? systemDrive = null)
    {
        var p = path ?? "";
        if (p.Length < 4 || p[1] != ':' || p[2] != '\\') return false;
        var sys = (systemDrive ?? Environment.GetEnvironmentVariable("SystemDrive") ?? "C:").TrimEnd('\\');
        if (!p.StartsWith(sys, StringComparison.OrdinalIgnoreCase)) return true;
        var rest = p[3..];
        if (rest.StartsWith(@"Users\", StringComparison.OrdinalIgnoreCase)) return true;
        if (rest.StartsWith(@"ProgramData\", StringComparison.OrdinalIgnoreCase))
            return !rest.StartsWith(@"ProgramData\Microsoft\", StringComparison.OrdinalIgnoreCase);
        return false;
    }

    public static double Mb(long bytes) => Math.Round(bytes / (1024.0 * 1024.0), 1);

    /// <summary>
    /// Logica pura (testavel): existencia, assinatura e nome aleatorio entram por delegato.
    /// <para>DATA_USAGE_MATCH: nome com cara de cheat (signatures.processes/file_names) e 1 MB+ de rede; severidade da
    /// assinatura limitada a medium.</para>
    /// <para>DATA_USAGE_GONE: 1 MB+ em 7 d, arquivo nao existe mais, fora das pastas de ruido, em pasta de usuario e sem
    /// outro exe de MESMO nome que ainda existe (atualizacao automatica).
    /// low; medium se o nome e aleatorio ou se passou de 50 MB em 24 h.</para>
    /// </summary>
    public static List<Finding> Evaluate(IReadOnlyList<NetUsageApp> apps, Policy policy, DateTime nowUtc,
        Func<string, bool> exists, Func<string, string?> signature, Func<string, bool> randomName,
        ISet<string>? alreadyReported = null, string? systemDrive = null)
    {
        var list = new List<Finding>();
        var names = policy.Signatures.Processes.Concat(policy.Signatures.FileNames).ToList();
        foreach (var a in apps.OrderByDescending(a => a.Total))
        {
            if (list.Count >= MaxFindings) break;
            if (a.CaminhoDos is not { Length: > 3 } path) continue;
            if (alreadyReported is not null && alreadyReported.Contains(path)) continue;

            var sig = a.Total >= MinBytes ? SignatureMatcher.BestMatch(new[] { a.Nome }, names) : null;
            bool? ex = null;
            bool Exists() => ex ??= exists(path);

            if (sig is not null)
            {
                var e = Exists();
                list.Add(Build(FindingCodes.DataUsageMatch, ServiceRules.Min(Severity.Normalize(sig.Severity), Severity.Medium),
                    sig.Label, a, e, e ? signature(path) : null, nowUtc));
                alreadyReported?.Add(path);
                continue;
            }

            if (a.Bytes7d < MinBytes || IsNoisy(path) || !IsUserDir(path, systemDrive) || Exists()) continue;
            // Programa que se atualiza sozinho (pasta com a versao): o exe antigo some, o novo, com o MESMO nome, existe em
            // outro caminho. Isso e atualizacao, nao programa apagado.
            if (apps.Any(o => o.CaminhoDos is { } other && !string.Equals(other, path, StringComparison.OrdinalIgnoreCase)
                              && string.Equals(o.Nome, a.Nome, StringComparison.OrdinalIgnoreCase) && exists(other)))
                continue;
            var random = randomName(a.Nome);
            var sev = random || a.Bytes24h > GoneMediumBytes24h ? Severity.Medium : Severity.Low;
            list.Add(Build(FindingCodes.DataUsageGone, sev, "Pista: programa apagado que usou a internet", a, false, null, nowUtc)
                .With(("nome_aleatorio", random)));
            alreadyReported?.Add(path);
        }
        return list;
    }

    private static Finding Build(string code, string severity, string label, NetUsageApp a, bool exists, string? signature, DateTime nowUtc)
        => Finding.Create(code, severity, label, a.CaminhoDos, nowUtc)
            .With(("caminho", a.CaminhoDos), ("caminho_dispositivo", a.CaminhoDispositivo), ("mb", Mb(a.Total)),
                ("mb_enviados", Mb(a.Enviados)), ("mb_recebidos", Mb(a.Recebidos)), ("janela", a.Janela), ("existe", exists),
                ("assinatura", signature), ("perfis", a.Perfis));
}
