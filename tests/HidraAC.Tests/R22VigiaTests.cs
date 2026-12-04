using System.Collections.Concurrent;
using System.Net;
using System.Net.Sockets;
using System.Text;
using HidraAC;
using HidraAC.Core;
using HidraAC.Net;
using HidraAC.Platform;

/// <summary>
/// Correcao pedida pelo dono (ramo aprimora-drael): "se o jogador clica em Desconectar este PC e eu bano depois, a
/// tela de ban NAO aparece no PC dele". Agora o token vai para a lista de vigia (vigia.dat, no maximo 3) e um GET
/// /api/ac/politica com ele a cada 30 s traz o 403 banned. Testes: regras puras + agente contra um site falso local.
/// </summary>
internal static class R22VigiaTests
{
    // Fechamento do ramo: o token vale 30 dias; a hora de "agora" deixa os testes validos em qualquer data.
    private static WatchToken W(string token, string server = "https://blackholecup.com.br/")
        => new() { Server = server, Token = token, SavedAt = Finding.FormatUtc(DateTime.UtcNow) };

    private static string Tok(char c) => new(c, 64);

    public static void Run(T t)
    {
        Regras(t);
        Disco(t);
        Protocolo(t);
        AgenteContraSiteFalso(t);
        ParearDeNovoNaoApaga(t);
        Fechamento(t);
        ValidadeNoAgente(t);
    }

    // ------------------------------------------------------------------ fechamento do ramo (app 1.14.0)

    private static void Fechamento(T t)
    {
        t.Group("Vigia 1.14.0: validade de 30 dias");
        var agora = new DateTime(2027, 2, 1, 12, 0, 0, DateTimeKind.Utc);
        WatchToken Em(DateTime quando, char c = 'a') => new() { Server = "s", Token = Tok(c), SavedAt = Finding.FormatUtc(quando) };
        t.Eq(DisconnectWatchRules.ValidFor, TimeSpan.FromDays(30), "vale 30 dias");
        t.False(DisconnectWatchRules.Expired(Em(agora.AddDays(-29)), agora), "29 dias: vale");
        t.False(DisconnectWatchRules.Expired(Em(agora.AddDays(-30)), agora), "30 dias cravados: ainda vale");
        t.True(DisconnectWatchRules.Expired(Em(agora.AddDays(-31)), agora), "31 dias: venceu");
        t.False(DisconnectWatchRules.Expired(Em(agora.AddDays(2)), agora), "SavedAt no futuro (relogio mexido) nao vence");
        t.True(DisconnectWatchRules.Expired(new WatchToken { Token = Tok('x'), SavedAt = "" }, agora), "sem hora = vencido");
        t.True(DisconnectWatchRules.Expired(new WatchToken { Token = Tok('x'), SavedAt = "lixo" }, agora), "hora ilegivel = vencido");
        t.True(DisconnectWatchRules.Expired(null, agora), "nulo = vencido");
        var mista = new List<WatchToken> { Em(agora.AddDays(-40), 'a'), Em(agora.AddDays(-1), 'b') };
        t.Eq(DisconnectWatchRules.Prune(mista, agora).Select(x => x.Token[0]).ToList(), new List<char> { 'b' }, "Prune tira so o vencido");
        t.Eq(mista.Count, 2, "Prune nao muda a lista recebida");

        t.Group("Vigia 1.14.0: ban de token antigo com outra conta pareada");
        t.Eq(DisconnectWatchRules.OnBan(false, null), WatchBanEffect.BanScreen, "sem token principal: tela de ban (como antes)");
        t.Eq(DisconnectWatchRules.OnBan(false, "conta"), WatchBanEffect.BanScreen, "sem token principal, escopo conta: tela de ban");
        t.Eq(DisconnectWatchRules.OnBan(true, null), WatchBanEffect.NoticeOnly, "outra conta pareada, escopo desconhecido: so aviso");
        t.Eq(DisconnectWatchRules.OnBan(true, "conta"), WatchBanEffect.NoticeOnly, "outra conta pareada, ban da conta: so aviso");
        t.Eq(DisconnectWatchRules.OnBan(true, "maquina"), WatchBanEffect.BanScreen, "ban da MAQUINA: trava mesmo com outra conta");
        t.Eq(DisconnectWatchRules.OnBan(true, " MAQUINA "), WatchBanEffect.BanScreen, "escopo sem diferenca de caixa/espaco");
        var ban = Json.Deserialize<BanInfo>("""{"id":12,"reason":"HACKER","since":"2026-12-04T10:00:00Z","escopo":"conta"}""")!;
        t.Eq(ban.Escopo, "conta", "le ban.escopo (aditivo)");
        t.True(Json.Deserialize<BanInfo>("""{"id":12,"reason":"x"}""")!.Escopo is null, "sem escopo: null (como antes)");
        var nf = DisconnectWatchRules.NoticeFinding(ban, Em(agora.AddDays(-2)), agora);
        t.Eq(nf.Code, FindingCodes.WatchTokenBanned, "codigo WATCH_TOKEN_BANNED");
        t.Eq(nf.Severity, Severity.Info, "so informacao (nunca sobe)");
        t.Eq(nf.Data!["ban_id"], (object)12L, "data.ban_id");
        t.Eq(nf.Data!["escopo"], (object)"conta", "data.escopo");
        t.Eq(nf.Data!["efeito"], (object)"so_aviso", "data.efeito");
        t.False(Json.Serialize(new List<Finding> { nf }).Contains(Tok('a')), "o token nunca vai no achado");
    }

