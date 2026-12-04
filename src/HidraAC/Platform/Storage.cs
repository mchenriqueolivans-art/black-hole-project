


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
    /// <summary>Hwid lido no pareamento (app 1.6.0): reusado quando a leitura desta abertura falha.</summary>
    public Hwid? Hwid { get; set; }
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
        DataDirGuard.EnsureFor(FilePath);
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


/// <summary>
/// Tokens de vigia (ramo aprimora-drael): %ProgramData%\HidraAC\vigia.dat, com a MESMA protecao do device.dat
/// (DPAPI LocalMachine + entropia propria, pasta so de Administradores/SYSTEM, gravacao atomica). No maximo 3.
/// Lista vazia apaga o arquivo.
/// </summary>
public sealed class WatchTokenStore
{
    private static readonly byte[] Entropy = Encoding.UTF8.GetBytes("HidraAC/vigia.dat/v1/blackhole");
    private readonly object _lock = new();
    public string FilePath { get; }

    public WatchTokenStore(string? filePath = null)
    {
        FilePath = filePath ?? Path.Combine(Log.DataDir, "vigia.dat");
    }

    public List<WatchToken> Load()
    {
        lock (_lock)
        {
            try
            {
                if (!File.Exists(FilePath)) return new();
                var plain = ProtectedData.Unprotect(File.ReadAllBytes(FilePath), Entropy, DataProtectionScope.LocalMachine);
                return DisconnectWatchRules.Normalize(Json.Deserialize<List<WatchToken>>(Encoding.UTF8.GetString(plain)));
            }
            catch (Exception ex)
            {
                Log.Warn("vigia.dat ilegivel; vigia comeca vazio", ex);
                return new();
            }
        }
    }

    /// <summary>Grava a lista (ja normalizada: 3 no maximo). Vazia = apaga o arquivo. Nunca lanca.</summary>
    public bool Save(IEnumerable<WatchToken> list)
    {
        lock (_lock)
        {
            try
            {
                var clean = DisconnectWatchRules.Normalize(list);
                if (clean.Count == 0)
                {
                    if (File.Exists(FilePath)) File.Delete(FilePath);
                    return true;
                }
                DataDirGuard.EnsureFor(FilePath);
                var plain = Encoding.UTF8.GetBytes(Json.Serialize(clean));
                var data = ProtectedData.Protect(plain, Entropy, DataProtectionScope.LocalMachine);
                var tmp = FilePath + ".tmp";
                File.WriteAllBytes(tmp, data);
                File.Move(tmp, FilePath, overwrite: true);
                return true;
            }
            catch (Exception ex)
            {
                Log.Warn("nao deu para gravar vigia.dat", ex);
                return false;
            }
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
                DataDirGuard.EnsureFor(FilePath);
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
    /// <summary>Recusado pelo servidor (4xx que nao seja 429) este numero de vezes: vai para rejeitados.json.</summary>
    public const int MaxRejections = 3;
    private readonly object _lock = new();
    private List<PendingFinding>? _items;

    public string FilePath { get; }

    /// <summary>Lotes que o servidor recusou 3 vezes (fora da fila; guardados para conferencia).</summary>
    public string RejectedPath => Path.Combine(Path.GetDirectoryName(FilePath) ?? ".", "rejeitados.json");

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
            list.AddRange(findings.Select(f => new PendingFinding { Finding = f }));
            if (list.Count > Max) list.RemoveRange(0, list.Count - Max);
            Save(list);
        }
    }

    /// <summary>Os primeiros 'max' (sem tirar da fila).</summary>
    public List<Finding> Peek(int max)
    {
        lock (_lock) return Load().Take(max).Select(p => p.Finding).ToList();
    }

    /// <summary>Tira da fila os que foram enviados (pela referencia, para nao perder os que chegaram no meio).</summary>
    public void Remove(IEnumerable<Finding> sent)
    {
        lock (_lock)
        {
            var set = new HashSet<Finding>(sent, ReferenceEqualityComparer.Instance);
            var list = Load();
            if (list.RemoveAll(p => set.Contains(p.Finding)) > 0) Save(list);
        }
    }

