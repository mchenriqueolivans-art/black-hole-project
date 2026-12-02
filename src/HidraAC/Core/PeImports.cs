using System.Buffers.Binary;
using System.Text;

namespace HidraAC.Core;

/// <summary>
/// Le a tabela de importacao de um PE (32 e 64 bits, inclusive delay-load) direto dos bytes do arquivo.
/// So le o arquivo em disco; nunca a memoria de processo nenhum.
/// </summary>
public static class PeImports
{
    public sealed record Result(bool Is64, IReadOnlyList<string> Dlls, IReadOnlyCollection<string> Functions);

    /// <summary>Le a tabela de importacao. Arquivo estranho/truncado = null (nunca lanca).</summary>
    public static Result? Parse(byte[] bytes)
    {
        try { return ParseUnchecked(bytes); }
        catch (Exception ex) when (ex is ArgumentOutOfRangeException or IndexOutOfRangeException or ArgumentException or OverflowException) { return null; }
    }

    private static Result? ParseUnchecked(byte[] bytes)
    {
        ReadOnlySpan<byte> pe = bytes;
        if (pe.Length < 0x40 || pe[0] != (byte)'M' || pe[1] != (byte)'Z') return null;
        var peOff = BinaryPrimitives.ReadInt32LittleEndian(pe[0x3C..]);
        if (peOff <= 0 || peOff + 24 > pe.Length || BinaryPrimitives.ReadUInt32LittleEndian(pe[peOff..]) != 0x00004550) return null;
        var fh = peOff + 4;
        var sections = BinaryPrimitives.ReadUInt16LittleEndian(pe[(fh + 2)..]);
        var optSize = BinaryPrimitives.ReadUInt16LittleEndian(pe[(fh + 16)..]);
        var opt = fh + 20;
        if (opt + optSize > pe.Length || optSize < 96) return null;
        var magic = BinaryPrimitives.ReadUInt16LittleEndian(pe[opt..]);
        var is64 = magic == 0x20B;
        if (!is64 && magic != 0x10B) return null;
        var dirsStart = is64 ? 112 : 96; // NumberOfRvaAndSizes fica nos 4 bytes antes
        if (optSize < dirsStart) return null;
        var imageBase = is64 ? BinaryPrimitives.ReadUInt64LittleEndian(pe[(opt + 24)..]) : BinaryPrimitives.ReadUInt32LittleEndian(pe[(opt + 28)..]);
        var dirs = opt + (is64 ? 112 : 96);
        // So os diretorios que cabem no cabecalho opcional declarado (PE truncado/forjado nao le fora).
        var dirCount = (int)Math.Min(BinaryPrimitives.ReadUInt32LittleEndian(pe[(opt + (is64 ? 108 : 92))..]), (uint)((optSize - dirsStart) / 8));

        var secTable = opt + optSize;
        var secs = new List<(uint Va, uint VSize, uint Raw, uint RawSize)>();
        for (var i = 0; i < sections && secTable + (i + 1) * 40 <= pe.Length; i++)
        {
            var s = pe[(secTable + i * 40)..];
            secs.Add((BinaryPrimitives.ReadUInt32LittleEndian(s[12..]), BinaryPrimitives.ReadUInt32LittleEndian(s[8..]),
                BinaryPrimitives.ReadUInt32LittleEndian(s[20..]), BinaryPrimitives.ReadUInt32LittleEndian(s[16..])));
        }

        long Off(ulong rva)
        {
            foreach (var (va, vsize, raw, rawSize) in secs)
            {
                var size = Math.Max(vsize, rawSize);
                if (rva >= va && rva < (ulong)va + size)
                {
                    var off = raw + (long)(rva - va);
                    return off < bytes.Length ? off : -1;
                }
            }
            return -1;
        }

        var dlls = new List<string>();
        var funcs = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var data = bytes;

        string? AsciiAt(ulong rva)
        {
            var o = Off(rva);
            if (o < 0 || o >= data.Length) return null;
            var end = (int)o;
            while (end < data.Length && data[end] != 0 && end - o < 512) end++;
            return Encoding.ASCII.GetString(data, (int)o, end - (int)o);
        }

        void ReadThunks(ulong thunkRva)
        {
            var o = Off(thunkRva);
            if (o < 0) return;
            var step = is64 ? 8 : 4;
            for (var n = 0; n < 4096 && o + step <= data.Length; n++, o += step)
            {
                var v = is64 ? BinaryPrimitives.ReadUInt64LittleEndian(data.AsSpan((int)o)) : BinaryPrimitives.ReadUInt32LittleEndian(data.AsSpan((int)o));
                if (v == 0) break;
                var ordinal = is64 ? (v & 0x8000000000000000UL) != 0 : (v & 0x80000000UL) != 0;
                if (ordinal) continue;
                var name = AsciiAt((v & 0x7FFFFFFF) + 2); // IMAGE_IMPORT_BY_NAME: Hint (2) + nome
                if (!string.IsNullOrEmpty(name)) funcs.Add(name);
            }
        }

        // Importacoes normais (diretorio 1): descritores de 20 bytes
        if (dirCount > 1)
        {
            var rva = BinaryPrimitives.ReadUInt32LittleEndian(pe[(dirs + 8)..]);
            var o = rva == 0 ? -1 : Off(rva);
            for (var n = 0; o >= 0 && n < 1024 && o + 20 <= pe.Length; n++, o += 20)
            {
                var d = pe[(int)o..];
                var oft = BinaryPrimitives.ReadUInt32LittleEndian(d);
                var nameRva = BinaryPrimitives.ReadUInt32LittleEndian(d[12..]);
                var ft = BinaryPrimitives.ReadUInt32LittleEndian(d[16..]);
                if (oft == 0 && nameRva == 0 && ft == 0) break;
                var dll = AsciiAt(nameRva);
                if (!string.IsNullOrEmpty(dll)) dlls.Add(dll);
                ReadThunks(oft != 0 ? oft : ft);
            }
        }

        // Delay-load (diretorio 13): descritores de 32 bytes
        if (dirCount > 13)
        {
            var rva = BinaryPrimitives.ReadUInt32LittleEndian(pe[(dirs + 13 * 8)..]);
            var o = rva == 0 ? -1 : Off(rva);
            for (var n = 0; o >= 0 && n < 1024 && o + 32 <= pe.Length; n++, o += 32)
            {
                var d = pe[(int)o..];
                var attrs = BinaryPrimitives.ReadUInt32LittleEndian(d);
                var nameRva = (ulong)BinaryPrimitives.ReadUInt32LittleEndian(d[4..]);
                var intRva = (ulong)BinaryPrimitives.ReadUInt32LittleEndian(d[16..]);
                if (nameRva == 0 && intRva == 0) break;
                if ((attrs & 1) == 0) // formato antigo: enderecos virtuais
                {
                    nameRva -= imageBase;
                    intRva -= imageBase;
                }
                var dll = AsciiAt(nameRva);
                if (!string.IsNullOrEmpty(dll)) dlls.Add(dll);
                ReadThunks(intRva);
            }
        }
        return new Result(is64, dlls, funcs);
    }