    private static void ValidadeNoAgente(T t)
    {
        t.Group("Vigia 1.14.0: token vencido sai sem GET");
        var devicePath = Path.Combine(Path.GetTempPath(), "hidra-r22c-dev-" + Guid.NewGuid().ToString("N") + ".dat");
        var watchPath = Path.Combine(Path.GetTempPath(), "hidra-r22c-vig-" + Guid.NewGuid().ToString("N") + ".dat");
        using var site = new FakeSite();
        site.Handler = (_, _, _, _) => (200, PolicyOk);
        try
        {
            var velho = new WatchToken { Server = site.Base.ToString(), Token = Tok('v'), SavedAt = Finding.FormatUtc(DateTime.UtcNow.AddDays(-45)) };
            var novo = new WatchToken { Server = site.Base.ToString(), Token = Tok('n'), SavedAt = Finding.FormatUtc(DateTime.UtcNow) };
            var watch = new WatchTokenStore(watchPath);
            watch.Save(new[] { velho, novo });
            var api = new ApiClient(site.Base, "1.0.0");
            using var agent = new Agent(api, new TokenStore(devicePath), manageAutostart: false, watchStore: watch) { TestWatchEvery = TimeSpan.FromMilliseconds(150) };
            t.Eq(agent.WatchCount, 1, "so o token dentro dos 30 dias conta");
            agent.StartWatch();
            t.True(WaitFor(() => site.Seen.Any(s => s.Bearer == novo.Token)), "o token valido e conferido");
            t.False(site.Seen.Any(s => s.Bearer == velho.Token), "o vencido nunca vai para o site");
            t.Eq(new WatchTokenStore(watchPath).Load().Select(x => x.Token).ToList(), new List<string> { novo.Token }, "vencido saiu do vigia.dat");
            agent.WatchClock = () => DateTime.UtcNow.AddDays(31);
            agent.StartWatch();
            t.True(WaitFor(() => !File.Exists(watchPath)), "todos vencidos: vigia.dat apagado (e a tarefa do Windows sai)");
            t.Eq(agent.WatchCount, 0, "nenhum token de vigia");
            Thread.Sleep(400);
            var antes = site.Seen.Count;
            Thread.Sleep(400);
            t.Eq(site.Seen.Count, antes, "sem token valido: nada mais vai para o site");
        }
        finally
        {
            foreach (var p in new[] { devicePath, watchPath })
                try { File.Delete(p); } catch { /* ignora */ }
        }
    }

