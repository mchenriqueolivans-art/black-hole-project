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
        _dir = dir ?? Path.Combine(DataDir, "logs");
        try { Directory.CreateDirectory(_dir); } catch { _dir = null; }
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
                if (_currentDay != day)
                {
                    _currentDay = day;
                    Prune();
                }
                File.AppendAllText(Path.Combine(_dir, $"hidra-{day}.log"), line + Environment.NewLine);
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
            var files = new DirectoryInfo(_dir!).GetFiles("hidra-*.log")
                .OrderByDescending(f => f.Name, StringComparer.Ordinal)
                .Skip(7);
            foreach (var f in files)
            {
                try { f.Delete(); } catch { /* ignora */ }
            }
        }
        catch
        {
            // ignora
        }
    }
}
