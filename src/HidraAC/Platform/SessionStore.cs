using System.Security.Cryptography;
using System.Text;
using HidraAC.Core;

namespace HidraAC.Platform;

/// <summary>
/// Diario da sessao (v1.11) em %ProgramData%\HidraAC\sessao.dat, protegido com DPAPI (LocalMachine + entropia) e
/// gravado de forma atomica (tmp + rename): tomada puxada no meio da gravacao nao corrompe o anterior.
/// Nunca derruba o app: erro de disco so vai para o log.
/// </summary>
public sealed class SessionStore
{
    private static readonly byte[] Entropy = Encoding.UTF8.GetBytes("HidraAC/sessao.dat/v1/blackhole");
    private readonly object _lock = new();
    private SessionJournalData _data = new();
    private readonly bool _real;
    private bool _begun;

    public string FilePath { get; }

    /// <summary>Diario desta abertura (para a trava de banimento marcar que foi o proprio Hidra que fechou).</summary>
    public static SessionStore? Current { get; private set; }

    /// <param name="filePath">null = %ProgramData%; testes passam um arquivo temporario.</param>
    public SessionStore(string? filePath = null)
    {
        _real = filePath is null;
        FilePath = filePath ?? Path.Combine(Log.DataDir, "sessao.dat");
    }

    /// <summary>Le o diario anterior, classifica e grava o novo. Devolve o relato a mandar no 1o sinal (ou null).</summary>
    public PrevRun? Begin(string bootId, bool paired)
    {
        SessionJournalData? previous = null;
        var unreadable = false;
        try
        {
            if (File.Exists(FilePath))
            {
                var plain = ProtectedData.Unprotect(File.ReadAllBytes(FilePath), Entropy, DataProtectionScope.LocalMachine);
                previous = Json.Deserialize<SessionJournalData>(Encoding.UTF8.GetString(plain));
                unreadable = previous is null;
            }
        }
        catch (Exception ex)
        {
            Log.Warn("diario da sessao ilegivel", ex);
            unreadable = true;
        }

        var now = DateTime.UtcNow;
        var data = SessionJournalRules.Begin(bootId, now, previous, unreadable, missing: paired, Classify);
        lock (_lock) _data = data;
        Volatile.Write(ref _begun, true);
        Save();
        if (_real) Current = this;
        if (data.Pending is { } p)
            Log.Info($"sessao anterior: {(p.Missing ? "diario sumiu" : p.Ended)}{(p.Reason is null ? "" : " (" + p.Reason + ")")}{(p.By is null ? "" : " por " + p.By)}{(p.Usb is { Count: > 0 } u ? $", {u.Count} USB removido(s)" : "")}");
        return data.Pending;
    }

    private static PrevRun Classify(SessionJournalData j)
    {
        var last = SessionJournalRules.Parse(j.LastBeatAt) ?? SessionJournalRules.Parse(j.StartedAt) ?? DateTime.UtcNow.AddDays(-1);
        var boot = DateTime.UtcNow - TimeSpan.FromMilliseconds(Environment.TickCount64);
        var since = last.AddMinutes(-1);
        try
        {
            var system = EventReader.Read("System", Since(new[] { 41, 1074, 6005, 6006, 6008, 12, 13 }, since), 200);
            var app = EventReader.Read("Application", Since(new[] { 1000, 1026 }, since), 100);
            return SessionJournalRules.Classify(j, boot, system, app, eventsOk: true);
        }
        catch (Exception ex)
        {
            Log.Warn("eventos do desligamento ilegiveis", ex);
            return SessionJournalRules.Classify(j, boot, Array.Empty<EventInfo>(), Array.Empty<EventInfo>(), eventsOk: false);
        }
    }

    /// <summary>XPath: ids dados a partir de um instante (UTC).</summary>
    public static string Since(IEnumerable<int> ids, DateTime utc)
    {
        var idExpr = string.Join(" or ", ids.Select(i => $"EventID={i}"));
        var iso = utc.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", System.Globalization.CultureInfo.InvariantCulture);
        return $"*[System[({idExpr}) and TimeCreated[@SystemTime>='{iso}']]]";
    }

    /// <summary>Atualiza o diario e grava (cada chamada grava; chamar no maximo a cada poucos segundos).</summary>
    public void Update(Action<SessionJournalData> change)
    {
        lock (_lock) change(_data);
        Save();
    }

    public SessionJournalData Snapshot()
    {
        lock (_lock) return Json.Deserialize<SessionJournalData>(Json.Serialize(_data))!;
    }

    /// <summary>"vivo" a cada 10 s, com jogo/analise do momento.</summary>
    public void Alive(bool game, bool review)
        => Update(d =>
        {
            d.LastBeatAt = Finding.FormatUtc(DateTime.UtcNow);
            d.Game = game;
            d.Review = review;
        });

    /// <summary>1o sinal aceito: o servidor ja recebeu o relato da sessao anterior.</summary>
    public void Acked()
    {
        bool changed;
        lock (_lock)
        {
            changed = !_data.Acked || _data.Pending is not null;
            _data.Acked = true;
            _data.Pending = null;
        }
        if (changed) Save();
    }

    /// <param name="how">"sair" (menu), "windows" (Windows encerrando) ou "hidra" (o proprio Hidra se encerrou).</param>
    public void MarkClosed(string how)
        => Update(d =>
        {
            d.Closed = how;
            d.ClosedAt = Finding.FormatUtc(DateTime.UtcNow);
            d.LastBeatAt = d.ClosedAt;
        });

    public void AddUsb(UsbRemoval r) => Update(d => SessionJournalRules.AddUsb(d, r, DateTime.UtcNow));

    /// <summary>"Desconectar este PC": sem pareamento, o proximo diario nao tem o que contar.</summary>
    public void Delete()
    {
        Volatile.Write(ref _begun, false);
        try
        {
            if (File.Exists(FilePath)) File.Delete(FilePath);
        }
        catch (Exception ex)
        {
            Log.Warn("nao deu para apagar o diario da sessao", ex);
        }
    }

    private void Save()
    {
        // Antes do Begin o arquivo ainda e o da sessao ANTERIOR: gravar agora apagaria o relato.
        if (!Volatile.Read(ref _begun)) return;
        try
        {
            if (_real) DataDirGuard.EnsureFor(FilePath);
            // Tudo no mesmo lock: gravacoes de threads diferentes nao trocam o .tmp nem gravam um estado velho por cima.
            lock (_lock)
            {
                var plain = Encoding.UTF8.GetBytes(Json.Serialize(_data));
                var data = ProtectedData.Protect(plain, Entropy, DataProtectionScope.LocalMachine);
                var tmp = FilePath + ".tmp";
                File.WriteAllBytes(tmp, data);
                File.Move(tmp, FilePath, overwrite: true);
            }
        }
        catch (Exception ex)
        {
            Log.Warn("gravar o diario da sessao falhou", ex);
        }
    }
}
