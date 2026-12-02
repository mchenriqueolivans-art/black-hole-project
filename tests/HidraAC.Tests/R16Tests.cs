using HidraAC.Core;

/// <summary>
/// Rodada 16 (2026-12-02): o codigo sai do botao "Copiar codigo" da sala do campeonato; o app reconhece o codigo
/// copiado sem "pescar" pedaco de outro texto da area de transferencia.
/// </summary>
internal static class R16Tests
{
    public static void Run(T t)
    {
        t.Eq(PairCode.TryFromClipboard("ABCD-2345", out var c1) ? c1 : "", "ABCD-2345", "codigo copiado da sala");
        t.Eq(PairCode.TryFromClipboard("  abcd2345\r\n", out var c2) ? c2 : "", "ABCD-2345", "sem traco, minusculo e com quebra de linha");
        t.Eq(PairCode.TryFromClipboard("ABCD 2345", out var c3) ? c3 : "", "ABCD-2345", "com espaco");
        t.Eq(PairCode.TryFromClipboard("meu codigo e ABCD-2345", out _), false, "texto com outra coisa junto: ignora");
        t.Eq(PairCode.TryFromClipboard("ABCD-23450", out _), false, "9 caracteres: nao e codigo");
        t.Eq(PairCode.TryFromClipboard("ABCD-0123", out _), false, "0 e 1 nao existem no codigo");
        t.Eq(PairCode.TryFromClipboard("https://x.y", out _), false, "link: ignora");
        t.Eq(PairCode.TryFromClipboard(null, out _), false, "area vazia");
    }
}
