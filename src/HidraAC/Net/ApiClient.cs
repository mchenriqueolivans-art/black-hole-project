using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using HidraAC.Core;

namespace HidraAC.Net;

public sealed class ApiResult<T>
{
    /// <summary>Codigo HTTP (0 = falha de rede/timeout).</summary>
    public int Status { get; init; }
    public bool NetworkError => Status == 0;
    /// <summary>Estourou o tempo (rede lenta); num upload grande nao conta como falha do batimento.</summary>
    public bool TimedOut { get; init; }
    public T? Data { get; init; }
    public string? Error { get; init; }
    public string? Message { get; init; }
    public BanInfo? Ban { get; init; }
    public bool Ok => Status is >= 200 and < 300 && Data is not null;

    // Fatal so com status E corpo JSON do servidor: um 401/403 em HTML de proxy/Cloudflare NAO desconecta nem bane.
    public bool Revoked => Status == 401 && Error == "revoked";
    public bool Banned => Status == 403 && Error == "banned";
    public bool Outdated => Status == 426 && Error == "outdated";
    public bool Stale => Status == 409;

    /// <summary>
    /// Falha passageira (vale esperar e tentar de novo): rede, 408/429, 5xx, 401/403/426 sem o erro do servidor
    /// (proxy, portal de wi-fi) e 2xx que nao e o JSON esperado.
    /// </summary>
    public bool Transient => NetworkError || Status is 408 or 429 || Status >= 500
        || (Status is 401 or 403 or 426 && !Revoked && !Banned && !Outdated)
        || (Status is >= 200 and < 300 && Data is null);
}

/// <summary>
/// Um HttpClient so, User-Agent HidraAC/versao. Tempo maximo por chamada: 10 s para JSON, 120 s para upload
/// (print/telagem grandes em internet lenta). Nunca lanca excecao (so cancelamento pedido por quem chamou).
/// </summary>
public sealed class ApiClient : IDisposable
{
    private readonly HttpClient _http;
    private volatile string? _token;

    public static readonly TimeSpan JsonTimeout = TimeSpan.FromSeconds(10);
    public static readonly TimeSpan UploadTimeout = TimeSpan.FromSeconds(120);

    public Uri BaseUri { get; }

    public ApiClient(Uri baseUri, string appVersion)
    {
        BaseUri = baseUri;
        _http = new HttpClient(CreateHandler())
        {
            BaseAddress = baseUri,
            Timeout = Timeout.InfiniteTimeSpan, // o tempo e por chamada (SendAsync)
            MaxResponseContentBufferSize = MaxResponseBytes, // resposta maior que 1 MB vira erro (tratado como falha de rede)
        };
        _http.DefaultRequestHeaders.UserAgent.Add(new ProductInfoHeaderValue("HidraAC", appVersion));
        _http.DefaultRequestHeaders.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
    }

    public const int MaxResponseBytes = 1024 * 1024;

    /// <summary>
    /// TLS 1.2 ou 1.3, validacao de certificado PADRAO do Windows (nenhum callback que aceite certificado invalido),
    /// sem seguir redirecionamento (nao manda o token para outro lugar).
    /// </summary>
    internal static SocketsHttpHandler CreateHandler() => new()
    {
        AllowAutoRedirect = false,
        PooledConnectionLifetime = TimeSpan.FromMinutes(5),
        AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate,
        ConnectTimeout = TimeSpan.FromSeconds(10),
        SslOptions = new System.Net.Security.SslClientAuthenticationOptions
        {
            EnabledSslProtocols = System.Security.Authentication.SslProtocols.Tls12 | System.Security.Authentication.SslProtocols.Tls13,
        },
    };

    /// <summary>Token do aparelho (nunca vai para o log).</summary>
    public string? Token { get => _token; set => _token = value; }

    public Task<ApiResult<T>> PostJsonAsync<T>(string path, object body, bool auth, CancellationToken ct)
    {
        var req = new HttpRequestMessage(HttpMethod.Post, path)
        {
            Content = new StringContent(JsonSerializer.Serialize(body, body.GetType(), Json.Options), Encoding.UTF8, "application/json"),
        };
        return SendAsync<T>(req, auth, JsonTimeout, ct);
    }

