using System.Drawing;
using System.Text.Json;

namespace HidraAC.Core;

/// <summary>Corpo do 403 banned: {"ban":{"id":12,"reason":"HACKER","since":"..."}}.</summary>
public sealed class BanInfo
{
    public long? Id { get; set; }
    public string? Reason { get; set; }
    public string? Since { get; set; }

    /// <summary>
    /// Aditivo (app 1.14.0, protocolo v1.16): "conta" ou "maquina", quando o site mandar. Ausente = desconhecido (como
    /// antes). So o vigia de ban usa: com outra conta pareada no PC, um token antigo banido so trava se for "maquina".
    /// </summary>
    public string? Escopo { get; set; }
}

/// <summary>Aviso de banimento de outro jogador (v1.10): regras puras do que mostrar e por quanto tempo.</summary>
public static class BanNoticeRules
{
    /// <summary>O aviso fica 10 s na tela.</summary>
    public const int ShowSeconds = 10;

    /// <summary>Mostra so aviso valido e ainda nao mostrado nesta abertura do app.</summary>
    public static bool ShouldShow(BanNotice? n, ISet<long> shown)
        => n is not null && n.Id > 0 && !string.IsNullOrWhiteSpace(n.Name) && !shown.Contains(n.Id);

    public static string Title(BanNotice n) => Clip(n.Name, 40);

    public static string Reason(BanNotice n) => "Motivo: " + (string.IsNullOrWhiteSpace(n.Reason) ? "não informado" : Clip(n.Reason, 120));

    public static string Call(BanNotice n)
        => string.IsNullOrWhiteSpace(n.Message) ? "Todos os jogadores: voltem ao Discord para a análise." : Clip(n.Message, 120);

    private static string Clip(string? s, int max)
    {
        var t = (s ?? "").Replace('\r', ' ').Replace('\n', ' ').Trim();
        return t.Length <= max ? t : t[..(max - 1)] + "…";
    }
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
    /// <summary>
    /// A trava dura 2 minutos (dono, 2026-12-04): antes eram 40 s. Nesses 2 min o PC inteiro fica sem teclado,
    /// sem mouse e sem acesso ao botao de desligar/iniciar.
    /// </summary>
    public const int LockSeconds = 120;

    /// <summary>Rede de seguranca: solta tudo 10 s depois do fim da trava mesmo que a tela esteja presa.</summary>
    public const int SafetySeconds = 130;

    /// <summary>Tamanho da arte (arte nova do dono, 2026-12-04: hidra-ban-novo.jpg, 2000x1126).</summary>
    public static readonly Size ImageSize = new(2000, 1126);

    /// <summary>
    /// Caixa do cronometro: no lugar do cadeado pequeno, entre as duas linhas roxas, logo abaixo de
    /// "USO DE SOFTWARE NAO AUTORIZADO (CHEAT)" (centro em x 1000, y 947). A arte embutida ja vem sem o cadeado
    /// (hidra-ban-novo-limpo.jpg), entao nada precisa ser apagado na hora.
    /// </summary>
    public static readonly RectangleF Digits = new(860, 914, 280, 66);

    /// <summary>Area apagada na hora (vazia: a arte nova ja vem limpa).</summary>
    public static readonly RectangleF Cover = RectangleF.Empty;

    /// <summary>Modo "contain": maior escala que cabe inteira, centralizada (sobra preta).</summary>
    public static (float Scale, float OffsetX, float OffsetY) Contain(SizeF image, SizeF screen)
    {
        if (image.Width <= 0 || image.Height <= 0 || screen.Width <= 0 || screen.Height <= 0) return (0, 0, 0);
        var s = Math.Min(screen.Width / image.Width, screen.Height / image.Height);
        return (s, (screen.Width - image.Width * s) / 2f, (screen.Height - image.Height * s) / 2f);
    }

