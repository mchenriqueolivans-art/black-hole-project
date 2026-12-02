using System.Text;
using HidraAC.Core;

/// <summary>Rodada 6: assinaturas aprendidas (v1.3).</summary>
internal static class R6Tests
{
    public static void Run(T t)
    {
        t.Group("Strings dentro de executaveis");
        var s = new StringScanner(new[] { "aimbot_fov", "TriggerBot", "ab" });
        s.Feed(Encoding.ASCII.GetBytes("....xx AIMBOT_FOV yy...."));
        t.Eq(s.Found.ToList(), new List<string> { "aimbot_fov" }, "ASCII sem diferenciar maiusculas");
        s.Feed(Encoding.Unicode.GetBytes("zz triggerbot zz"));
        t.True(s.Found.Contains("TriggerBot") && s.Done, "UTF-16LE; achou tudo (texto curto <3 nao conta)");
        t.False(s.Found.Contains("ab"), "texto de 2 letras nao entra");

        var cross = new StringScanner(new[] { "aimbot_fov" });
        cross.Feed(Encoding.ASCII.GetBytes("lixo lixo aimb"));
        cross.Feed(Encoding.ASCII.GetBytes("ot_fov resto"));
        t.True(cross.Found.Count == 1, "ASCII cruzando o limite entre blocos");
        var crossU = new StringScanner(new[] { "aimbot_fov" });
        var u = Encoding.Unicode.GetBytes("xx aimbot_fov xx");
        crossU.Feed(u.AsSpan(0, 13)); // corta no meio de um caractere UTF-16
        crossU.Feed(u.AsSpan(13));
        t.True(crossU.Found.Count == 1, "UTF-16 cruzando o limite (no meio de um caractere)");
        var none = new StringScanner(new[] { "aimbot_fov" });
        none.Feed(Encoding.ASCII.GetBytes("aimbot fov"));
        t.Eq(none.Found.Count, 0, "parecido nao conta");
        var empty = new StringScanner(Array.Empty<string>());
        empty.Feed(new byte[10]);
        t.True(empty.Done, "sem textos: nada a procurar");
        t.Eq(StringScanner.ListKey(new[] { new Signature { Match = "B" }, new Signature { Match = "a" } }),
            StringScanner.ListKey(new[] { new Signature { Match = "A" }, new Signature { Match = "b" } }), "chave da lista nao depende de ordem/maiusculas");

        t.Group("Quais arquivos entram");
        const string win = @"C:\Windows";
        t.True(FingerprintRules.IncludeProcessOrModule(@"C:\Jogos\x.exe", 1000, win), "processo fora do Windows");
        t.False(FingerprintRules.IncludeProcessOrModule(@"C:\Windows\System32\notepad.exe", 1000, win), "processo do Windows fora");
        t.False(FingerprintRules.IncludeProcessOrModule(@"C:\x\grande.exe", FingerprintRules.MaxFileBytes + 1, win), "acima de 64 MB fora");
        t.False(FingerprintRules.IncludeProcessOrModule(@"C:\x\doc.pdf", 10, win), "documento fora");
        t.False(FingerprintRules.IncludeDriver(@"C:\Windows\System32\drivers\ntfs.sys", 10, "Microsoft Windows", win), "driver Microsoft de caixa fora");
        t.True(FingerprintRules.IncludeDriver(@"C:\Windows\System32\drivers\nvlddmkm.sys", 10, "NVIDIA Corporation", win), "driver de terceiro na pasta do Windows entra");
        t.True(FingerprintRules.IncludeDriver(@"C:\Users\x\Desktop\dbk64.sys", 10, "", win), "driver fora da pasta entra");
        var now = new DateTime(2026, 12, 2, 12, 0, 0, DateTimeKind.Utc);
        t.True(FingerprintRules.IncludeUserFile(@"C:\Users\x\Downloads\loader.exe", 10, now.AddDays(-2), now), "Downloads recente");
        t.False(FingerprintRules.IncludeUserFile(@"C:\Users\x\Downloads\loader.exe", 10, now.AddDays(-8), now), "Downloads antigo fora");
        t.False(FingerprintRules.IncludeUserFile(@"C:\Users\x\Downloads\foto.jpg", 10, now, now), "imagem fora");
        t.True(FingerprintRules.ScanStrings("", "process"), "sem assinatura: procura texto");
        t.False(FingerprintRules.ScanStrings("Valve Corp.", "process"), "assinado em pasta comum: nao procura");
        t.True(FingerprintRules.ScanStrings("Valve Corp.", "downloads"), "Downloads: procura mesmo assinado");
        t.Eq(FingerprintRules.NormalizeSha(" " + new string('A', 64) + " "), new string('a', 64), "sha normalizado");
        t.Eq(FingerprintRules.NormalizeSha("xyz"), "", "sha invalido");

        var sysDll = Path.Combine(Environment.SystemDirectory, "kernel32.dll");
        t.True(HidraAC.Platform.Signer.Get(sysDll).Contains("Microsoft"), "assinante de arquivo do Windows (embutido ou catalogo)");
        t.Eq(HidraAC.Platform.Signer.Get(Environment.ProcessPath!), "", "exe de teste sem assinatura");
        t.Eq(HidraAC.Platform.FileCandidates.Win32Path(@"\SystemRoot\System32\drivers\x.sys"), Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), @"System32\drivers\x.sys"), "caminho de driver \\SystemRoot");
        t.Eq(HidraAC.Platform.FileCandidates.Win32Path(@"\??\C:\x\y.sys"), @"C:\x\y.sys", "caminho de driver \\??\\");
        var tmp = Path.Combine(Path.GetTempPath(), "hidra-fp-" + Guid.NewGuid() + ".bin");
        File.WriteAllBytes(tmp, Encoding.ASCII.GetBytes("abc"));
        try
        {
            var (sha, hits) = HidraAC.Platform.FileHasher.HashAndScan(tmp, new StringScanner(new[] { "ABC" }));
            t.Eq((sha, hits.Count), ("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", 1), "SHA-256 e texto no mesmo passe");
        }
        finally
        {
            File.Delete(tmp);
        }

        t.Group("Cache e lote de envio");
        var cache = new FingerprintCache();
        var f1 = new FileCandidate(@"C:\a\x.exe", 10, now, "process");
        var e1 = new FingerprintEntry { File = f1, Sha256 = new string('1', 64), Signer = "" };
        t.False(cache.TryGet(f1, out _), "vazio");
        cache.Add(e1);
        t.True(cache.TryGet(f1, out var got) && got.Sha256 == e1.Sha256, "mesmo caminho+tamanho+data: nao calcula de novo");
        t.False(cache.TryGet(f1 with { Size = 11 }, out _), "tamanho mudou: calcula de novo");
        t.False(cache.TryGet(f1 with { LastWriteUtc = now.AddSeconds(1) }, out _), "data mudou: calcula de novo");
        cache.Add(new FingerprintEntry { File = f1 with { Path = @"D:\copia\x.exe" }, Sha256 = new string('1', 64), Signer = "" });
        t.Eq(cache.PendingCount, 1, "mesmo hash em outro lugar: envia uma vez so");
        var b1 = cache.TakePending(500);
        t.Eq((b1.Count, b1[0].Name, b1[0].Source), (1, "x.exe", "process"), "lote com nome e origem");
        cache.Add(new FingerprintEntry { File = f1 with { Size = 99 }, Sha256 = new string('1', 64), Signer = "" });
        t.Eq(cache.PendingCount, 0, "hash ja enviado nesta execucao nao volta");
        cache.Requeue(b1);
        t.Eq(cache.PendingCount, 1, "envio falhou: volta para a fila");
        var many = Enumerable.Range(0, 1203).Select(i => new FileReport { Sha256 = i.ToString("x64") }).ToList();
        var batches = FingerprintRules.Batches(many);
        t.Eq(batches.Select(b => b.Count).ToList(), new List<int> { 500, 500, 203 }, "lotes de ate 500");

        t.Group("Politica v1.3");
        var p = Policy.Parse("""
        {"signatures":{
          "hashes":[{"sha256":"AABBCCDDEEFF00112233445566778899AABBCCDDEEFF00112233445566778899","label":"Mod menu X","severity":"high"},
                    {"sha256":"curto","label":"x"},
                    {"sha256":"aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899","label":"dup"}],
          "strings":[{"match":"aimbot_fov","label":"Mod menu X","severity":"HIGH"},{"match":""}] } }
        """);
        t.Eq(p.Signatures.Hashes.Count, 1, "hash invalido e repetido saem");
        t.Eq(p.Signatures.Hashes[0].Sha256, "aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899", "hash minusculo");
        t.Eq((p.Signatures.Strings.Count, p.Signatures.Strings[0].Severity), (1, "high"), "strings limpas");
        var req = Json.Serialize(new FilesRequest { Files = { new FileReport { Sha256 = "a", Name = "x.exe", Path = @"C:\x.exe", Size = 1, Signer = "", Source = "temp" } } });
        t.Eq(req, """{"files":[{"sha256":"a","name":"x.exe","path":"C:\\x.exe","size":1,"signer":"","source":"temp"}]}""", "JSON do POST /api/ac/arquivos");
        t.Eq(Json.Deserialize<FilesResponse>("""{"ok":true,"accepted":3,"known":1}""")!.Known, 1, "resposta accepted/known");
    }
}
