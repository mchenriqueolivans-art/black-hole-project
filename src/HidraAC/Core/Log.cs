using System.Globalization;

namespace HidraAC.Core;

/// <summary>
/// Log diario em %ProgramData%\HidraAC\logs\hidra-YYYYMMDD.log, guarda os 7 mais recentes.
/// Nunca escreva o token aqui. Falhas de log nunca derrubam o app.
/// </summary>
public static class Log
{
    private static readonly object Lock = new();
    private static string? _dir;
    private static string? _currentDay;

    public static string DataDir => Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "HidraAC");

    public static void Init(string? dir = null)
    {
        lock (Lock)
        {
            _dir = dir ?? Path.Combine(DataDir, "logs");
            _currentDay = null; // primeira linha poda os antigos
            try { Directory.CreateDirectory(_dir); } catch { _dir = null; }
        }
    }

    /// <summary>O log ja tem pasta (Init chamado e deu certo)?</summary>
    public static bool Ready => _dir is not null;

    /// <summary>Desliga o log (so os testes).</summary>
    internal static void Reset()
    {
        lock (Lock)
        {
            _dir = null;
            _currentDay = null;
        }
    }

    /// <summary>Junction/symlink? O Hidra elevado nunca grava nem apaga seguindo link (seguranca, 2026-12-06).</summary>
    private static bool IsReparsePoint(string path)
    {
        try { return (File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0; }
        catch { return false; }
    }

    public static void Info(string msg) => Write("INFO", msg, null);
    public static void Warn(string msg, Exception? ex = null) => Write("WARN", msg, ex);
    public static void Error(string msg, Exception? ex = null) => Write("ERRO", msg, ex);

    private static void Write(string level, string msg, Exception? ex)
    {
        if (_dir is null) return;
        try
        {
            var now = DateTime.Now;
            var day = now.ToString("yyyyMMdd", CultureInfo.InvariantCulture);
            var line = $"{now:yyyy-MM-dd HH:mm:ss.fff} [{level}] {msg}";
            if (ex is not null) line += $" | {ex.GetType().Name}: {ex.Message}";
            lock (Lock)
            {
                var dir = _dir;
                if (dir is null || IsReparsePoint(dir)) return; // pasta do log trocada por link: nao grava
                if (_currentDay != day)
                {
                    _currentDay = day;
                    Prune();
                }
                var file = Path.Combine(dir, $"hidra-{day}.log");
                if (IsReparsePoint(file)) return; // arquivo do dia e link para outro lugar: nao grava
                File.AppendAllText(file, line + Environment.NewLine);
            }
        }
        catch
        {
            // log nunca derruba o app
        }
    }

    private static void Prune()
    {
        try
        {
            if (_dir is null || IsReparsePoint(_dir)) return;
            var files = new DirectoryInfo(_dir).GetFiles("hidra-*.log")
                .OrderByDescending(f => f.Name, StringComparer.Ordinal)
                .Skip(7);
            foreach (var f in files)
            {
                if ((f.Attributes & FileAttributes.ReparsePoint) != 0) continue; // link: nunca apaga o alvo
                if (IsReparsePoint(_dir)) return; // pasta trocada no meio
                try { f.Delete(); } catch { /* ignora */ }
            }
        }
        catch
        {
            // ignora
        }
    }
}
