using System.Collections.Concurrent;
using System.Drawing;

namespace HidraAC.UI;

/// <summary>
/// Cache estatico de fontes por (familia, tamanho em pixels, estilo). As fontes daqui NUNCA sao descartadas
/// durante a execucao (nem em mudanca de DPI): sao usadas no desenho (OnPaint) e podem ser compartilhadas.
/// Fonte atribuida a controle (Control.Font) NAO vem daqui: use <see cref="Owned"/>, uma instancia so daquele
/// controle, que tambem nunca e descartada por nos (o Windows Forms pode trocar/escalar a dele sem afetar ninguem).
/// </summary>
internal static class FontCache
{
    private static readonly ConcurrentDictionary<(string Family, int PxX10, FontStyle Style), Font> Fonts = new();

    public static Font Get(string family, float px, FontStyle style = FontStyle.Regular)
    {
        var key = (family, (int)Math.Round(Math.Max(1f, px) * 10), style);
        return Fonts.GetOrAdd(key, k => new Font(k.Family, k.PxX10 / 10f, k.Style, GraphicsUnit.Pixel));
    }

    /// <summary>Fonte nova, exclusiva de um controle (nao compartilhada, nao vem do cache).</summary>
    public static Font Owned(string family, float px, FontStyle style = FontStyle.Regular)
        => new(family, Math.Max(1f, px), style, GraphicsUnit.Pixel);

    public static int Count => Fonts.Count;
}

/// <summary>Erros da tela: so logam (com limite) e contam. A caixa de erro padrao do .NET nunca aparece.</summary>
internal static class UiErrors
{
    private static int _count;
    private static long _lastLogTick;

    public static int Count => Volatile.Read(ref _count);

    public static void Report(string where, Exception? ex)
    {
        Interlocked.Increment(ref _count);
        var now = Environment.TickCount64;
        if (now - Interlocked.Read(ref _lastLogTick) < 2000) return; // no maximo 1 linha a cada 2 s
        Interlocked.Exchange(ref _lastLogTick, now);
        HidraAC.Core.Log.Error("erro na tela (" + where + ")", ex);
    }
}
