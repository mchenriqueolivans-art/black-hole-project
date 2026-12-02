using System.Drawing;
using System.Drawing.Imaging;
using HidraAC;
using HidraAC.Core;
using HidraAC.Net;
using HidraAC.Platform;
using HidraAC.UI;

/// <summary>
/// `dotnet run --project tests/HidraAC.Tests -- --ui-preview &lt;pasta&gt;`: desenha as telas em PNG
/// (codigo, protegido, atencao, banido) sem rede e sem bandeja, para conferir o layout.
/// </summary>
internal static class UiPreview
{
    [STAThread]
    public static int Render(string dir)
    {
        Directory.CreateDirectory(dir);
        var thread = new Thread(() =>
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            var store = new TokenStore(Path.Combine(Path.GetTempPath(), "hidra-preview-" + Guid.NewGuid() + ".dat"));
            using var agent = new Agent(new ApiClient(new Uri("http://127.0.0.1:1/"), "1.0.0"), store, manageAutostart: false);
            using var form = new MainForm(agent);
            form.StartPosition = FormStartPosition.Manual;
            form.Location = new Point(-4000, -4000);
            form.ShowInTaskbar = false;
            form.Show();
            Application.DoEvents();

            var services = ServiceDefaults.RequiredNames.Select((n, i) =>
                new ServiceState(n, n, true, i != 4 && i != 7, i == 4 || i == 7 ? "disabled" : "auto")).ToList();

            Save(form, dir, "1-codigo.png");
            form.ApplyStatus(new AgentStatus(AgentPhase.Running, "Fulano#1234", true, true, AgentStates.Protected,
                "Super Hero", services.Select(s => s with { Running = true, Start = "auto" }).ToList(), null, true));
            Save(form, dir, "2-protegido.png");
            form.ApplyStatus(new AgentStatus(AgentPhase.Running, "Fulano#1234", true, true, AgentStates.Alert,
                null, services, null, false));
            Save(form, dir, "3-atencao.png");
            form.ApplyStatus(new AgentStatus(AgentPhase.Banned, "Fulano#1234", true, true, AgentStates.Alert,
                null, services, "Esta conta ou este PC está banido dos campeonatos.", true));
            Save(form, dir, "4-banido.png");
            form.ApplyStatus(new AgentStatus(AgentPhase.Running, "Fulano#1234", true, true, AgentStates.Protected,
                "Super Hero", services.Select(s => s with { Running = true, Start = "auto" }).ToList(), null, true, AutoFixActive: true));
            Save(form, dir, "5-automatico.png");
        });
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
        thread.Join();
        Console.WriteLine("telas salvas em " + dir);
        return 0;
    }

    private static void Save(Form form, string dir, string name)
    {
        Application.DoEvents();
        using var bmp = new Bitmap(form.Width, form.Height);
        form.DrawToBitmap(bmp, new Rectangle(Point.Empty, form.Size));
        bmp.Save(Path.Combine(dir, name), ImageFormat.Png);
    }
}
