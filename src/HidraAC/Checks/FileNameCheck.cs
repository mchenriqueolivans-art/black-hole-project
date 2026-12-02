using HidraAC.Core;

namespace HidraAC.Checks;

/// <summary>
/// App 1.9.1: arquivo ou pasta com nome de cheat em Downloads e Area de Trabalho (CHEAT_FILE_NAME), de qualquer tipo
/// (.txt, .zip, sem extensao...). So le nomes, nunca o conteudo. Gravidade vem da politica (padrao do servidor: media).
/// </summary>
public sealed class FileNameCheck : ICheck
{
    public string Name => "file_names";

    public IEnumerable<Finding> Run(ScanContext ctx)
    {
        var list = new List<Finding>();
        var sigs = ctx.Policy.Signatures.FileNames;
        if (sigs is null || sigs.Count == 0) return list;
        var home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        var seen = 0;
        foreach (var root in new[]
                 {
                     Path.Combine(home, "Downloads"),
                     Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
                 })
        {
            foreach (var (path, isFile) in Entries(root, FileNameRules.Depth))
            {
                seen++;
                if (list.Count >= FileNameRules.MaxFindings) break;
                var sig = FileNameRules.Match(Path.GetFileName(path), sigs, isFile);
                if (sig is null) continue;
                list.Add(Finding.Create(FindingCodes.CheatFileName, sig.Severity, sig.Label, path, ctx.NowUtc)
                    .With(("caminho", path), ("palavra", sig.Match), ("tipo", isFile ? "arquivo" : "pasta")));
            }
        }
        ctx.Stats["file_names_seen"] = seen;
        return list;
    }

    /// <summary>Arquivos e pastas ate a profundidade pedida; sem seguir atalhos de pasta (reparse points).</summary>
    private static IEnumerable<(string Path, bool IsFile)> Entries(string dir, int depth)
    {
        if (string.IsNullOrEmpty(dir) || !Directory.Exists(dir)) yield break;
        string[] files, dirs;
        try { files = Directory.GetFiles(dir); } catch { files = Array.Empty<string>(); }
        try { dirs = Directory.GetDirectories(dir); } catch { dirs = Array.Empty<string>(); }
        foreach (var f in files) yield return (f, true);
        foreach (var d in dirs)
        {
            FileAttributes attr;
            try { attr = File.GetAttributes(d); } catch { continue; }
            if ((attr & FileAttributes.ReparsePoint) != 0) continue;
            yield return (d, false);
            if (depth > 0)
                foreach (var e in Entries(d, depth - 1)) yield return e;
        }
    }
}
