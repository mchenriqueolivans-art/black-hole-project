using HidraAC.Checks;
using HidraAC.Core;

/// <summary>
/// Rodada 17 (2026-12-02, app 1.9.1): nome de cheat em qualquer arquivo/pasta de Downloads e Area de Trabalho
/// (o dono criou "Cheater Xiater Hacker" sem extensao em Downloads e o Hidra nao viu).
/// </summary>
internal static class R17Tests
{
    public static void Run(T t)
    {
        t.Group("Nome de cheat em arquivo/pasta (CHEAT_FILE_NAME)");
        var sigs = new[] { "cheat", "cheater", "xiater", "hack", "hacker", "aimbot", "mod menu", "esp" }
            .Select(w => new Signature { Match = w, Label = "Arquivo com nome de cheat", Severity = Severity.Medium }).ToList();
        t.True(FileNameRules.Match("Cheater Xiater Hacker", sigs) is not null, "o arquivo do dono, sem extensao");
        t.True(FileNameRules.Match("Cheater Xiater Hacker.txt", sigs) is not null, ".txt");
        t.True(FileNameRules.Match("ff_aimbot_2026.zip", sigs) is not null, "palavra separada por _");
        t.True(FileNameRules.Match("XiaterHackFF.rar", sigs) is not null, "palavra grudada (6+ letras)");
        t.True(FileNameRules.Match("Mod-Menu VIP", sigs, isFile: false) is not null, "pasta com duas palavras");
        t.True(FileNameRules.Match("espanhol aula.pdf", sigs) is null, "'esp' nao pega 'espanhol'");
        t.True(FileNameRules.Match("hackathon fotos", sigs, isFile: false) is null, "'hack' (curta) nao pega 'hackathon'");
        t.True(FileNameRules.Match("HidraAC Anti-Cheat.exe", sigs) is null, "anti-cheat (o proprio Hidra) nao conta");
        t.True(FileNameRules.Match("Hidra ant cheat", sigs, isFile: false) is null, "ant cheat tambem nao");
        t.True(FileNameRules.Match("ferias.jpg", sigs) is null, "nome normal");
        t.True(FileNameRules.Match("", sigs) is null, "vazio");

        var high = sigs.Append(new Signature { Match = "kiddions", Label = "Mod menu Kiddions", Severity = Severity.High }).ToList();
        t.Eq(FileNameRules.Match("kiddions cheat.zip", high)?.Severity, Severity.High, "a mais grave vence");

        var pol = Policy.Parse("{\"signatures\":{\"file_names\":[{\"match\":\"xiater\",\"label\":\"Arquivo com nome de cheat\",\"severity\":\"medium\"},{\"match\":\"esp\"}]}}");
        t.Eq(pol.Signatures.FileNames.Count, 1, "politica le file_names (e descarta palavra com menos de 4 letras)");

        // Pasta de verdade (Downloads de mentira nao da: o check usa a pasta real). Confere so o caminhamento.
        var tmp = Path.Combine(Path.GetTempPath(), "hidra-r17-" + Guid.NewGuid().ToString("N")[..8]);
        Directory.CreateDirectory(Path.Combine(tmp, "Mod Menu VIP", "dentro"));
        File.WriteAllText(Path.Combine(tmp, "Cheater Xiater Hacker"), "x");
        File.WriteAllText(Path.Combine(tmp, "Mod Menu VIP", "dentro", "notas.txt"), "x");
        var names = Directory.EnumerateFileSystemEntries(tmp, "*", SearchOption.AllDirectories)
            .Where(p => FileNameRules.Match(Path.GetFileName(p), sigs, File.Exists(p)) is not null).Select(Path.GetFileName).OrderBy(x => x).ToList();
        t.Eq(string.Join("|", names), "Cheater Xiater Hacker|Mod Menu VIP", "acha o arquivo e a pasta; nao acusa o que esta dentro so por estar la");
        try { Directory.Delete(tmp, true); } catch { }
        t.Eq(new FileNameCheck().Name, "file_names", "check registrado com nome");
    }
}
