using System.Buffers.Binary;

namespace HidraAC.Core;

/// <summary>
/// Data de compilacao de um PE (app 1.17.0, protocolo v1.19): TimeDateStamp do cabecalho COFF (e_lfanew+8).
/// <para><c>Repro</c>: true = o diretorio de debug tem entrada REPRO (tipo 16; o "TimeDateStamp" e um hash, nao uma
/// data); false = conferido e nao tem; null = o diretorio de debug nao coube no bloco lido (desconhecido).</para>
/// <para><c>Managed</c>: assembly .NET (diretorio CLR != 0); todo assembly da mesma versao do compilador repete datas.</para>
/// <para><c>Stub</c>: o exe e um "stub" pronto com o programa colado dentro (host do .NET, PyInstaller, AutoHotkey,
/// AutoIt, NSIS, Inno, SFX do 7-Zip/WinRAR, Electron). A data e a do stub, repetida em todo programa da mesma versao da
/// ferramenta: nunca serve para comparar. null = nenhum stub conhecido nos bytes lidos.</para>
/// </summary>
public sealed record PeStampInfo(uint Ts, ushort Machine, bool? Repro, bool Managed, string? Stub = null)
{
    /// <summary>Data em UTC (segundos Unix).</summary>
    public DateTime Utc => DateTimeOffset.FromUnixTimeSeconds(Ts).UtcDateTime;
}

/// <summary>Leitura do TimeDateStamp (pura, so bytes; nunca lanca).</summary>
public static class PeStamp
{
    /// <summary>Bytes do comeco do arquivo que bastam (o FileHasher ja le este bloco; nada de leitura extra).</summary>
    public const int HeaderBytes = 64 * 1024;

    public const int DebugTypeRepro = 16;

    public static bool TryRead(ReadOnlySpan<byte> file, out PeStampInfo info)
    {
        info = null!;
        try
        {
            if (file.Length < 0x40 || file[0] != (byte)'M' || file[1] != (byte)'Z') return false;
            var pe = BinaryPrimitives.ReadInt32LittleEndian(file[0x3C..]);
            if (pe < 0x40 || pe > file.Length - 24) return false;
            if (file[pe] != (byte)'P' || file[pe + 1] != (byte)'E' || file[pe + 2] != 0 || file[pe + 3] != 0) return false;
            var coff = pe + 4;
            var machine = BinaryPrimitives.ReadUInt16LittleEndian(file[coff..]);
            var sections = BinaryPrimitives.ReadUInt16LittleEndian(file[(coff + 2)..]);
            var ts = BinaryPrimitives.ReadUInt32LittleEndian(file[(coff + 4)..]);
            var optSize = BinaryPrimitives.ReadUInt16LittleEndian(file[(coff + 16)..]);
            var opt = coff + 20;

            bool? repro = null;
            var managed = false;
            if (optSize >= 2 && opt + 2 <= file.Length)
            {
                var magic = BinaryPrimitives.ReadUInt16LittleEndian(file[opt..]);
                var is64 = magic == 0x20B;
                if (magic is 0x10B or 0x20B)
                {
                    var countAt = opt + (is64 ? 108 : 92);
                    var dirs = opt + (is64 ? 112 : 96);
                    if (countAt + 4 <= file.Length)
                    {
                        var count = BinaryPrimitives.ReadUInt32LittleEndian(file[countAt..]);
                        var clr = Dir(file, dirs, count, opt + optSize, 14);
                        managed = clr.Rva != 0 && clr.Size != 0;
                        var dbg = Dir(file, dirs, count, opt + optSize, 6);
                        if (dbg.Rva == 0 || dbg.Size == 0) repro = false;
                        else repro = HasRepro(file, opt + optSize, sections, dbg.Rva, dbg.Size);
                    }
                }
            }
            info = new PeStampInfo(ts, machine, repro, managed, DetectStub(file));
            return true;
        }
        catch (Exception ex) when (ex is ArgumentOutOfRangeException or IndexOutOfRangeException)
        {
            info = null!;
            return false;
        }
    }

