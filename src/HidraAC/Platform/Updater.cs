using System.Diagnostics;
using HidraAC.Core;
using HidraAC.Net;

namespace HidraAC.Platform;

/// <summary>
/// Atualizacao automatica (protocolo v1.18, app 1.16.0; dono, 2026-12-05). Regras em <see cref="UpdateRules"/>.
///  1. baixa o exe oficial para %ProgramFiles%\HidraAC\atualizacao (pasta que so administrador altera);
///  2. confere tamanho, impressao digital e versao do exe com a oferta do site;
///  3. a tela fecha o Hidra pelo caminho normal ("sair") e abre o exe novo com --esperar=PID;
///  4. o exe novo espera este processo terminar e o <see cref="Installer"/> copia para Arquivos de Programas e relanca.
/// A pasta de atualizacao e limpa 30 s depois de o Hidra instalado abrir.
/// </summary>
public static class Updater
{
    public static string Dir => Path.Combine(Path.GetDirectoryName(Installer.InstalledExe)!, UpdateRules.StagingDir);

    /// <summary>Este processo e o exe instalado em Arquivos de Programas?</summary>
    public static bool RunningInstalled()
    {
        try
        {
            var cur = Environment.ProcessPath ?? "";
            return cur.Length > 0 && string.Equals(Path.GetFullPath(cur), Path.GetFullPath(Installer.InstalledExe), StringComparison.OrdinalIgnoreCase);
        }
        catch
        {
            return false;
        }
    }

    /// <summary>Baixa e confere. Devolve o caminho do exe novo ou null (nada fica pela metade).</summary>
    public static async Task<string?> DownloadAsync(ApiClient api, UpdateOffer offer, CancellationToken ct)
    {
        var dir = Dir;
        try
        {
            Directory.CreateDirectory(dir);
            if (DataDirGuard.IsReparsePoint(dir))
            {
                Log.Warn("atualizacao recusada: a pasta de atualizacao e um link");
                return null;
            }
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            Log.Warn("atualizacao: nao deu para criar a pasta", ex);
            return null;
        }
        var final = Path.Combine(dir, UpdateRules.StagedName(offer.Version));
        var tmp = final + ".baixando";
        var r = await api.DownloadToFileAsync("api/ac/atualizacao", tmp, Math.Min(offer.Size, UpdateRules.MaxBytes), ct).ConfigureAwait(false);
        if (!r.Ok)
        {
            TryDelete(tmp);
            Log.Warn("atualizacao: download falhou (status " + r.Status + ")");
            return null;
        }
        string? version = null;
        try { version = FileVersionInfo.GetVersionInfo(tmp).FileVersion; }
        catch { /* sem versao: nao confere */ }
        if (!UpdateRules.Verify(offer, r.Size, r.Sha256, version))
        {
            TryDelete(tmp);
            Log.Warn("atualizacao: o arquivo baixado nao confere com a versao oficial; descartado");
            return null;
        }
        try
        {
            File.Move(tmp, final, overwrite: true);
            return final;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            TryDelete(tmp);
            Log.Warn("atualizacao: nao deu para preparar o exe novo", ex);
            return null;
        }
    }

    /// <summary>
    /// Abre o exe novo (herda o administrador deste processo, sem aviso do Windows) para esperar este fechar.
    /// Confere a impressao digital de novo logo antes de abrir.
    /// </summary>
    public static bool Launch(string staged, string expectedSha)
    {
        try
        {
            if (!DataDirRules.IsUnder(staged, Dir) || DataDirGuard.IsReparsePoint(Dir)) return false;
            if (!string.Equals(SystemProbe.Sha256File(staged), expectedSha, StringComparison.OrdinalIgnoreCase))
            {
                Log.Warn("atualizacao: o exe novo mudou depois de conferido; nao abre");
                return false;
            }
            var psi = new ProcessStartInfo(staged) { UseShellExecute = false, WorkingDirectory = Dir };
            psi.ArgumentList.Add(UpdateRules.WaitArg(Environment.ProcessId));
            Process.Start(psi);
            Log.Info("atualizacao: versao nova aberta; fechando esta");
            return true;
        }
        catch (Exception ex)
        {
            Log.Warn("atualizacao: nao deu para abrir a versao nova", ex);
            return false;
        }
    }

    /// <summary>Espera o Hidra antigo fechar (o exe novo chama no comeco).</summary>
    public static void WaitForExit(int pid, TimeSpan max)
    {
        try
        {
            using var p = Process.GetProcessById(pid);
            if (!p.WaitForExit((int)max.TotalMilliseconds)) Log.Warn("atualizacao: o Hidra antigo demorou a fechar");
        }
        catch (ArgumentException)
        {
            // ja fechou
        }
        catch (Exception ex)
        {
            Log.Warn("atualizacao: espera pelo Hidra antigo", ex);
        }
    }

    /// <summary>Apaga os exe baixados (30 s depois de abrir o instalado, quando o exe novo ja fechou).</summary>
    public static void CleanStagingLater()
    {
        if (!RunningInstalled()) return;
        _ = Task.Run(async () =>
        {
            await Task.Delay(TimeSpan.FromSeconds(30)).ConfigureAwait(false);
            try
            {
                var dir = Dir;
                if (!Directory.Exists(dir) || DataDirGuard.IsReparsePoint(dir)) return;
                foreach (var f in Directory.EnumerateFiles(dir)) TryDelete(f);
            }
            catch (Exception ex)
            {
                Log.Warn("atualizacao: limpeza da pasta", ex);
            }
        });
    }

    private static void TryDelete(string path)
    {
        try { File.Delete(path); }
        catch { /* em uso: fica para a proxima */ }
    }
}