    /// <summary>Modo "cover": menor escala que enche a tela inteira, centralizada (corta as pontas).</summary>
    public static (float Scale, float OffsetX, float OffsetY) CoverFit(SizeF image, SizeF screen)
    {
        if (image.Width <= 0 || image.Height <= 0 || screen.Width <= 0 || screen.Height <= 0) return (0, 0, 0);
        var s = Math.Max(screen.Width / image.Width, screen.Height / image.Height);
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

/// <summary>Resultado de um reforco do BlockInput (ver <see cref="BanLockRules.Classify"/>).</summary>
public enum ReblockOutcome { Reblocked, AlreadyBlocked, Failed }

/// <summary>Trava de banimento: no maximo uma a cada 10 minutos (relogio monotonico).</summary>
public static class BanLockRules
{
    public static readonly TimeSpan MinGap = TimeSpan.FromMinutes(10);

    public static bool CanLock(DateTime? lastMono, DateTime nowMono) => lastMono is null || nowMono - lastMono.Value >= MinGap || nowMono < lastMono.Value;

    /// <summary>Intervalo do vigia de liberacao: banido 20 s (tirar o ban vale quase na hora), desatualizado 60 s.</summary>
    public static TimeSpan WatchEvery(bool banned) => TimeSpan.FromSeconds(banned ? 20 : 60);

    /// <summary>
    /// A cada quanto tempo o bloqueio e reforçado (relogio do tick de 200 ms). BlockInput e estado GLOBAL: um
    /// TeamViewer/AnyDesk/software de mouse pode solta-lo no meio dos 2 min; o reforco devolve em 1 s.
    /// </summary>
    public static readonly TimeSpan ReassertEvery = TimeSpan.FromSeconds(1);

    internal const long ReassertEveryMs = 1000;

    /// <summary>
    /// Aprimoramento: a cada 5 s os hooks LL de teclado/mouse sao reinstalados (novo antes de soltar o velho). O
    /// Windows remove hook LL em silencio quando a thread demora mais que o LowLevelHooksTimeout para responder.
    /// </summary>
    internal const long RehookEveryMs = 5000;

    /// <summary>Hora de reinstalar os hooks (relogio monotonico em ms).</summary>
    public static bool ShouldRehook(long lastRehookTick, long nowTick) => nowTick - lastRehookTick >= RehookEveryMs;

    /// <summary>
    /// O que o reforco do BlockInput(true) quer dizer. A doc do BlockInput diz que ele devolve 0 quando a entrada JA
    /// esta bloqueada: entao "false" so e falha de verdade se o bloqueio inicial tambem falhou.
    /// </summary>
    public static ReblockOutcome Classify(bool blockInputReturned, bool initiallyBlocked)
        => blockInputReturned ? ReblockOutcome.Reblocked
            : initiallyBlocked ? ReblockOutcome.AlreadyBlocked
            : ReblockOutcome.Failed;

    /// <summary>
    /// Conta os ShowCursor(FALSE) da trava para devolver o cursor certinho no fim. O contador do Windows e por
    /// thread e acumula: esconder a cada 1 s e mostrar uma vez so deixava o cursor sumido de vez nas janelas do Hidra.
    /// Regra: o hide que deixou o contador abaixo de -1 (ja estava escondido) e desfeito na hora e nao e contado.
    /// </summary>
    public sealed class CursorLedger
    {
        /// <summary>Teto de ShowCursor(TRUE) na liberacao (nunca um laco sem fim).</summary>
        public const int MaxRestore = 1000;

        /// <summary>Hides que ficaram valendo (cada um precisa de um ShowCursor(TRUE) na liberacao).</summary>
        public int Hides { get; private set; }

        /// <summary>true = desfaca este hide (ShowCursor(TRUE) ja); false = contado.</summary>
        public bool OnHide(int counterAfterHide)
        {
            if (counterAfterHide < -1) return true;
            Hides++;
            return false;
        }

        public int ShowsToRestore => Math.Min(Hides, MaxRestore);

        public void Reset() => Hides = 0;
    }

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
