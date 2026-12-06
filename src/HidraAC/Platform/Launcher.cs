using System.Security.Cryptography;
using HidraAC.Core;

namespace HidraAC.Platform;

/// <summary>
/// Lancador nativo HidraAC-Iniciar.exe (seguranca, 2026-12-06). O runtime .NET carrega a DLL do profiler
/// (CORECLR_ENABLE_PROFILING + CORECLR_PROFILER_PATH, gravaveis sem admin em HKCU\Environment) ANTES do Main, entao
/// o Hidra elevado nao consegue se limpar sozinho: o processo elevado tem que nascer sem essas variaveis. O lancador
/// (launcher/launcher.c) vem embutido no exe unico (recurso <see cref="ResourceName"/>, quando o build-launcher.ps1
/// rodou antes do publish); o Hidra instalado grava ele em Arquivos de Programas\HidraAC e as tarefas passam a
/// abri-lo. Pacote sem o recurso: usa o lancador que ja estiver la, ou as tarefas abrem o exe como antes.
/// </summary>
public static class Launcher
{
    public const string ResourceName = "HidraAC.launcher.exe";

    /// <summary>Bytes do lancador embutido neste exe (null = pacote sem lancador).</summary>
    public static byte[]? Embedded()
    {
        try
        {
            using var s = typeof(Launcher).Assembly.GetManifestResourceStream(ResourceName);
            if (s is null) return null;
            using var ms = new MemoryStream();
            s.CopyTo(ms);
            return ms.Length > 0 ? ms.ToArray() : null;
        }
        catch
        {
            return null;
        }
    }

    /// <summary>Garante o lancador ao lado do exe instalado. Devolve o caminho dele quando as tarefas podem usar; senao null.</summary>
    public static string? Prepare(string installedExe) => Prepare(installedExe, Embedded());

    internal static string? Prepare(string exe, byte[]? embedded)
    {
        string path;
        try { path = InstallRules.LauncherPath(exe); }
        catch { return null; }
        var dir = Path.GetDirectoryName(path)!;
        try
        {
            if (!Directory.Exists(dir) || DataDirGuard.IsReparsePoint(dir))
            {
                Log.Warn($"lancador: pasta {dir} nao existe ou e um link; tarefas abrem o exe direto");
                return null;
            }
            if (embedded is { Length: > 0 }) Install(path, embedded);
            return Usable(path) ? path : null;
        }
        catch (Exception ex)
        {
            Log.Warn("lancador: nao deu para preparar; tarefas abrem o exe direto", ex);
            return null;
        }
    }

    private static bool Usable(string path) => File.Exists(path) && !DataDirGuard.IsReparsePoint(path);

    private static void Install(string path, byte[] bytes)
    {
        if (Usable(path) && SameContent(path, bytes)) return;
        var tmp = path + ".novo";
        try
        {
            File.WriteAllBytes(tmp, bytes);
            File.Move(tmp, path, overwrite: true); // troca tambem um link plantado no lugar (nunca escreve no alvo dele)
            Log.Info($"lancador gravado em {path}");
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            Log.Warn($"lancador: nao deu para gravar {path}; fica o que ja estava", ex);
            try { File.Delete(tmp); } catch { /* ignora */ }
        }
    }

    private static bool SameContent(string path, byte[] bytes)
    {
        try
        {
            using var f = File.OpenRead(path);
            if (f.Length != bytes.Length) return false;
            return SHA256.HashData(f).AsSpan().SequenceEqual(SHA256.HashData(bytes));
        }
        catch
        {
            return false;
        }
    }
}