    /// <summary>
    /// O servidor recusou o lote (4xx que nao e 429). Na 3a recusa sai da fila para rejeitados.json, para nao ficar
    /// na frente gastando o limite por hora. Devolve quantos foram para rejeitados.
    /// </summary>
    public int Rejected(IEnumerable<Finding> batch, int status)
    {
        lock (_lock)
        {
            var set = new HashSet<Finding>(batch, ReferenceEqualityComparer.Instance);
            var list = Load();
            var gone = new List<PendingFinding>();
            foreach (var p in list.Where(p => set.Contains(p.Finding)))
            {
                p.Rejections++;
                p.LastStatus = status;
                if (p.Rejections >= MaxRejections) gone.Add(p);
            }
            if (gone.Count > 0)
            {
                list.RemoveAll(gone.Contains);
                AppendRejected(gone);
            }
            Save(list);
            return gone.Count;
        }
    }

    private void AppendRejected(List<PendingFinding> gone)
    {
        try
        {
            var old = new List<PendingFinding>();
            if (File.Exists(RejectedPath))
            {
                try { old = System.Text.Json.JsonSerializer.Deserialize<List<PendingFinding>>(File.ReadAllText(RejectedPath), Json.Options) ?? new(); }
                catch (System.Text.Json.JsonException) { old = new(); }
            }
            old.AddRange(gone);
            if (old.Count > Max) old.RemoveRange(0, old.Count - Max);
            WriteAtomic(RejectedPath, System.Text.Json.JsonSerializer.Serialize(old, Json.Options));
            Log.Warn($"{gone.Count} achado(s) recusado(s) {MaxRejections}x pelo servidor: movidos para rejeitados.json");
        }
        catch (Exception ex)
        {
            Log.Warn("nao deu para gravar rejeitados.json", ex);
        }
    }

    private List<PendingFinding> Load()
    {
        if (_items is not null) return _items;
        _items = new();
        try
        {
            if (File.Exists(FilePath)) _items = Parse(File.ReadAllText(FilePath));
        }
        catch (Exception ex)
        {
            Log.Warn("pendentes.json ilegivel; comecando vazio", ex);
            _items = new();
        }
        return _items;
    }

    /// <summary>Formato 1.6.0: [{finding:{...}, rejections, last_status}]. Aceita o da 1.5.0 (lista de achados).</summary>
    internal static List<PendingFinding> Parse(string json)
    {
        using var doc = System.Text.Json.JsonDocument.Parse(json);
        var list = new List<PendingFinding>();
        foreach (var el in doc.RootElement.EnumerateArray())
        {
            if (el.ValueKind != System.Text.Json.JsonValueKind.Object) continue;
            var entry = el.TryGetProperty("finding", out _)
                ? System.Text.Json.JsonSerializer.Deserialize<PendingFinding>(el, Json.Options)
                : new PendingFinding { Finding = System.Text.Json.JsonSerializer.Deserialize<Finding>(el, Json.Options)! };
            if (entry?.Finding is { Code.Length: > 0 }) list.Add(entry);
        }
        return list;
    }

    private void Save(List<PendingFinding> list)
    {
        try
        {
            if (list.Count == 0)
            {
                if (File.Exists(FilePath)) File.Delete(FilePath);
                return;
            }
            WriteAtomic(FilePath, System.Text.Json.JsonSerializer.Serialize(list, Json.Options));
        }
        catch (Exception ex)
        {
            Log.Warn("nao deu para gravar pendentes.json", ex);
        }
    }

    private static void WriteAtomic(string path, string text)
    {
        DataDirGuard.EnsureFor(path);
        var tmp = path + ".tmp";
        File.WriteAllText(tmp, text);
        File.Move(tmp, path, overwrite: true);
    }
}

/// <summary>Um achado na fila em disco e quantas vezes o servidor o recusou.</summary>
public sealed class PendingFinding
{
    public Finding Finding { get; set; } = new();
    public int Rejections { get; set; }
    public int LastStatus { get; set; }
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
