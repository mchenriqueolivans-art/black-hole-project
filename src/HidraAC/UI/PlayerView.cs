using System.Globalization;
using System.Text;
using HidraAC.Platform;

namespace HidraAC;

/// <summary>O que o jogador ve. Nunca mostra achados/alertas: isso vai so para a staff.</summary>
public enum PlayerStateKind
{
    Protected,
    Connecting,
    Offline,
    NeedsAdmin,
    Banned,
    Outdated,
}

public sealed record PlayerView(PlayerStateKind Kind, string Title, string Context, string Connection)
{
    /// <summary>
    /// Ordem: banido &gt; desatualizado &gt; precisa de admin &gt; conectando &gt; sem conexao &gt; protegido.
    /// O estado "alerta" do sinal ao servidor nao aparece aqui de proposito.
    /// </summary>
    public static PlayerView From(AgentStatus s)
    {
        var conn = !s.EverConnected ? "conectando…" : s.Connected ? "online" : "sem conexão";
        if (s.Phase == AgentPhase.Banned)
            return new(PlayerStateKind.Banned, "Banido",
                string.IsNullOrWhiteSpace(s.Message) ? "Esta conta ou este PC está banido dos campeonatos." : s.Message!, conn);
        if (s.Phase == AgentPhase.Outdated)
            return new(PlayerStateKind.Outdated, "Atualize o Hidra AC", "Baixe a versão nova em blackholecup.com.br/hidra", conn);
        if (!s.IsAdmin)
            return new(PlayerStateKind.NeedsAdmin, "Precisa de administrador", "Feche e abra de novo aceitando o pedido do Windows.", conn);
        if (!s.EverConnected)
            return new(PlayerStateKind.Connecting, "Conectando…", "Falando com o servidor da BLACK HOLE", conn);
        if (!s.Connected)
            return new(PlayerStateKind.Offline, "Sem conexão", "Confira sua internet. Tentando de novo…", conn);
        return new(PlayerStateKind.Protected, "Protegido",
            string.IsNullOrWhiteSpace(s.GameName) ? "Aguardando o jogo do campeonato" : $"{s.GameName} detectado", conn);
    }

    // Caracteres "invisiveis" que nomes do Discord usam como espaco.
    private static readonly HashSet<char> BlankLike = new()
    {
        'ㅤ', '⠀', 'ᅟ', 'ᅠ', 'ﾠ', '​', '‌', '‍', '⁠', '﻿', '᠎',
    };

    /// <summary>Tira caracteres de controle/formatacao e junta espacos repetidos ("!    DEFEAT 嘿" -> "! DEFEAT 嘿").</summary>
    public static string CleanName(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return "Jogador";
        var sb = new StringBuilder(raw.Length);
        var lastSpace = true;
        foreach (var ch in raw)
        {
            var cat = char.GetUnicodeCategory(ch);
            var blank = char.IsWhiteSpace(ch) || BlankLike.Contains(ch);
            if (!blank && (cat is UnicodeCategory.Control or UnicodeCategory.Format)) continue;
            if (blank)
            {
                if (!lastSpace) sb.Append(' ');
                lastSpace = true;
                continue;
            }
            sb.Append(ch);
            lastSpace = false;
        }
        var s = sb.ToString().Trim();
        return s.Length == 0 ? "Jogador" : (s.Length > 40 ? s[..40] + "…" : s);
    }

    /// <summary>Primeira letra ou numero do nome, maiuscula ("! DEFEAT" -> "D").</summary>
    public static string Initial(string? name)
    {
        var clean = CleanName(name);
        var e = StringInfo.GetTextElementEnumerator(clean);
        while (e.MoveNext())
        {
            var el = (string)e.Current;
            if (el.Length > 0 && char.IsLetterOrDigit(el, 0)) return el.ToUpperInvariant();
        }
        return "?";
    }

    /// <summary>"agora", "há 12 s", "há 3 min", "há 2 h".</summary>
    public static string Ago(TimeSpan t)
    {
        if (t < TimeSpan.FromSeconds(2)) return "agora";
        if (t < TimeSpan.FromMinutes(1)) return $"há {(int)t.TotalSeconds} s";
        if (t < TimeSpan.FromHours(1)) return $"há {(int)t.TotalMinutes} min";
        return $"há {(int)t.TotalHours} h";
    }

    public static (int Active, int Total) CountServices(IReadOnlyList<ServiceState> services)
        => (services.Count(s => s.Ok), services.Count);
}
