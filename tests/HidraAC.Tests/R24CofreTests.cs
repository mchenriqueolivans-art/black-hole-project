using System.IO.Compression;
using System.Text;
using HidraAC.Core;

/// <summary>
/// Cofre de cheats (app 1.15.0, protocolo v1.17; dono, 2026-12-05): o site pede o proprio arquivo de um executavel
/// suspeito. O app so manda arquivo que ele mesmo ja listou, confere a impressao digital de novo e manda em gzip.
/// </summary>
internal static class R24CofreTests
{
    private static readonly DateTime Now = new(2026, 12, 5, 21, 0, 0, DateTimeKind.Utc);

    public static void Run(T t)
    {
        Sinal(t);
        Lista(t);
        Decisao(t);
        Repeticao(t);
        Envio(t);
        Busca(t);
    }

    private static void Sinal(T t)
    {
        t.Group("Cofre 1.15.0: sinal com amostras e aviso de falta em JSON");
        var sha = new string('a', 64);
        var r = Json.Deserialize<HeartbeatResponse>("{\"ok\":true,\"next_seconds\":30,\"amostras\":[\"" + sha + "\"]}");
        t.True(r?.Amostras is { Count: 1 } && r.Amostras[0] == sha, "amostras lidas do sinal");
        var semCampo = Json.Deserialize<HeartbeatResponse>("{\"ok\":true,\"next_seconds\":30}");
        t.True(semCampo?.Amostras is null, "sinal antigo (sem o campo) continua valendo");
        var miss = Json.Serialize(new SampleMissRequest { Sha256 = sha, Falta = SampleRules.Falta.Sumiu });
        t.Eq(miss, "{\"sha256\":\"" + sha + "\",\"falta\":\"sumiu\"}", "falta vai como {sha256,falta}");
        var resp = Json.Deserialize<SampleResponse>("{\"ok\":true,\"stored\":true,\"already\":true}");
        t.True(resp is { Ok: true, Stored: true, Already: true }, "resposta do envio");
    }

    private static void Lista(T t)
    {
        t.Group("Cofre 1.15.0: so impressoes digitais validas, sem repetir, no maximo 2 por sinal");
        var a = new string('a', 64);
        var b = new string('B', 64);
        var c = new string('c', 64);
        var l = SampleRules.Clean(new[] { a, "C:\\Users\\x\\Documents\\foto.jpg", a, b, null, "123", c });
        t.Eq(l.Count, 2, "no maximo 2");
        t.Eq(l[0], a, "a primeira");
        t.Eq(l[1], b.ToLowerInvariant(), "minusculas");
        t.False(l.Any(x => x.Contains('\\')), "caminho do site nunca entra");
        t.Eq(SampleRules.Clean(null).Count, 0, "sem lista");
    }

    private static void Decisao(T t)
    {
        t.Group("Cofre 1.15.0: so arquivo listado pelo Hidra; sumiu e grande avisam o site");
        t.Eq(SampleRules.Decide(false, true, 100), SampleRules.Decision.NotListed, "nao listado: nao manda nada");
        t.Eq(SampleRules.Decide(true, false, 0), SampleRules.Decision.Missing, "listado e apagado: sumiu");
        t.Eq(SampleRules.Decide(true, true, SampleRules.MaxBytes + 1), SampleRules.Decision.TooBig, "maior que 16 MB");
        t.Eq(SampleRules.Decide(true, true, SampleRules.MaxBytes), SampleRules.Decision.Send, "16 MB cabe");
        t.Eq(SampleRules.HeaderName("C:\\Users\\Zé\\Downloads\\menú çá.exe"), "men%C3%BA%20%C3%A7%C3%A1.exe", "so o nome, escapado (sem a pasta)");
    }

    private static void Repeticao(T t)
    {
        t.Group("Cofre 1.15.0: o mesmo pedido no maximo a cada 10 min");
        var tried = new Dictionary<string, DateTime>(StringComparer.OrdinalIgnoreCase);
        var sha = new string('d', 64);
        t.True(SampleRules.ShouldTry(tried, sha, Now), "primeira vez");
        t.False(SampleRules.ShouldTry(tried, sha, Now.AddMinutes(5)), "5 min depois nao");
        t.True(SampleRules.ShouldTry(tried, sha, Now.AddMinutes(10)), "10 min depois sim");
        t.True(SampleRules.ShouldTry(tried, new string('e', 64), Now.AddMinutes(10)), "outro arquivo nao espera");
    }

    private static void Envio(T t)
    {
        t.Group("Cofre 1.15.0: gzip volta igual e a impressao digital confere");
        var data = Encoding.ASCII.GetBytes(string.Concat(Enumerable.Repeat("MZ cheat de mentira ", 500)));
        var gz = SampleRules.Gzip(data);
        t.True(gz.Length < data.Length, "comprime");
        using var input = new GZipStream(new MemoryStream(gz), CompressionMode.Decompress);
        using var back = new MemoryStream();
        input.CopyTo(back);
        t.True(back.ToArray().SequenceEqual(data), "volta igual");
        t.Eq(SampleRules.Sha256Hex(Encoding.ASCII.GetBytes("abc")), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", "SHA-256 em hex minusculo");
    }

    private static void Busca(T t)
    {
        t.Group("Cofre 1.15.0: acha o arquivo pela impressao digital so entre os que o Hidra listou");
        var cache = new FingerprintCache();
        var sha = new string('f', 64);
        var velho = new FileCandidate("C:\\Users\\x\\Downloads\\velho.exe", 10, Now.AddDays(-2), "downloads");
        var novo = new FileCandidate("C:\\Users\\x\\Desktop\\novo.exe", 10, Now, "desktop");
        cache.Add(new FingerprintEntry { File = velho, Sha256 = sha, Signer = "" });
        cache.Add(new FingerprintEntry { File = novo, Sha256 = sha, Signer = "" });
        t.Eq(cache.FindBySha(sha.ToUpperInvariant())?.File.Path, novo.Path, "a copia mais recente");
        t.True(cache.FindBySha(new string('0', 64)) is null, "impressao digital que o Hidra nao listou: nada");
        t.True(cache.FindBySha("C:\\Windows\\System32\\cmd.exe") is null, "texto que nao e impressao digital: nada");
    }
}
