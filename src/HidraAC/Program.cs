using HidraAC.Core;
using HidraAC.Net;
using HidraAC.Platform;
using HidraAC.UI;

namespace HidraAC;

internal static class Program
{
    private const string MutexName = @"Local\HidraAC-SingleInstance";
    internal const string ShowEventName = @"Local\HidraAC-Show";

    [STAThread]
    private static int Main(string[] args)
    {
        var opts = CliOptions.Parse(args);
        Log.Init();

        if (opts.SelfTest)
        {
            try { return SelfTest.Run(); }
            catch (Exception ex)
            {
                Log.Error("selftest falhou", ex);
                Console.Error.WriteLine("selftest falhou: " + ex);
                return 1;
            }
        }

        ApplicationConfiguration.Initialize();

        if (!ServerUrl.TryParse(opts.Server ?? ServerUrl.Default, out var baseUri, out var err))
        {
            MessageBox.Show(err, "Hidra AC", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 2;
        }

        using var mutex = new Mutex(true, MutexName, out var createdNew);
        if (!createdNew)
        {
            // Ja tem um aberto: pede para ele aparecer e sai.
            try
            {
                using var ev = EventWaitHandle.OpenExisting(ShowEventName);
                ev.Set();
            }
            catch
            {
                MessageBox.Show("O Hidra AC já está aberto. Procure o ícone perto do relógio.", "Hidra AC",
                    MessageBoxButtons.OK, MessageBoxIcon.Information);
            }
            return 0;
        }

        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
        Application.ThreadException += (_, e) => Log.Error("erro na tela", e.Exception);
        AppDomain.CurrentDomain.UnhandledException += (_, e) => Log.Error("erro fatal", e.ExceptionObject as Exception);
        TaskScheduler.UnobservedTaskException += (_, e) =>
        {
            Log.Warn("tarefa com erro", e.Exception);
            e.SetObserved();
        };

        var api = new ApiClient(baseUri!, SystemProbe.AppVersion);
        using var agent = new Agent(api, new TokenStore());
        using var ctx = new TrayContext(agent);
        Application.Run(ctx);
        GC.KeepAlive(mutex);
        return 0;
    }
}
