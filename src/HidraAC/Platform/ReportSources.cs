using System.Diagnostics.Eventing.Reader;
using System.Management;
using System.Net;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.Security.Cryptography.X509Certificates;
using System.ServiceProcess;
using System.Text;
using System.Xml.Linq;
using HidraAC.Checks;
using HidraAC.Core;
using Microsoft.Win32;
using Row = System.Collections.Generic.Dictionary<string, object>;

namespace HidraAC.Platform;

/// <summary>
/// Fontes novas do relatorio de telagem (v1.4). So metadados: nomes, caminhos, datas, estados, assinaturas.
/// Linhas de comando cortadas em 200 e sem o que parece token/senha. Cada secao isolada: erro em uma nao para as outras.
/// </summary>
public static class ReportSources
{
    public static void AddAll(ScreenshareReport r, Policy policy, bool isAdmin, FingerprintCache? fp, int gamePid, DateTime sinceUtc)
    {
        Run(r, "processos", () => Processes(fp));
        Run(r, "janelas", Windows);
        Run(r, "acessos", () => Accessors(gamePid, isAdmin, policy));
        Run(r, "drivers", () => Drivers(fp));
        Run(r, "servicos", Services);
        Run(r, "tarefas", Tasks);
        Run(r, "autoruns", Autoruns);
        Run(r, "ifeo", Ifeo);
        Run(r, "wmi", WmiPersistence);
        Run(r, "defender", Defender);
        Run(r, "eventos", () => Events(sinceUtc));
        Run(r, "hosts", Hosts);
        Run(r, "programas", Programs);
        Run(r, "certificados", Certificates);
        Run(r, "userassist", UserAssist);
        Run(r, "crashes", Crashes);
        Run(r, "conexoes", Connections);
        Run(r, "rede", Network);
        Run(r, "usb", () => Pnp("USB\\"));
        Run(r, "pci", () => Pnp("PCI\\"));
        Run(r, "injecao", () => Injection(fp));
        // App 1.17.0 (v1.19): Uso de dados do Windows (programas que usaram rede, mesmo apagados). Sem admin funciona.
        RunUsage(r, policy, fp);
        // amcache: fica para depois (hive em uso; ler copia offline e caro).
    }

    private static void Run(ScreenshareReport r, string name, Func<List<Row>> source)
    {
        try { ReportRows.Put(r, name, source()); }
        catch (Exception ex)
        {
            Log.Warn($"relatorio: secao {name} falhou", ex);
            r.Truncated[name] = true;
        }
    }

    private static void RunUsage(ScreenshareReport r, Policy policy, FingerprintCache? fp)
    {
        try
        {
            var snap = NetUsageReader.Get(policy.DataUsageDays);
            ReportRows.Put(r, "uso_dados", UsageRows(snap.Apps, policy, fp));
            if (snap.Error is not null || snap.Apps.Count == 0) r.Truncated["uso_dados"] = true;
        }
        catch (Exception ex)
        {
            Log.Warn("relatorio: secao uso_dados falhou", ex);
            r.Truncated["uso_dados"] = true;
        }
    }

    /// <summary>Linhas do uso_dados (ordem por bytes; caminho DOS ou o id cru do app da loja).</summary>
    internal static List<Row> UsageRows(IReadOnlyList<NetUsageApp> apps, Policy policy, FingerprintCache? fp)
    {
        var rows = new List<Row>();
        foreach (var a in apps.OrderByDescending(a => a.Total).Take(ReportRows.Max["uso_dados"]))
        {
            var path = a.CaminhoDos;
            // null = nao deu para saber (sem acesso, outra conta, unidade que mudou de letra); so false e "apagado"
            bool? exists = path is null ? null : FileProbe.Exists(path);
            var stamp = path is not null && exists == true ? Cached(fp, path)?.Stamp : null;
            rows.Add(R(("caminho", path ?? a.CaminhoDispositivo), ("nome", a.Nome), ("enviados", a.Enviados), ("recebidos", a.Recebidos),
                ("janela", a.Janela), ("existe", exists),
                ("nome_aleatorio", RandomNameRules.Evaluate(a.Nome, policy.RandomNameAllow).Random),
                ("compilado", Compiled(stamp))));
        }
        return rows;
    }

