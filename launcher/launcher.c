/*
 * Hidra AC - lancador nativo (seguranca, 2026-12-06).
 *
 * As tarefas agendadas "Hidra AC" e "Hidra AC Guarda" rodam como administrador com o ambiente do usuario
 * (HKCU\Environment), que qualquer programa da conta altera SEM admin. O runtime .NET le essas variaveis ANTES do
 * Main: CORECLR_ENABLE_PROFILING + CORECLR_PROFILER_PATH carregariam a DLL do atacante dentro do Hidra elevado
 * (escalada de privilegio), e a reabertura "limpa" do proprio Hidra chega tarde demais. Este lancador e nativo (nao
 * le nenhuma dessas variaveis) e:
 *   1. carrega DLLs so do System32 (/DEPENDENTLOADFLAG:0x800 + SetDefaultDllDirectories);
 *   2. apaga do proprio ambiente toda variavel CORECLR_*, COREHOST_*, DOTNET_*, COMPlus_*, COR_ENABLE_PROFILING e
 *      COR_PROFILER* (sem diferenciar maiusculas);
 *   3. abre o HidraAC.exe da MESMA pasta (Arquivos de Programas, so administrador grava), pelo caminho absoluto,
 *      com esse ambiente limpo e a linha de comando original repassada sem reinterpretar;
 *   4. nao espera o Hidra fechar (o arquivo do lancador fica livre para a proxima versao trocar).
 * Subsistema GUI: nunca abre console (a Guarda roda a cada 1 minuto durante o jogo).
 */
#define WIN32_LEAN_AND_MEAN
#ifndef UNICODE
#define UNICODE
#endif
#ifndef _UNICODE
#define _UNICODE
#endif
#include <windows.h>
#include <wchar.h>
#include <string.h>

#ifndef LAUNCHER_NO_UI
#pragma comment(lib, "user32.lib")
#endif

#define EXIT_LAUNCHER_FAILED 1
#define EXIT_LAUNCHER_MISSING 2

#define PATH_CHARS 32768
#define TARGET_NAME L"HidraAC.exe"

/* Prefixos que o runtime .NET (host, CLR, profiler) le do ambiente. */
static const wchar_t *const kDangerousPrefixes[] = {
    L"CORECLR_", L"COREHOST_", L"DOTNET_", L"COMPLUS_", L"COR_ENABLE_PROFILING", L"COR_PROFILER",
};

/* --guard (tarefa a cada 1 minuto, com o jogo aberto): nunca mostra janela de erro. */
static BOOL g_quiet = FALSE;

static void Fail(const wchar_t *message)
{
#ifndef LAUNCHER_NO_UI
    if (!g_quiet) MessageBoxW(NULL, message, L"Hidra AC", MB_OK | MB_ICONERROR | MB_SETFOREGROUND);
#else
    (void)message;
#endif
}

static BOOL IsDangerousName(const wchar_t *entry)
{
    for (size_t i = 0; i < sizeof(kDangerousPrefixes) / sizeof(kDangerousPrefixes[0]); i++)
    {
        size_t length = wcslen(kDangerousPrefixes[i]);
        if (_wcsnicmp(entry, kDangerousPrefixes[i], length) == 0) return TRUE;
    }
    return FALSE;
}

/* Apaga do proprio ambiente toda variavel perigosa. Repete ate nao sobrar nenhuma (o bloco muda a cada remocao). */
static BOOL ScrubEnvironment(void)
{
    for (int pass = 0; pass < 256; pass++)
    {
        wchar_t *block = GetEnvironmentStringsW();
        if (block == NULL) return FALSE;
        wchar_t name[1024];
        BOOL found = FALSE;
        BOOL tooLong = FALSE;
        for (wchar_t *entry = block; *entry != L'\0'; entry += wcslen(entry) + 1)
        {
            /* "=C:=C:\..." (pasta atual por unidade) comeca com '=' e nao e variavel de verdade. */
            if (entry[0] == L'=' || !IsDangerousName(entry)) continue;
            const wchar_t *equals = wcschr(entry, L'=');
            size_t length = equals == NULL ? wcslen(entry) : (size_t)(equals - entry);
            if (length == 0) continue;
            if (length >= sizeof(name) / sizeof(name[0])) { tooLong = TRUE; break; }
            wmemcpy(name, entry, length);
            name[length] = L'\0';
            found = TRUE;
            break;
        }
        FreeEnvironmentStringsW(block);
        if (tooLong) return FALSE; /* nome perigoso que nao cabe: nao abre nada */
        if (!found) return TRUE;
        if (!SetEnvironmentVariableW(name, NULL)) return FALSE;
    }
    return FALSE;
}

