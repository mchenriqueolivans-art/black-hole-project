using System.Drawing;
using HidraAC;
using HidraAC.Core;
using HidraAC.Net;
using HidraAC.Platform;
using HidraAC.UI;

/// <summary>
/// `dotnet run --project tests/HidraAC.Tests -- --ui-stress`: abre/fecha/mostra/esconde a janela 200x, troca o estado
/// (Protegido, Sem conexao, Banido, codigo, precisa de admin), troca a escala 100/125/150/200% (como mudanca de DPI) e
/// forca redesenho e GC (para pegar fonte descartada em uso). Passa so com zero excecoes.
/// </summary>
internal static class UiStress
{
    public static int Run(int rounds = 200)
    {
        var failures = new List<string>();
        var thread = new Thread(() =>
        {
            Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
            Application.ThreadException += (_, e) => failures.Add("ThreadException: " + e.Exception.GetType().Name + ": " + e.Exception.Message);
            Application.EnableVisualStyles();

            var store = new TokenStore(Path.Combine(Path.GetTempPath(), "hidra-stress-" + Guid.NewGuid() + ".dat"));
            using var agent = new Agent(new ApiClient(new Uri("http://127.0.0.1:1/"), "1.0.0"), store, manageAutostart: false);
            var ok = ServiceDefaults.RequiredNames.Select(n => new ServiceState(n, n, true, true, "auto")).ToList();
            var states = new[]
            {
                new AgentStatus(AgentPhase.Running, "Jogador", true, true, AgentStates.Protected, "Super Hero", ok, null, true, true, true, DateTime.UtcNow),
                new AgentStatus(AgentPhase.Running, "Jogador", false, true, AgentStates.Protected, null, ok, null, true),
                new AgentStatus(AgentPhase.Banned, "Jogador", true, true, AgentStates.Alert, null, ok, "Motivo: HACKER.", true),
                new AgentStatus(AgentPhase.NeedCode, null, false, false, AgentStates.Stopped, null, ok, "Código inválido.", true),
                new AgentStatus(AgentPhase.Running, "Jogador", true, true, AgentStates.Alert, null, ok, null, false),
            };
            var scales = new[] { 1f, 1.25f, 1.5f, 2f };

            MainForm? form = null;
            try
            {
                for (var i = 0; i < rounds; i++)
                {
                    if (form is null || i % 25 == 0)
                    {
                        // abre/fecha de verdade (fecha a anterior)
                        form?.CloseForReal();
                        form?.Dispose();
                        form = new MainForm(agent) { StartPosition = FormStartPosition.Manual, Location = new Point(-7000, -7000), ShowInTaskbar = false };
                    }
                    form.Show();
                    form.ApplyStatus(states[i % states.Length]);
                    Application.DoEvents();
                    form.ApplyPreviewScale(scales[i % scales.Length]); // como uma mudanca de DPI: fontes trocadas
                    form.Refresh();
                    if (i % 5 == 0)
                    {
                        using var bmp = form.RenderPreview();
                    }
                    form.Hide();
                    Application.DoEvents();
                    if (i % 20 == 0)
                    {
                        // fontes antigas trocadas viram lixo: se algum controle ainda usasse uma, o GC a finalizaria e quebraria aqui
                        GC.Collect();
                        GC.WaitForPendingFinalizers();
                        GC.Collect();
                        form.Show();
                        form.Refresh();
                        Application.DoEvents();
                        form.Hide();
                    }
                }
                form?.CloseForReal();
                form?.Dispose();
                Application.DoEvents();
            }
            catch (Exception ex)
            {
                failures.Add(ex.GetType().Name + ": " + ex.Message);
            }
            finally
            {
                store.Delete();
            }
        });
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
        thread.Join();
        var uiErrors = UiErrors.Count;
        Console.WriteLine($"ui-stress: {rounds} rodadas, excecoes={failures.Count}, erros de desenho={uiErrors}, fontes no cache={FontCache.Count}");
        foreach (var f in failures.Take(5)) Console.WriteLine("  " + f);
        var pass = failures.Count == 0 && uiErrors == 0;
        Console.WriteLine(pass ? "ui-stress OK" : "ui-stress FALHOU");
        return pass ? 0 : 1;
    }
}