    private static void Regras(T t)
    {
        t.Group("Vigia: lista com teto 3 e ordem");
        t.Eq(DisconnectWatchRules.MaxTokens, 3, "no maximo 3 tokens");
        t.Eq(DisconnectWatchRules.Every, TimeSpan.FromSeconds(30), "consulta a cada 30 s");
        t.Eq(DisconnectWatchRules.ExitReason, "desconectado", "motivo do sair");

        var a = W(Tok('a')); var b = W(Tok('b')); var c = W(Tok('c')); var d = W(Tok('d'));
        var l1 = DisconnectWatchRules.Add(null, a);
        t.Eq(l1.Select(x => x.Token).ToList(), new List<string> { a.Token }, "lista vazia + A = [A]");
        var l3 = DisconnectWatchRules.Add(DisconnectWatchRules.Add(l1, b), c);
        t.Eq(l3.Select(x => x.Token[0]).ToList(), new List<char> { 'a', 'b', 'c' }, "mais novo por ultimo");
        var l4 = DisconnectWatchRules.Add(l3, d);
        t.Eq(l4.Select(x => x.Token[0]).ToList(), new List<char> { 'b', 'c', 'd' }, "4o token: sai o mais antigo, o mais novo fica");
        t.Eq(l3.Count, 3, "Add nao muda a lista recebida");
        var again = DisconnectWatchRules.Add(l4, W(Tok('c')));
        t.Eq(again.Select(x => x.Token[0]).ToList(), new List<char> { 'b', 'd', 'c' }, "mesmo token de novo nao duplica: vai para o fim");
        t.Eq(DisconnectWatchRules.Add(l4, W("")).Count, 3, "token vazio nao entra");
        t.Eq(DisconnectWatchRules.Add(l4, W("ab cd")).Select(x => x.Token[0]).ToList(), new List<char> { 'b', 'c', 'd' }, "token com espaco nao entra (vai em cabecalho)");
        t.False(DisconnectWatchRules.IsUsable(W("abc\r\nX-Hack: 1")), "token com quebra de linha recusado");
        t.False(DisconnectWatchRules.IsUsable(null), "nulo recusado");
        t.True(DisconnectWatchRules.IsUsable(W(Tok('f'))), "64 hex aceito");

        t.Group("Vigia: remocao so no 401");
        var r = DisconnectWatchRules.Remove(l4, Tok('c'));
        t.Eq(r.Select(x => x.Token[0]).ToList(), new List<char> { 'b', 'd' }, "remove so o token pedido, ordem mantida");
        t.Eq(DisconnectWatchRules.Remove(l4, Tok('z')).Count, 3, "token que nao esta na lista: nada muda");
        t.Eq(DisconnectWatchRules.Remove(l4, null).Count, 3, "nulo: nada muda");
        t.Eq(l4.Count, 3, "Remove nao muda a lista recebida");

        t.Group("Vigia: normalizar o que veio do disco");
        var n = DisconnectWatchRules.Normalize(new[] { a, W(""), b, W(Tok('a')), c, d, null! });
        t.Eq(n.Select(x => x.Token[0]).ToList(), new List<char> { 'a', 'c', 'd' }, "sem invalido, repetido fica na ultima vez, 3 mais novos");
        t.Eq(DisconnectWatchRules.Normalize(null).Count, 0, "nulo vira lista vazia");

        t.Group("Vigia: reacao a 200/401/403/erro");
        t.Eq(DisconnectWatchRules.React(403, "banned", false), WatchReaction.Ban, "403 banned = ban");
        t.Eq(DisconnectWatchRules.React(401, "revoked", false), WatchReaction.Drop, "401 revoked = tira da lista");
        t.Eq(DisconnectWatchRules.React(200, null, true), WatchReaction.Clear, "200 = sem ban");
        t.Eq(DisconnectWatchRules.React(200, null, false), WatchReaction.Retry, "200 sem JSON = passageira");
        t.Eq(DisconnectWatchRules.React(0, "network", false), WatchReaction.Retry, "rede = tenta de novo");
        t.Eq(DisconnectWatchRules.React(503, null, false), WatchReaction.Retry, "5xx = tenta de novo");
        t.Eq(DisconnectWatchRules.React(403, null, false), WatchReaction.Retry, "403 de proxy (sem error) nao bane");
        t.Eq(DisconnectWatchRules.React(403, "forbidden", false), WatchReaction.Retry, "403 com outro error nao bane");
        t.Eq(DisconnectWatchRules.React(401, null, false), WatchReaction.Retry, "401 de proxy nao apaga o token");
        t.Eq(DisconnectWatchRules.React(426, "outdated", false), WatchReaction.Retry, "426 = tenta de novo");
        t.Eq(DisconnectWatchRules.React(429, null, false), WatchReaction.Retry, "429 = tenta de novo");

        t.Group("Vigia: quando consulta e tarefa do Windows");
        t.True(DisconnectWatchRules.ShouldCheck(false), "fora do banido: consulta");
        t.False(DisconnectWatchRules.ShouldCheck(true), "banido: o vigia de liberacao de sempre ja consulta");
        t.False(DisconnectWatchRules.KeepAutostart(0, true), "sem vigia: apaga a tarefa (como antes)");
        t.True(DisconnectWatchRules.KeepAutostart(1, true), "com vigia: mantem a tarefa");
        t.False(DisconnectWatchRules.KeepAutostart(2, false), "jogador tinha desligado o interruptor: continua desligado");
    }

