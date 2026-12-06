namespace HidraAC.Core;

/// <summary>
/// Atualizacao automatica (protocolo v1.18, app 1.16.0; dono, 2026-12-05). Regras puras (testaveis sem rede):
///  - so aceita oferta valida: versao maior que a atual, SHA-256 em hex, tamanho entre 1 MB e 200 MB;
///  - so roda o exe instalado em %ProgramFiles%\HidraAC (build de teste e exe solto em Downloads nao se atualizam);
///  - nunca com jogo aberto, analise da staff, teste de menu ou banimento na tela; o servidor ja filtra, o app confere de novo;
///  - no maximo uma tentativa a cada 30 min (download que falhou nao vira laco);
///  - o arquivo baixado so vale se tamanho, impressao digital e versao do exe baterem com a oferta.
///  - (seguranca, 2026-12-06) a oferta so vale com "sig" = assinatura ECDSA P-256 do dono (chave privada fora do
///    servidor; aqui so a publica). Sem assinatura valida nada e baixado: quem invadir o site nao consegue mandar um
///    exe dele para os PCs. Assinar: tools/assinar-atualizacao.js.
/// Depois de conferido: o app fecha pelo caminho normal ("sair") e abre o exe novo com --esperar=&lt;pid&gt;; ele espera
/// este processo terminar e o Installer copia para Arquivos de Programas (nunca rebaixa).
/// </summary>
public static class UpdateRules
{
    public const long MinBytes = 1L * 1024 * 1024;
    public const long MaxBytes = 200L * 1024 * 1024;
    public static readonly TimeSpan RetryGap = TimeSpan.FromMinutes(30);
    public const string StagingDir = "atualizacao";
    public const string WaitFlag = "--esperar=";

    /// <summary>
    /// Chave publica de atualizacao (ECDSA P-256, SubjectPublicKeyInfo DER em base64). A privada fica so com o dono,
    /// fora da Square Cloud e do GitHub.
    /// </summary>
    public const string UpdatePublicKey =
        "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE2y4Gm15lPqzmC6YuYglF6VZ/8uTxCrkYWxU/+lNimlReoCCuhR+U5PbAuQ6uyN2CVLpCG/fzdreO8Zh4ARvhbg==";

    /// <summary>Texto assinado: "hidra-update|v1|{versao 3 partes}|{sha256 hex minusculo}|{tamanho decimal}".</summary>
    public static string SignedText(string version, string sha256, long size)
        => "hidra-update|v1|" + version + "|" + sha256 + "|" + size.ToString(System.Globalization.CultureInfo.InvariantCulture);

    /// <summary>Assinatura (ECDSA P-256/SHA-256, IEEE P1363, base64) confere com a chave publica (padrao: a embutida)?</summary>
    public static bool SignatureOk(string version, string sha256, long size, string? sig, string? publicKey = null)
    {
        if (string.IsNullOrWhiteSpace(sig) || sig.Length > 200) return false;
        try
        {
            var raw = Convert.FromBase64String(sig.Trim());
            if (raw.Length != 64) return false; // P-256 em IEEE P1363: r||s com 32 bytes cada
            using var ec = System.Security.Cryptography.ECDsa.Create();
            ec.ImportSubjectPublicKeyInfo(Convert.FromBase64String(publicKey ?? UpdatePublicKey), out _);
            if (ec.KeySize != 256) return false;
            var data = System.Text.Encoding.UTF8.GetBytes(SignedText(version, sha256, size));
            return ec.VerifyData(data, raw, System.Security.Cryptography.HashAlgorithmName.SHA256,
                System.Security.Cryptography.DSASignatureFormat.IeeeP1363FixedFieldConcatenation);
        }
        catch (Exception ex) when (ex is FormatException or System.Security.Cryptography.CryptographicException)
        {
            return false;
        }
    }

    /// <summary>
    /// Oferta usavel (normalizada) ou null. So passa com assinatura valida sobre os valores normalizados
    /// ('publicKey' so muda nos testes).
    /// </summary>
    public static UpdateOffer? Clean(UpdateOffer? offer, Version? current, string? publicKey = null)
    {
        if (offer is null || current is null) return null;
        var sha = FingerprintRules.NormalizeSha(offer.Sha256);
        if (sha.Length == 0) return null;
        if (offer.Size < MinBytes || offer.Size > MaxBytes) return null;
        if (!TryVersion(offer.Version, out var v) || v <= Normalize(current)) return null;
        var version = v.ToString(3);
        if (!SignatureOk(version, sha, offer.Size, offer.Sig, publicKey)) return null;
        return new UpdateOffer { Version = version, Sha256 = sha, Size = offer.Size, Sig = offer.Sig!.Trim() };
    }

    public readonly record struct Context(bool RunningInstalled, bool TestBuild, bool GameOpen, bool Review, bool Probing, bool Banned);

    /// <summary>true = pode tentar agora.</summary>
    public static bool CanStart(Context c)
        => c.RunningInstalled && !c.TestBuild && !c.GameOpen && !c.Review && !c.Probing && !c.Banned;

    /// <summary>Uma tentativa a cada 30 min (por versao). Anota a tentativa quando libera.</summary>
    public static bool ShouldTry(IDictionary<string, DateTime> tried, string version, DateTime nowUtc)
    {
        if (tried.TryGetValue(version, out var last) && nowUtc >= last && nowUtc - last < RetryGap) return false;
        tried[version] = nowUtc;
        return true;
    }

    /// <summary>O arquivo baixado e exatamente o oferecido?</summary>
    public static bool Verify(UpdateOffer offer, long size, string? sha256, string? fileVersion)
    {
        if (size != offer.Size) return false;
        if (!string.Equals(FingerprintRules.NormalizeSha(sha256), offer.Sha256, StringComparison.Ordinal)) return false;
        return TryVersion(fileVersion, out var v) && TryVersion(offer.Version, out var want) && v == want;
    }

    /// <summary>Nome do exe baixado na pasta de atualizacao: so a versao em numeros ("HidraAC-1.17.0.exe").</summary>
    public static string StagedName(string version)
        => "HidraAC-" + (TryVersion(version, out var v) ? v.ToString(3) : "") + ".exe";

    public static string WaitArg(int pid) => WaitFlag + pid.ToString(System.Globalization.CultureInfo.InvariantCulture);

    /// <summary>Argumentos do Hidra instalado aberto pelo exe baixado: sem o --esperar (o antigo ja fechou).</summary>
    public static IReadOnlyList<string> InstalledArgs(IEnumerable<string> args)
        => args.Where(a => !a.StartsWith(WaitFlag, StringComparison.OrdinalIgnoreCase)).ToList();

    /// <summary>"1.16.0", "1.16.0.0" -> Version com 3 partes (Build &gt;= 0).</summary>
    public static bool TryVersion(string? text, out Version version)
    {
        version = new Version(0, 0, 0);
        if (!Version.TryParse((text ?? "").Trim(), out var v)) return false;
        version = Normalize(v);
        return true;
    }

    private static Version Normalize(Version v) => new(v.Major, v.Minor, Math.Max(0, v.Build));
}