    /// <summary>
    /// Marcas de ferramentas que montam o exe a partir de um stub pronto (a data do COFF e a do stub, igual em todo
    /// programa feito com a mesma versao). So bytes fixos conhecidos; nada de heuristica.
    /// </summary>
    internal static readonly (string Kind, byte[] Marker)[] StubMarkers =
    {
        // .NET apphost/singlefilehost: assinatura do bundle (bundle_marker_t), presente em todo host desde o .NET 5.
        ("dotnet_host", new byte[] { 0x8b, 0x12, 0x02, 0xb9, 0x6a, 0x61, 0x20, 0x38, 0x72, 0x7b, 0x93, 0x02, 0x14, 0xd7, 0xa0, 0x32,
                                     0x13, 0xf5, 0xb9, 0xe6, 0xef, 0xae, 0x33, 0x18, 0xee, 0x3b, 0x2d, 0xce, 0x24, 0xb3, 0x6a, 0xae }),
        ("pyinstaller", new byte[] { (byte)'M', (byte)'E', (byte)'I', 0x0c, 0x0b, 0x0a, 0x0b, 0x0e }),
        ("autohotkey", System.Text.Encoding.Unicode.GetBytes(">AUTOHOTKEY SCRIPT<")),
        ("autohotkey", System.Text.Encoding.ASCII.GetBytes(">AUTOHOTKEY SCRIPT<")),
        ("autoit", System.Text.Encoding.ASCII.GetBytes("AU3!EA06")),
        ("autoit", System.Text.Encoding.ASCII.GetBytes("AU3!EA05")),
        ("nsis", System.Text.Encoding.ASCII.GetBytes("NullsoftInst")),
        ("inno", System.Text.Encoding.ASCII.GetBytes("rDlPtS")),
        ("inno", System.Text.Encoding.ASCII.GetBytes("InnoSetupLdrWindow")),
        ("inno", System.Text.Encoding.Unicode.GetBytes("InnoSetupLdrWindow")),
        ("sfx_7z", new byte[] { (byte)'7', (byte)'z', 0xBC, 0xAF, 0x27, 0x1C }),
        ("sfx_rar", new byte[] { (byte)'R', (byte)'a', (byte)'r', (byte)'!', 0x1A, 0x07 }),
        ("electron", System.Text.Encoding.ASCII.GetBytes("electron.asar")),
    };

    /// <summary>Tipo do stub (primeira marca achada nos bytes lidos) ou null.</summary>
    public static string? DetectStub(ReadOnlySpan<byte> file)
    {
        foreach (var (kind, marker) in StubMarkers)
            if (file.IndexOf(marker) >= 0) return kind;
        return null;
    }

    /// <summary>Entrada i da tabela de diretorios (0,0 se nao existe ou nao coube).</summary>
    private static (uint Rva, uint Size) Dir(ReadOnlySpan<byte> file, int dirs, uint count, int optEnd, int i)
        => i < count && dirs + i * 8 + 8 <= file.Length && dirs + i * 8 + 8 <= optEnd
            ? (BinaryPrimitives.ReadUInt32LittleEndian(file[(dirs + i * 8)..]), BinaryPrimitives.ReadUInt32LittleEndian(file[(dirs + i * 8 + 4)..]))
            : (0u, 0u);

