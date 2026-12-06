using System.Diagnostics;
using System.Runtime.InteropServices;
using HidraAC.Core;

namespace HidraAC.Platform;

/// <summary>
/// App 1.17.0 (protocolo v1.19): "Uso de dados" do Windows (o mesmo historico que Configuracoes &gt; Rede &gt; Uso de
/// dados mostra; o Windows guarda no SRUM e o servico DusmSvc entrega). Chamada a API WinRT
/// <c>ConnectionProfile.GetAttributedNetworkUsageAsync</c> por COM feito a mao na combase.dll: sem pacote novo, sem
/// admin, sem copiar o SRUDB.dat travado.
/// <para>IIDs e ordem das funcoes tirados do windows.networking.connectivity.h do Windows SDK 10.0.26100:
/// IUnknown(0-2) + IInspectable(3-5), metodos a partir do 6.</para>
/// <para>Tetos: 12 perfis, 2000 programas, 8 s no total, 5 s por consulta. Roda numa thread MTA propria, prioridade
/// minima. Resultado guardado por 10 min.</para>
/// </summary>
public static unsafe class NetUsageReader
{
    public const int MaxProfiles = 12;
    public const int MaxApps = 2000;
    public static readonly TimeSpan Budget = TimeSpan.FromSeconds(8);
    public static readonly TimeSpan PerCall = TimeSpan.FromSeconds(5);

    private static readonly Guid IidNetworkInformationStatics = new("5074f851-950d-4165-9c15-365619481eea");
    private static readonly Guid IidConnectionProfile3 = new("578c2528-4cd9-4161-8045-201cfd5b115c");
    private static readonly Guid IidAsyncInfo = new("00000036-0000-0000-C000-000000000046");

    [DllImport("combase.dll", ExactSpelling = true)]
    private static extern int RoInitialize(int initType);

    [DllImport("combase.dll", ExactSpelling = true)]
    private static extern void RoUninitialize();

    [DllImport("combase.dll", ExactSpelling = true)]
    private static extern int RoGetActivationFactory(IntPtr classId, ref Guid iid, out IntPtr factory);

    [DllImport("combase.dll", ExactSpelling = true, CharSet = CharSet.Unicode)]
    private static extern int WindowsCreateString(string source, uint length, out IntPtr hstring);

    [DllImport("combase.dll", ExactSpelling = true)]
    private static extern int WindowsDeleteString(IntPtr hstring);

    [DllImport("combase.dll", ExactSpelling = true)]
    private static extern IntPtr WindowsGetStringRawBuffer(IntPtr hstring, out uint length);

    /// <summary>Uma leitura completa (todas as janelas).</summary>
    public sealed record Snapshot(List<NetUsageApp> Apps, int Profiles, long Ms, string? Error, DateTime ReadAtUtc);

    /// <summary>Menor espera dada a uma consulta (abaixo disso nao vale comecar: o orcamento acabou).</summary>
    public static readonly TimeSpan MinCall = TimeSpan.FromMilliseconds(250);

    /// <summary>Depois de uma leitura que falhou, tenta de novo so passado este tempo (nao trava toda varredura).</summary>
    public static readonly TimeSpan FailRetry = TimeSpan.FromMinutes(2);

    /// <summary>Erros passageiros (lentidao do PC/servico): leitura vazia com eles NAO quer dizer "nenhum programa".</summary>
    public static readonly IReadOnlySet<string> TransientErrors = new HashSet<string>(StringComparer.Ordinal)
        { "tempo esgotado", "consulta demorou", "leitura anterior ainda rodando", "sem resultado" };

    /// <summary>Leitura que falhou de verdade: erro e nenhum programa (0 aqui nao e "zero programas").</summary>
    public static bool IsFailed(Snapshot s) => s.Error is not null && s.Apps.Count == 0;

    /// <summary>Falha passageira (tempo): a cobertura nao deve contar isso como fonte parada.</summary>
    public static bool IsTransientFailure(Snapshot s) => IsFailed(s) && TransientErrors.Contains(s.Error!);

    private static readonly object CacheLock = new();
    private static Snapshot? _cache;      // ultima leitura BOA (nunca uma falha vazia)
    private static int _cacheDays;
    private static Snapshot? _lastFail;   // ultima falha (so para nao repetir antes de FailRetry)
    private static int _lastFailDays;
    private static Thread? _inFlight;     // thread que estourou o Join e ainda roda: nao abre outra