    private static void Disco(T t)
    {
        t.Group("Vigia: vigia.dat protegido (mesmo esquema do device.dat)");
        var path = Path.Combine(Path.GetTempPath(), "hidra-vigia-teste-" + Guid.NewGuid().ToString("N") + ".dat");
        try
        {
            var store = new WatchTokenStore(path);
            t.Eq(store.Load().Count, 0, "sem arquivo = vazio");
            var list = new[] { W(Tok('1')), W(Tok('2')), W(Tok('3')), W(Tok('4')), W(Tok('5')) };
            t.True(store.Save(list), "grava");
            t.True(File.Exists(path), "arquivo criado");
            var raw = File.ReadAllBytes(path);
            t.False(Encoding.UTF8.GetString(raw).Contains(Tok('5')), "token nao fica em texto puro no disco");
            t.False(Encoding.Unicode.GetString(raw).Contains(Tok('5')), "nem em UTF-16");
            var back = new WatchTokenStore(path).Load();
            t.Eq(back.Select(x => x.Token[0]).ToList(), new List<char> { '3', '4', '5' }, "volta do disco com os 3 mais novos, na ordem");
            t.Eq(back[0].Server, "https://blackholecup.com.br/", "servidor guardado");
            t.True(store.Save(Array.Empty<WatchToken>()), "lista vazia grava");
            t.False(File.Exists(path), "lista vazia apaga o arquivo");
            File.WriteAllBytes(path, new byte[] { 1, 2, 3, 4 });
            t.Eq(new WatchTokenStore(path).Load().Count, 0, "arquivo estragado = vazio (sem excecao)");
        }
        finally
        {
            try { File.Delete(path); } catch { /* ignora */ }
        }
    }

    private static void Protocolo(T t)
    {
        t.Group("Vigia: sair com motivo (aditivo)");
        t.Eq(Json.Serialize(new ExitRequest { BootId = "b" }), """{"boot_id":"b"}""", "sair de sempre: corpo igual ao antigo");
        t.Eq(Json.Serialize(new ExitRequest { BootId = "b", Motivo = DisconnectWatchRules.ExitReason }),
            """{"boot_id":"b","motivo":"desconectado"}""", "desconectar: campo novo motivo");
        t.Eq(Json.Deserialize<ExitRequest>("""{"boot_id":"b","motivo":"desconectado"}""")!.Motivo, "desconectado", "le o motivo");
    }

    // ------------------------------------------------------------------ agente contra um site falso (127.0.0.1)