    /// <summary>true/false se o diretorio de debug inteiro esta no bloco; null se nao coube (desconhecido).</summary>
    private static bool? HasRepro(ReadOnlySpan<byte> file, int sectionTable, int sections, uint rva, uint size)
    {
        var offset = -1L;
        for (var i = 0; i < Math.Min(sections, (ushort)96); i++)
        {
            var s = sectionTable + i * 40;
            if (s + 40 > file.Length) return null;
            var vsize = BinaryPrimitives.ReadUInt32LittleEndian(file[(s + 8)..]);
            var va = BinaryPrimitives.ReadUInt32LittleEndian(file[(s + 12)..]);
            var rawSize = BinaryPrimitives.ReadUInt32LittleEndian(file[(s + 16)..]);
            var raw = BinaryPrimitives.ReadUInt32LittleEndian(file[(s + 20)..]);
            var span = Math.Max(vsize, rawSize);
            if (rva >= va && rva < (long)va + span)
            {
                offset = (long)raw + (rva - va);
                break;
            }
        }
        if (offset < 0) return null;
        var entries = (int)Math.Min(size / 28, 64);
        if (offset + entries * 28L > file.Length) return null;
        for (var i = 0; i < entries; i++)
        {
            var type = BinaryPrimitives.ReadUInt32LittleEndian(file[(int)(offset + i * 28 + 12)..]);
            if (type == DebugTypeRepro) return true;
        }
        return false;
    }
}

/// <summary>
/// Regras do PE_STAMP_MATCH (pista, nunca bane): quando a data de compilacao serve para comparar e quando e comum
/// demais para valer como familia.
/// </summary>
public static class PeStampRules
{
    /// <summary>2005-01-01: antes disso a data e falsa/zerada na pratica (Delphi, compiladores antigos, ferramentas).</summary>
    public const uint MinTs = 1104537600;

    /// <summary>Futuro: mais que 2 dias depois de agora.</summary>
    public static readonly TimeSpan MaxFuture = TimeSpan.FromDays(2);

    public const int MaxFindings = 6;

    /// <summary>Mesma data em tantos arquivos diferentes (SHA) deste PC = data comum (instalador, apphost, pacote).</summary>
    public const int LocalCommonFiles = 3;

    /// <summary>
    /// Datas que nunca valem como familia: 0, 0xFFFFFFFF, 0x2A425E19 (Delphi, 1992-06-19) e o apphost/singlefilehost do
    /// .NET cru (gerado com tools/datas-apphost.ps1). O exe que o SDK gera a partir do apphost sai com os 16 bits de
    /// baixo zerados (0x6ADA71A9 vira 0x6ADA0000, igual em todo app .NET daquela versao): isso e coberto por
    /// <see cref="IsCommon"/>, nao por esta lista.
    /// </summary>
    public static readonly IReadOnlySet<uint> Denylist = new HashSet<uint>
    {
        0x00000000, 0xFFFFFFFF, 0x2A425E19,
        // .NET 8.0.33 (packs do SDK neste PC, 2026-12-06)
        0x6ADA6D34, // singlefilehost win-arm64
        0x6ADA6EFF, // singlefilehost win-x86
        0x6ADA6F8E, // singlefilehost win-x64
        0x6ADA6FF1, // apphost win-arm64
        0x6ADA712A, // apphost win-x86
        0x6ADA71A9, // apphost win-x64
    };

    /// <summary>
    /// Data comum demais para valer como familia: lista de bloqueio ou 16 bits de baixo zerados (o SDK do .NET grava
    /// assim a data do exe que gera do apphost; outras ferramentas que reescrevem o PE fazem o mesmo, ex.: 0x6A630000 em
    /// apps da Dell e 0x693C0000 no Visual Studio). Perde-se 1 em 65536 datas reais, preco pequeno.
    /// </summary>
    public static bool IsCommon(uint ts) => Denylist.Contains(ts) || (ts & 0xFFFF) == 0;

    /// <summary>Data plausivel: de 2005 ate agora+2 d, fora da lista de bloqueio e sem os 16 bits de baixo zerados.</summary>
    public static bool ValidTs(long ts, DateTime nowUtc)
        => ts >= MinTs && ts <= uint.MaxValue
           && ts <= new DateTimeOffset(DateTime.SpecifyKind(nowUtc, DateTimeKind.Utc) + MaxFuture).ToUnixTimeSeconds()
           && !IsCommon((uint)ts);

    /// <summary>Aproveitavel para comparar e para mandar ao site (pe_ts): data valida, sem REPRO, nao .NET, nao stub.</summary>
    public static bool Usable(PeStampInfo? s, DateTime nowUtc)
        => s is not null && s.Repro != true && !s.Managed && s.Stub is null && ValidTs(s.Ts, nowUtc);

