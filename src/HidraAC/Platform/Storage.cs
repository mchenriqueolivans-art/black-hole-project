


using System.Security.Cryptography;
using System.Text;
using HidraAC.Core;

namespace HidraAC.Platform;

/// <summary>O que fica salvo no PC depois de parear.</summary>
public sealed class DeviceRecord
{
    public string Server { get; set; } = "";
    public string Token { get; set; } = "";
    public string? PlayerName { get; set; }
    public string? DiscordId { get; set; }
    public string SavedAt { get; set; } = "";
    /// <summary>"Abrir junto com o Windows" (tarefa agendada). Ligado por padrao.</summary>
    public bool StartWithWindows { get; set; } = true;
}

/// <summary>Token em %ProgramData%\HidraAC\device.dat, protegido com DPAPI (LocalMachine + entropia).</summary>
public sealed class TokenStore
{
    private static readonly byte[] Entropy = Encoding.UTF8.GetBytes("HidraAC/device.dat/v1/blackhole");
    public string FilePath { get; }

    public TokenStore(string? filePath = null)
    {
        FilePath = filePath ?? Path.Combine(Log.DataDir, "device.dat");
    }

    public DeviceRecord? Load()
    {
        try
        {
            if (!File.Exists(FilePath)) return null;
            var plain = ProtectedData.Unprotect(File.ReadAllBytes(FilePath), Entropy, DataProtectionScope.LocalMachine);
            var rec = Json.Deserialize<DeviceRecord>(Encoding.UTF8.GetString(plain));
            return rec is null || string.IsNullOrWhiteSpace(rec.Token) ? null : rec;
        }
        catch (Exception ex)
        {
            Log.Warn("device.dat ilegivel; sera preciso parear de novo", ex);
            return null;
        }
    }

    public void Save(DeviceRecord rec)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(FilePath)!);
        var plain = Encoding.UTF8.GetBytes(Json.Serialize(rec));
        var data = ProtectedData.Protect(plain, Entropy, DataProtectionScope.LocalMachine);
        var tmp = FilePath + ".tmp";
        File.WriteAllBytes(tmp, data);
        File.Move(tmp, FilePath, overwrite: true);
    }

    public void Delete()
    {
        try
        {
            if (File.Exists(FilePath)) File.Delete(FilePath);
        }
        catch (Exception ex)
        {
            Log.Warn("nao deu para apagar device.dat", ex);
        }
    }
}


/// <summary>Ids de banimento ja mostrados na trava (%ProgramData%\HidraAC\bans.json).</summary>
public static class BanStore
{
    private static readonly object Lock = new();
    public static string FilePath { get; set; } = Path.Combine(Log.DataDir, "bans.json");

    /// <summary>true = id novo (grava e deve mostrar a trava); false = sem id ou ja mostrado.</summary>
    public static bool TryMarkShown(BanInfo? ban)
    {
        lock (Lock)
        {
            List<long> shown;
            try { shown = BanMemory.Parse(File.Exists(FilePath) ? File.ReadAllText(FilePath) : null); }
            catch (Exception ex) { Log.Warn("bans.json ilegivel", ex); shown = new(); }
            if (!BanMemory.ShouldShow(ban, shown)) return false;
            shown.Add(ban!.Id!.Value);
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(FilePath)!);
                File.WriteAllText(FilePath, BanMemory.Serialize(shown));
            }
            catch (Exception ex)
            {
                Log.Warn("nao deu para gravar bans.json", ex);
            }
            return true;
        }
    }
}

/// <summary>
/// Fila em disco dos achados que nao conseguiram ser enviados (v1.7): %ProgramData%\HidraAC\pendentes.json (pasta so
/// de Administradores/SYSTEM). Reenviada quando a conexao volta, inclusive na proxima abertura: derrubar a internet
/// por 1 minuto nao "apaga" um achado. No maximo 1000 (descarta os mais antigos).
/// </summary>
public sealed class PendingFindings
{
    public const int Max = 1000;
    private readonly object _lock = new();
    private List<Finding>? _items;

    public string FilePath { get; }

    public PendingFindings(string filePath) => FilePath = filePath;

    public int Count
    {
        get { lock (_lock) return Load().Count; }
    }

    public void Add(IEnumerable<Finding> findings)
    {
        lock (_lock)
        {
            var list = Load();
            list.AddRange(findings);
            if (list.Count > Max) list.RemoveRange(0, list.Count - Max);
            Save(list);
        }
    }

    /// <summary>Os primeiros 'max' (sem tirar da fila).</summary>
    public List<Finding> Peek(int max)
    {
        lock (_lock) return Load().Take(max).ToList();
    }

    /// <summary>Tira da fila os que foram enviados (pela referencia, para nao perder os que chegaram no meio).</summary>
    public void Remove(IEnumerable<Finding> sent)
    {
        lock (_lock)
        {
            var set = new HashSet<Finding>(sent, ReferenceEqualityComparer.Instance);
            var list = Load();
            if (list.RemoveAll(set.Contains) > 0) Save(list);
        }
    }

    private List<Finding> Load()
    {
        if (_items is not null) return _items;
        try
        {
            _items = File.Exists(FilePath)
                ? System.Text.Json.JsonSerializer.Deserialize<List<Finding>>(File.ReadAllText(FilePath), Json.Options) ?? new()
                : new();
            _items.RemoveAll(f => f is null || string.IsNullOrWhiteSpace(f.Code));
        }
        catch (Exception ex)
        {
            Log.Warn("pendentes.json ilegivel; comecando vazio", ex);
            _items = new();
        }
        return _items;
    }

    private void Save(List<Finding> list)
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(FilePath)!);
            if (list.Count == 0)
            {
                if (File.Exists(FilePath)) File.Delete(FilePath);
                return;
            }
            var tmp = FilePath + ".tmp";
            File.WriteAllText(tmp, System.Text.Json.JsonSerializer.Serialize(list, Json.Options));
            File.Move(tmp, FilePath, overwrite: true);
        }
        catch (Exception ex)
        {
            Log.Warn("nao deu para gravar pendentes.json", ex);
        }
    }
}

/// <summary>Relogios do vigia de congelamento.</summary>
public static class Clocks
{
    [System.Runtime.InteropServices.DllImport("kernel32.dll")]
    private static extern bool QueryUnbiasedInterruptTime(out ulong time);

    /// <summary>GetTickCount64 (conta o sono do PC).</summary>
    public static long BiasedMs => Environment.TickCount64;

    /// <summary>Tempo acordado em ms (nao conta sono/hibernacao).</summary>
    public static long UnbiasedMs => QueryUnbiasedInterruptTime(out var t) ? (long)(t / 10_000) : Environment.TickCount64;
}
