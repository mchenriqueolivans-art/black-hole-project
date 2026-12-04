using HidraAC;
using HidraAC.Net;
using HidraAC.Platform;
using HidraAC.UI;

/// <summary>
/// `dotnet run --project tests/HidraAC.Tests -- --splash-smoke`: abre o TrayContext SEM token (arquivo temporario,
/// nunca o device.dat de verdade, sem autostart) com a abertura ligada e confere: a abertura chega a tela (quadros
/// do UpdateLayeredWindow), a janela do app so aparece no fim dela, e depois nao sobra janela da abertura.
/// Mostra a logo de verdade na tela por ~2,5 s.
/// </summary>
internal static class SplashSmoke
{
    public static int Run()
    {
        int framesEarly = 0, framesEnd = 0;
        bool visibleEarly = true, visibleEnd = false, splashLeft = true;
        var thread = new Thread(() =>
        {
            Application.EnableVisualStyles();
            var file = Path.Combine(Path.GetTempPath(), "hidra-splash-" + Guid.NewGuid() + ".dat");
            var store = new TokenStore(file);
            try
            {
                using var agent = new Agent(new ApiClient(new Uri("http://127.0.0.1:1/"), "1.0.0"), store, manageAutostart: false);
                using var ctx = new TrayContext(agent, intro: true);
                var early = new System.Windows.Forms.Timer { Interval = 900 };
                early.Tick += (_, _) =>
                {
                    early.Stop();
                    framesEarly = SplashWindow.FramesShown;
                    visibleEarly = ctx.Window.Visible;
                };
                var end = new System.Windows.Forms.Timer { Interval = 3600 };
                end.Tick += (_, _) =>
                {
                    end.Stop();
                    framesEnd = SplashWindow.FramesShown;
                    visibleEnd = ctx.Window.Visible;
                    splashLeft = Application.OpenForms.OfType<SplashWindow>().Any();
                    agent.Stop();
                    ctx.ExitThread();
                };
                early.Start();
                end.Start();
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

        Console.WriteLine($"quadros: 0,9 s={framesEarly} fim={framesEnd}; janela: 0,9 s={visibleEarly} fim={visibleEnd}; abertura sobrando={splashLeft}");
        if (framesEnd == 0)
        {
            // jogo/tela cheia/tela bloqueada: a abertura nao toca e a janela tem que aparecer na hora
            var ok0 = visibleEarly && visibleEnd && !splashLeft;
            Console.WriteLine(ok0 ? "splash-smoke OK (abertura pulada por tela cheia/bloqueio; janela na hora)" : "splash-smoke FALHOU");
            return ok0 ? 0 : 1;
        }
        var ok = framesEarly > 10 && !visibleEarly && visibleEnd && !splashLeft;
        Console.WriteLine(ok ? "splash-smoke OK" : "splash-smoke FALHOU");
        return ok ? 0 : 1;
    }
}