    /// <summary>"maq" da politica: 0 = qualquer Machine.</summary>
    public static bool MachineMatches(int policyMaq, ushort machine) => policyMaq == 0 || policyMaq == machine;

    /// <summary>
    /// Datas comuns neste PC: a mesma data em <see cref="LocalCommonFiles"/>+ SHA diferentes, ou em qualquer arquivo
    /// com assinatura valida (data de software assinado nunca e familia de cheat).
    /// </summary>
    public static HashSet<uint> LocalCommon(IEnumerable<(uint Ts, string Sha256, bool SignedValid)> files)
    {
        var bySha = new Dictionary<uint, HashSet<string>>();
        var common = new HashSet<uint>();
        foreach (var (ts, sha, signed) in files)
        {
            if (signed) common.Add(ts);
            if (!bySha.TryGetValue(ts, out var set)) bySha[ts] = set = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            set.Add(sha);
        }
        foreach (var (ts, set) in bySha)
            if (set.Count >= LocalCommonFiles) common.Add(ts);
        return common;
    }

    /// <summary>Severidade da politica limitada a medium (info vira low).</summary>
    public static string CapPolicy(string? severity) => Severity.Normalize(severity) switch
    {
        Severity.Low or Severity.Info => Severity.Low,
        _ => Severity.Medium,
    };

    /// <summary>
    /// low por padrao; medium se o arquivo NAO tem assinatura valida e tem pelo menos uma pista (origem
    /// downloads/desktop/temp/rastro, processo rodando, usou rede, nome aleatorio). Nunca acima da politica (ja medium).
    /// </summary>
    public static string SeverityOf(bool signedValid, string source, bool running, bool usedNetwork, bool randomName, string? policySeverity)
    {
        var strong = !signedValid && (source is "downloads" or "desktop" or "temp" or "rastro" || running || usedNetwork || randomName);
        var sev = strong ? Core.Severity.Medium : Core.Severity.Low;
        return ServiceRules.Min(sev, CapPolicy(policySeverity));
    }

    /// <summary>Motivos que entram no data.motivos (so os verdadeiros, em ordem fixa).</summary>
    public static string Motivos(bool userDir, bool running, bool usedNetwork, bool randomName)
    {
        var m = new List<string>();
        if (userDir) m.Add("pasta_usuario");
        if (running) m.Add("rodando");
        if (usedNetwork) m.Add("usou_rede");
        if (randomName) m.Add("nome_aleatorio");
        return string.Join(",", m);
    }
}

/// <summary>signatures.pe_timestamps: data de compilacao de uma familia salva pela staff.</summary>
public sealed class PeTimestampSignature
{
    public long Ts { get; set; }
    /// <summary>Machine do COFF (332 x86, 34404 x64, 43620 arm64); 0 = qualquer.</summary>
    public int Maq { get; set; }
    public string Label { get; set; } = "";
    public string Severity { get; set; } = Core.Severity.Low;

    public const int MaxPerPolicy = 500;

    /// <summary>Descarta invalidos e a lista de bloqueio, limita a severidade a medium, tira repetidos e corta em 500.</summary>
    public static List<PeTimestampSignature> Clean(IEnumerable<PeTimestampSignature?>? list, DateTime nowUtc)
        => (list ?? Array.Empty<PeTimestampSignature>())
            .Where(s => s is not null && PeStampRules.ValidTs(s.Ts, nowUtc) && s.Maq >= 0 && s.Maq <= ushort.MaxValue)
            .Select(s => new PeTimestampSignature
            {
                Ts = s!.Ts,
                Maq = s.Maq,
                Label = string.IsNullOrWhiteSpace(s.Label) ? "Familia salva" : Text.Truncate(s.Label, 80),
                Severity = PeStampRules.CapPolicy(s.Severity),
            })
            .GroupBy(s => (s.Ts, s.Maq)).Select(g => g.First())
            .Take(MaxPerPolicy)
            .ToList();
}
