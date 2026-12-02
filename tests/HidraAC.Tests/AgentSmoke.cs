using HidraAC;
using HidraAC.Net;
using HidraAC.Platform;

/// <summary>
/// `dotnet run --project tests/HidraAC.Tests -- --agent-smoke`: liga o agente com um token falso apontado para
/// 127.0.0.1:1 (porta fechada, sem servidor) por alguns segundos e confere que os lacos rodam sem derrubar nada.
/// </summary>
internal static class AgentSmoke
{
    public static int Run()
    {
        var file = Path.Combine(Path.GetTempPath(), "hidra-smoke-" + Guid.NewGuid() + ".dat");
        var server = new Uri("http://127.0.0.1:1/");
        var store = new TokenStore(file);
        store.Save(new DeviceRecord { Server = server.ToString(), Token = new string('a', 64), PlayerName = "smoke" });
        try
        {
            using var agent = new Agent(new ApiClient(server, "1.0.0"), store, manageAutostart: false);
            var updates = 0;
            agent.StatusChanged += _ => Interlocked.Increment(ref updates);
            agent.Start();
            Thread.Sleep(TimeSpan.FromSeconds(12));
            var s = agent.Snapshot();
            agent.Stop();
            Console.WriteLine($"fase={s.Phase} estado={s.State} conectado={s.Connected} servicos={s.Services.Count} atualizacoes={updates}");
            var ok = s.Phase == AgentPhase.Running && s.State != "parado" && !s.Connected && s.Services.Count == 8;
            Console.WriteLine(ok ? "agent-smoke OK" : "agent-smoke FALHOU");
            return ok ? 0 : 1;
        }
        finally
        {
            store.Delete();
        }
    }
}