    public Task<ApiResult<T>> GetJsonAsync<T>(string path, CancellationToken ct)
        => SendAsync<T>(new HttpRequestMessage(HttpMethod.Get, path), true, JsonTimeout, ct);

    /// <summary>
    /// GET com um token so desta chamada (vigia de ban depois de "Desconectar este PC"): o <see cref="Token"/>
    /// principal nao muda. Token vazio = sem Authorization. O token nunca vai para o log.
    /// </summary>
    public Task<ApiResult<T>> GetJsonWithTokenAsync<T>(string path, string bearer, CancellationToken ct)
        => SendAsync<T>(new HttpRequestMessage(HttpMethod.Get, path), true, JsonTimeout, ct, bearer ?? "");

    public Task<ApiResult<T>> PostBytesAsync<T>(string path, byte[] body, string contentType,
        IEnumerable<KeyValuePair<string, string>> headers, CancellationToken ct, string? contentEncoding = null)
    {
        var content = new ByteArrayContent(body);
        content.Headers.ContentType = new MediaTypeHeaderValue(contentType);
        if (contentEncoding is not null) content.Headers.ContentEncoding.Add(contentEncoding);
        var req = new HttpRequestMessage(HttpMethod.Post, path) { Content = content };
        foreach (var (k, v) in headers) req.Headers.TryAddWithoutValidation(k, v);
        return SendAsync<T>(req, true, UploadTimeout, ct);
    }

    /// <summary>Tempo maximo do download da atualizacao (~70 MB em internet lenta).</summary>
    public static readonly TimeSpan DownloadTimeout = TimeSpan.FromMinutes(15);

