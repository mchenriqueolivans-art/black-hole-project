using HidraAC;
using HidraAC.Net;
using HidraAC.Platform;
using HidraAC.UI;

/// <summary>
/// `dotnet run --project tests/HidraAC.Tests -- --tray-smoke`: abre o TrayContext com um token falso num arquivo
/// temporario (nunca o device.dat de verdade) e confere que a janela NAO aparece; sem token, ela aparece.
/// </summary>
internal static class TraySmoke
{
    public static int Run()
    {
        var withToken = Visible(true);
        var withoutToken = Visible(false);
        Console.WriteLine($"janela visivel: pareado={withToken} sem token={withoutToken}");
        var ok = !withToken && withoutToken;
        Console.WriteLine(ok ? "tray-smoke OK" : "tray-smoke FALHOU");
        return ok ? 0 : 1;
    }

    private static bool Visible(bool paired)
    {
        var visible = false;
        var thread = new Thread(() =>
        {
            Application.EnableVisualStyles();
            var file = Path.Combine(Path.GetTempPath(), "hidra-tray-" + Guid.NewGuid() + ".dat");
            var server = new Uri("http://127.0.0.1:1/");
            var store = new TokenStore(file);
            if (paired) store.Save(new DeviceRecord { Server = server.ToString(), Token = new string('b', 64), PlayerName = "tray" });
            try
            {
                using var agent = new Agent(new ApiClient(server, "1.0.0"), store, manageAutostart: false);
                using var ctx = new TrayContext(agent);
                var timer = new System.Windows.Forms.Timer { Interval = 2500 };
                timer.Tick += (_, _) =>
                {
                    timer.Stop();
                    visible = ctx.Window.Visible;
                    agent.Stop();
                    ctx.ExitThread();
                };
                timer.Start();
                Application.Run(ctx);
            }
            finally
            {
                store.Delete();
            }
        });
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
        thread.Join();
        return visible;
    }
}
