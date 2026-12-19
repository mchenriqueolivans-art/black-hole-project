using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using HidraAC;
using HidraAC.Core;
using HidraAC.Net;
using HidraAC.Platform;
using HidraAC.UI;

/// <summary>
/// `dotnet run --project tests/HidraAC.Tests -- --ui-preview &lt;pasta&gt;`: desenha em PNG, FORA DA TELA e sem abrir o
/// app de verdade (sem rede, sem bandeja, sem admin, sem tocar em %ProgramData%): o painel em todos os estados
/// (100% e 150%), o menu da engrenagem, a tela do codigo, 4 quadros da abertura sobre uma area de trabalho escura e
/// outra clara e a folha de icones (a trava de banimento nao mudou: --ban-smoke / --ban-preview).
/// </summary>
internal static class UiPreview
{
    public static int Render(string dir)
    {
        Directory.CreateDirectory(dir);
        Exception? error = null;
        var thread = new Thread(() =>
        {
            try
            {
                RenderAll(dir);
            }
            catch (Exception ex)
            {
                error = ex;
            }
        });
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
        thread.Join();
        if (error is not null)
        {
            Console.WriteLine("previa falhou: " + error);
            return 1;
        }
        Console.WriteLine("telas salvas em " + dir);
        return 0;
    }