    /// <summary>
    /// v1.18: GET que grava o corpo num arquivo (atualizacao do app), sem passar pelo limite de 1 MB das respostas JSON.
    /// Para se passar de maxBytes; calcula o SHA-256 enquanto grava. Nunca lanca (so cancelamento de quem chamou).
    /// </summary>
    public async Task<DownloadResult> DownloadToFileAsync(string path, string file, long maxBytes, CancellationToken ct)
    {
        using var req = new HttpRequestMessage(HttpMethod.Get, path);
        if (_token is { Length: > 0 } t) req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", t);
        using var limit = CancellationTokenSource.CreateLinkedTokenSource(ct);
        limit.CancelAfter(DownloadTimeout);
        try
        {
            using var resp = await _http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, limit.Token).ConfigureAwait(false);
            var status = (int)resp.StatusCode;
            if (status is < 200 or >= 300) return new DownloadResult(status, 0, "");
            if (resp.Content.Headers.ContentLength is long len && len > maxBytes) return new DownloadResult(413, 0, "");
            await using var input = await resp.Content.ReadAsStreamAsync(limit.Token).ConfigureAwait(false);
            using var sha = System.Security.Cryptography.IncrementalHash.CreateHash(System.Security.Cryptography.HashAlgorithmName.SHA256);
            long total = 0;
            await using (var output = new FileStream(file, FileMode.Create, FileAccess.Write, FileShare.None, 81920, FileOptions.Asynchronous))
            {
                var buf = new byte[81920];
                int n;
                while ((n = await input.ReadAsync(buf, limit.Token).ConfigureAwait(false)) > 0)
                {
                    total += n;
                    if (total > maxBytes) return new DownloadResult(413, 0, "");
                    sha.AppendData(buf, 0, n);
                    await output.WriteAsync(buf.AsMemory(0, n), limit.Token).ConfigureAwait(false);
                }
            }
            return new DownloadResult(status, total, Convert.ToHexString(sha.GetHashAndReset()).ToLowerInvariant());
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception ex)
        {
            Log.Warn("rede: download " + path + " falhou: " + ex.GetType().Name);
            return new DownloadResult(0, 0, "");
        }
    }

    /// <param name="tokenOverride">null = token principal; texto = usa este so nesta chamada.</param>
    private async Task<ApiResult<T>> SendAsync<T>(HttpRequestMessage req, bool auth, TimeSpan timeout, CancellationToken ct,
        string? tokenOverride = null)
    {
        using (req)
        {
            if (auth && (tokenOverride ?? _token) is { Length: > 0 } t)
                req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", t);
            using var limit = CancellationTokenSource.CreateLinkedTokenSource(ct);
            limit.CancelAfter(timeout);
            try
            {
                using var resp = await _http.SendAsync(req, limit.Token).ConfigureAwait(false);
                var status = (int)resp.StatusCode;
                var text = await resp.Content.ReadAsStringAsync(limit.Token).ConfigureAwait(false);
                return Parse<T>(status, text);
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                throw;
            }
            catch (OperationCanceledException)
            {
                Log.Warn($"rede: {req.Method} {req.RequestUri} passou de {timeout.TotalSeconds:0} s");
                return new ApiResult<T> { Status = 0, Error = "network", Message = "tempo esgotado", TimedOut = true };
            }
            catch (Exception ex)
            {
                // HttpRequestException, IOException, InvalidOperationException (corpo estranho)...: nunca derruba quem chamou
                Log.Warn($"rede: {req.Method} {req.RequestUri} falhou: {ex.GetType().Name}");
                return new ApiResult<T> { Status = 0, Error = "network", Message = ex.Message };
            }
        }
    }

    /// <summary>Le a resposta: JSON do servidor ou so o status (corpo HTML/estranho).</summary>
    internal static ApiResult<T> Parse<T>(int status, string text)
    {
        ErrorResponse? err = null;
        T? data = default;
        try
        {
            if (status is >= 200 and < 300)
            {
                err = Json.Deserialize<ErrorResponse>(text);
                if (err is { Ok: false, Error: not null })
                    return new ApiResult<T> { Status = 500, Error = err.Error, Message = err.Message };
                data = Json.Deserialize<T>(text);
            }
            else if (text.Length > 0)
            {
                err = Json.Deserialize<ErrorResponse>(text);
            }
        }
        catch (Exception ex) when (ex is JsonException or NotSupportedException or ArgumentException)
        {
            // corpo nao e JSON: fica so o status
            err = null;
            data = default;
        }
        return new ApiResult<T> { Status = status, Data = data, Error = err?.Error, Message = err?.Message, Ban = err?.Ban };
    }

    public void Dispose() => _http.Dispose();
}

/// <summary>v1.18: resultado do download da atualizacao (Status 0 = rede, 413 = maior que o permitido).</summary>
public sealed record DownloadResult(int Status, long Size, string Sha256)
{
    public bool Ok => Status is >= 200 and < 300 && Size > 0;
}

/// <summary>Mensagens em portugues simples para os erros do servidor.</summary>
public static class ErrorText
{
    public static string For<T>(ApiResult<T> r)
    {
        if (r.NetworkError) return "Sem conexão com o servidor. Confira sua internet e tente de novo.";
        if (!string.IsNullOrWhiteSpace(r.Message)) return r.Message!;
        return r.Error switch
        {
            "invalid_code" => "Código inválido ou vencido. Pegue outro no launcher, em HIDRA SECURITY.",
            "launcher_code" => "Esse código é do launcher. Cole no launcher, em HIDRA SECURITY, e clique em ATIVAR.",
            "banned" => "Esta conta ou este PC está banido dos campeonatos.",
            "outdated" => "Seu Hidra AC está desatualizado. Baixe a versão nova no site.",
            "rate_limited" => "Muitas tentativas. Espere um minuto e tente de novo.",
            "revoked" => "Este PC foi desconectado. Pegue um código novo no launcher, em HIDRA SECURITY.",
            _ => r.Status switch
            {
                400 => "Código inválido ou vencido. Pegue outro no launcher, em HIDRA SECURITY.",
                429 => "Muitas tentativas. Espere um minuto e tente de novo.",
                _ => $"Algo deu errado no servidor (código {r.Status}). Tente de novo.",
            },
        };
    }
}
