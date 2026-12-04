using System.Buffers.Binary;

namespace HidraAC.Core;

/// <summary>
/// Um WM_INPUT ja lido com GetRawInputData. Valid=false quando o buffer nao tem o tamanho certo (nada e anotado).
/// </summary>
/// <param name="Type">0 = mouse (RIM_TYPEMOUSE), 1 = teclado (RIM_TYPEKEYBOARD).</param>
/// <param name="Device">hDevice do RAWINPUTHEADER (0 = o Windows nao disse de qual aparelho veio).</param>
/// <param name="MouseFlags">RAWMOUSE.usFlags (bit 0x1 = movimento absoluto: touchpad/tablet).</param>
/// <param name="ButtonFlags">RAWMOUSE.usButtonFlags (cliques e roda; 0 = so movimento).</param>
/// <param name="DX">RAWMOUSE.lLastX.</param>
/// <param name="DY">RAWMOUSE.lLastY.</param>
public readonly record struct RawEvent(uint Type, long Device, ushort MouseFlags, ushort ButtonFlags, int DX, int DY, bool Valid);

/// <summary>
/// Leitura pura do RAWINPUT (aprimoramento da 1.10.0). Layout do Windows:
/// RAWINPUTHEADER = dwType(u32) +0, dwSize(u32) +4, hDevice(ptr) +8, wParam(ptr) +8+ptr  (16 bytes no x86, 24 no x64);
/// RAWMOUSE a partir do fim do cabecalho = usFlags(u16) +0, [2 de alinhamento], usButtonFlags(u16) +4,
/// usButtonData +6, ulRawButtons +8, lLastX(i32) +12, lLastY(i32) +16, ulExtraInformation +20.
/// Nunca lanca excecao: buffer curto, ptrSize estranho ou tipo desconhecido devolvem Valid=false.
/// </summary>
public static class RawInputParser
{
    public const uint TypeMouse = 0;
    public const uint TypeKeyboard = 1;

    /// <summary>Bytes do RAWMOUSE que precisam existir para ler ate o lLastY.</summary>
    public const int MouseBytesNeeded = 20;

    /// <summary>Tamanho do RAWINPUTHEADER para o tamanho de ponteiro dado (8 + 2*ptr).</summary>
    public static int HeaderSize(int ptrSize) => 8 + 2 * ptrSize;

    public static RawEvent Parse(ReadOnlySpan<byte> buf, int ptrSize)
    {
        if (ptrSize != 4 && ptrSize != 8) return default;
        var hdr = HeaderSize(ptrSize);
        if (buf.Length < hdr) return default;
        var type = BinaryPrimitives.ReadUInt32LittleEndian(buf);
        if (type != TypeMouse && type != TypeKeyboard) return default;
        long device = ptrSize == 8
            ? BinaryPrimitives.ReadInt64LittleEndian(buf.Slice(8, 8))
            : BinaryPrimitives.ReadInt32LittleEndian(buf.Slice(8, 4));
        if (type == TypeKeyboard) return new RawEvent(TypeKeyboard, device, 0, 0, 0, 0, true);

        var m = buf[hdr..];
        if (m.Length < MouseBytesNeeded) return default;
        var flags = BinaryPrimitives.ReadUInt16LittleEndian(m);
        var buttons = BinaryPrimitives.ReadUInt16LittleEndian(m.Slice(4, 2));
        var dx = BinaryPrimitives.ReadInt32LittleEndian(m.Slice(12, 4));
        var dy = BinaryPrimitives.ReadInt32LittleEndian(m.Slice(16, 4));
        return new RawEvent(TypeMouse, device, flags, buttons, dx, dy, true);
    }

    /// <summary>Passo do RawPending: lLastX/lLastY limitados a ±32767 (absoluto chega a 65535).</summary>
    public static short ClampDelta(int v) => (short)Math.Clamp(v, -32767, 32767);
}
