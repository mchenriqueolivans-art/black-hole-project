using System.Drawing;
using System.Drawing.Imaging;
using HidraAC.Checks;
using HidraAC.Core;
using HidraAC.Platform;
using HidraAC.UI;

/// <summary>
/// `dotnet run --project tests/HidraAC.Tests -- --cover-smoke [pasta]`: mostra a cobertura do teste de menu no
/// monitor principal por ~3 s (SEM bloquear mouse/teclado) e confere: nao roubou o foco, nao aparece no print
/// (WDA_EXCLUDEFROMCAPTURE) e nao entra na lista de janelas do teste. Com [pasta], salva a previa da tela em PNG.
/// </summary>
internal static class CoverSmoke
{
    public static int Run(string? previewDir)
    {
        var ok = true;
        void Check(bool cond, string name)
        {
            Console.WriteLine((cond ? "  ok    " : "  FALHA ") + name);
            ok &= cond;
        }

        if (previewDir is not null)
        {
            Directory.CreateDirectory(previewDir);
            foreach (var (w, h) in new[] { (1920, 1080), (1280, 720), (2560, 1440) })
            {
                using var bmp = new Bitmap(w, h);
                using (var g = Graphics.FromImage(bmp))
                {
                    using var s = Assets.Open("HidraAC.logo.png");
                    using var raw = new Bitmap(s);
                    using var logo = Assets.Feather(raw);
                    ProbeCoverWindow.PaintBackground(g, bmp.Size, logo);
                    ProbeCoverWindow.PaintSpinner(g, bmp.Size, 20);
                }
                var file = Path.Combine(previewDir, $"cobertura-{w}x{h}.png");
                bmp.Save(file, ImageFormat.Png);
                Console.WriteLine("previa: " + file);
            }
        }

        var own = Environment.ProcessId;
        var fgBefore = MenuProber.ForegroundPid();
        var screen = Screen.PrimaryScreen!.Bounds;
        var monitors = Screen.AllScreens.Select(s => new MonitorRect(s.Bounds.X, s.Bounds.Y, s.Bounds.Width, s.Bounds.Height)).ToList();
        var primaryArea = MenuProbeRules.GameArea(monitors, new MonitorRect(screen.X, screen.Y, screen.Width, screen.Height)) ?? (0, 0, 1, 1);
        var shotA = ScreenCapture.CaptureAll(null, null);

        var cover = ProbeCover.TryShow(screen, out var why, TimeSpan.FromSeconds(8));
        if (cover is null)
        {
            Console.WriteLine("cobertura nao mostrada: " + why);
            var oldWindows = Environment.OSVersion.Version.Build < ProbeShield.MinBuildForExclude;
            Console.WriteLine(oldWindows ? "cover-smoke OK (Windows sem WDA_EXCLUDEFROMCAPTURE: segue sem cobertura)" : "cover-smoke FALHOU");
            return oldWindows ? 0 : 1;
        }
        try
        {
            Thread.Sleep(900);
            Check(cover.Visible, "cobertura na tela");
            var fgAfter = MenuProber.ForegroundPid();
            Check(fgAfter == fgBefore, $"foco nao mudou (antes pid {fgBefore}, depois pid {fgAfter})");
            Check(fgAfter != own, "cobertura nao ficou em primeiro plano");

            var mine = WindowScanner.All().FirstOrDefault(w => w.Handle == cover.Handle);
            Check(mine is not null && mine.Visible && mine.Bounds == screen, $"janela visivel cobrindo o monitor ({mine?.Bounds})");
            Check(mine is not null && mine.Affinity == ProbeShield.WdaExcludeFromCapture, $"afinidade 0x11 (lida 0x{mine?.Affinity ?? 0:X})");
            Check(mine is not null && (mine.ExStyle & 0x08000000) != 0 && (mine.ExStyle & 0x8) != 0 && (mine.ExStyle & 0x80) != 0, "NOACTIVATE + TOPMOST + TOOLWINDOW");
            Check(!MenuProber.Snapshot(own).Any(w => w.Handle == (long)cover.Handle), "fora da lista de janelas do teste");

            var shotB = ScreenCapture.CaptureAll(null, null);
            var tA = MenuProber.Thumbnail(shotA.Jpeg, primaryArea);
            var tB = MenuProber.Thumbnail(shotB.Jpeg, primaryArea);
            var diff = MenuProbeRules.DiffPercent(tA, tB);
            Check(diff < 15, $"cobertura fora do print (diff do monitor {diff}% < 15%, metodo {shotB.Methods})");
            File.WriteAllBytes(Path.Combine(Path.GetTempPath(), "hidra-cover-smoke-print.jpg"), shotB.Jpeg);
            Console.WriteLine("print durante a cobertura: " + Path.Combine(Path.GetTempPath(), "hidra-cover-smoke-print.jpg"));
        }
        finally
        {
            cover.Close();
        }
        Check(!cover.Visible, "Close tirou a cobertura");
        Console.WriteLine(ok ? "cover-smoke OK" : "cover-smoke FALHOU");
        return ok ? 0 : 1;
    }
}