    /// <summary>Data de compilacao ISO (so quando aproveitavel), tirada do que as impressoes digitais ja leram.</summary>
    private static string? Compiled(PeStampInfo? s) => PeStampRules.Usable(s, DateTime.UtcNow) ? Iso(s!.Utc) : null;


    private static Row R(params (string, object?)[] v) => ReportRows.Row(v);
    private static string Iso(DateTime utc) => Finding.FormatUtc(utc);

    private static FingerprintEntry? Cached(FingerprintCache? fp, string path)
    {
        if (fp is null) return null;
        try
        {
            var fi = new FileInfo(path);
            return fp.TryGet(new FileCandidate(fi.FullName, fi.Length, fi.LastWriteTimeUtc, ""), out var e) ? e : null;
        }
        catch
        {
            return null;
        }
    }

    // ---------------------------------------------------------------- processos e janelas

    private static List<Row> Processes(FingerprintCache? fp)
    {
        var rows = new List<Row>();
        using var s = Wmi.Searcher("SELECT ProcessId, ParentProcessId, Name, CreationDate FROM Win32_Process");
        foreach (var o in s.Get())
        {
            using (o)
            {
                var pid = Convert.ToInt32(o["ProcessId"]);
                if (pid <= 4) continue;
                var path = FileCandidates.ImagePath(pid) ?? "";
                var si = path.Length > 0 ? Signer.Inspect(path) : null;
                DateTime? start = null;
                if (o["CreationDate"] is string cd)
                {
                    try { start = ManagementDateTimeConverter.ToDateTime(cd).ToUniversalTime(); }
                    catch { /* data ruim */ }
                }
                var cached = path.Length > 0 ? Cached(fp, path) : null;
                rows.Add(R(("processo", o["Name"] as string), ("pid", pid), ("caminho", path), ("sha256", cached?.Sha256),
                    ("assinatura", si?.Status), ("assinante", si?.Name), ("elevado", TokenInfo.IsElevated(pid)),
                    ("pai", Convert.ToInt32(o["ParentProcessId"])), ("inicio", start is null ? null : Iso(start.Value)), ("compilado", Compiled(cached?.Stamp))));
            }
        }
        return rows;
    }

    private static List<Row> Windows()
    {
        var names = System.Diagnostics.Process.GetProcesses().ToDictionary(p => p.Id, p =>
        {
            try { return p.ProcessName + ".exe"; }
            catch { return "?"; }
            finally { p.Dispose(); }
        });
        return WindowScanner.All()
            .Where(w => w.Visible && (w.Title.Length > 0 || WindowRules.IsHiddenFromCapture(w.Affinity)))
            .Select(w => R(("processo", names.TryGetValue(w.Pid, out var n) ? n : "?"), ("pid", w.Pid), ("titulo", w.Title), ("classe", w.Class),
                ("visivel", w.Visible), ("topmost", (w.ExStyle & WindowRules.WsExTopmost) != 0),
                ("transparente", (w.ExStyle & (WindowRules.WsExLayered | WindowRules.WsExTransparent)) != 0),
                ("captura", WindowRules.CaptureText(w.Affinity))))
            .ToList();
    }

    private static List<Row> Accessors(int gamePid, bool isAdmin, Policy policy)
    {
        var rows = new List<Row>();
        if (gamePid == 0 || !isAdmin) return rows;
        string target;
        try
        {
            using var g = System.Diagnostics.Process.GetProcessById(gamePid);
            target = g.ProcessName + ".exe";
        }
        catch
        {
            return rows;
        }
        foreach (var (pid, access) in GameHandleCheck.Accessors(gamePid))
        {
            string name;
            try
            {
                using var p = System.Diagnostics.Process.GetProcessById(pid);
                name = p.ProcessName + ".exe";
            }
            catch
            {
                continue;
            }
            var path = FileCandidates.ImagePath(pid) ?? "";
            rows.Add(R(("processo", name), ("pid", pid), ("caminho", path), ("alvo", target), ("acesso", HandleRules.AccessText(access)),
                ("assinatura", path.Length > 0 ? Signer.Inspect(path).Status : "nenhuma")));
        }
        return rows;
    }

    // ---------------------------------------------------------------- drivers, servicos, tarefas, autoruns

