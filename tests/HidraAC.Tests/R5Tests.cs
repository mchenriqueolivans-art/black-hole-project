using System.Buffers.Binary;
using System.Text;
using System.Text.Json;
using HidraAC.Core;

/// <summary>Rodada 5: relatorio de telagem (v1.2).</summary>
internal static class R5Tests
{
    public static void Run(T t)
    {
        t.Group("Relatorio: filtros, USN e tetos");
        t.True(ReportRules.IsInteresting("cheat.EXE") && ReportRules.IsInteresting("x.7z") && ReportRules.IsInteresting("C:\\a\\b.ahk"), "extensoes de interesse");
        t.False(ReportRules.IsInteresting("foto.png") || ReportRules.IsInteresting("semextensao") || ReportRules.IsInteresting("x."), "fora da lista");
        t.Eq(ReportRules.UsnReason(0x200 | 0x80000000), "FILE_DELETE", "apagar ganha");
        t.Eq(ReportRules.UsnReason(0x2000 | 0x100), "RENAME_NEW_NAME", "renomear antes de criar");
        t.Eq(ReportRules.UsnReason(0x100 | 0x2 | 0x80000000), "FILE_CREATE", "criar");
        t.Eq(ReportRules.UsnReason(0x1), "DATA_OVERWRITE", "sobrescrever");
        t.Eq(ReportRules.UsnReason(0x80000000 | 0x2), null, "so CLOSE/extend: fora");
        var items = new List<UsnItem>
        {
            new() { T = "2026-12-02T03:00:05Z", Path = @"C:\a\x.exe", Name = "x.exe", Reason = "FILE_CREATE", Vol = "C:" },
            new() { T = "2026-12-02T03:00:50Z", Path = @"C:\a\x.exe", Name = "x.exe", Reason = "FILE_CREATE", Vol = "C:" },
            new() { T = "2026-12-02T03:00:51Z", Path = @"C:\a\x.exe", Name = "x.exe", Reason = "FILE_DELETE", Vol = "C:" },
            new() { T = "2026-12-02T03:01:01Z", Path = @"C:\a\x.exe", Name = "x.exe", Reason = "FILE_CREATE", Vol = "C:" },
        };
        var g = ReportRules.GroupUsn(items);
        t.Eq(g.Count, 3, "mesmo arquivo+razao no mesmo minuto vira 1");
        t.Eq(g[0].T, "2026-12-02T03:00:05Z", "fica o primeiro do minuto");
        var tr = new Dictionary<string, bool>();
        var capped = ReportRules.Cap(Enumerable.Range(0, 10).Select(i => new PcaItem { T = $"2026-12-0{i % 9 + 1}T00:00:00Z", Path = "p" + i }).ToList(), 3, i => i.T, tr, "pca");
        t.Eq((capped.Count, tr["pca"]), (3, true), "teto aplicado e truncated=true");
        t.Eq(capped[0].T, "2026-12-09T00:00:00Z", "fica com os mais recentes");
        var tr2 = new Dictionary<string, bool> { ["usn"] = true };
        ReportRules.Cap(new List<UsnItem> { new() }, 5, i => i.T, tr2, "usn");
        t.True(tr2["usn"], "truncated de antes (teto de tempo) nao e apagado");
        var now = new DateTime(2026, 12, 2, 3, 0, 0, DateTimeKind.Utc);
        t.True(ReportRules.CanGenerate("inicio", null, now), "primeiro relatorio");
        t.False(ReportRules.CanGenerate("jogo", now.AddSeconds(-90), now), "menos de 2 min: nao");
        t.True(ReportRules.CanGenerate("jogo", now.AddMinutes(-2), now), "2 min: sim");
        t.True(ReportRules.CanGenerate("pedido", now.AddSeconds(-5), now), "pedido da staff sempre");

        // USN_RECORD_V2 montado a mao
        var name = "cheat.exe";
        var nameBytes = Encoding.Unicode.GetBytes(name);
        var rec = new byte[(60 + nameBytes.Length + 7) / 8 * 8];
        BinaryPrimitives.WriteUInt32LittleEndian(rec, (uint)rec.Length);
        BinaryPrimitives.WriteUInt16LittleEndian(rec.AsSpan(4), 2);
        BinaryPrimitives.WriteUInt64LittleEndian(rec.AsSpan(8), 0x0005000000001234);
        BinaryPrimitives.WriteUInt64LittleEndian(rec.AsSpan(16), 0x0003000000000ABC);
        BinaryPrimitives.WriteInt64LittleEndian(rec.AsSpan(32), now.ToFileTimeUtc());
        BinaryPrimitives.WriteUInt32LittleEndian(rec.AsSpan(40), 0x200);
        BinaryPrimitives.WriteUInt16LittleEndian(rec.AsSpan(56), (ushort)nameBytes.Length);
        BinaryPrimitives.WriteUInt16LittleEndian(rec.AsSpan(58), 60);
        nameBytes.CopyTo(rec, 60);
        var buf = new byte[8].Concat(rec).Concat(rec).ToArray();
        var r1 = ReportRules.ParseUsnRecord(buf, 8)!.Value;
        t.Eq((r1.Name, r1.ParentLow, r1.Reason, r1.TimeStamp), (name, 0x0003000000000ABCUL, 0x200U, now.ToFileTimeUtc()), "USN_RECORD_V2 lido");
        t.True(ReportRules.ParseUsnRecord(buf, 8 + (int)r1.Length) is not null, "segundo registro no mesmo bloco");
        t.True(ReportRules.ParseUsnRecord(buf, buf.Length - 4) is null, "fim do bloco");

        t.Group("Relatorio: $I, PCA, .lnk, Prefetch");
        var orig = @"C:\Users\x\Downloads\loader.exe";
        var i2 = new byte[28 + (orig.Length + 1) * 2];
        BinaryPrimitives.WriteInt64LittleEndian(i2, 2);
        BinaryPrimitives.WriteInt64LittleEndian(i2.AsSpan(8), 123456);
        BinaryPrimitives.WriteInt64LittleEndian(i2.AsSpan(16), now.ToFileTimeUtc());
        BinaryPrimitives.WriteInt32LittleEndian(i2.AsSpan(24), orig.Length + 1);
        Encoding.Unicode.GetBytes(orig).CopyTo(i2, 28);
        t.Eq(ReportRules.ParseRecycleInfo(i2), (123456L, now, orig), "$I versao 2");
        var i1 = new byte[24 + 520];
        BinaryPrimitives.WriteInt64LittleEndian(i1, 1);
        BinaryPrimitives.WriteInt64LittleEndian(i1.AsSpan(8), 9);
        BinaryPrimitives.WriteInt64LittleEndian(i1.AsSpan(16), now.ToFileTimeUtc());
        Encoding.Unicode.GetBytes(@"D:\a.dll").CopyTo(i1, 24);
        t.Eq(ReportRules.ParseRecycleInfo(i1)?.Original, @"D:\a.dll", "$I versao 1");
        t.Eq(ReportRules.ParseRecycleInfo(new byte[10]), null, "$I curto");
        t.Eq(ReportRules.ParseRecycleInfo(i2.Take(30).ToArray()), null, "$I v2 cortado");

        t.Eq(ReportRules.ParsePcaLine(@"C:\Users\x\cheat.exe|2026-12-02 03:00:00.123"), (@"C:\Users\x\cheat.exe", new DateTime(2026, 12, 2, 3, 0, 0, 123, DateTimeKind.Utc)), "PcaAppLaunchDic");
        t.Eq(ReportRules.ParsePcaLine(@"2026-12-01 20:10:00.000|2|c:\x\setup.exe|Setup|Vendor|1.0|id|0")?.Path, @"c:\x\setup.exe", "PcaGeneralDb");
        t.Eq(ReportRules.ParsePcaLine("lixo"), null, "linha ruim");
        t.Eq(ReportRules.ParsePcaLine(""), null, "linha vazia");

        t.Eq(ReportRules.ParseLnkTarget(Lnk(@"C:\Users\x\Downloads", "cheat.exe", unicode: true)), @"C:\Users\x\Downloads\cheat.exe", "lnk com caminho Unicode");
        t.Eq(ReportRules.ParseLnkTarget(Lnk(@"C:\Jogos\mod.dll", "", unicode: false)), @"C:\Jogos\mod.dll", "lnk ANSI sem sufixo");
        t.Eq(ReportRules.ParseLnkTarget(new byte[100]), null, "nao e lnk");

        var scca = new byte[0x100];
        BinaryPrimitives.WriteUInt32LittleEndian(scca, 30);
        Encoding.ASCII.GetBytes("SCCA").CopyTo(scca, 4);
        Encoding.Unicode.GetBytes("CHEATENGINE.EXE").CopyTo(scca, 0x10);
        BinaryPrimitives.WriteInt64LittleEndian(scca.AsSpan(0x80), now.ToFileTimeUtc());
        BinaryPrimitives.WriteInt32LittleEndian(scca.AsSpan(0xD0), 7);
        t.Eq(ReportRules.ParseScca(scca), ("CHEATENGINE.EXE", (DateTime?)now, (int?)7), "SCCA v30: exe, ultima execucao, runs");
        BinaryPrimitives.WriteInt32LittleEndian(scca.AsSpan(0xD0), 0);
        BinaryPrimitives.WriteInt32LittleEndian(scca.AsSpan(0xC8), 4);
        t.Eq(ReportRules.ParseScca(scca)?.Runs, 4, "variante com runs em 0xC8");
        t.Eq(ReportRules.ParseScca(new byte[0x100]), null, "sem SCCA");

        // .pf do Win10+ ("MAM\x04" + XPRESS Huffman): comprime um SCCA com o proprio Windows e le de volta
        BinaryPrimitives.WriteInt32LittleEndian(scca.AsSpan(0xD0), 9);
        var pf = Path.Combine(Path.GetTempPath(), "hidra-teste-" + Guid.NewGuid() + ".pf");
        try
        {
            RtlGetCompressionWorkSpaceSize(4 | 0x100, out var ws, out _);
            var comp = new byte[scca.Length * 2 + 64];
            var st = RtlCompressBuffer(4 | 0x100, scca, scca.Length, comp, comp.Length, 4096, out var compSize, new byte[ws]);
            var file = new byte[8 + compSize];
            Encoding.ASCII.GetBytes("MAM\u0004").CopyTo(file, 0);
            BinaryPrimitives.WriteInt32LittleEndian(file.AsSpan(4), scca.Length);
            Array.Copy(comp, 0, file, 8, compSize);
            File.WriteAllBytes(pf, file);
            var back = HidraAC.Platform.ReportBuilder.ParsePrefetchFile(pf);
            t.True(st == 0 && back?.Exe == "CHEATENGINE.EXE" && back?.Runs == 9, "Prefetch MAM descomprimido (RtlDecompressBufferEx)");
        }
        finally
        {
            File.Delete(pf);
        }
        t.Eq(ReportRules.ExeFromPfName("CHEATENGINE.EXE-1A2B3C4D.pf"), "CHEATENGINE.EXE", "exe do nome do .pf");

        t.Group("Relatorio: JSON do protocolo");
        const string example = """
        { "boot_id":"b", "reason":"pedido", "generated_at":"2026-12-02T03:00:00Z",
          "window_hours":48, "game":"valorant",
          "sections":{
            "usn":[{"t":"2026-12-02T02:00:00Z","name":"x.exe","path":"C:\\Users\\x\\x.exe","reason":"FILE_DELETE","vol":"C:"}],
            "prefetch":[{"name":"CHEATENGINE.EXE-1A2B3C4D.pf","exe":"CHEATENGINE.EXE","last_run":"2026-12-02T01:00:00Z","runs":3}],
            "bam":[{"path":"\\Device\\HarddiskVolume3\\x.exe","last_run":"2026-12-02T01:00:00Z"}],
            "pca":[{"path":"C:\\x.exe","t":"2026-12-02T01:00:00Z"}],
            "recycle":[{"name":"x.exe","original":"C:\\x.exe","deleted_at":"2026-12-02T01:00:00Z","size":12345}],
            "downloads":[{"name":"x.zip","path":"C:\\d\\x.zip","t":"2026-12-02T01:00:00Z","size":1}],
            "recent":[{"name":"x.lnk","target":"C:\\x.exe","t":"2026-12-02T01:00:00Z"}],
            "game_logs":[{"game":"fivem","name":"CitizenFX_log.log","path":"C:\\l\\CitizenFX_log.log","t":"2026-12-02T01:00:00Z","size":1}]
          },
          "truncated":{"usn":false} }
        """;
        var parsed = Json.Deserialize<ScreenshareReport>(example)!;
        using var expected = JsonDocument.Parse(example);
        using var actual = JsonDocument.Parse(Json.Serialize(parsed));
        var diff = JsonCompare.Diff(expected.RootElement, actual.RootElement, exact: true, "$");
        t.True(diff is null, "relatorio ida e volta igual ao exemplo" + (diff is null ? "" : " -> " + diff));
        var empty = Json.Serialize(new ScreenshareReport { BootId = "b", Truncated = { ["usn"] = true } });
        t.True(!empty.Contains("\"usn\":[") && empty.Contains("\"truncated\":{\"usn\":true}"), "secao omitida nao vai no JSON; truncated vai");
        var noRuns = Json.Serialize(new PrefetchItem { Name = "a", Exe = "A", LastRun = "t" });
        t.False(noRuns.Contains("runs"), "prefetch sem runs omite o campo");
        var gz = HidraAC.Platform.ReportBuilder.Gzip(parsed);
        t.True(gz.Length > 10 && gz[0] == 0x1F && gz[1] == 0x8B, "corpo em gzip");
        using (var ms = new MemoryStream(gz))
        using (var unzip = new System.IO.Compression.GZipStream(ms, System.IO.Compression.CompressionMode.Decompress))
        using (var sr = new StreamReader(unzip))
            t.True(sr.ReadToEnd().Contains("\"boot_id\":\"b\""), "gzip volta ao JSON");
        var pol = Policy.Parse("""{"report_window_hours":0,"game_log_dirs":[{"game":"fivem","dir":"%LOCALAPPDATA%\\FiveM"},{"game":"x","dir":""}]}""");
        t.Eq((pol.ReportWindowHours, pol.GameLogDirs.Count), (48, 1), "politica: janela padrao 48 h e pastas de log");
    }

