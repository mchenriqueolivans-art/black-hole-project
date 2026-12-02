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
    public T? Data { get; init; }
    public string? Error { get; init; }
    public string? Message { get; init; }
    public BanInfo? Ban { get; init; }
    public bool Ok => Status is >= 200 and < 300 && Data is not null;

    public bool Revoked => Status == 401;
    public bool Banned => Status == 403;
    public bool Outdated => Status == 426;
    public bool Stale => Status == 409;
}

/// <summary>Um HttpClient so, timeout de 10 s, User-Agent HidraAC/versao. Nunca lanca excecao de rede.</summary>
public sealed class ApiClient : IDisposable
{
    private readonly HttpClient _http;
    private volatile string? _token;

    public Uri BaseUri { get; }

    public ApiClient(Uri baseUri, string appVersion)
    {
        BaseUri = baseUri;
        _http = new HttpClient(CreateHandler())
        {
            BaseAddress = baseUri,
            Timeout = TimeSpan.FromSeconds(10),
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
        return SendAsync<T>(req, auth, ct);
    }

    public Task<ApiResult<T>> GetJsonAsync<T>(string path, CancellationToken ct)
        => SendAsync<T>(new HttpRequestMessage(HttpMethod.Get, path), true, ct);

    public Task<ApiResult<T>> PostBytesAsync<T>(string path, byte[] body, string contentType,
        IEnumerable<KeyValuePair<string, string>> headers, CancellationToken ct, string? contentEncoding = null)
    {
        var content = new ByteArrayContent(body);
        content.Headers.ContentType = new MediaTypeHeaderValue(contentType);
        if (contentEncoding is not null) content.Headers.ContentEncoding.Add(contentEncoding);
        var req = new HttpRequestMessage(HttpMethod.Post, path) { Content = content };
        foreach (var (k, v) in headers) req.Headers.TryAddWithoutValidation(k, v);
        return SendAsync<T>(req, true, ct);
    }

    private async Task<ApiResult<T>> SendAsync<T>(HttpRequestMessage req, bool auth, CancellationToken ct)
    {
        using (req)
        {
            if (auth && _token is { Length: > 0 } t)
                req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", t);
            try
            {
                using var resp = await _http.SendAsync(req, ct).ConfigureAwait(false);
                var status = (int)resp.StatusCode;
                var text = await resp.Content.ReadAsStringAsync(ct).ConfigureAwait(false);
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
                catch (JsonException)
                {
                    // corpo nao e JSON: fica so o status
                }
                return new ApiResult<T> { Status = status, Data = data, Error = err?.Error, Message = err?.Message, Ban = err?.Ban };
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                throw;
            }
            catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or IOException or OperationCanceledException)
            {
                Log.Warn($"rede: {req.Method} {req.RequestUri} falhou: {ex.GetType().Name}");
                return new ApiResult<T> { Status = 0, Error = "network", Message = ex.Message };
            }
        }
    }

    public void Dispose() => _http.Dispose();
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
            "invalid_code" => "Código inválido ou vencido. Gere outro no site.",
            "banned" => "Esta conta ou este PC está banido dos campeonatos.",
            "outdated" => "Seu Hidra AC está desatualizado. Baixe a versão nova no site.",
            "rate_limited" => "Muitas tentativas. Espere um minuto e tente de novo.",
            "revoked" => "Este PC foi desconectado. Gere um código novo no site.",
            _ => r.Status switch
            {
                400 => "Código inválido ou vencido. Gere outro no site.",
                401 => "Este PC foi desconectado. Gere um código novo no site.",
                403 => "Esta conta ou este PC está banido dos campeonatos.",
                426 => "Seu Hidra AC está desatualizado. Baixe a versão nova no site.",
                429 => "Muitas tentativas. Espere um minuto e tente de novo.",
                _ => $"Algo deu errado no servidor (código {r.Status}). Tente de novo.",
            },
        };
    }
}