    private static List<Row> Drivers(FingerprintCache? fp)
        => FileCandidates.DriverPaths().Distinct(StringComparer.OrdinalIgnoreCase).Select(p =>
        {
            var si = Signer.Inspect(p);
            var cached = Cached(fp, p);
            return R(("nome", SignatureMatcher.FileName(p)), ("caminho", p), ("assinatura", si.Status), ("assinante", si.Name), ("sha256", cached?.Sha256),
                ("compilado", Compiled(cached?.Stamp)));
        }).ToList();

    private static List<Row> Services()
    {
        var rows = new List<Row>();
        using var hklm = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
        foreach (var sc in ServiceController.GetServices())
        {
            using (sc)
            {
                string? image = null;
                int? start = null;
                try
                {
                    using var k = hklm.OpenSubKey($@"SYSTEM\CurrentControlSet\Services\{sc.ServiceName}");
                    image = k?.GetValue("ImagePath") as string;
                    start = k?.GetValue("Start") as int?;
                }
                catch
                {
                    // sem acesso
                }
                var exe = ExeFromCommand(image);
                string status;
                try { status = sc.Status.ToString(); }
                catch { status = "?"; }
                rows.Add(R(("nome", sc.ServiceName), ("exibicao", sc.DisplayName), ("estado", status), ("inicio", ServiceDefaults.StartName(start)),
                    ("caminho", ReportRows.SafeCommand(image)), ("assinatura", exe is not null && File.Exists(exe) ? Signer.Inspect(exe).Status : null)));
            }
        }
        return rows;
    }

    /// <summary>"C:\x\svc.exe -k netsvcs" / "\"C:\a b\x.exe\" /s" / "%SystemRoot%\..." -> caminho do exe.</summary>
    public static string? ExeFromCommand(string? cmd)
    {
        if (string.IsNullOrWhiteSpace(cmd)) return null;
        var c = Environment.ExpandEnvironmentVariables(cmd.Trim());
        if (c.StartsWith('"'))
        {
            var end = c.IndexOf('"', 1);
            return end > 1 ? c[1..end] : null;
        }
        var exe = c.IndexOf(".exe", StringComparison.OrdinalIgnoreCase);
        var path = exe > 0 ? c[..(exe + 4)] : c.Split(' ')[0];
        return FileCandidates.Win32Path(path);
    }

    private static List<Row> Tasks()
    {
        var rows = new List<Row>();
        var root = Path.Combine(Environment.SystemDirectory, "Tasks");
        XNamespace ns = "http://schemas.microsoft.com/windows/2004/02/mit/task";
        foreach (var f in ReportBuilder.Walk(root, 6))
        {
            try
            {
                var doc = XDocument.Parse(File.ReadAllText(f));
                var exec = doc.Descendants(ns + "Exec").FirstOrDefault();
                var action = exec is null ? (doc.Descendants(ns + "ComHandler").Any() ? "COM" : "") :
                    ((exec.Element(ns + "Command")?.Value ?? "") + " " + (exec.Element(ns + "Arguments")?.Value ?? "")).Trim();
                var triggers = string.Join(",", doc.Descendants(ns + "Triggers").Elements().Select(e => e.Name.LocalName));
                rows.Add(R(("nome", f[root.Length..]), ("acao", ReportRows.SafeCommand(action)), ("gatilho", triggers),
                    ("autor", doc.Descendants(ns + "Author").FirstOrDefault()?.Value),
                    ("escondida", doc.Descendants(ns + "Hidden").FirstOrDefault()?.Value == "true")));
            }
            catch
            {
                // tarefa sem acesso (precisa de admin) ou XML ruim
            }
        }
        return rows;
    }