    private static void RenderAll(string dir)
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
            ("painel-01-protegido", S(AgentPhase.Running, true, true, "VALORANT", ok, auto: true)),
            ("painel-02-aguardando-o-jogo", S(AgentPhase.Running, true, true, null, ok)),
            ("painel-03-servicos-com-problema", S(AgentPhase.Running, true, true, "Super Hero", someOff)),
            ("painel-04-conectando", S(AgentPhase.Running, false, false, null, ok)),
            ("painel-05-offline", S(AgentPhase.Running, false, true, null, ok)),
            ("painel-06-banido", S(AgentPhase.Banned, true, true, null, ok, "Motivo: HACKER. Para contestar, fale com a organização.")),
            ("painel-07-precisa-de-admin", S(AgentPhase.Running, true, true, "Super Hero", someOff, admin: false)),
            ("painel-08-desatualizado", S(AgentPhase.Outdated, true, true, null, ok)),
            ("painel-00-codigo", new AgentStatus(AgentPhase.NeedCode, null, false, false, AgentStates.Stopped, null, ok, null, true)),
        };
        foreach (var scale in new[] { 1f, 1.5f })
        {
            form.ApplyPreviewScale(scale);
            foreach (var (file, status) in states)
            {
                form.ApplyStatus(status);
                Save(form, dir, $"{file}-{(int)(scale * 100)}.png");
            }
        }

        form.ApplyPreviewScale(1f);
        form.ApplyStatus(S(AgentPhase.Running, true, true, "VALORANT", ok));
        form.OpenMenuForPreview();
        Save(form, dir, "painel-09-menu-engrenagem-100.png");
        form.OpenMenuForPreview(false);

        form.ApplyStatus(S(AgentPhase.Running, true, true, "VALORANT", ok));
        form.SetServicesNoteForPreview("Serviços ligados.", ok: true);
        Save(form, dir, "painel-10-servicos-ligados-100.png");
        form.ApplyStatus(S(AgentPhase.Running, true, true, "VALORANT", someOff));
        form.SetServicesNoteForPreview("Não deu para ligar: SysMain", ok: false);
        Save(form, dir, "painel-11-corrigir-falhou-100.png");

        form.ApplyStatus(new AgentStatus(AgentPhase.NeedCode, null, false, false, AgentStates.Stopped, null, ok,
            "Esse é o código do time. Cole no launcher, em HIDRA SECURITY, e clique em ATIVAR.", true));
        Save(form, dir, "painel-12-codigo-com-erro-100.png");

        RenderSplash(dir);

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
        // tela de banido (arte nova) nas proporcoes comuns de monitor, cronometro em 01:47 e motivo
        foreach (var (ratio, w, h) in new[] { ("16x9", 1920, 1080), ("16x10", 1920, 1200), ("21x9", 2560, 1080), ("4x3", 1600, 1200) })
        {
            using var ban = new Bitmap(w, h);
            using (var g = Graphics.FromImage(ban)) BanScreen.Paint(g, new Size(w, h), 107, "HACKER");
            ban.Save(Path.Combine(dir, $"banido-{ratio}.png"), ImageFormat.Png);
        }
        // 16/24/32 ampliados 6x (pixel a pixel) para conferir a leitura no tamanho da bandeja
        using (var zoom = new Bitmap((16 + 24 + 32) * 6 + 80, 32 * 6 * 2 + 60))
        {
            using var g = Graphics.FromImage(zoom);
            g.InterpolationMode = InterpolationMode.NearestNeighbor;
            g.PixelOffsetMode = PixelOffsetMode.Half;
            g.Clear(Color.FromArgb(32, 32, 32));
            using (var light = new SolidBrush(Color.FromArgb(240, 240, 240))) g.FillRectangle(light, 0, 32 * 6 + 30, zoom.Width, 32 * 6 + 30);
            var x = 20;
            foreach (var sz in new[] { 16, 24, 32 })
            {
                using var ic = IconFactory.Render(sz);
                g.DrawImage(ic, x, 10, sz * 6, sz * 6);
                g.DrawImage(ic, x, 32 * 6 + 40, sz * 6, sz * 6);
                x += sz * 6 + 20;
            }
            zoom.Save(Path.Combine(dir, "icones-pequenos-6x.png"), ImageFormat.Png);
        }
    }

    /// <summary>4 quadros da abertura (inicio, olhos acendendo, pico, saida) sobre um fundo escuro e um claro.</summary>
    private static void RenderSplash(string dir)
    {
        var desk = new Size(1600, 900);
        using var s = Assets.Open("HidraAC.logo.png");
        using var logo = new Bitmap(s);
        using var renderer = new SplashRenderer(logo, 1f, desk);
        using var frame = new Bitmap(renderer.Size, renderer.Size, PixelFormat.Format32bppPArgb);
        foreach (var dark in new[] { true, false })
        {
            foreach (var (name, t) in SplashTimeline.Keyframes)
            {
                var f = SplashTimeline.At(t);
                renderer.Render(frame, f);
                using var bmp = Desktop(desk, dark);
                using (var g = Graphics.FromImage(bmp))
                {
                    using var ia = new ImageAttributes();
                    ia.SetColorMatrix(new ColorMatrix { Matrix33 = f.Alpha });
                    var x = (desk.Width - renderer.Size) / 2;
                    var y = (desk.Height - renderer.Size) / 2;
                    g.DrawImage(frame, new Rectangle(x, y, renderer.Size, renderer.Size), 0, 0, renderer.Size, renderer.Size, GraphicsUnit.Pixel, ia);
                }
                bmp.Save(Path.Combine(dir, $"abertura-{(dark ? "escuro" : "claro")}-{name}.png"), ImageFormat.Png);
            }
        }
        // a logo no pico, em tamanho real e sem fundo (o PNG fica transparente: e o que a janela em camadas recebe)
        renderer.Render(frame, SplashTimeline.At(SplashTimeline.EyesPeak));
        using (var straight = new Bitmap(frame.Width, frame.Height, PixelFormat.Format32bppArgb))
        {
            using (var g = Graphics.FromImage(straight)) g.DrawImageUnscaled(frame, 0, 0);
            straight.Save(Path.Combine(dir, "abertura-pico-transparente.png"), ImageFormat.Png);
        }
    }

    /// <summary>Area de trabalho falsa (papel de parede + icones + barra de tarefas), so para a previa.</summary>
    private static Bitmap Desktop(Size size, bool dark)
    {
        var bmp = new Bitmap(size.Width, size.Height, PixelFormat.Format32bppArgb);
        using var g = Graphics.FromImage(bmp);
        g.SmoothingMode = SmoothingMode.AntiAlias;
        var rect = new Rectangle(Point.Empty, size);
        using (var bg = new LinearGradientBrush(rect, dark ? Color.FromArgb(12, 22, 44) : Color.FromArgb(214, 228, 246),
                   dark ? Color.FromArgb(28, 14, 40) : Color.FromArgb(244, 238, 250), LinearGradientMode.ForwardDiagonal))
            g.FillRectangle(bg, rect);
        // "bloom" do papel de parede do Windows 11
        foreach (var (cx, cy, r, c) in new[]
                 {
                     (size.Width * 0.62f, size.Height * 0.55f, size.Height * 0.55f, dark ? Color.FromArgb(70, 40, 110, 220) : Color.FromArgb(120, 120, 170, 240)),
                     (size.Width * 0.30f, size.Height * 0.70f, size.Height * 0.40f, dark ? Color.FromArgb(50, 90, 40, 160) : Color.FromArgb(90, 200, 170, 240)),
                 })
        {
            using var path = new GraphicsPath();
            path.AddEllipse(cx - r, cy - r, r * 2, r * 2);
            using var pb = new PathGradientBrush(path) { CenterColor = c, SurroundColors = new[] { Color.FromArgb(0, c) } };
            g.FillPath(pb, path);
        }
        // icones da area de trabalho
        for (var i = 0; i < 4; i++)
        {
            var r = new Rectangle(22, 20 + i * 92, 46, 46);
            using var b = new SolidBrush(dark ? Color.FromArgb(80, 255, 255, 255) : Color.FromArgb(70, 40, 60, 110));
            g.FillRectangle(b, r);
            using var t = new SolidBrush(dark ? Color.FromArgb(120, 255, 255, 255) : Color.FromArgb(120, 30, 30, 50));
            g.FillRectangle(t, 14, r.Bottom + 8, 62, 6);
        }
        // barra de tarefas
        var bar = new Rectangle(0, size.Height - 48, size.Width, 48);
        using (var tb = new SolidBrush(dark ? Color.FromArgb(235, 28, 28, 32) : Color.FromArgb(235, 238, 240, 246))) g.FillRectangle(tb, bar);
        for (var i = 0; i < 6; i++)
        {
            using var ib = new SolidBrush(dark ? Color.FromArgb(110, 255, 255, 255) : Color.FromArgb(90, 20, 30, 60));
            g.FillRectangle(ib, size.Width / 2 - 150 + i * 52, bar.Y + 12, 24, 24);
        }
        return bmp;
    }

    private static void Save(MainForm form, string dir, string name)
    {
        Application.DoEvents();
        // so a area do cliente (o que o app desenha); a barra de titulo e a do Windows
        using var bmp = form.RenderPreview();
        bmp.Save(Path.Combine(dir, name), ImageFormat.Png);
    }
}
