using System.Buffers.Binary;
using System.Text;

/// <summary>Monta um .exe minimo (PE32 ou PE32+) com importacoes normais e delay-load, so para os testes.</summary>
internal static class PeSample
{
    public static byte[] Build(bool is64, string[] imports, string[] delayImports)
    {
        const int secRaw = 0x200, secVa = 0x1000, secSize = 0x1000;
        var file = new byte[secRaw + secSize];
        file[0] = (byte)'M';
        file[1] = (byte)'Z';
        BinaryPrimitives.WriteInt32LittleEndian(file.AsSpan(0x3C), 0x80);
        Encoding.ASCII.GetBytes("PE\0\0").CopyTo(file, 0x80);
        var fh = 0x84;
        var optSize = is64 ? 240 : 224;
        BinaryPrimitives.WriteUInt16LittleEndian(file.AsSpan(fh), (ushort)(is64 ? 0x8664 : 0x14C));
        BinaryPrimitives.WriteUInt16LittleEndian(file.AsSpan(fh + 2), 1);
        BinaryPrimitives.WriteUInt16LittleEndian(file.AsSpan(fh + 16), (ushort)optSize);
        var opt = fh + 20;
        BinaryPrimitives.WriteUInt16LittleEndian(file.AsSpan(opt), (ushort)(is64 ? 0x20B : 0x10B));
        if (is64) BinaryPrimitives.WriteUInt64LittleEndian(file.AsSpan(opt + 24), 0x140000000);
        else BinaryPrimitives.WriteUInt32LittleEndian(file.AsSpan(opt + 28), 0x400000);
        BinaryPrimitives.WriteUInt32LittleEndian(file.AsSpan(opt + (is64 ? 108 : 92)), 16);
        var dirs = opt + (is64 ? 112 : 96);
        var sec = opt + optSize;
        Encoding.ASCII.GetBytes(".rdata").CopyTo(file, sec);
        BinaryPrimitives.WriteUInt32LittleEndian(file.AsSpan(sec + 8), secSize);
        BinaryPrimitives.WriteUInt32LittleEndian(file.AsSpan(sec + 12), secVa);
        BinaryPrimitives.WriteUInt32LittleEndian(file.AsSpan(sec + 16), secSize);
        BinaryPrimitives.WriteUInt32LittleEndian(file.AsSpan(sec + 20), secRaw);

        var cursor = 0x400; // dados soltos (nomes, thunks) a partir daqui dentro da secao
        int Put(byte[] bytes)
        {
            var off = cursor;
            bytes.CopyTo(file, secRaw + off);
            cursor += (bytes.Length + 7) / 8 * 8;
            return secVa + off;
        }
        int Name(string s) => Put(Encoding.ASCII.GetBytes(s + "\0"));
        int HintName(string f) => Put(new byte[2].Concat(Encoding.ASCII.GetBytes(f + "\0")).ToArray());
        int Thunks(string[] funcs)
        {
            var step = is64 ? 8 : 4;
            var arr = new byte[(funcs.Length + 1) * step];
            for (var i = 0; i < funcs.Length; i++)
            {
                var rva = HintName(funcs[i]);
                if (is64) BinaryPrimitives.WriteUInt64LittleEndian(arr.AsSpan(i * 8), (ulong)rva);
                else BinaryPrimitives.WriteUInt32LittleEndian(arr.AsSpan(i * 4), (uint)rva);
            }
            return Put(arr);
        }

        if (imports.Length > 0)
        {
            var desc = new byte[40]; // 1 descritor + terminador
            var thunks = Thunks(imports);
            BinaryPrimitives.WriteUInt32LittleEndian(desc.AsSpan(0), (uint)thunks);
            BinaryPrimitives.WriteUInt32LittleEndian(desc.AsSpan(12), (uint)Name("KERNEL32.dll"));
            BinaryPrimitives.WriteUInt32LittleEndian(desc.AsSpan(16), (uint)thunks);
            var at = Put(desc);
            BinaryPrimitives.WriteUInt32LittleEndian(file.AsSpan(dirs + 8), (uint)at);
            BinaryPrimitives.WriteUInt32LittleEndian(file.AsSpan(dirs + 12), 40);
        }
        if (delayImports.Length > 0)
        {
            var desc = new byte[64];
            BinaryPrimitives.WriteUInt32LittleEndian(desc.AsSpan(0), 1); // RVA-based
            BinaryPrimitives.WriteUInt32LittleEndian(desc.AsSpan(4), (uint)Name("ntdll.dll"));
            BinaryPrimitives.WriteUInt32LittleEndian(desc.AsSpan(16), (uint)Thunks(delayImports));
            var at = Put(desc);
            BinaryPrimitives.WriteUInt32LittleEndian(file.AsSpan(dirs + 13 * 8), (uint)at);
            BinaryPrimitives.WriteUInt32LittleEndian(file.AsSpan(dirs + 13 * 8 + 4), 64);
        }
        return file;
    }
}