    [System.Runtime.InteropServices.DllImport("ntdll.dll")]
    private static extern uint RtlGetCompressionWorkSpaceSize(ushort format, out uint bufferWs, out uint fragmentWs);

    [System.Runtime.InteropServices.DllImport("ntdll.dll")]
    private static extern uint RtlCompressBuffer(ushort format, byte[] uncompressed, int uncompressedSize, byte[] compressed,
        int compressedSize, uint chunkSize, out int finalCompressedSize, byte[] workSpace);

    /// <summary>Monta um .lnk minimo com LinkInfo (caminho local + sufixo).</summary>
    private static byte[] Lnk(string basePath, string suffix, bool unicode)
    {
        var header = new byte[76];
        BinaryPrimitives.WriteUInt32LittleEndian(header, 0x4C);
        BinaryPrimitives.WriteUInt32LittleEndian(header.AsSpan(20), 0x2); // HasLinkInfo
        var headerSize = unicode ? 0x24 : 0x1C;
        var enc = unicode ? Encoding.Unicode : Encoding.Latin1;
        var z = unicode ? 2 : 1;
        var baseB = enc.GetBytes(basePath).Concat(new byte[z]).ToArray();
        var sufB = enc.GetBytes(suffix).Concat(new byte[z]).ToArray();
        var info = new byte[headerSize + baseB.Length + sufB.Length];
        BinaryPrimitives.WriteUInt32LittleEndian(info, (uint)info.Length);
        BinaryPrimitives.WriteUInt32LittleEndian(info.AsSpan(4), (uint)headerSize);
        BinaryPrimitives.WriteUInt32LittleEndian(info.AsSpan(8), 1);
        var baseOff = headerSize;
        var sufOff = headerSize + baseB.Length;
        if (unicode)
        {
            BinaryPrimitives.WriteUInt32LittleEndian(info.AsSpan(28), (uint)baseOff);
            BinaryPrimitives.WriteUInt32LittleEndian(info.AsSpan(32), (uint)sufOff);
        }
        else
        {
            BinaryPrimitives.WriteUInt32LittleEndian(info.AsSpan(16), (uint)baseOff);
            BinaryPrimitives.WriteUInt32LittleEndian(info.AsSpan(24), (uint)sufOff);
        }
        baseB.CopyTo(info, baseOff);
        sufB.CopyTo(info, sufOff);
        return header.Concat(info).ToArray();
    }
}
