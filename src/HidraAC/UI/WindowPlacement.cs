using System.Drawing;

namespace HidraAC.UI;

/// <summary>
/// Tamanho e posicao da janela principal (dono, 2026-12-02): menor que antes e sempre no canto inferior
/// direito da area de trabalho (acima da barra de tarefas), cabendo em qualquer tela — 1366x768, notebook
/// com 150%, monitor 4K. Conta pura para dar para testar sem abrir janela.
/// </summary>
internal static class WindowPlacement
{
    /// <summary>Fator sobre a escala do Windows: 0,8 deixa a janela 20% menor e o texto pequeno ainda legivel.</summary>
    internal const float SizeFactor = 0.8f;

    /// <summary>Abaixo disso o texto fica ilegivel: em tela minuscula a janela passa da borda em vez de encolher mais.</summary>
    internal const float MinScale = 0.6f;

    /// <summary>Folga ate a borda da tela e a barra de tarefas, em pixels logicos.</summary>
    internal const float Margin = 12f;

    /// <summary>
    /// Escala de desenho da janela: a da tela vezes <see cref="SizeFactor"/>, limitada para a janela inteira
    /// (cliente + barra de titulo) caber na altura da area de trabalho e nao passar de metade da largura.
    /// </summary>
    internal static float Scale(float dpiScale, Rectangle workArea, float logicalW, float logicalH, int chromeH)
    {
        var s = Math.Max(0.5f, dpiScale) * SizeFactor;
        var margin = Margin * Math.Max(1f, dpiScale);
        var fitH = (workArea.Height - chromeH - 2 * margin) / logicalH;
        var fitW = workArea.Width * 0.5f / logicalW;
        s = Math.Min(s, Math.Min(fitH, fitW));
        return Math.Max(MinScale, s);
    }

    /// <summary>
    /// Ponto de origem da janela para o retangulo visivel (<paramref name="visible"/>) ficar colado no canto
    /// inferior direito da area de trabalho, com a folga. <paramref name="inset"/> e o quanto a borda invisivel
    /// do Windows avanca de cada lado (esquerda, topo, direita, baixo) em relacao a Bounds.
    /// </summary>
    internal static Point Corner(Rectangle workArea, Size outer, Padding inset, float dpiScale)
    {
        var margin = (int)Math.Round(Margin * Math.Max(1f, dpiScale));
        var visibleW = outer.Width - inset.Left - inset.Right;
        var visibleH = outer.Height - inset.Top - inset.Bottom;
        var x = workArea.Right - margin - visibleW - inset.Left;
        var y = workArea.Bottom - margin - visibleH - inset.Top;
        // nunca acima/esquerda da area de trabalho: a barra de titulo tem que continuar alcancavel
        x = Math.Max(workArea.Left - inset.Left, x);
        y = Math.Max(workArea.Top - inset.Top, y);
        return new Point(x, y);
    }
}