    private static bool WaitFor(Func<bool> cond, int ms = 10000)
    {
        var sw = System.Diagnostics.Stopwatch.StartNew();
        while (sw.ElapsedMilliseconds < ms)
        {
            if (cond()) return true;
            Thread.Sleep(50);
        }
        return cond();
    }

    private const string Banned777 = """{"ok":false,"error":"banned","message":"Banido.","ban":{"id":777,"reason":"HACKER"}}""";
    private const string Banned778 = """{"ok":false,"error":"banned","message":"Banido.","ban":{"id":778,"reason":"HACKER"}}""";
    private const string BannedMaquina779 = """{"ok":false,"error":"banned","message":"Banido.","ban":{"id":779,"reason":"HACKER","escopo":"maquina"}}""";
    private const string Revoked = """{"ok":false,"error":"revoked","message":"Token revogado."}""";
    private const string PolicyOk = """{"ok":true}""";

    private static void AgenteContraSiteFalso(T t)
    {
        t.Group("Vigia: desconectar e ser banido depois mostra a tela de ban");
        var oldBans = BanStore.FilePath;
        var bans = Path.Combine(Path.GetTempPath(), "hidra-r22-bans-" + Guid.NewGuid().ToString("N") + ".json");
        BanStore.FilePath = bans;
        var devicePath = Path.Combine(Path.GetTempPath(), "hidra-r22-dev-" + Guid.NewGuid().ToString("N") + ".dat");
        var watchPath = Path.Combine(Path.GetTempPath(), "hidra-r22-vig-" + Guid.NewGuid().ToString("N") + ".dat");
        using var site = new FakeSite();
        var tokA = Tok('a');
        var modeA = "ok";
        site.Handler = (method, path, bearer, body) =>
        {
            if (path.StartsWith("/api/ac/sair")) return (200, """{"ok":true}""");
            if (path.StartsWith("/api/ac/politica") && bearer == tokA)
                return Volatile.Read(ref modeA) switch
                {
                    "ban" => (403, Banned777),
                    "ban2" => (403, Banned778),
                    "revoked" => (401, Revoked),
                    "proxy" => (403, "<html>cloudflare</html>"),
                    _ => (200, PolicyOk),
                };
            return (503, """{"ok":false,"error":"x"}""");
        };
        try
        {
            var store = new TokenStore(devicePath);
            store.Save(new DeviceRecord { Server = site.Base.ToString(), Token = tokA, PlayerName = "Jogador", SavedAt = "2026-12-04T12:00:00Z" });
            var watch = new WatchTokenStore(watchPath);
            var api = new ApiClient(site.Base, "1.0.0");
            using var agent = new Agent(api, store, manageAutostart: false, watchStore: watch) { TestWatchEvery = TimeSpan.FromMilliseconds(150) };
            var locks = new ConcurrentQueue<BanInfo>();
            agent.BanLockRequested += b => locks.Enqueue(b);
            t.True(agent.HasToken, "comeca pareado");
            t.Eq(agent.WatchCount, 0, "sem vigia antes de desconectar");

            Volatile.Write(ref modeA, "proxy");
            t.True(agent.ForgetDeviceAsync().Wait(15000), "desconectar termina");
            t.False(agent.HasToken, "token principal apagado");
            t.True(api.Token is null, "cliente sem token principal");
            t.Eq(agent.WatchCount, 1, "token guardado na lista de vigia");
            t.True(File.Exists(watchPath), "vigia.dat gravado");
            t.Eq(new WatchTokenStore(watchPath).Load().Single().Token, tokA, "vigia.dat tem o token do PC desconectado");
            var sair = site.Seen.FirstOrDefault(s => s.Path.StartsWith("/api/ac/sair"));
            t.True(sair.Path is not null, "avisou o site (POST /api/ac/sair)");
            t.Eq(sair.Bearer, tokA, "sair com o token do PC");
            t.True(sair.Body?.Contains("\"motivo\":\"desconectado\"") == true, "sair leva motivo=desconectado");
            t.True(sair.Body?.Contains("\"boot_id\"") == true, "sair leva o boot_id de sempre");
            t.True(WaitFor(() => site.Seen.Count(s => s.Path.StartsWith("/api/ac/politica")) >= 2), "vigia consulta a politica com o token guardado");
            t.Eq(agent.Snapshot().Phase, AgentPhase.NeedCode, "403 de proxy (HTML) nao bane");
            t.Eq(agent.WatchCount, 1, "403 de proxy nao tira o token");

            Volatile.Write(ref modeA, "ban");
            t.True(WaitFor(() => agent.Snapshot().Phase == AgentPhase.Banned), "ban depois de desconectar: tela de banido");
            t.True(agent.BannedByWatch, "ban veio do vigia");
            t.True(agent.Snapshot().Message?.Contains("HACKER") == true, "texto do ban com o motivo (BanText)");
            t.True(WaitFor(() => locks.Count == 1, 3000), "trava pedida uma vez");
            t.Eq(locks.TryPeek(out var first) ? first.Id : null, 777L, "trava com o id do ban");
            t.True(api.Token is null, "vigia nao troca o token principal");

            Volatile.Write(ref modeA, "ok");
            t.True(WaitFor(() => agent.Snapshot().Phase == AgentPhase.NeedCode), "ban retirado sem token principal: volta para a tela de codigo");
            t.False(agent.BannedByWatch, "ban do vigia acabou");
            t.Eq(agent.WatchCount, 1, "200 nao tira o token da lista");

            Volatile.Write(ref modeA, "ban");
            t.True(WaitFor(() => agent.Snapshot().Phase == AgentPhase.Banned), "banido de novo: tela de banido de novo");
            Thread.Sleep(400);
            t.Eq(locks.Count, 1, "mesmo ban.id: nao trava de novo");
            Volatile.Write(ref modeA, "ok");
            t.True(WaitFor(() => agent.Snapshot().Phase == AgentPhase.NeedCode), "liberado de novo");
            Volatile.Write(ref modeA, "ban2");
            t.True(WaitFor(() => agent.Snapshot().Phase == AgentPhase.Banned), "outro ban.id: banido");
            Thread.Sleep(400);
            t.Eq(locks.Count, 1, "outro id dentro de 10 min: sem trava nova (regra antiga continua)");

            Volatile.Write(ref modeA, "revoked");
            t.True(WaitFor(() => agent.WatchCount == 0), "401 revoked tira o token da lista");
            t.True(WaitFor(() => agent.Snapshot().Phase == AgentPhase.NeedCode), "401 no ban do vigia: libera para a tela de codigo");
            t.True(WaitFor(() => !File.Exists(watchPath)), "lista vazia apaga o vigia.dat");
            var before = site.Seen.Count;
            Thread.Sleep(500);
            t.Eq(site.Seen.Count, before, "sem token de vigia: nada mais vai para o site");
        }
        finally
        {
            BanStore.FilePath = oldBans;
            foreach (var p in new[] { devicePath, watchPath, bans })
                try { File.Delete(p); } catch { /* ignora */ }
        }
    }

