using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using HidraAC.Core;
using HidraAC.Net;

/// <summary>
/// Atualizacao automatica (app 1.16.0, protocolo v1.18; dono, 2026-12-05): o site oferece a versao oficial nova, o app
/// baixa, confere tamanho/impressao digital/versao e se reinstala. Nunca com jogo aberto, analise, teste de menu ou ban.
/// </summary>
internal static class R25AtualizacaoTests
{
    private static readonly DateTime Now = new(2026, 12, 5, 22, 0, 0, DateTimeKind.Utc);
    private const long Mb = 1024 * 1024;

    public static void Run(T t)
    {
        Sinal(t);
        Oferta(t);
        Quando(t);
        Repeticao(t);
        Conferencia(t);
        Argumentos(t);
        Download(t);
    }

    private static void Sinal(T t)
    {
        t.Group("Atualizacao 1.16.0: o sinal traz {version, sha256, size}");
        var sha = new string('a', 64);
        var r = Json.Deserialize<HeartbeatResponse>("{\"ok\":true,\"next_seconds\":30,\"atualizacao\":{\"version\":\"1.17.0\",\"sha256\":\"" + sha + "\",\"size\":71555580}}");
        t.True(r?.Atualizacao is { Version: "1.17.0", Size: 71555580 } && r.Atualizacao.Sha256 == sha, "oferta lida do sinal");
        t.True(Json.Deserialize<HeartbeatResponse>("{\"ok\":true}")?.Atualizacao is null, "sinal sem o campo continua valendo");
    }

    private static void Oferta(T t)
    {
        t.Group("Atualizacao 1.16.0: so oferta valida e mais nova");
        var cur = new Version(1, 16, 0, 0);
        UpdateOffer O(string v, string sha, long size) => new() { Version = v, Sha256 = sha, Size = size };
        var sha = new string('B', 64);
        var ok = UpdateRules.Clean(O("1.17.0", sha, 70 * Mb), cur);
        t.True(ok is { Version: "1.17.0" } && ok.Sha256 == sha.ToLowerInvariant(), "1.17.0 > 1.16.0.0, sha em minusculas");
        t.True(UpdateRules.Clean(O("1.16.0", sha, 70 * Mb), cur) is null, "mesma versao: nada");
        t.True(UpdateRules.Clean(O("1.15.9", sha, 70 * Mb), cur) is null, "nunca rebaixa");
        t.True(UpdateRules.Clean(O("1.17.0", "C:\\x.exe", 70 * Mb), cur) is null, "impressao digital invalida");
        t.True(UpdateRules.Clean(O("1.17.0", sha, 500), cur) is null, "pequeno demais para ser o Hidra");
        t.True(UpdateRules.Clean(O("1.17.0", sha, 300 * Mb), cur) is null, "grande demais");
        t.True(UpdateRules.Clean(O("abc", sha, 70 * Mb), cur) is null, "versao que nao e numero");
        t.True(UpdateRules.Clean(null, cur) is null, "sem oferta");
    }

    private static void Quando(T t)
    {
        t.Group("Atualizacao 1.16.0: nunca no jogo, na analise, no teste de menu ou banido");
        var ok = new UpdateRules.Context(RunningInstalled: true, TestBuild: false, GameOpen: false, Review: false, Probing: false, Banned: false);
        t.True(UpdateRules.CanStart(ok), "PC parado, Hidra instalado: pode");
        t.False(UpdateRules.CanStart(ok with { GameOpen = true }), "jogo aberto");
        t.False(UpdateRules.CanStart(ok with { Review = true }), "analise da staff");
        t.False(UpdateRules.CanStart(ok with { Probing = true }), "teste de menu");
        t.False(UpdateRules.CanStart(ok with { Banned = true }), "banido");
        t.False(UpdateRules.CanStart(ok with { RunningInstalled = false }), "exe solto (Downloads) nao se atualiza");
        t.False(UpdateRules.CanStart(ok with { TestBuild = true }), "build de teste nao se atualiza");
    }

    private static void Repeticao(T t)
    {
        t.Group("Atualizacao 1.16.0: a mesma versao no maximo a cada 30 min");
        var tried = new Dictionary<string, DateTime>();
        t.True(UpdateRules.ShouldTry(tried, "1.17.0", Now), "primeira vez");
        t.False(UpdateRules.ShouldTry(tried, "1.17.0", Now.AddMinutes(10)), "10 min depois nao");
        t.True(UpdateRules.ShouldTry(tried, "1.17.0", Now.AddMinutes(30)), "30 min depois sim");
        t.True(UpdateRules.ShouldTry(tried, "1.18.0", Now.AddMinutes(31)), "versao nova nao espera");
    }

