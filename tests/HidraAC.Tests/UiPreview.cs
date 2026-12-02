using System.Drawing;
using System.Drawing.Imaging;
using HidraAC;
using HidraAC.Core;
using HidraAC.Net;
using HidraAC.Platform;
using HidraAC.UI;

/// <summary>
/// `dotnet run --project tests/HidraAC.Tests -- --ui-preview &lt;pasta&gt;`: desenha em PNG todas as telas/estados
/// (100% e 200%), a trava de banimento em 16:9, 21:9, 16:10 e 4:3 e a folha de icones. Sem rede, sem bandeja.
/// </summary>
internal static class UiPreview
{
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
            form.PreviewScale = 1f;
            form.StartPosition = FormStartPosition.Manual;
            form.Location = new Point(-6000, -6000);
            form.ShowInTaskbar = false;
            form.Show();
            Application.DoEvents();

            var ok = ServiceDefaults.RequiredNames.Select(n => new ServiceState(n, n, true, true, "auto")).ToList();
            var someOff = ServiceDefaults.RequiredNames.Select((n, i) =>
                new ServiceState(n, n, true, i != 4 && i != 7, i == 4 || i == 7 ? "disabled" : "auto")).ToList();
            var name = "!ㅤㅤㅤㅤ\t\tDEFEAT 嘿";
            var lastScan = DateTime.UtcNow.AddSeconds(-12);

            AgentStatus S(AgentPhase phase, bool connected, bool ever, string? game, List<ServiceState> svc, string? msg = null, bool admin = true, bool auto = false)
                => new(phase, name, connected, ever, AgentStates.Alert, game, svc, msg, admin, auto, true, lastScan);

            var states = new (string File, AgentStatus Status)[]
            {
                ("01-codigo", new AgentStatus(AgentPhase.NeedCode, null, false, false, AgentStates.Stopped, null, ok, null, true)),
                ("02-protegido-com-jogo", S(AgentPhase.Running, true, true, "VALORANT", ok, auto: true)),
                ("03-protegido-sem-jogo", S(AgentPhase.Running, true, true, null, ok)),
                ("04-conectando", S(AgentPhase.Running, false, false, null, ok)),
                ("05-sem-conexao", S(AgentPhase.Running, false, true, null, ok)),
                ("06-banido", S(AgentPhase.Banned, true, true, null, ok, "Motivo: HACKER. Para contestar, fale com a organização.")),
                ("07-precisa-de-admin", S(AgentPhase.Running, true, true, "Super Hero", someOff, admin: false)),
            };
            foreach (var scale in new[] { 1f, 2f })
            {
                form.ApplyPreviewScale(scale);
                foreach (var (file, status) in states)
                {
                    form.ApplyStatus(status);
                    Save(form, dir, $"{file}-{(int)(scale * 100)}.png");
                }
            }

            // servicos expandidos (clique na linha) com 2 desligados
            form.ApplyPreviewScale(1f);
            form.ApplyStatus(S(AgentPhase.Running, true, true, "Super Hero", someOff));
            form.ExpandServicesForPreview();
            Save(form, dir, "08-servicos-expandidos-100.png");

            // trava de banimento em varias proporcoes
            foreach (var (label, size) in new[]
                     {
                         ("16x9", new Size(1920, 1080)), ("21x9", new Size(2560, 1080)),
                         ("16x10", new Size(1920, 1200)), ("4x3", new Size(1600, 1200)),
                     })
            {
                using var bmp = new Bitmap(size.Width, size.Height);
                using (var g = Graphics.FromImage(bmp)) BanScreen.Paint(g, size, 37.2, "HACKER");
                bmp.Save(Path.Combine(dir, $"ban-{label}.png"), ImageFormat.Png);
            }

            // aviso de banimento de outro jogador (v1.10), 100% e 150%
            foreach (var sc in new[] { 1f, 1.5f })
            {
                using var toast = new BanNoticeToast(new HidraAC.Core.BanNotice
                {
                    Id = 9, Name = "! DEFEAT 嘿", Reason = "Aimbot detectado na semifinal (Cheat Engine aberto)",
                    Message = "Todos os jogadores: voltem ao Discord para a análise.",
                }, preview: true, scale: sc);
                using var bmp = toast.RenderPreview();
                bmp.Save(Path.Combine(dir, $"aviso-ban-{(int)(sc * 100)}.png"), ImageFormat.Png);
            }

            // folha de icones em fundo escuro e claro
            var sizes = new[] { 16, 24, 32, 48, 64, 256 };
            using (var sheet = new Bitmap(sizes.Sum() + 20 * sizes.Length + 20, 256 * 2 + 60))
            {
                using var g = Graphics.FromImage(sheet);
                g.Clear(Color.FromArgb(32, 32, 32));
                using (var light = new SolidBrush(Color.FromArgb(240, 240, 240))) g.FillRectangle(light, 0, 256 + 30, sheet.Width, 256 + 30);
                var x = 20;
                foreach (var sz in sizes)
                {
                    using var ic = IconFactory.Render(sz);
                    g.DrawImageUnscaled(ic, x, 10);
                    g.DrawImageUnscaled(ic, x, 256 + 40);
                    x += sz + 20;
                }
                sheet.Save(Path.Combine(dir, "icones.png"), ImageFormat.Png);
            }
        });
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
        thread.Join();
        Console.WriteLine("telas salvas em " + dir);
        return 0;
    }

    private static void Save(MainForm form, string dir, string name)
    {
        Application.DoEvents();
        // so a area do cliente (o que o app desenha); a barra de titulo e a do Windows
        using var bmp = form.RenderPreview();
        bmp.Save(Path.Combine(dir, name), ImageFormat.Png);
    }
}