    private static readonly string[] Alloc = { "VirtualAllocEx", "VirtualAllocExNuma", "NtAllocateVirtualMemory", "ZwAllocateVirtualMemory" };
    private static readonly string[] Write = { "WriteProcessMemory", "NtWriteVirtualMemory", "ZwWriteVirtualMemory" };
    private static readonly string[] Exec =
    {
        "CreateRemoteThread", "CreateRemoteThreadEx", "NtCreateThreadEx", "ZwCreateThreadEx", "RtlCreateUserThread",
        "QueueUserAPC", "NtQueueApcThread", "SetThreadContext", "NtSetContextThread",
    };

    /// <summary>
    /// Conjunto de injecao: OpenProcess + alocar em outro processo + escrever em outro processo + executar la.
    /// Devolve as APIs encontradas (vazio = nao e injetor).
    /// </summary>
    public static IReadOnlyList<string> InjectionApis(IReadOnlyCollection<string> functions)
    {
        var open = functions.FirstOrDefault(f => f is "OpenProcess" or "NtOpenProcess" or "ZwOpenProcess");
        var alloc = Alloc.FirstOrDefault(functions.Contains);
        var write = Write.FirstOrDefault(functions.Contains);
        var exec = Exec.FirstOrDefault(functions.Contains);
        return open is null || alloc is null || write is null || exec is null
            ? Array.Empty<string>()
            : new[] { open, alloc, write, exec };
    }
}