    /// <summary>
    /// Leitura guardada por <see cref="DataUsageRules.RefreshEvery"/>; refaz se a politica mudou os dias. Uma leitura
    /// que falhou (erro e 0 programas) NUNCA entra no cache: devolve a ultima leitura boa (com o erro anotado) e tenta de
    /// novo depois de <see cref="FailRetry"/>.
    /// </summary>
    public static Snapshot Get(int days, bool force = false)
    {
        lock (CacheLock)
        {
            var now = DateTime.UtcNow;
            if (!force && _cache is { } c && _cacheDays == days && now - c.ReadAtUtc < DataUsageRules.RefreshEvery) return c;
            if (!force && _lastFail is { } f && _lastFailDays == days && now - f.ReadAtUtc < FailRetry) return Fallback(f, days);
            var read = ReadOnOwnThread(days);
            return Store(read, days);
        }
    }

    private static Snapshot Store(Snapshot read, int days)
    {
        if (!IsFailed(read))
        {
            _cache = read;
            _cacheDays = days;
            _lastFail = null;
            return read;
        }
        _lastFail = read;
        _lastFailDays = days;
        return Fallback(read, days);
    }

    private static Snapshot Fallback(Snapshot fail, int days)
        => Fallback(_cacheDays == days ? _cache : null, fail, DateTime.UtcNow);

    /// <summary>Leitura boa mais velha que isto nao substitui uma falha (melhor dizer "falhou" que mostrar o velho).</summary>
    public static readonly TimeSpan KeepGood = TimeSpan.FromHours(1);

    /// <summary>
    /// Logica pura (testes): leitura que falhou devolve a ultima leitura boa (com o erro de agora anotado, mesma hora de
    /// leitura) se ela tem menos de <see cref="KeepGood"/>; senao a propria falha.
    /// </summary>
    internal static Snapshot Fallback(Snapshot? good, Snapshot fail, DateTime nowUtc)
        => good is not null && !IsFailed(good) && nowUtc - good.ReadAtUtc < KeepGood ? good with { Error = fail.Error } : fail;

    /// <summary>
    /// Le numa thread MTA propria de prioridade minima. Cada consulta espera no maximo o que sobra do orcamento, entao
    /// o Join cobre o pior caso; se ainda assim estourar, devolve o que a thread ja juntou (parcial) com erro "tempo".
    /// </summary>
    private static Snapshot ReadOnOwnThread(int days)
    {
        var sw = Stopwatch.StartNew();
        if (_inFlight is { IsAlive: true })
            return new Snapshot(new(), 0, 0, "leitura anterior ainda rodando", DateTime.UtcNow);
        var progress = new Progress();
        Snapshot? result = null;
        var th = new Thread(() =>
        {
            var hr = RoInitialize(1); // RO_INIT_MULTITHREADED (thread propria: nunca muda o apartamento de outra)
            try { result = ReadNow(days, sw, progress); }
            catch (Exception ex) { result = new Snapshot(new(), 0, sw.ElapsedMilliseconds, ex.GetType().Name, DateTime.UtcNow); }
            finally { if (hr >= 0) RoUninitialize(); }
        })
        { IsBackground = true, Priority = ThreadPriority.Lowest, Name = "hidra-uso-de-dados" };
        th.SetApartmentState(ApartmentState.MTA);
        th.Start();
        if (!th.Join(Budget + TimeSpan.FromSeconds(2)))
        {
            _inFlight = th;
            return progress.Partial(sw.ElapsedMilliseconds) ?? new Snapshot(new(), 0, sw.ElapsedMilliseconds, "tempo esgotado", DateTime.UtcNow);
        }
        _inFlight = null;
        return result ?? new Snapshot(new(), 0, sw.ElapsedMilliseconds, "sem resultado", DateTime.UtcNow);
    }

    /// <summary>O que a thread ja juntou (janelas completas), para o caso de o Join estourar.</summary>
    private sealed class Progress
    {
        private readonly object _lock = new();
        private Snapshot? _partial;

        public void Set(Snapshot s) { lock (_lock) _partial = s; }

        public Snapshot? Partial(long ms)
        {
            lock (_lock)
                return _partial is { Apps.Count: > 0 } p ? p with { Ms = ms, Error = "tempo esgotado", ReadAtUtc = DateTime.UtcNow } : null;
        }
    }

    private sealed class Acc
    {
        public string Id = "";
        public long Sent, Recv;
        public Dictionary<string, long> ByWindow = new(StringComparer.Ordinal);
        public string Window = "";
        public int WindowRank = int.MaxValue;
        public HashSet<int> Profiles = new();
    }

