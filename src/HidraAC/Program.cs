using HidraAC.Core;
using HidraAC.Net;
using HidraAC.Platform;
using HidraAC.UI;

// Todo DllImport carrega a DLL so de System32 (nunca uma DLL plantada ao lado do exe ou na pasta atual).
[assembly: System.Runtime.InteropServices.DefaultDllImportSearchPaths(System.Runtime.InteropServices.DllImportSearchPath.System32)]

namespace HidraAC;

internal static class Program
{
    private const string MutexName = @"Local\HidraAC-SingleInstance";
    internal const string ShowEventName = @"Local\HidraAC-Show";

    [STAThread]
    private static int Main(string[] args)
    {
        var opts = CliOptions.Parse(args);
        // %ProgramData%\HidraAC so e criada elevada (dono Administradores); antes de elevar o log vai para %LOCALAPPDATA%.
        Log.Init(DataDirGuard.LogDir());
        DataDirGuard.FlushPendingLog(); // aviso da quarentena da pasta de dados (aconteceu antes do log abrir)
        // Elevado (inclusive o --guard da tarefa) com profiler/startup hook do .NET no ambiente: reabre sem eles e sai.
        if (RuntimeEnvGuard.Enforce(args) is { } envExit) return envExit;

        // Antes de qualquer janela: erro na tela so loga e segue (a caixa "excecao sem tratamento" do .NET nunca aparece).
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
        Application.ThreadException += (_, e) => UiErrors.Report("ThreadException", e.Exception);
        AppDomain.CurrentDomain.UnhandledException += (_, e) => Log.Error("erro fatal", e.ExceptionObject as Exception);
        TaskScheduler.UnobservedTaskException += (_, e) =>
        {
            Log.Warn("tarefa com erro", e.Exception);
            e.SetObserved();
        };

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

        if (opts.Guard) return Guard.Run(args); // sem janela, sem elevar: so confere e sai

        ApplicationConfiguration.Initialize();

        if (opts.BanPreview)
        {
            // Previa da trava: 8 s, sem BlockInput/ClipCursor/hook (Esc fecha).
            using var previewCtx = new ApplicationContext();
            BanLock.Start(new BanInfo { Id = 0, Reason = "HACKER" }, preview: true, seconds: 8, onDone: () => previewCtx.ExitThread());
            Application.Run(previewCtx);
            return 0;
        }

        // Sempre como administrador: se nao estiver elevado, relanca com UAC (uma vez so, marcado com --elevado).
        switch (Elevation.Decide(SystemProbe.IsAdmin(), opts.SelfTest, BuildInfo.TestManifest, opts.Elevated))
        {
            case ElevationDecision.Relaunch:
                return Relaunch(args);
            case ElevationDecision.ContinueWithoutAdmin:
                Log.Warn("continua sem admin depois de --elevado");
                break;
        }

        if (!ServerUrl.TryParse(opts.Server ?? ServerUrl.Default, out var baseUri, out var err))
        {
            MessageBox.Show(err, "Hidra AC", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 2;
        }

        // Atualizacao automatica (1.16.0): o Hidra antigo abriu este exe novo e esta fechando; espera ele soltar o
        // "ja estou aberto" e o exe de Arquivos de Programas (ate 2 min) antes de seguir e se instalar.
        if (opts.WaitPid > 0) Updater.WaitForExit(opts.WaitPid, TimeSpan.FromSeconds(120));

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

        // Primeira execucao elevada: vai para %ProgramFiles%\HidraAC e relanca de la (tarefas apontam para la).
        if (Installer.Run(args, mutex) is { } installed) return installed;
        Updater.CleanStagingLater(); // exe baixado pela atualizacao automatica ja nao serve

        // Protecoes do proprio processo e da pasta de dados (so com admin: o app real sempre roda elevado;
        // o build de teste sem admin continua podendo ser fechado pelo usuario).
        if (SystemProbe.IsAdmin())
        {
            SelfProtection.ProtectProcess();
            SelfProtection.ProtectDataDir();
        }

        var api = new ApiClient(baseUri!, SystemProbe.AppVersion);
        using var agent = new Agent(api, new TokenStore());
        using var ctx = new TrayContext(agent, intro: true);
        Application.Run(ctx);
        GC.KeepAlive(mutex);
        return 0;
    }

    private static int Relaunch(string[] args)
    {
        try
        {
            var psi = new System.Diagnostics.ProcessStartInfo(Environment.ProcessPath ?? Application.ExecutablePath)
            {
                UseShellExecute = true,
                Verb = "runas",
                Arguments = Elevation.JoinCommandLine(Elevation.RelaunchArgs(args)),
            };
            System.Diagnostics.Process.Start(psi);
            Log.Info("relancado pedindo administrador");
            return 0;
        }
        catch (System.ComponentModel.Win32Exception ex) when (ex.NativeErrorCode == 1223)
        {
            Log.Warn("UAC recusado");
            MessageBox.Show("O Hidra AC precisa de permissão de administrador para proteger a partida.", "Hidra AC",
                MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return 3;
        }
        catch (Exception ex)
        {
            Log.Error("nao deu para relancar como administrador", ex);
            MessageBox.Show("O Hidra AC precisa de permissão de administrador para proteger a partida.", "Hidra AC",
                MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return 3;
        }
    }
}

/// <summary>Como o exe foi compilado.</summary>
internal static class BuildInfo
{
#if HIDRA_TEST_MANIFEST
    /// <summary>Build de teste (asInvoker, -p:HidraTestManifest=true): nao pede administrador.</summary>
    public const bool TestManifest = true;
#else
    public const bool TestManifest = false;
#endif

#if HIDRA_SINGLE_FILE
    /// <summary>Exe unico publicado (-p:PublishSingleFile=true liga HIDRA_SINGLE_FILE). Nunca decidido por arquivo no disco.</summary>
    public const bool SingleFile = true;
#else
    public const bool SingleFile = false;
#endif
}