    private static List<Row> Autoruns()
    {
        var rows = new List<Row>();
        var keys = new (RegistryHive Hive, RegistryView View, string Path)[]
        {
            (RegistryHive.LocalMachine, RegistryView.Registry64, @"SOFTWARE\Microsoft\Windows\CurrentVersion\Run"),
            (RegistryHive.LocalMachine, RegistryView.Registry64, @"SOFTWARE\Microsoft\Windows\CurrentVersion\RunOnce"),
            (RegistryHive.LocalMachine, RegistryView.Registry32, @"SOFTWARE\Microsoft\Windows\CurrentVersion\Run"),
            (RegistryHive.CurrentUser, RegistryView.Default, @"SOFTWARE\Microsoft\Windows\CurrentVersion\Run"),
            (RegistryHive.CurrentUser, RegistryView.Default, @"SOFTWARE\Microsoft\Windows\CurrentVersion\RunOnce"),
            (RegistryHive.LocalMachine, RegistryView.Registry64, @"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon"),
        };
        foreach (var (hive, view, path) in keys)
        {
            try
            {
                using var b = RegistryKey.OpenBaseKey(hive, view);
                using var k = b.OpenSubKey(path);
                if (k is null) continue;
                var local = $"{(hive == RegistryHive.LocalMachine ? "HKLM" : "HKCU")}{(view == RegistryView.Registry32 ? "32" : "")}\\{path}";
                foreach (var v in k.GetValueNames())
                {
                    if (path.EndsWith("Winlogon", StringComparison.Ordinal) && v is not ("Shell" or "Userinit")) continue;
                    rows.Add(R(("local", local), ("nome", v), ("comando", ReportRows.SafeCommand(k.GetValue(v)?.ToString()))));
                }
            }
            catch
            {
                // sem acesso
            }
        }
        foreach (var dir in new[] { Environment.GetFolderPath(Environment.SpecialFolder.Startup), Environment.GetFolderPath(Environment.SpecialFolder.CommonStartup) })
        {
            if (!Directory.Exists(dir)) continue;
            foreach (var f in Directory.GetFiles(dir))
            {
                string? target = null;
                if (f.EndsWith(".lnk", StringComparison.OrdinalIgnoreCase))
                {
                    try { target = ReportRules.ParseLnkTarget(File.ReadAllBytes(f)); }
                    catch { /* atalho ruim */ }
                }
                rows.Add(R(("local", dir), ("nome", Path.GetFileName(f)), ("comando", ReportRows.SafeCommand(target ?? f))));
            }
        }
        return rows;
    }

    private static List<Row> Ifeo()
    {
        var rows = new List<Row>();
        using var b = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
        using var k = b.OpenSubKey(@"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Image File Execution Options");
        if (k is null) return rows;
        foreach (var name in k.GetSubKeyNames())
        {
            try
            {
                using var sub = k.OpenSubKey(name);
                if (sub?.GetValue("Debugger") is string dbg && dbg.Length > 0)
                    rows.Add(R(("programa", name), ("debugger", ReportRows.SafeCommand(dbg))));
            }
            catch
            {
                // subchave protegida
            }
        }
        return rows;
    }

    private static List<Row> WmiPersistence()
    {
        var rows = new List<Row>();
        var scope = Wmi.Scope(@"root\subscription");
        var consumers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        using (var s = Wmi.Searcher(scope, new ObjectQuery("SELECT Name, CommandLineTemplate, ExecutablePath FROM CommandLineEventConsumer")))
            foreach (var o in s.Get())
                using (o) consumers[(o["Name"] as string) ?? "?"] = (o["CommandLineTemplate"] as string) ?? (o["ExecutablePath"] as string) ?? "";
        using (var s = Wmi.Searcher(scope, new ObjectQuery("SELECT Filter, Consumer FROM __FilterToConsumerBinding")))
        {
            foreach (var o in s.Get())
            {
                using (o)
                {
                    var consumer = o["Consumer"] as string ?? "";
                    var name = consumers.Keys.FirstOrDefault(k => consumer.Contains(k, StringComparison.OrdinalIgnoreCase));
                    rows.Add(R(("filtro", o["Filter"] as string), ("consumidor", consumer), ("comando", ReportRows.SafeCommand(name is null ? null : consumers[name]))));
                }
            }
        }
        return rows;
    }