    private static Snapshot ReadNow(int days, Stopwatch sw, Progress? progress = null)
    {
        var now = DateTime.UtcNow;
        var windows = DataUsageRules.Windows(days);
        var byId = new Dictionary<string, Acc>(StringComparer.OrdinalIgnoreCase);
        string? error = null;
        var profilesSeen = 0;

        var statics = Factory("Windows.Networking.Connectivity.NetworkInformation", IidNetworkInformationStatics);
        if (statics == IntPtr.Zero) return new Snapshot(new(), 0, sw.ElapsedMilliseconds, "api ausente", DateTime.UtcNow);
        try
        {
            IntPtr vec;
            if (Call1(statics, 6, &vec) < 0 || vec == IntPtr.Zero)
                return new Snapshot(new(), 0, sw.ElapsedMilliseconds, "sem perfis de rede", DateTime.UtcNow);
            try
            {
                uint size;
                if (CallU(vec, 7, &size) < 0) size = 0;
                profilesSeen = (int)Math.Min(size, MaxProfiles);
                // da maior janela para a menor: se o tempo acabar, os totais ja estao la
                for (var w = windows.Count - 1; w >= 0; w--)
                {
                    var (wname, span) = windows[w];
                    for (uint i = 0; i < profilesSeen; i++)
                    {
                        var left = Budget - sw.Elapsed;
                        if (left < MinCall) { error ??= "tempo esgotado"; break; }
                        IntPtr profile;
                        if (CallGetAt(vec, i, &profile) < 0 || profile == IntPtr.Zero) continue;
                        try
                        {
                            var p3 = Qi(profile, IidConnectionProfile3);
                            if (p3 == IntPtr.Zero) continue;
                            try
                            {
                                // nunca espera alem do que sobra do orcamento (o Join cobre o pior caso)
                                var rows = Usage(p3, now - span, now, left < PerCall ? left : PerCall, ref error);
                                foreach (var (id, sent, recv) in rows)
                                {
                                    if (!byId.TryGetValue(id, out var a))
                                    {
                                        if (byId.Count >= MaxApps) continue;
                                        byId[id] = a = new Acc { Id = id };
                                    }
                                    if (w == windows.Count - 1) { a.Sent += sent; a.Recv += recv; }
                                    a.ByWindow[wname] = (a.ByWindow.TryGetValue(wname, out var acc) ? acc : 0) + sent + recv;
                                    if (w < a.WindowRank) { a.WindowRank = w; a.Window = wname; }
                                    a.Profiles.Add((int)i);
                                }
                            }
                            finally { Release(p3); }
                        }
                        finally { Release(profile); }
                    }
                    // janela completa: o que ja tem fica disponivel se o Join estourar
                    progress?.Set(Build(byId, windows, profilesSeen, sw, error));
                }
            }
            finally { Release(vec); }
        }
        finally { Release(statics); }

        return Build(byId, windows, profilesSeen, sw, error);
    }

    private static Snapshot Build(Dictionary<string, Acc> byId, IReadOnlyList<(string Name, TimeSpan Span)> windows, int profilesSeen,
        Stopwatch sw, string? error)
    {
        var apps = byId.Values.Select(a =>
        {
            var dos = DevicePaths.ToDos(a.Id);
            var name = SignatureMatcher.FileName(dos ?? a.Id);
            long W(string n) => a.ByWindow.TryGetValue(n, out var v) ? v : 0;
            var b24 = W("24h");
            // sem janela de 7 d (data_usage_days = 1): a maior janela faz o papel dela
            var b7 = windows.Any(x => x.Name == "7d") ? W("7d") : a.Sent + a.Recv;
            // app que nao apareceu na maior janela (consulta cortada pelo tempo): fica com o total da maior em que apareceu
            var sent = a.Sent;
            var recv = a.Recv;
            if (sent + recv == 0) recv = a.ByWindow.Values.DefaultIfEmpty(0).Max();
            return new NetUsageApp(a.Id, dos, name, sent, recv, a.Window, b24, Math.Max(b7, b24), a.Profiles.Count);
        }).OrderByDescending(a => a.Total).ToList();
        return new Snapshot(apps, profilesSeen, sw.ElapsedMilliseconds, error, DateTime.UtcNow);
    }

