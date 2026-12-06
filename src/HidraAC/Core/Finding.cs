using System.Globalization;

namespace HidraAC.Core;

public static class Severity
{
    public const string Info = "info";
    public const string Low = "low";
    public const string Medium = "medium";
    public const string High = "high";

    /// <summary>Normaliza a severidade vinda da politica; valor desconhecido vira "medium".</summary>
    public static string Normalize(string? value)
    {
        var v = (value ?? "").Trim().ToLowerInvariant();
        return v is Info or Low or Medium or High ? v : Medium;
    }

    public static int Rank(string? value) => Normalize(value) switch
    {
        Info => 0,
        Low => 1,
        Medium => 2,
        _ => 3,
    };
}

public static class FindingCodes
{
    public const string ProcessMatch = "PROCESS_MATCH";
    /// <summary>App 1.9.1: arquivo ou pasta com nome de cheat em Downloads/Area de Trabalho.</summary>
    public const string CheatFileName = "CHEAT_FILE_NAME";
    public const string WindowMatch = "WINDOW_MATCH";
    public const string DriverMatch = "DRIVER_MATCH";
    public const string ModuleMatch = "MODULE_MATCH";
    public const string ModuleSuspiciousDir = "MODULE_SUSPICIOUS_DIR";
    public const string GameModulesUnreadable = "GAME_MODULES_UNREADABLE";
    public const string ServiceStopped = "SERVICE_STOPPED";
    public const string ServiceDisabled = "SERVICE_DISABLED";
    public const string PrefetchMatch = "PREFETCH_MATCH";
    public const string PrefetchEmpty = "PREFETCH_EMPTY";
    public const string BamMatch = "BAM_MATCH";
    public const string EventLogCleared = "EVENTLOG_CLEARED";
    public const string Debugger = "DEBUGGER";
    public const string SelfTamper = "SELF_TAMPER";
    public const string NotAdmin = "NOT_ADMIN";
    public const string DeviceMatch = "DEVICE_MATCH";
    public const string DeviceConnected = "DEVICE_CONNECTED";
    public const string DeviceRemoved = "DEVICE_REMOVED";
    public const string DeviceMultipleMice = "DEVICE_MULTIPLE_MICE";
    public const string ServiceThreadsSuspended = "SERVICE_THREADS_SUSPENDED";
    public const string PrefetchDisabled = "PREFETCH_DISABLED";
    public const string UsnJournalReset = "USN_JOURNAL_RESET";
    public const string EventLogServiceRestart = "EVENTLOG_SERVICE_RESTART";
    public const string TimeChanged = "TIME_CHANGED";
    public const string DriverServiceInstalled = "DRIVER_SERVICE_INSTALLED";
    public const string SecurityPosture = "SECURITY_POSTURE";
    public const string InputInjected = "INPUT_INJECTED";
    public const string ServiceRestored = "SERVICE_RESTORED";
    public const string ServiceTurnedOffDuringRun = "SERVICE_TURNED_OFF_DURING_RUN";
    public const string HashMatch = "HASH_MATCH";
    public const string StringMatch = "STRING_MATCH";
    public const string InjectorImports = "INJECTOR_IMPORTS";
    public const string Masquerade = "MASQUERADE";
    public const string ElevatedProcess = "ELEVATED_PROCESS";
    public const string WindowHiddenFromCapture = "WINDOW_HIDDEN_FROM_CAPTURE";
    public const string OverlayWindow = "OVERLAY_WINDOW";
    public const string GameHandleAccess = "GAME_HANDLE_ACCESS";
    public const string MenuProbe = "MENU_PROBE";
    public const string AppSuspended = "APP_SUSPENDED";
    public const string HeartbeatGap = "HEARTBEAT_GAP";
    // v1.11 (app 1.9.0): queda durante a analise, cabo de panico, limpeza em rajada
    public const string DeadmanTrigger = "DEADMAN_TRIGGER";
    public const string CleanupBurst = "CLEANUP_BURST";
    public const string UsbRemovedInReview = "USB_REMOVED_IN_REVIEW";
    // v1.12 (app 1.10.0): painel/overlay com evidencia, segundo aparelho fisico, cadencia de ponteiro
    public const string CheatPanel = "CHEAT_PANEL";
    public const string InputSecondDevice = "INPUT_SECOND_DEVICE";
    public const string InputRegularity = "INPUT_REGULARITY";
    // v1.13 (app 1.11.0): rastro do cheat que ja foi apagado (PCA/Amcache) e o "mouse falso" do emulador
    public const string PcaMatch = "PCA_MATCH";
    public const string PcaDriverBlocked = "PCA_DRIVER_BLOCKED";
    public const string PcaDisabled = "PCA_DISABLED";
    public const string AmcacheMatch = "AMCACHE_MATCH";
    public const string EmulatorRegChanged = "EMULATOR_REG_CHANGED";
    // v1.14 (app 1.12.0): o cheat recompilado/renomeado, reconhecido pelas importacoes (nao pelo SHA-256)
    public const string FingerprintNear = "FINGERPRINT_NEAR";
    // v1.15 (app 1.13.0): cobertura das fontes de evidencia (1 por abertura) e fonte que parou de responder
    public const string EvidenceCoverage = "EVIDENCE_COVERAGE";
    public const string EvidenceGap = "EVIDENCE_GAP";
    // Aprimoramento do Raw Input (1.10.0, ramo aprimora-drael): mesmo VID/PID em duas unidades fisicas (clone do mouse)
    public const string InputDeviceClone = "INPUT_DEVICE_CLONE";
    // Aprimoramento da 1.12.0 (ramo aprimora-drael): perfil de importacao (pe_imp_id) cadastrado pela staff; no maximo medium
    public const string PeProfileMatch = "PE_PROFILE_MATCH";
    // App 1.14.0 (protocolo v1.16): token antigo deste PC (guardado no "Desconectar este PC") esta banido, mas ha outra
    // conta pareada agora. So informacao para a staff: o jogador atual nao e parado nem travado.
    public const string WatchTokenBanned = "WATCH_TOKEN_BANNED";
    // App 1.17.0 (protocolo v1.19): as 4 fontes da telagem. Todas sao PISTAS para a staff; nenhuma bane (nem no app,
    // nem no site). So o NTFS_USN_DELETED pode ser high (fsutil apagando o diario nas ultimas 24 h).
    public const string DataUsageMatch = "DATA_USAGE_MATCH";
    public const string DataUsageGone = "DATA_USAGE_GONE";
    public const string PeStampMatch = "PE_STAMP_MATCH";
    public const string NtfsUsnDeleted = "NTFS_USN_DELETED";
    public const string NtfsUsnCreated = "NTFS_USN_CREATED";
    public const string RandomNameExe = "RANDOM_NAME_EXE";
}

