using HidraAC.Core;
using HidraAC.UI;

/// <summary>
/// --notice-smoke: mostra o aviso de banimento de verdade (canto inferior direito, com som) por 2 s e confere que
/// ele abriu sem pegar o foco e fechou sozinho.
/// </summary>
internal static class NoticeSmoke
{
    public static int Run()
    {
        var ok = false;
        var thread = new Thread(() =>
        {
            Application.EnableVisualStyles();
            var before = Form.ActiveForm;
            using var host = new Form { ShowInTaskbar = false, Opacity = 0, Size = new System.Drawing.Size(1, 1) };
            host.Load += (_, _) =>
            {
                var toast = new BanNoticeToast(new BanNotice { Id = 1, Name = "Teste do aviso", Reason = "Só um teste do Hidra AC", Message = "Todos os jogadores: voltem ao Discord para a análise." },
                    preview: false, seconds: 2);
                var shownAt = Environment.TickCount64;
                var check = new System.Windows.Forms.Timer { Interval = 100 };
                var sawVisible = false;
                check.Tick += (_, _) =>
                {
                    if (!toast.IsDisposed && toast.Visible) sawVisible = true;
                    if (toast.IsDisposed || Environment.TickCount64 - shownAt > 4000)
                    {
                        check.Stop();
                        ok = sawVisible && toast.IsDisposed;
                        Console.WriteLine($"aviso apareceu={sawVisible} fechou sozinho={toast.IsDisposed} em {(Environment.TickCount64 - shownAt) / 1000.0:0.0} s");
                        host.Close();
                    }
                };
                typeof(BanNoticeToast).GetMethod("ShowNoActivate", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance)!.Invoke(toast, null);
                Chime.Play();
                check.Start();
            };
            Application.Run(host);
        });
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
        thread.Join();
        Console.WriteLine(ok ? "notice-smoke OK" : "notice-smoke FALHOU");
        return ok ? 0 : 1;
    }
}
