using System.Diagnostics;
using System.Drawing;
using HidraAC.Core;
using HidraAC.UI;

/// <summary>
/// `dotnet run --project tests/HidraAC.Tests -- --ban-smoke`: liga a trava em modo previa (sem BlockInput/hook/
/// ClipCursor) em 2 janelas fora da tela por 3 s e confere que ela se solta sozinha e fecha as janelas.
/// </summary>
internal static class BanSmoke
{
    public static int Run()
    {
        var done = false;
        var sw = Stopwatch.StartNew();
        var thread = new Thread(() =>
        {
            using var ctx = new ApplicationContext();
            BanLock.Start(new BanInfo { Id = 1, Reason = "TESTE" }, preview: true, seconds: 3,
                onDone: () => { done = true; ctx.ExitThread(); },
                boundsForTest: new[] { new Rectangle(-9000, -9000, 800, 450), new Rectangle(-9000, -8000, 640, 480) });
            var guard = new System.Windows.Forms.Timer { Interval = 10000 };
            guard.Tick += (_, _) => ctx.ExitThread();
            guard.Start();
            Application.Run(ctx);
        });
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
        thread.Join();
        var ok = done && !BanLock.Active && sw.Elapsed < TimeSpan.FromSeconds(6);
        Console.WriteLine($"trava liberou={done} ativa={BanLock.Active} em {sw.Elapsed.TotalSeconds:0.0} s");
        Console.WriteLine(ok ? "ban-smoke OK" : "ban-smoke FALHOU");
        return ok ? 0 : 1;
    }
}