    private static List<Row> Defender()
    {
        var rows = new List<Row>();
        using (var b = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64))
        {
            foreach (var kind in new[] { "Paths", "Processes", "Extensions", "IpAddresses" })
            {
                try
                {
                    using var k = b.OpenSubKey($@"SOFTWARE\Microsoft\Windows Defender\Exclusions\{kind}");
                    if (k is null) continue;
                    foreach (var v in k.GetValueNames()) rows.Add(R(("tipo", "exclusao-" + kind.ToLowerInvariant()), ("valor", v)));
                }
                catch
                {
                    // exclusoes precisam de admin (ou SYSTEM)
                }
            }
        }
        try
        {
            var scope = Wmi.Scope(@"root\Microsoft\Windows\Defender");
            var names = new Dictionary<long, string>();
            using (var s = Wmi.Searcher(scope, new ObjectQuery("SELECT ThreatID, ThreatName FROM MSFT_MpThreat")))
                foreach (var o in s.Get())
                    using (o) names[Convert.ToInt64(o["ThreatID"])] = o["ThreatName"] as string ?? "";
            using (var s = Wmi.Searcher(scope, new ObjectQuery("SELECT ThreatID, InitialDetectionTime, Resources FROM MSFT_MpThreatDetection")))
            {
                foreach (var o in s.Get())
                {
                    using (o)
                    {
                        var id = Convert.ToInt64(o["ThreatID"]);
                        var res = o["Resources"] is string[] arr ? string.Join("; ", arr) : "";
                        DateTime? when = null;
                        if (o["InitialDetectionTime"] is string dt)
                        {
                            try { when = ManagementDateTimeConverter.ToDateTime(dt).ToUniversalTime(); }
                            catch { /* data ruim */ }
                        }
                        rows.Add(R(("tipo", "deteccao"), ("valor", $"{(names.TryGetValue(id, out var n) ? n : id.ToString())}: {res}"), ("quando", when is null ? null : Iso(when.Value))));
                    }
                }
            }
        }
        catch (Exception ex)
        {
            Log.Warn("Defender (WMI) ilegivel", ex);
        }
        return rows;
    }

    // ---------------------------------------------------------------- eventos, hosts, programas, certificados

    private static List<Row> Events(DateTime sinceUtc)
    {
        var rows = new List<Row>();
        var hours = Math.Max(1, (int)Math.Ceiling((DateTime.UtcNow - sinceUtc).TotalHours));
        foreach (var (log, ids) in new[]
                 {
                     ("System", new[] { 104, 7036, 7045 }),
                     ("Security", new[] { 1102, 4616 }),
                     ("Application", new[] { 3079 }),
                     ("Microsoft-Windows-Windows Defender/Operational", new[] { 1116, 5001, 5007 }),
                     // App 1.17.0 (v1.19): diario USN criado (500) / apagado (501), com o processo que fez
                     (EventRules.NtfsLog, new[] { EventRules.NtfsJournalCreated, EventRules.NtfsJournalDeleted }),
                 })
        {
            try
            {
                foreach (var e in EventReader.Read(log, EventReader.XPath(ids, hours), 300))
                {
                    var msg = log == EventRules.NtfsLog
                        ? NtfsMessage(e)
                        : string.Join("; ", e.Data.Select(kv => $"{kv.Key}={kv.Value}").Concat(e.Unnamed).Where(s => s.Length > 0));
                    if (msg.Length == 0 && e.BinaryHex is { } hex && EventRules.ParseServiceStateBinary(hex) is { } st)
                        msg = $"{st.Service}/{(st.State == 1 ? "parado" : st.State == 4 ? "rodando" : st.State.ToString())}";
                    rows.Add(R(("log", log), ("id", e.Id), ("quando", Iso(e.Utc)), ("mensagem", ReportRows.SafeCommand(msg))));
                }
            }
            catch (Exception ex) when (ex is UnauthorizedAccessException or EventLogException)
            {
                // Security precisa de admin
            }
        }
        return rows.OrderByDescending(r => (string)r["quando"], StringComparer.Ordinal).ToList();
    }

    /// <summary>"Processo=fsutil.exe; Volume=D:; Diario=0x…; Usn=0x…" (500 acrescenta Maximo=…).</summary>
    internal static string NtfsMessage(EventInfo e)
    {
        var parts = new List<string>
        {
            "Processo=" + e.Get("ProcessName").Trim(),
            "Volume=" + e.Get("VolumeName").Trim(),
            "Diario=" + e.Get("JournalId").Trim(),
            "Usn=" + e.Get("CurrentUsn").Trim(),
        };
        if (e.Get("MaximumSize").Trim() is { Length: > 0 } max) parts.Add("Maximo=" + max);
        return string.Join("; ", parts);
    }

    private static List<Row> Hosts()
    {
        var path = Path.Combine(Environment.SystemDirectory, "drivers", "etc", "hosts");
        if (!File.Exists(path)) return new();
        return File.ReadAllLines(path).SelectMany(ReportRows.ParseHostsLine).Select(p => R(("ip", p.Ip), ("host", p.Host))).ToList();
    }

    private static List<Row> Programs()
    {
        var rows = new List<Row>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var (hive, view) in new[] { (RegistryHive.LocalMachine, RegistryView.Registry64), (RegistryHive.LocalMachine, RegistryView.Registry32), (RegistryHive.CurrentUser, RegistryView.Default) })
        {
            try
            {
                using var b = RegistryKey.OpenBaseKey(hive, view);
                using var k = b.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall");
                if (k is null) continue;
                foreach (var sub in k.GetSubKeyNames())
                {
                    using var p = k.OpenSubKey(sub);
                    if (p?.GetValue("DisplayName") is not string name || name.Length == 0) continue;
                    if ((p.GetValue("SystemComponent") as int?) == 1) continue;
                    var version = p.GetValue("DisplayVersion") as string;
                    if (!seen.Add(name + "|" + version)) continue;
                    rows.Add(R(("nome", name), ("versao", version), ("editora", p.GetValue("Publisher") as string), ("instalado_em", p.GetValue("InstallDate")?.ToString())));
                }
            }
            catch
            {
                // sem acesso
            }
        }
        return rows;
    }

    /// <summary>Raizes adicionadas a mao (loja ROOT fisica, nao a AuthRoot automatica), sem as da Microsoft.</summary>
    private static List<Row> Certificates()
    {
        var rows = new List<Row>();
        foreach (var (hive, label, location) in new[]
                 {
                     (RegistryHive.LocalMachine, "maquina", StoreLocation.LocalMachine),
                     (RegistryHive.CurrentUser, "usuario", StoreLocation.CurrentUser),
                 })
        {
            HashSet<string> thumbs;
            try
            {
                using var b = RegistryKey.OpenBaseKey(hive, RegistryView.Default);
                using var k = b.OpenSubKey(@"SOFTWARE\Microsoft\SystemCertificates\Root\Certificates");
                thumbs = (k?.GetSubKeyNames() ?? Array.Empty<string>()).ToHashSet(StringComparer.OrdinalIgnoreCase);
            }
            catch
            {
                continue;
            }
            using var store = new X509Store(StoreName.Root, location);
            store.Open(OpenFlags.ReadOnly | OpenFlags.OpenExistingOnly);
            foreach (var c in store.Certificates)
            {
                using (c)
                {
                    if (!thumbs.Contains(c.Thumbprint)) continue;
                    if (c.Subject.Contains("Microsoft", StringComparison.OrdinalIgnoreCase)) continue;
                    rows.Add(R(("loja", label), ("assunto", c.Subject), ("emissor", c.Issuer), ("sha1", c.Thumbprint)));
                }
            }
        }
        return rows;
    }

    // ---------------------------------------------------------------- userassist, crashes, conexoes, rede, aparelhos, injecao

    private static List<Row> UserAssist()
    {
        var rows = new List<Row>();
        using var root = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Explorer\UserAssist");
        if (root is null) return rows;
        foreach (var guid in root.GetSubKeyNames())
        {
            using var count = root.OpenSubKey(guid + @"\Count");
            if (count is null) continue;
            foreach (var v in count.GetValueNames())
            {
                var parsed = ReportRows.ParseUserAssist(count.GetValue(v) as byte[]);
                if (parsed is null || parsed.Value.Count == 0 && parsed.Value.LastUtc is null) continue;
                rows.Add(R(("programa", ReportRows.Rot13(v)), ("vezes", parsed.Value.Count), ("ultima", parsed.Value.LastUtc is null ? null : Iso(parsed.Value.LastUtc.Value))));
            }
        }
        return rows.OrderByDescending(r => r.TryGetValue("ultima", out var u) ? (string)u : "", StringComparer.Ordinal).ToList();
    }

    private static List<Row> Crashes()
    {
        var rows = new List<Row>();
        var roots = new[]
        {
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "Microsoft", "Windows", "WER"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Microsoft", "Windows", "WER"),
        };
        foreach (var root in roots)
        {
            foreach (var sub in new[] { "ReportArchive", "ReportQueue" })
            {
                var dir = Path.Combine(root, sub);
                if (!Directory.Exists(dir)) continue;
                foreach (var report in Directory.GetDirectories(dir))
                {
                    try
                    {
                        var wer = Path.Combine(report, "Report.wer");
                        if (!File.Exists(wer)) continue;
                        var (program, module) = ReportRows.ParseWer(File.ReadAllText(wer, Encoding.Unicode));
                        rows.Add(R(("programa", program ?? Path.GetFileName(report)), ("quando", Iso(File.GetLastWriteTimeUtc(wer))), ("modulo", module)));
                    }
                    catch
                    {
                        // relatorio sem acesso
                    }
                }
            }
        }
        return rows.OrderByDescending(r => (string)r["quando"], StringComparer.Ordinal).ToList();
    }

    [DllImport("iphlpapi.dll", SetLastError = true)]
    private static extern uint GetExtendedTcpTable(byte[]? table, ref int size, bool order, int af, int tableClass, uint reserved);

    private static readonly string[] TcpStates = { "?", "CLOSED", "LISTEN", "SYN_SENT", "SYN_RCVD", "ESTABLISHED", "FIN_WAIT1", "FIN_WAIT2", "CLOSE_WAIT", "CLOSING", "LAST_ACK", "TIME_WAIT", "DELETE_TCB" };

    /// <summary>Conexoes TCP IPv4 com o processo dono (GetExtendedTcpTable, TCP_TABLE_OWNER_PID_ALL).</summary>
    private static List<Row> Connections()
    {
        var rows = new List<Row>();
        var size = 0;
        GetExtendedTcpTable(null, ref size, true, 2 /* AF_INET */, 5, 0);
        if (size <= 0) return rows;
        var buf = new byte[size + 4096];
        size = buf.Length;
        if (GetExtendedTcpTable(buf, ref size, true, 2, 5, 0) != 0) return rows;
        var count = BitConverter.ToInt32(buf, 0);
        var names = new Dictionary<int, string>();
        for (var i = 0; i < count; i++)
        {
            var o = 4 + i * 24; // MIB_TCPROW_OWNER_PID: state, localAddr, localPort, remoteAddr, remotePort, pid
            if (o + 24 > size) break;
            var state = BitConverter.ToInt32(buf, o);
            var remote = new IPAddress(BitConverter.ToUInt32(buf, o + 12));
            var port = (buf[o + 16] << 8) | buf[o + 17];
            var pid = BitConverter.ToInt32(buf, o + 20);
            if (state == 2 || IPAddress.IsLoopback(remote) || remote.Equals(IPAddress.Any)) continue;
            if (!names.TryGetValue(pid, out var name))
            {
                try
                {
                    using var p = System.Diagnostics.Process.GetProcessById(pid);
                    name = p.ProcessName + ".exe";
                }
                catch
                {
                    name = "?";
                }
                names[pid] = name;
            }
            rows.Add(R(("processo", name), ("remoto", remote.ToString()), ("porta", port), ("estado", state is > 0 and < 13 ? TcpStates[state] : state.ToString())));
        }
        return rows;
    }

    private static List<Row> Network()
        => NetworkInterface.GetAllNetworkInterfaces()
            .Where(n => n.NetworkInterfaceType != NetworkInterfaceType.Loopback)
            .Select(n => R(("adaptador", n.Name), ("descricao", n.Description),
                ("vpn", n.NetworkInterfaceType is NetworkInterfaceType.Ppp or NetworkInterfaceType.Tunnel || ReportRows.LooksLikeVpn(n.Name, n.Description))))
            .ToList();

    private static List<Row> Pnp(string prefix)
        => PnpLister.Present()
            .Where(d => d.InstanceId.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
            .Select(d => R(("id", d.InstanceId), ("nome", d.Name)))
            .ToList();

    private static List<Row> Injection(FingerprintCache? fp)
        => fp is null
            ? new()
            : fp.Entries().Where(e => e.InjectionApis is { Count: > 0 })
                .Select(e => R(("caminho", e.File.Path), ("sha256", e.Sha256), ("motivo", "importacoes"), ("apis", string.Join(",", e.InjectionApis!)),
                    ("assinatura", Signer.Inspect(e.File.Path).Status), ("compilado", Compiled(e.Stamp))))
                .ToList();
}