    private static void ParearDeNovoNaoApaga(T t)
    {
        t.Group("Vigia: parear de novo nao apaga a lista");
        var oldBans = BanStore.FilePath;
        var bans = Path.Combine(Path.GetTempPath(), "hidra-r22b-bans-" + Guid.NewGuid().ToString("N") + ".json");
        BanStore.FilePath = bans;
        var devicePath = Path.Combine(Path.GetTempPath(), "hidra-r22b-dev-" + Guid.NewGuid().ToString("N") + ".dat");
        var watchPath = Path.Combine(Path.GetTempPath(), "hidra-r22b-vig-" + Guid.NewGuid().ToString("N") + ".dat");
        using var site = new FakeSite();
        var tokA = Tok('a');
        var tokB = Tok('b');
        var modeA = "ok";
        site.Handler = (method, path, bearer, body) =>
        {
            if (path.StartsWith("/api/ac/parear"))
                return (200, "{\"ok\":true,\"token\":\"" + tokB + "\",\"player\":{\"name\":\"Outra conta\",\"discord_id\":\"2\"}}");
            if (path.StartsWith("/api/ac/politica") && bearer == tokA)
                return Volatile.Read(ref modeA) switch
                {
                    "ban" => (403, Banned777),
                    "maquina" => (403, BannedMaquina779),
                    _ => (200, PolicyOk),
                };
            if (path.StartsWith("/api/ac/politica") && bearer == tokB) return (200, PolicyOk);
            return (503, """{"ok":false,"error":"x"}""");
        };
        try
        {
            var watch = new WatchTokenStore(watchPath);
            watch.Save(new[] { W(tokA, site.Base.ToString()), W(Tok('9'), "https://outro.servidor/") });
            var api = new ApiClient(site.Base, "1.0.0");
            using var agent = new Agent(api, new TokenStore(devicePath), manageAutostart: false, watchStore: watch) { TestWatchEvery = TimeSpan.FromMilliseconds(150) };
            var locks = new ConcurrentQueue<BanInfo>();
            agent.BanLockRequested += b => locks.Enqueue(b);
            t.False(agent.HasToken, "abre sem token principal");
            t.Eq(agent.WatchCount, 1, "so conta o token deste servidor");
            agent.StartWatch();
            t.True(WaitFor(() => site.Seen.Any(s => s.Bearer == tokA)), "vigia roda logo ao abrir (sem token principal)");
            t.False(site.Seen.Any(s => s.Bearer == Tok('9')), "token de outro servidor nunca vai para este site");

            var err = agent.PairAsync("ABCD2345").Result;
            t.True(err is null, "pareou com outra conta");
            t.True(agent.HasToken, "tem token principal novo");
            t.Eq(api.Token, tokB, "token principal = o novo");
            t.Eq(agent.WatchCount, 1, "parear de novo NAO apaga a lista de vigia");
            t.Eq(new WatchTokenStore(watchPath).Load().Count, 2, "vigia.dat continua igual no disco");

            // Fechamento do ramo (1.14.0): PC compartilhado. A conta ANTIGA banida nao derruba a conta B pareada agora:
            // sem Stop, sem tela de ban, sem trava — so o aviso WATCH_TOKEN_BANNED para a staff.
            var faseAntes = agent.Snapshot().Phase; // o teste nao chama Start() (quem chama e a tela)
            Volatile.Write(ref modeA, "ban");
            t.True(WaitFor(() => agent.WatchNotices == 1), "conta antiga banida: o vigia viu o 403 e guardou o aviso");
            Thread.Sleep(600); // varias rodadas do vigia (150 ms) depois do 403
            t.Eq(agent.Snapshot().Phase, faseAntes, "conta B pareada: fase nao muda (nao e banida pelo ban da conta A)");
            t.False(agent.Snapshot().Phase == AgentPhase.Banned, "conta B nao vai para a tela de ban");
            t.False(agent.BannedByWatch, "nada de ban pelo vigia com token principal valido");
            t.Eq(locks.Count, 0, "conta B NAO e travada (mouse e teclado livres)");
            t.Eq(agent.WatchNotices, 1, "um aviso so por token + ban.id (sem repetir a cada 30 s)");
            t.Eq(api.Token, tokB, "token principal nao mudou");
            t.True(agent.HasToken, "continua pareado");

            // Site diz que o ban e da MAQUINA (campo novo, aditivo): ai o PC trava mesmo com outra conta pareada.
            Volatile.Write(ref modeA, "maquina");
            t.True(WaitFor(() => agent.Snapshot().Phase == AgentPhase.Banned), "ban.escopo = maquina: tela de ban");
            t.True(agent.BannedByWatch, "ban veio do vigia");
            t.Eq(api.Token, tokB, "token principal nao mudou");
            t.True(WaitFor(() => locks.Count == 1, 3000), "trava pedida (vigia com escopo maquina, nao o pareamento)");
            t.False(site.Seen.Any(s => s.Path.StartsWith("/api/ac/parear") && s.Bearer is not null), "pareamento sem token (como antes)");
        }
        finally
        {
            BanStore.FilePath = oldBans;
            foreach (var p in new[] { devicePath, watchPath, bans })
                try { File.Delete(p); } catch { /* ignora */ }
        }
    }

