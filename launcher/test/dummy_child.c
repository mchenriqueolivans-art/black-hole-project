/*
 * SO PARA O TESTE do lancador (build-launcher.ps1 -Test): compilado como HidraAC.exe numa pasta temporaria. Grava em
 * HIDRA_TESTE_SAIDA (ou "saida.txt" ao lado) a linha de comando recebida e o ambiente inteiro, e sai.
 */
#define WIN32_LEAN_AND_MEAN
#ifndef UNICODE
#define UNICODE
#endif
#include <windows.h>
#include <wchar.h>

static void WriteText(HANDLE file, const wchar_t *text)
{
    int bytes = WideCharToMultiByte(CP_UTF8, 0, text, -1, NULL, 0, NULL, NULL);
    if (bytes <= 1) return;
    char *buffer = (char *)HeapAlloc(GetProcessHeap(), 0, (SIZE_T)bytes);
    if (buffer == NULL) return;
    WideCharToMultiByte(CP_UTF8, 0, text, -1, buffer, bytes, NULL, NULL);
    DWORD written = 0;
    WriteFile(file, buffer, (DWORD)(bytes - 1), &written, NULL);
    HeapFree(GetProcessHeap(), 0, buffer);
}

int WINAPI wWinMain(HINSTANCE instance, HINSTANCE previous, PWSTR commandLine, int show)
{
    (void)instance; (void)previous; (void)commandLine; (void)show;
    static wchar_t path[MAX_PATH];
    if (GetEnvironmentVariableW(L"HIDRA_TESTE_SAIDA", path, MAX_PATH) == 0) lstrcpyW(path, L"saida.txt");
    HANDLE file = CreateFileW(path, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);
    if (file == INVALID_HANDLE_VALUE) return 3;
    WriteText(file, L"CMD=");
    WriteText(file, GetCommandLineW());
    WriteText(file, L"\n");
    wchar_t *block = GetEnvironmentStringsW();
    if (block != NULL)
    {
        for (wchar_t *entry = block; *entry != L'\0'; entry += wcslen(entry) + 1)
        {
            WriteText(file, L"ENV=");
            WriteText(file, entry);
            WriteText(file, L"\n");
        }
        FreeEnvironmentStringsW(block);
    }
    CloseHandle(file);
    return 0;
}
