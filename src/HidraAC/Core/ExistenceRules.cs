namespace HidraAC.Core;

/// <summary>
/// App 1.17.0: quando da para dizer que um arquivo "foi apagado" (pura, testavel). So com certeza: o Windows disse
/// "arquivo nao encontrado" e a pasta onde ele estava continua la. Sem acesso, unidade fora, caminho que mudou de
/// unidade (o numero do volume troca entre boots) ou perfil de outra conta: desconhecido (null), e quem chama nao acusa.
/// </summary>
public static class ExistenceRules
{
    public const int ErrorFileNotFound = 2;
    public const int ErrorPathNotFound = 3;
    public const int ErrorAccessDenied = 5;
    public const int ErrorSharingViolation = 32;
    public const int ErrorLockViolation = 33;

    /// <summary>"X:\..." (caminho DOS com letra).</summary>
    public static bool LooksLikeDosPath(string? p)
        => p is { Length: >= 4 } && char.IsAsciiLetter(p[0]) && p[1] == ':' && p[2] == '\\';

    /// <summary>
    /// Resposta a partir do erro do GetFileAttributesEx.
    /// <list type="bullet">
    /// <item>arquivo em uso (32/33): existe.</item>
    /// <item>2 (nao encontrado): apagado so se a pasta-mae existe; senao desconhecido.</item>
    /// <item>3 (pasta nao encontrada): na unidade do Windows, apagado (a pasta inteira sumiu); em outra unidade,
    /// desconhecido (o \Device\HarddiskVolumeN do SRUM/BAM/Amcache pode ter virado outra letra depois de um boot com
    /// disco/pendrive a mais ou a menos).</item>
    /// <item>acesso negado e qualquer outro erro: desconhecido.</item>
    /// </list>
    /// </summary>
    public static bool? FromError(int win32Error, bool onSystemDrive, bool? parentExists) => win32Error switch
    {
        ErrorSharingViolation or ErrorLockViolation => true,
        ErrorFileNotFound => parentExists == true ? false : null,
        ErrorPathNotFound => onSystemDrive ? false : null,
        _ => null,
    };

    /// <summary>
    /// Caminho dentro do perfil de OUTRA conta do Windows (X:\Users\Outro\...), comparado com o perfil atual.
    /// Users\Public e Users\Default nao contam como outra conta.
    /// </summary>
    public static bool IsOtherProfile(string path, string? currentProfile)
    {
        if (!LooksLikeDosPath(path)) return false;
        var rest = path[3..];
        if (!rest.StartsWith(@"Users\", StringComparison.OrdinalIgnoreCase)) return false;
        var name = rest[6..];
        var cut = name.IndexOf('\\');
        if (cut <= 0) return false;
        var profileDir = path[..(3 + 6 + cut)];
        if (name[..cut] is var n && (n.Equals("Public", StringComparison.OrdinalIgnoreCase) || n.Equals("Default", StringComparison.OrdinalIgnoreCase)))
            return false;
        var cur = (currentProfile ?? "").TrimEnd('\\');
        return cur.Length == 0 || !profileDir.Equals(cur, StringComparison.OrdinalIgnoreCase);
    }
}