    /// <summary>GetAttributedNetworkUsageAsync + espera (get_Status a cada 50 ms, teto 5 s) + GetResults.</summary>
    private static List<(string Id, long Sent, long Recv)> Usage(IntPtr profile3, DateTime fromUtc, DateTime toUtc, TimeSpan wait, ref string? error)
    {
        var list = new List<(string, long, long)>();
        IntPtr op;
        // NetworkUsageStates {TriStates Roaming; TriStates Shared} = 8 bytes por valor (DoNotCare = 0) -> um long no x64.
        var fn = (delegate* unmanaged[Stdcall]<IntPtr, long, long, long, IntPtr*, int>)Vtbl(profile3)[6];
        if (fn(profile3, fromUtc.ToFileTimeUtc(), toUtc.ToFileTimeUtc(), 0L, &op) < 0 || op == IntPtr.Zero)
        {
            error ??= "consulta recusada";
            return list;
        }
        try
        {
            var info = Qi(op, IidAsyncInfo);
            if (info == IntPtr.Zero) { error ??= "sem IAsyncInfo"; return list; }
            try
            {
                var sw = Stopwatch.StartNew();
                int status;
                while (true)
                {
                    if (CallI(info, 7, &status) < 0) { status = 3; break; }
                    if (status != 0) break; // 1 Completed, 2 Canceled, 3 Error
                    if (sw.Elapsed > wait) break;
                    Thread.Sleep(50);
                }
                if (status != 1)
                {
                    error ??= status == 0 ? "consulta demorou" : "consulta falhou";
                    if (status == 0) ((delegate* unmanaged[Stdcall]<IntPtr, int>)Vtbl(info)[9])(info); // Cancel
                    return list;
                }
            }
            finally { Release(info); }

            IntPtr vec;
            if (Call1(op, 8, &vec) < 0 || vec == IntPtr.Zero) return list; // IAsyncOperation.GetResults
            try
            {
                uint size;
                if (CallU(vec, 7, &size) < 0) return list;
                for (uint i = 0; i < Math.Min(size, (uint)MaxApps); i++)
                {
                    IntPtr item;
                    if (CallGetAt(vec, i, &item) < 0 || item == IntPtr.Zero) continue;
                    try
                    {
                        ulong sent, recv;
                        IntPtr hs;
                        if (((delegate* unmanaged[Stdcall]<IntPtr, ulong*, int>)Vtbl(item)[6])(item, &sent) < 0) sent = 0;
                        if (((delegate* unmanaged[Stdcall]<IntPtr, ulong*, int>)Vtbl(item)[7])(item, &recv) < 0) recv = 0;
                        if (Call1(item, 8, &hs) < 0) continue;
                        var id = HString(hs);
                        if (id.Length == 0) continue;
                        list.Add((id, (long)Math.Min(sent, long.MaxValue / 4), (long)Math.Min(recv, long.MaxValue / 4)));
                    }
                    finally { Release(item); }
                }
            }
            finally { Release(vec); }
        }
        finally { Release(op); }
        return list;
    }

    // ------------------------------------------------------------------ COM a mao

    private static IntPtr* Vtbl(IntPtr p) => *(IntPtr**)p;

    private static int Call1(IntPtr p, int slot, IntPtr* outp)
        => ((delegate* unmanaged[Stdcall]<IntPtr, IntPtr*, int>)Vtbl(p)[slot])(p, outp);

    private static int CallU(IntPtr p, int slot, uint* outp)
        => ((delegate* unmanaged[Stdcall]<IntPtr, uint*, int>)Vtbl(p)[slot])(p, outp);

    private static int CallI(IntPtr p, int slot, int* outp)
        => ((delegate* unmanaged[Stdcall]<IntPtr, int*, int>)Vtbl(p)[slot])(p, outp);

    /// <summary>IVectorView.GetAt (slot 6).</summary>
    private static int CallGetAt(IntPtr vec, uint index, IntPtr* outp)
        => ((delegate* unmanaged[Stdcall]<IntPtr, uint, IntPtr*, int>)Vtbl(vec)[6])(vec, index, outp);

    private static IntPtr Qi(IntPtr p, Guid iid)
    {
        IntPtr r;
        var hr = ((delegate* unmanaged[Stdcall]<IntPtr, Guid*, IntPtr*, int>)Vtbl(p)[0])(p, &iid, &r);
        return hr >= 0 ? r : IntPtr.Zero;
    }

    private static void Release(IntPtr p)
    {
        if (p != IntPtr.Zero) ((delegate* unmanaged[Stdcall]<IntPtr, uint>)Vtbl(p)[2])(p);
    }

    private static IntPtr Factory(string runtimeClass, Guid iid)
    {
        if (WindowsCreateString(runtimeClass, (uint)runtimeClass.Length, out var hs) < 0) return IntPtr.Zero;
        try
        {
            return RoGetActivationFactory(hs, ref iid, out var f) >= 0 ? f : IntPtr.Zero;
        }
        finally { WindowsDeleteString(hs); }
    }

    private static string HString(IntPtr hs)
    {
        if (hs == IntPtr.Zero) return "";
        try
        {
            var buf = WindowsGetStringRawBuffer(hs, out var len);
            return buf == IntPtr.Zero ? "" : Marshal.PtrToStringUni(buf, (int)Math.Min(len, 4096u)) ?? "";
        }
        finally { WindowsDeleteString(hs); }
    }
}