    private static void Conferencia(T t)
    {
        t.Group("Atualizacao 1.16.0: o arquivo baixado tem de ser exatamente o oferecido");
        var sha = new string('c', 64);
        var offer = new UpdateOffer { Version = "1.17.0", Sha256 = sha, Size = 70 * Mb };
        t.True(UpdateRules.Verify(offer, 70 * Mb, sha.ToUpperInvariant(), "1.17.0.0"), "tamanho, impressao digital e versao batem");
        t.False(UpdateRules.Verify(offer, 70 * Mb - 1, sha, "1.17.0.0"), "tamanho diferente");
        t.False(UpdateRules.Verify(offer, 70 * Mb, new string('d', 64), "1.17.0.0"), "outro arquivo");
        t.False(UpdateRules.Verify(offer, 70 * Mb, sha, "1.16.0.0"), "exe de outra versao");
        t.False(UpdateRules.Verify(offer, 70 * Mb, sha, null), "exe sem versao");
        t.Eq(UpdateRules.StagedName("1.17.0"), "HidraAC-1.17.0.exe", "nome do exe baixado");
        t.Eq(UpdateRules.StagedName("..\\..\\x"), "HidraAC-.exe", "nada de pasta no nome");
    }

    private static void Argumentos(T t)
    {
        t.Group("Atualizacao 1.16.0: o exe novo espera o antigo fechar (--esperar=PID)");
        t.Eq(UpdateRules.WaitArg(4321), "--esperar=4321", "argumento");
        t.Eq(CliOptions.Parse(new[] { "--esperar=4321" }).WaitPid, 4321, "lido");
        t.Eq(CliOptions.Parse(new[] { "--esperar=-5" }).WaitPid, 0, "negativo ignorado");
        t.Eq(CliOptions.Parse(new[] { "--esperar=abc" }).WaitPid, 0, "texto ignorado");
        t.Eq(CliOptions.Parse(Array.Empty<string>()).WaitPid, 0, "sem o argumento");
        t.Eq(string.Join(" ", UpdateRules.InstalledArgs(new[] { "--elevado", "--esperar=4321", "--server=x" })), "--elevado --server=x",
            "o instalado abre sem o --esperar");
    }

    private static void Download(T t)
    {
        t.Group("Atualizacao 1.16.0: download grava o arquivo inteiro e calcula a impressao digital");
        var body = RandomNumberGenerator.GetBytes(300_000);
        var port = FreePort();
        using var listener = new HttpListener();
        listener.Prefixes.Add($"http://127.0.0.1:{port}/");
        listener.Start();
        string? auth = null;
        var serve = Task.Run(async () =>
        {
            for (var i = 0; i < 2; i++)
            {
                var ctx = await listener.GetContextAsync();
                auth = ctx.Request.Headers["Authorization"];
                ctx.Response.StatusCode = 200;
                ctx.Response.ContentLength64 = body.Length;
                await ctx.Response.OutputStream.WriteAsync(body);
                ctx.Response.Close();
            }
        });
        using var api = new ApiClient(new Uri($"http://127.0.0.1:{port}/"), "1.16.0") { Token = "tok-123" };
        var file = Path.Combine(Path.GetTempPath(), "hidra-up-" + Guid.NewGuid().ToString("N") + ".exe");
        try
        {
            var r = api.DownloadToFileAsync("api/ac/atualizacao", file, 1 * Mb, CancellationToken.None).GetAwaiter().GetResult();
            t.True(r.Ok && r.Size == body.Length, "baixou inteiro");
            t.Eq(r.Sha256, Convert.ToHexString(SHA256.HashData(body)).ToLowerInvariant(), "impressao digital do que chegou");
            t.True(File.ReadAllBytes(file).SequenceEqual(body), "arquivo igual");
            t.Eq(auth, "Bearer tok-123", "vai com o token do PC");
            var big = api.DownloadToFileAsync("api/ac/atualizacao", file, 1000, CancellationToken.None).GetAwaiter().GetResult();
            t.Eq(big.Status, 413, "maior que o permitido: para");
            serve.Wait(5000);
        }
        finally
        {
            try { File.Delete(file); } catch { /* ignora */ }
            listener.Stop();
        }
    }

    private static int FreePort()
    {
        var l = new TcpListener(IPAddress.Loopback, 0);
        l.Start();
        var p = ((IPEndPoint)l.LocalEndpoint).Port;
        l.Stop();
        return p;
    }
}