/* A linha de comando original sem o argv[0] (mesma regra do CommandLineToArgvW para o primeiro argumento). */
static const wchar_t *ArgumentsTail(const wchar_t *commandLine)
{
    const wchar_t *p = commandLine;
    if (*p == L'"')
    {
        p++;
        while (*p != L'\0' && *p != L'"') p++;
        if (*p == L'"') p++;
    }
    else
    {
        while (*p != L'\0' && *p != L' ' && *p != L'\t') p++;
    }
    while (*p == L' ' || *p == L'\t') p++;
    return p;
}

int WINAPI wWinMain(HINSTANCE instance, HINSTANCE previous, PWSTR commandLine, int show)
{
    (void)instance; (void)previous; (void)commandLine; (void)show;
    SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_SYSTEM32);
    HeapSetInformation(NULL, HeapEnableTerminationOnCorruption, NULL, 0);
    g_quiet = wcsstr(ArgumentsTail(GetCommandLineW()), L"--guard") != NULL;

    static wchar_t self[PATH_CHARS];
    DWORD length = GetModuleFileNameW(NULL, self, PATH_CHARS);
    if (length == 0 || length >= PATH_CHARS) { Fail(L"O Hidra AC n\u00e3o achou a pr\u00f3pria pasta."); return EXIT_LAUNCHER_FAILED; }
    wchar_t *slash = wcsrchr(self, L'\\');
    if (slash == NULL) { Fail(L"Caminho do Hidra AC inv\u00e1lido."); return EXIT_LAUNCHER_FAILED; }
    *slash = L'\0'; /* self agora e a pasta do lancador */

    if (!ScrubEnvironment())
    {
        Fail(L"N\u00e3o foi poss\u00edvel preparar o ambiente do Hidra AC.");
        return EXIT_LAUNCHER_FAILED;
    }

    static wchar_t target[PATH_CHARS];
    if (swprintf(target, PATH_CHARS, L"%ls\\%ls", self, TARGET_NAME) < 0) return EXIT_LAUNCHER_FAILED;
    const wchar_t *tail = ArgumentsTail(GetCommandLineW());
    size_t size = wcslen(target) + wcslen(tail) + 8;
    wchar_t *line = (wchar_t *)HeapAlloc(GetProcessHeap(), HEAP_ZERO_MEMORY, size * sizeof(wchar_t));
    if (line == NULL) return EXIT_LAUNCHER_FAILED;
    /* O caminho vai entre aspas (um caminho do Windows nunca tem aspas); o resto, como veio. */
    if (*tail != L'\0') swprintf(line, size, L"\"%ls\" %ls", target, tail);
    else swprintf(line, size, L"\"%ls\"", target);

    wchar_t *environment = GetEnvironmentStringsW();
    STARTUPINFOW parent;
    GetStartupInfoW(&parent);
    STARTUPINFOW startup;
    ZeroMemory(&startup, sizeof(startup));
    startup.cb = sizeof(startup);
    if (parent.dwFlags & STARTF_USESHOWWINDOW)
    {
        startup.dwFlags = STARTF_USESHOWWINDOW;
        startup.wShowWindow = parent.wShowWindow;
    }
    PROCESS_INFORMATION process;
    ZeroMemory(&process, sizeof(process));
    BOOL started = environment != NULL &&
                   CreateProcessW(target, line, NULL, NULL, FALSE, CREATE_UNICODE_ENVIRONMENT, environment, NULL, &startup, &process);
    DWORD startError = GetLastError();
    if (environment != NULL) FreeEnvironmentStringsW(environment);
    HeapFree(GetProcessHeap(), 0, line);
    if (!started)
    {
        Fail(L"O Hidra AC n\u00e3o abriu. Baixe e abra o Hidra AC de novo pelo site.");
        return startError == ERROR_FILE_NOT_FOUND || startError == ERROR_PATH_NOT_FOUND ? EXIT_LAUNCHER_MISSING : EXIT_LAUNCHER_FAILED;
    }
    CloseHandle(process.hThread);
    CloseHandle(process.hProcess);
    return 0;
}