public sealed class Finding
{
    public const int MaxDetail = 300;
    public const int MaxLabel = 120;

    public string Code { get; set; } = "";
    public string Severity { get; set; } = Core.Severity.Medium;
    public string Label { get; set; } = "";
    public string Detail { get; set; } = "";
    /// <summary>ISO 8601 UTC, ex.: 2026-12-01T22:10:00Z</summary>
    public string ObservedAt { get; set; } = "";

    /// <summary>
    /// v1.4: dados estruturados (objeto plano, ate 20 chaves, texto ate 300). Chaves em portugues: processo, pid,
    /// caminho, sha256, assinatura (valida|invalida|nenhuma), assinante, elevado, acesso, alvo, captura, classe,
    /// titulo, apis, motivo.
    /// </summary>
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    public Dictionary<string, object>? Data { get; set; }

    public const int MaxDataKeys = 20;

    /// <summary>Acrescenta dados (ignora nulos/vazios; corta texto em 300; no maximo 20 chaves).</summary>
    public Finding With(params (string Key, object? Value)[] values)
    {
        foreach (var (k, v) in values)
        {
            if (v is null || (v is string s0 && s0.Length == 0)) continue;
            Data ??= new Dictionary<string, object>(StringComparer.Ordinal);
            if (Data.Count >= MaxDataKeys && !Data.ContainsKey(k)) break;
            Data[k] = v switch
            {
                string s => Text.Truncate(s, MaxDetail),
                bool or int or long or double => v,
                // v1.15: dicionario plano vai inteiro como objeto (ex.: data.fontes do EVIDENCE_COVERAGE).
                System.Collections.IDictionary dict => dict,
                _ => Text.Truncate(v.ToString(), MaxDetail),
            };
        }
        return this;
    }

    /// <summary>v1.15: mesmo que <see cref="With"/>, para um dicionario ja montado (EVIDENCE_COVERAGE/GAP).</summary>
    public Finding WithAll(Dictionary<string, object?> values)
    {
        foreach (var (k, v) in values) With((k, v));
        return this;
    }

    public static Finding Create(string code, string? severity, string? label, string? detail, DateTime? observedUtc = null)
        => new()
        {
            Code = code,
            Severity = Core.Severity.Normalize(severity),
            Label = Text.Truncate(label, MaxLabel),
            Detail = Text.Truncate(detail, MaxDetail),
            ObservedAt = FormatUtc(observedUtc ?? DateTime.UtcNow),
        };

    public static string FormatUtc(DateTime utc)
        => (utc.Kind == DateTimeKind.Local ? utc.ToUniversalTime() : utc)
            .ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture);

    /// <summary>Chave de deduplicacao: code + label + detail (igual ao servidor).</summary>
    [System.Text.Json.Serialization.JsonIgnore]
    public string DedupeKey => Code + "\u001f" + Label + "\u001f" + Detail;

    public override string ToString() => $"{Code} [{Severity}] {Label}: {Detail}";
}

public static class Text
{
    public static string Truncate(string? value, int max)
    {
        var v = (value ?? "").Trim();
        return v.Length <= max ? v : v[..max];
    }

    /// <summary>Data curta em UTC para o campo detail (ex.: 2026-12-01 22:10Z).</summary>
    public static string ShortUtc(DateTime utc)
        => (utc.Kind == DateTimeKind.Local ? utc.ToUniversalTime() : utc)
            .ToString("yyyy-MM-dd HH:mm'Z'", CultureInfo.InvariantCulture);
}
