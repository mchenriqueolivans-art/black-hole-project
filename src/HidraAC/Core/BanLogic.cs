using System.Drawing;
using System.Text.Json;

namespace HidraAC.Core;

/// <summary>Corpo do 403 banned: {"ban":{"id":12,"reason":"HACKER","since":"..."}}.</summary>
public sealed class BanInfo
{
    public long? Id { get; set; }
    public string? Reason { get; set; }
    public string? Since { get; set; }
}

/// <summary>Quais banimentos este PC ja mostrou (a trava de 40 s aparece uma vez por id, mesmo depois de reiniciar).</summary>
public static class BanMemory
{
    public static bool ShouldShow(BanInfo? ban, IReadOnlyCollection<long> shown)
        => ban?.Id is long id && !shown.Contains(id);

    public static List<long> Parse(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return new();
        try { return JsonSerializer.Deserialize<List<long>>(json) ?? new(); }
        catch (JsonException) { return new(); }
    }

    public static string Serialize(IEnumerable<long> ids) => JsonSerializer.Serialize(ids.Distinct().TakeLast(200).ToList());
}

/// <summary>Geometria da arte de banimento (hidra-ban.jpg) e do cronometro desenhado nela.</summary>
public static class BanArt
{
    public const int LockSeconds = 40;
    public const int SafetySeconds = 45;

    /// <summary>Tamanho da arte original.</summary>
    public static readonly Size ImageSize = new(1672, 941);

    /// <summary>Digitos "00:40" na arte (medidos nos pixels: vermelho forte em x 674..1003, y 780..853).</summary>
    public static readonly RectangleF Digits = new(674, 780, 330, 74);

    /// <summary>Area coberta para apagar os digitos e o brilho deles (dentro da caixa, sem tocar na moldura).</summary>
    public static readonly RectangleF Cover = new(658, 768, 362, 98);

    /// <summary>Modo "contain": maior escala que cabe inteira, centralizada (sobra preta).</summary>
    public static (float Scale, float OffsetX, float OffsetY) Contain(SizeF image, SizeF screen)
    {
        if (image.Width <= 0 || image.Height <= 0 || screen.Width <= 0 || screen.Height <= 0) return (0, 0, 0);
        var s = Math.Min(screen.Width / image.Width, screen.Height / image.Height);
        return (s, (screen.Width - image.Width * s) / 2f, (screen.Height - image.Height * s) / 2f);
    }

    /// <summary>Leva um retangulo da arte para a tela, pela escala do contain.</summary>
    public static RectangleF Map(RectangleF r, (float Scale, float OffsetX, float OffsetY) c)
        => new(c.OffsetX + r.X * c.Scale, c.OffsetY + r.Y * c.Scale, r.Width * c.Scale, r.Height * c.Scale);

    /// <summary>"00:40", "00:07", "01:05". Negativo vira "00:00".</summary>
    public static string Format(double secondsLeft)
    {
        var s = Math.Max(0, (int)Math.Ceiling(secondsLeft - 1e-9));
        return $"{s / 60:00}:{s % 60:00}";
    }

    /// <summary>"Motivo: HACKER · Para contestar, fale com a organização."</summary>
    public static string Footer(string? reason)
        => (string.IsNullOrWhiteSpace(reason) ? "" : $"Motivo: {reason.Trim()} · ") + "Para contestar, fale com a organização.";
}

/// <summary>Trava de banimento: no maximo uma a cada 10 minutos (relogio monotonico).</summary>
public static class BanLockRules
{
    public static readonly TimeSpan MinGap = TimeSpan.FromMinutes(10);

    public static bool CanLock(DateTime? lastMono, DateTime nowMono) => lastMono is null || nowMono - lastMono.Value >= MinGap || nowMono < lastMono.Value;

    /// <summary>Intervalo do vigia de liberacao: banido 20 s (tirar o ban vale quase na hora), desatualizado 60 s.</summary>
    public static TimeSpan WatchEvery(bool banned) => TimeSpan.FromSeconds(banned ? 20 : 60);

    /// <summary>
    /// Trava real que ainda existe este tempo depois do Release(): o processo e encerrado (BlockInput so solta na
    /// thread que bloqueou; se ela travou, encerrar o processo e o unico jeito garantido de devolver mouse/teclado).
    /// </summary>
    public static readonly TimeSpan KillAfter = TimeSpan.FromSeconds(2);

    /// <summary>
    /// Vigia em thread propria: depois de 'after', se 'stillLocked' ainda for true, chama 'kill'. Devolve a thread.
    /// </summary>
    public static Thread StartKillWatchdog(Func<bool> stillLocked, Action kill, TimeSpan after)
    {
        var t = new Thread(() =>
        {
            Thread.Sleep(after);
            bool locked;
            try { locked = stillLocked(); }
            catch { locked = true; }
            if (locked) kill();
        })
        { IsBackground = true, Name = "hidra-trava-vigia" };
        t.Start();
        return t;
    }
}