    /// <summary>Site minimo em 127.0.0.1 (TcpListener, uma resposta por conexao). Guarda o que recebeu.</summary>
    private sealed class FakeSite : IDisposable
    {
        private readonly TcpListener _listener;
        private readonly CancellationTokenSource _cts = new();
        public Uri Base { get; }
        public Func<string, string, string?, string, (int Status, string Json)> Handler { get; set; } = (_, _, _, _) => (503, "{}");
        public ConcurrentQueue<(string Method, string Path, string? Bearer, string? Body)> Seen { get; } = new();

        public FakeSite()
        {
            _listener = new TcpListener(IPAddress.Loopback, 0);
            _listener.Start();
            Base = new Uri($"http://127.0.0.1:{((IPEndPoint)_listener.LocalEndpoint).Port}/");
            _ = Task.Run(AcceptLoop);
        }

        private async Task AcceptLoop()
        {
            while (!_cts.IsCancellationRequested)
            {
                TcpClient c;
                try { c = await _listener.AcceptTcpClientAsync(_cts.Token); }
                catch { return; }
                _ = Task.Run(() => Serve(c));
            }
        }

        private async Task Serve(TcpClient c)
        {
            using (c)
            {
                try
                {
                    var s = c.GetStream();
                    var buf = new byte[8192];
                    var data = new List<byte>();
                    var headerEnd = -1;
                    while (headerEnd < 0)
                    {
                        var n = await s.ReadAsync(buf, _cts.Token);
                        if (n == 0) return;
                        data.AddRange(buf.Take(n));
                        headerEnd = IndexOf(data, "\r\n\r\n"u8.ToArray());
                    }
                    var head = Encoding.ASCII.GetString(data.Take(headerEnd).ToArray());
                    var lines = head.Split("\r\n");
                    var parts = lines[0].Split(' ');
                    string? bearer = null;
                    var len = 0;
                    foreach (var line in lines.Skip(1))
                    {
                        var i = line.IndexOf(':');
                        if (i < 0) continue;
                        var k = line[..i].Trim();
                        var v = line[(i + 1)..].Trim();
                        if (k.Equals("Authorization", StringComparison.OrdinalIgnoreCase) && v.StartsWith("Bearer ")) bearer = v[7..];
                        if (k.Equals("Content-Length", StringComparison.OrdinalIgnoreCase)) len = int.Parse(v);
                    }
                    var body = data.Skip(headerEnd + 4).ToList();
                    while (body.Count < len)
                    {
                        var n = await s.ReadAsync(buf, _cts.Token);
                        if (n == 0) break;
                        body.AddRange(buf.Take(n));
                    }
                    var bodyText = Encoding.UTF8.GetString(body.ToArray());
                    Seen.Enqueue((parts[0], parts[1], bearer, bodyText));
                    var (status, json) = Handler(parts[0], parts[1], bearer, bodyText);
                    var payload = Encoding.UTF8.GetBytes(json);
                    var resp = Encoding.ASCII.GetBytes(
                        $"HTTP/1.1 {status} X\r\nContent-Type: application/json\r\nContent-Length: {payload.Length}\r\nConnection: close\r\n\r\n");
                    await s.WriteAsync(resp, _cts.Token);
                    await s.WriteAsync(payload, _cts.Token);
                }
                catch
                {
                    // conexao caiu / teste acabou
                }
            }
        }

        private static int IndexOf(List<byte> hay, byte[] needle)
        {
            for (var i = 0; i + needle.Length <= hay.Count; i++)
            {
                var ok = true;
                for (var j = 0; j < needle.Length && ok; j++) ok = hay[i + j] == needle[j];
                if (ok) return i;
            }
            return -1;
        }

        public void Dispose()
        {
            _cts.Cancel();
            try { _listener.Stop(); } catch { /* ignora */ }
        }
    }
}
