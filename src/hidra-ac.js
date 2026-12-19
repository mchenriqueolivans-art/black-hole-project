"use strict";
/*
 * Hidra Ant Cheater (Hidra AC) — lado do servidor (dono, 2026-12-01).
 *
 * O app do jogador (repo hidra-ac, protocolo em hidra-ac/docs/PROTOCOLO.md) roda em segundo plano
 * durante o campeonato: confere os serviços do Windows exigidos pelas ligas, procura programas,
 * drivers e DLLs de cheat conhecidos, rastros de uso (Prefetch, BAM, registros apagados) e manda
 * prints da tela. Este módulo:
 *  - pareia o PC com a conta (código de 8 letras gerado no site, uso único, 10 min);
 *  - recebe sinais de vida, achados e prints;
 *  - guarda tudo para a staff revisar em /admin/hidra.
 *
 * Regras (dossiê SHIELD, cap. 18): o que vem do PC do jogador é EVIDÊNCIA FRACA. Nada aqui bane
 * sozinho; achado vira alerta e quem decide é a staff. Banimento é sempre reversível e fica na
 * trilha de auditoria. Tokens e códigos são guardados só como hash.
 */
const crypto=require("node:crypto");
const fs=require("node:fs");
const path=require("node:path");
const store=require("./store");
require("./community"); // garante as migrações (tabelas hidra_*) antes do primeiro uso.

const db=store.db;
const ID=/^\d{16,22}$/;
const HEX64=/^[a-f0-9]{64}$/;
const CODE_ALPHABET="ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_MS=10*60*1000;
const CODES_PER_HOUR=6;
const ONLINE_MS=45*1000;
const DEDUPE_MS=30*60*1000;
// Até 3 MB: com 2–3 monitores o print junta todas as telas numa imagem só.
const PRINT_MAX_BYTES=3*1024*1024;
const PRINT_KEEP_MS=7*24*60*60*1000;
const PRINT_MIN_GAP_MS=10*1000;
/*
 * Tetos por PC (leitura global de segurança, 2026-12-02). Um app adulterado com um token válido não pode
 * encher o disco nem o banco: o uso normal fica muito abaixo (≈30 prints/h em jogo, dezenas de achados/h).
 * Passou do teto: o servidor para de guardar e gera o alerta APP_FLOOD.
 */
const PRINTS_PER_HOUR=120;
const FINDINGS_PER_HOUR=400;
const FINDINGS_KEEP_LOW_MS=7*24*60*60*1000;   // info/leve
const FINDINGS_KEEP_MS=60*24*60*60*1000;      // médio/grave não confirmados (confirmado fica: é a prova do banimento)
const MAX_DEVICES_PER_ACCOUNT=3;
const SEVERITIES=["info","low","medium","high"];
const FINDING_CODES=new Set(["PROCESS_MATCH","WINDOW_MATCH","DRIVER_MATCH","MODULE_MATCH","MODULE_SUSPICIOUS_DIR",
  "GAME_MODULES_UNREADABLE","SERVICE_STOPPED","SERVICE_DISABLED","PREFETCH_MATCH","PREFETCH_EMPTY","BAM_MATCH",
  "EVENTLOG_CLEARED","DEBUGGER","SELF_TAMPER","NOT_ADMIN",
  // Aparelhos (o "cabo"): DMA, Cronus, KMBox, Arduino… e mudanças de USB durante a partida.
  "DEVICE_MATCH","DEVICE_CONNECTED","DEVICE_REMOVED","DEVICE_MULTIPLE_MICE",
  // Protocolo 1.1 (pesquisa de telagem): burlas comuns dos rastros e postura do Windows.
  "SERVICE_THREADS_SUSPENDED","PREFETCH_DISABLED","USN_JOURNAL_RESET","EVENTLOG_SERVICE_RESTART","TIME_CHANGED",
  "DRIVER_SERVICE_INSTALLED","SECURITY_POSTURE","INPUT_INJECTED",
  // Religamento automático dos serviços obrigatórios.
  "SERVICE_RESTORED","SERVICE_TURNED_OFF_DURING_RUN",
  // Destaque do relatório de telagem (gerado no servidor por src/hidra-telagem.js).
  "REPORT_FLAG","GAME_NOT_SEEN","APP_OFFLINE_IN_MATCH",
  // Piloto (Fase 2): arquivo "Hacker confirmado" com o modo piloto ligado — teria banido, a staff decide.
  "AUTO_BAN_HELD",
  // Fase 2: as informações do PC (modelo, placa-mãe, BIOS, vídeo, disco) mostram máquina virtual (src/hidra-vm.js).
  "VM_DETECTED",
  // Segurança (servidor): app modificado, sinal de outro PC, Hidra fechado/derrubado com o jogo aberto.
  // Memória que aprende (src/hidra-memoria.js): peça de PC de banido e Discord de cheat marcado pela staff.
  "HW_LINK_BANNED","DISCORD_CHEAT_GUILD",
  "APP_UNOFFICIAL","DEVICE_MISMATCH","APP_CLOSED_IN_GAME","APP_SILENT_IN_GAME","APP_FLOOD","APP_UPLOAD_LOSS",
  // v1.7: o próprio app percebe que ficou congelado (processo suspenso) ou sem conseguir falar com o site.
  "APP_SUSPENDED","HEARTBEAT_GAP",
  // Assinaturas aprendidas (protocolo v1.3): impressão digital e texto dentro de executável.
  "HASH_MATCH","STRING_MATCH",
  // Protocolo v1.4: comportamento (IMP/MSQ/ELV), janelas escondidas/overlay, acesso ao jogo; e regras da staff.
  "INJECTOR_IMPORTS","MASQUERADE","ELEVATED_PROCESS","WINDOW_HIDDEN_FROM_CAPTURE","OVERLAY_WINDOW","GAME_HANDLE_ACCESS","RULE_MATCH",
  // v1.6 (dono, 2026-12-02): "teste de menu" — a staff manda o app apertar as teclas comuns de menu de cheat e comparar a tela.
  "MENU_PROBE",
  // v1.11 (dono, 2026-12-02): bypass de "puxar a tomada / cabo USB que limpa tudo". Como a sessão anterior do Hidra
  // terminou (o app conta na abertura seguinte), Hidra fechado/caído durante a análise da staff, gatilho de pânico
  // configurado no PC e limpeza de rastros acontecendo agora.
  "APP_KILLED","APP_CRASHED","PC_POWER_CUT","PC_SHUTDOWN","APP_TRACE_MISSING","USB_PANIC",
  "APP_CLOSED_IN_REVIEW","APP_SILENT_IN_REVIEW","DEADMAN_TRIGGER","CLEANUP_BURST","USB_REMOVED_IN_REVIEW",
  // App 1.9.1: arquivo ou pasta com nome de cheat em Downloads/Área de Trabalho (qualquer tipo, não só programa).
  "CHEAT_FILE_NAME",
  // App 1.10–1.14 (Drael + aprimoramentos, 2026-12-04): até aqui o site DESCARTAVA estes códigos (não estavam na lista).
  // 1.10: painel de cheat na tela (nota 0..10), segundo mouse/teclado (Raw Input) e cadência do ponteiro.
  "CHEAT_PANEL","INPUT_SECOND_DEVICE","INPUT_REGULARITY","INPUT_DEVICE_CLONE",
  // 1.11: rastro do cheat apagado (PCA/Amcache) e mouse falso (emulador).
  "PCA_MATCH","PCA_DRIVER_BLOCKED","PCA_DISABLED","AMCACHE_MATCH","EMULATOR_REG_CHANGED",
  // 1.12: cheat recompilado (impressão digital parecida). 1.13: o que o Hidra conseguiu (ou não) conferir.
  "FINGERPRINT_NEAR","EVIDENCE_COVERAGE","EVIDENCE_GAP",
  // 1.14: o jogador apertou "Desconectar este PC" no app. Servidor (5 Dez): fechou pelo menu sem jogo aberto (leve).
  "APP_DISCONNECTED","APP_CLOSED",
  // 1.14: cheat cadastrado pela staff (perfil de importações) e PC com conta antiga banida (outra conta pareada agora).
  "PE_PROFILE_MATCH","WATCH_TOKEN_BANNED",
  // Protocolo v1.19 (app 1.17.0, 2026-12-06): Uso de dados (SRUM), data de compilacao igual a familia de cheat, eventos
  // 500/501 do NTFS (diario USN criado/apagado por programa) e nome sem sentido. Sao PISTAS: nenhum bane sozinho.
  "DATA_USAGE_MATCH","DATA_USAGE_GONE","PE_STAMP_MATCH","NTFS_USN_DELETED","NTFS_USN_CREATED","RANDOM_NAME_EXE"]);
// Teto de gravidade dos codigos que sao so pista (o app ja limita; o site confere de novo). NTFS_USN_DELETED pode
// chegar grave (fsutil apagando o diario nas ultimas horas) e ainda sobe na analise da staff (CLEANUP_CODES).
const SEVERITY_CAP={DATA_USAGE_MATCH:"medium",DATA_USAGE_GONE:"medium",PE_STAMP_MATCH:"medium",RANDOM_NAME_EXE:"medium",NTFS_USN_CREATED:"low"};
const COMMANDS=["print","rescan","report","teste-menu"];
const PRINT_REASONS=new Set(["periodico","achado","pedido"]);

/** Erro com status HTTP e código estável para o app (o texto vai para a tela do jogador). */
class HidraError extends Error{
  constructor(status,code,message,extra=null){super(message);this.status=status;this.code=code;this.extra=extra;}
}

// ---------------------------------------------------------------------------------------------
// Política: o que o app procura. Fica aqui para mudar sem atualizar o app (o app busca de novo
// quando policy.version muda). Nomes de .exe dos jogos marcados "confirmar" ainda precisam ser
// conferidos com o jogo instalado — a staff corrige no painel (Assinaturas → Executáveis dos jogos),
// sem publicar; ver gameExes() em src/hidra-assinaturas.js.
const SERVICES=[["PcaSvc","Assistente de compatibilidade (PcaSvc)","high"],["DPS","Diagnóstico (DPS)","high"],["DusmSvc","Uso de dados (Data Usage)","high"],
  ["EventLog","Log de eventos (EventLog)","high"],["SysMain","SysMain (Prefetch)","high"],["SSDPSRV","Descoberta SSDP (SSDPSRV)","low"],
  ["CDPSvc","Plataforma de dispositivos (CDPSvc)","high"],["DiagTrack","Telemetria (DiagTrack)","medium"]];
const sig=(match,label,severity)=>({match,label,severity});
const POLICY=Object.freeze({
  version:"2026.12.06-1",
  // Teclas que o "teste de menu" aperta (as mais usadas para abrir menu de cheat).
  menu_probe_keys:["Insert","Home","End","Delete","F8","RightShift"],
  // Dono (2026-12-02): versão velha é recusada e o app avisa para baixar a nova.
  min_app_version:/^\d+\.\d+\.\d+$/.test(String(process.env.HIDRA_MIN_APP_VERSION||""))?process.env.HIDRA_MIN_APP_VERSION:"1.9.0",
  heartbeat_seconds:10,
  // Conferência do PC é automática (dono, 2026-12-02): a cada 60 s, 30 s com o jogo aberto, e uma
  // completa na hora em que o jogo abre. O "Conferir PC agora" da staff é só para não esperar.
  scan_seconds:60,
  scan_seconds_in_game:30,
  print_minutes:3,
  // Prints automáticos (dono, 2026-12-01): só enquanto um jogo da política está aberto (a área de
  // trabalho fora da partida não interessa e é invasivo), a cada 1 min na partida (dono, 2026-12-02: "de 1 em 1 minuto"). Print por alerta
  // grave e por pedido da staff acontecem sempre. 1 min ≈ 8 a 16 MB/h por jogador (JPEG medido: 130 a 280 KB, 1 a 2 monitores).
  print_only_in_game:true,
  print_minutes_in_game:1,
  prefetch_min_files:10,
  // Serviços obrigatórios ligados pelo próprio app (dono, 2026-12-02): o jogador não precisa clicar.
  // O achado de "estava desligado" continua indo para a staff; desligar no meio da partida é grave.
  auto_fix_services:true,
  // Relatório de telagem (protocolo v1.2): janela do diário do disco e pastas de log de jogos.
  report_window_hours:48,
  // v1.19: janela (dias) da leitura do Uso de dados (SRUM) pelo app, de 1 a 60.
  data_usage_days:30,
  game_log_dirs:[{game:"fivem",dir:"%LOCALAPPDATA%\\FiveM\\FiveM Application Data\\logs"}],
  // Os 8 serviços das ligas (regra tipo GrimGuard). severity = gravidade se estiver DESATIVADO;
  // parado vale um nível abaixo. SSDPSRV não alimenta rastro forense conhecido e DiagTrack mexe com
  // privacidade: ficam mais leves (pesquisa em hidra-ac/docs/PESQUISA-ANTICHEATS.md, 3.2).
  required_services:SERVICES.map(([name,label,severity])=>({name,label,severity})),
  // Serviços do sistema vigiados além dos 8 (se pararem, rastros somem): mesmo formato.
  watch_services:[{name:"bam",label:"Atividade em segundo plano (BAM)",severity:"high"},{name:"Schedule",label:"Agendador de tarefas",severity:"medium"},
    {name:"DcomLaunch",label:"DCOM (base do sistema)",severity:"medium"}],
  games:[
    {id:"superhero",name:"SuperHero",exe:["SuperHero.exe","SuperHero-Win64-Shipping.exe"]}, // confirmar
    {id:"fate-trigger",name:"Fate Trigger",exe:["FateTrigger.exe","FateTrigger-Win64-Shipping.exe"]}, // confirmar
    {id:"valorant",name:"VALORANT",exe:["VALORANT-Win64-Shipping.exe"]},
    {id:"fortnite",name:"Fortnite",exe:["FortniteClient-Win64-Shipping.exe"]},
    {id:"pubg",name:"PUBG: Battlegrounds",exe:["TslGame.exe"]},
    // Warzone roda dentro do Call of Duty HQ (cod.exe); versões antigas usavam ModernWarfare.exe.
    {id:"warzone",name:"Call of Duty: Warzone",exe:["cod.exe","ModernWarfare.exe"]},
    {id:"capa-hero",name:"Capa Hero",exe:["CapaHero.exe"]}, // confirmar
    // Free Fire no PC roda em emulador: o "jogo" é o emulador.
    {id:"free-fire",name:"Free Fire (emulador)",exe:["HD-Player.exe","MEmu.exe","dnplayer.exe","Ld9BoxHeadless.exe","MuMuPlayer.exe","AndroidEmulatorEn.exe"]}
  ],
  suspicious_dirs:["\\AppData\\Local\\Temp\\","\\Downloads\\","\\Desktop\\","\\Área de Trabalho\\"],
  // DLLs legítimas que entram no jogo (overlays e vídeo): nunca viram MODULE_SUSPICIOUS_DIR/MATCH.
  module_allowlist:["gameoverlayrenderer","discordhook","graphics-hook","rtsshooks","amdihk","nvspcap","nvldumd","nvwgf2um","nvd3dum",
    "obs-vulkan","overwolf","medal","nahimic"],
  // v1.4 — listas das detecções por comportamento. Sem elas o app acusa o overlay do Discord e não
  // vigia disfarce nem programa elevado. Os trechos valem para o NOME do processo (sem diferenciar maiúsculas).
  // Programas com janela por cima do jogo de propósito (OVERLAY_WINDOW não acusa).
  overlay_allowlist:["discord","steam","gameoverlayui","nvidia","nvcontainer","radeonsoftware","amdow","gamebar","xboxgamebar",
    "obs64","obs32","rtss","msiafterburner","medal","overwolf","textinputhost","shellexperiencehost","startmenuexperiencehost",
    "searchhost","lockapp","applicationframehost"],
  // Programas que abrem o processo do jogo de propósito: lojas, overlays, gravação, emuladores (GAME_HANDLE_ACCESS não acusa).
  handle_allowlist:["steam","discord","obs64","obs32","rtss","msiafterburner","nvcontainer","nvidia","radeonsoftware","amdrsserv",
    "gamebar","epicgameslauncher","epicwebhelper","riotclient","medal","overwolf","taskmgr","explorer","conhost","dwm","ctfmon",
    "sihost","runtimebroker","wmiprvse","hd-agent","hd-service","bluestacks","memu","ldplayer","dnplayer","mumu","nemu"],
  // Programas que normalmente NÃO rodam como administrador (ELEVATED_PROCESS: médio; grave se sem assinatura).
  elevated_watch:["discord.exe","spotify.exe","chrome.exe","msedge.exe","firefox.exe","opera.exe","brave.exe","notepad.exe",
    "winrar.exe","7zfm.exe","vlc.exe","telegram.exe","whatsapp.exe","python.exe","pythonw.exe","node.exe","java.exe","javaw.exe",
    "autohotkey.exe","autohotkey64.exe","autohotkeyu64.exe"],
  // MASQUERADE: nome conhecido fora da pasta esperada ou sem a assinatura do fabricante = cheat disfarçado.
  // Só entra aqui o que tem assinante certo; arquivo do Windows confere só a pasta (não depende do catálogo).
  masquerade:[
    {name:"discord.exe",signer:"Discord Inc",paths:[]},{name:"steam.exe",signer:"Valve",paths:[]},
    {name:"winrar.exe",signer:"win.rar GmbH",paths:[]},{name:"msedge.exe",signer:"Microsoft",paths:[]},
    {name:"firefox.exe",signer:"Mozilla",paths:[]},
    ...["svchost.exe","csrss.exe","lsass.exe","services.exe","winlogon.exe","wininit.exe","smss.exe","dwm.exe","taskhostw.exe",
      "runtimebroker.exe","conhost.exe","sihost.exe","fontdrvhost.exe","audiodg.exe","spoolsv.exe","dllhost.exe","rundll32.exe",
      "ctfmon.exe","taskmgr.exe"].map(name=>({name,signer:"",paths:[":\\Windows\\System32\\",":\\Windows\\SysWOW64\\"]})),
    {name:"explorer.exe",signer:"",paths:[":\\Windows\\explorer.exe",":\\Windows\\SysWOW64\\explorer.exe"]}
  ],
  signatures:{
    processes:[
      sig("cheatengine","Cheat Engine","high"),sig("cheat engine","Cheat Engine","high"),
      sig("extremeinjector","Extreme Injector","high"),sig("xenos","Xenos Injector","high"),sig("ksdumper","KsDumper","high"),
      sig("kdmapper","kdmapper (carrega driver)","high"),sig("reclass","ReClass","high"),sig("artmoney","ArtMoney","high"),
      sig("processhacker","Process Hacker","low"),sig("systeminformer","System Informer","low"),
      sig("x64dbg","x64dbg","medium"),sig("x32dbg","x32dbg","medium"),sig("ollydbg","OllyDbg","medium"),
      sig("ida64","IDA","medium"),sig("windbg","WinDbg","low"),sig("dnspy","dnSpy","medium"),
      sig("httpdebugger","HTTP Debugger","medium"),sig("wemod","WeMod (trainer)","medium"),
      sig("autohotkey","AutoHotkey (macro)","medium"),sig("aimbot","Aimbot","high"),sig("triggerbot","Triggerbot","high"),
      sig("wallhack","Wallhack","high"),sig("spoofer","Spoofer de HWID","high"),sig("hwidspoof","Spoofer de HWID","high"),
      // Limpeza de rastros (vale para Prefetch/BAM: execução recente).
      sig("fsutil","fsutil (pode apagar o diário USN)","medium"),sig("wevtutil","wevtutil (pode apagar registros)","medium"),
      sig("ccleaner","CCleaner (limpa rastros)","low"),sig("bleachbit","BleachBit (limpa rastros)","low"),
      // 2026-12-02: cheats e ferramentas conhecidas por nome (pesquisa pública). Só nomes específicos:
      // palavras soltas como "mod", "hack", "loader" ou "trainer" pegariam programa legítimo.
      // Free Fire / painéis BR (muitos rodam no emulador, mas o painel ou instalador costuma ser .exe no PC).
      sig("uriel","Painel Uriel Xiter (Free Fire)","medium"),sig("xiter","Programa com nome de xiter","high"),
      sig("painelff","Painel de Free Fire","high"),sig("painel ff","Painel de Free Fire","high"),
      sig("aimlock","Aimlock","high"),sig("aim lock","Aimlock","high"),sig("aimkill","Aimkill","high"),
      sig("silentaim","Silent aim","high"),sig("silent aim","Silent aim","high"),
      sig("norecoil","Macro de no-recoil","high"),sig("no recoil","Macro de no-recoil","high"),sig("antirecoil","Macro de anti-recoil","high"),
      sig("modmenu","Mod menu","high"),sig("mod menu","Mod menu","high"),
      // Editores de memória para emulador Android (Free Fire no BlueStacks/LDPlayer/MSI App Player).
      sig("gameguardian","GameGuardian","high"),sig("game guardian","GameGuardian","high"),
      sig("sbgamehacker","SB Game Hacker","high"),sig("gamecih","GameCIH","high"),sig("luckypatcher","Lucky Patcher","medium"),
      sig("il2cppdumper","Il2CppDumper (extrai o código do jogo)","high"),
      // 2026-12-16 (dono): ferramentas de DUMP (tiram o mapa de memória do jogo para montar cheat; achado um mapa do Free
      // Fire feito com o Il2CppInspector) e os tipos de cheat que o dono pediu para cobrir. Só nomes específicos.
      sig("il2cppinspector","Il2CppInspector (extrai o código do jogo)","high"),sig("il2cpp dumper","Il2CppDumper (extrai o código do jogo)","high"),
      sig("zygisk-il2cpp","Zygisk Il2CppDumper (extrai o código do jogo)","high"),sig("ffmod","Projeto de mod de Free Fire","high"),
      sig("ghidra","Ghidra (engenharia reversa)","medium"),sig("apktool","Apktool (desmonta/remonta APK)","medium"),
      sig("jadx","jadx (abre o código de APK)","low"),sig("bstweaker","BlueStacks Tweaker (root no emulador)","medium"),
      sig("bluestacks tweaker","BlueStacks Tweaker (root no emulador)","medium"),
      sig("aimlegit","Aim legit","high"),sig("aim legit","Aim legit","high"),sig("legitbot","Legitbot","high"),
      sig("aimmagnet","Aim magnet","high"),sig("aim magnet","Aim magnet","high"),sig("magnetaim","Aim magnet","high"),
      sig("bulletmagnet","Bala magnética","high"),sig("bullet magnet","Bala magnética","high"),
      sig("magicbullet","Magic bullet","high"),sig("magic bullet","Magic bullet","high"),
      sig("ghosthack","Ghost hack","high"),sig("ghost hack","Ghost hack","high"),
      sig("jetpackinfinito","Jetpack infinito","high"),sig("jetpack infinito","Jetpack infinito","high"),
      sig("infinitejetpack","Jetpack infinito","high"),sig("infinite jetpack","Jetpack infinito","high"),
      sig("keycrack","Key de cheat crackeada","high"),sig("key crack","Key de cheat crackeada","high"),
      sig("crackedkey","Key de cheat crackeada","high"),sig("infinitekey","Key infinita de cheat","high"),
      sig("infinite key","Key infinita de cheat","high"),sig("keyinfinita","Key infinita de cheat","high"),
      sig("key infinita","Key infinita de cheat","high"),sig("headtrick","Head trick (Free Fire)","high"),
      sig("head trick","Head trick (Free Fire)","high"),sig("speedhack","Speedhack","high"),
      // Cheats pagos e mod menus de PC muito conhecidos.
      sig("neverlose","Neverlose","high"),sig("aimware","Aimware","high"),sig("onetap","Onetap","high"),
      sig("memesense","Memesense","high"),sig("nixware","Nixware","high"),sig("interium","Interium","high"),
      sig("ezfrags","EzFrags","high"),sig("plaguecheat","PlagueCheat","high"),sig("iniuria","Iniuria","high"),
      sig("kiddion","Kiddion's Modest Menu","high"),sig("2take1","2Take1","high"),sig("yimmenu","YimMenu","high"),
      sig("cherax","Cherax","high"),sig("unknowncheats","Arquivo do fórum UnknownCheats","high"),
      // Trainers e editores de memória.
      sig("flingtrainer","FLiNG Trainer","medium"),sig("fling trainer","FLiNG Trainer","medium"),
      sig("cheathappens","Cheat Happens (trainer)","medium"),sig("plitch","PLITCH (trainer)","medium"),
      sig("xmodhub","XMOD (trainer)","medium"),sig("xmodgames","Xmodgames","medium"),sig("squalr","Squalr (editor de memória)","high"),
      sig("ghinjector","Injector do GuidedHacking","high"),sig("guidedhacking","GuidedHacking","high"),
      // Placa DMA: programas que leem a memória do jogo por outro PC.
      sig("pcileech","PCILeech (DMA)","high"),sig("memprocfs","MemProcFS (DMA)","high"),
      sig("frida-","Frida (instrumentação)","medium"),sig("scylla","Scylla (dumper)","medium"),
      // v1.11: "cabo de pânico" (USB que, puxado, trava/desliga/apaga) e apagadores sem volta. Durante a análise da
      // staff viram grave (weighCleanup).
      sig("buskill","BusKill (cabo de pânico USB)","high"),sig("usbkill","USBKill (cabo de pânico USB)","high"),
      sig("usbdeath","usbdeath (cabo de pânico USB)","high"),sig("usbraptor","USB Raptor (age ao tirar o pendrive)","medium"),
      sig("usb raptor","USB Raptor (age ao tirar o pendrive)","medium"),
      sig("sdelete","SDelete (apaga arquivos sem volta)","medium"),sig("privazer","PrivaZer (limpa rastros)","medium")
    ],
    windows:[
      sig("cheat engine","Cheat Engine","high"),sig("extreme injector","Extreme Injector","high"),
      sig("x64dbg","x64dbg","medium"),sig("aimbot","Aimbot","high"),sig("wallhack","Wallhack","high"),
      sig("triggerbot","Triggerbot","high"),sig("hwid spoofer","Spoofer de HWID","high"),sig("injector","Injector","medium"),
      sig("uriel","Painel Uriel Xiter (Free Fire)","medium"),sig("xiter","Janela com nome de xiter","high"),
      sig("painel ff","Painel de Free Fire","high"),sig("mod menu","Mod menu","high"),sig("aimlock","Aimlock","high"),
      sig("silent aim","Silent aim","high"),sig("no recoil","Macro de no-recoil","high"),
      sig("gameguardian","GameGuardian","high"),sig("game guardian","GameGuardian","high"),
      sig("neverlose","Neverlose","high"),sig("aimware","Aimware","high"),sig("kiddion","Kiddion's Modest Menu","high"),
      sig("unknowncheats","Fórum UnknownCheats aberto","medium"),sig("fling trainer","FLiNG Trainer","medium"),
      sig("pcileech","PCILeech (DMA)","high"),sig("memprocfs","MemProcFS (DMA)","high"),
      // 2026-12-16 (dono): dump e tipos de cheat pedidos.
      sig("il2cppinspector","Il2CppInspector (extrai o código do jogo)","high"),sig("il2cppdumper","Il2CppDumper (extrai o código do jogo)","high"),
      sig("bluestacks tweaker","BlueStacks Tweaker (root no emulador)","medium"),
      sig("aim legit","Aim legit","high"),sig("legitbot","Legitbot","high"),sig("aim magnet","Aim magnet","high"),
      sig("bullet magnet","Bala magnética","high"),sig("magic bullet","Magic bullet","high"),sig("ghost hack","Ghost hack","high"),
      sig("jetpack infinito","Jetpack infinito","high"),sig("infinite jetpack","Jetpack infinito","high"),
      sig("key crack","Key de cheat crackeada","high"),sig("infinite key","Key infinita de cheat","high"),
      sig("key infinita","Key infinita de cheat","high"),sig("head trick","Head trick (Free Fire)","high"),sig("speedhack","Speedhack","high")
    ],
    // Drivers: LOLDrivers (Apache-2.0) + pesquisa 4.1. Legítimos comuns ficam em "low".
    drivers:[
      sig("dbk64","Driver do Cheat Engine","high"),sig("dbk32","Driver do Cheat Engine","high"),
      sig("iqvw64e","Driver Intel usado pelo kdmapper","high"),sig("capcom","Driver Capcom vulnerável","high"),
      sig("ksdumper","Driver KsDumper","high"),sig("gdrv","Driver Gigabyte vulnerável","medium"),
      sig("kprocesshacker","Driver do Process Hacker","medium"),sig("gmer64","GMER (anti-rootkit)","medium"),
      sig("rtcore64","RTCore64 (MSI Afterburner)","low"),sig("rtcore32","RTCore32 (MSI Afterburner)","low"),
      sig("winring0","WinRing0 (Fan Control/RGB)","low"),sig("procexp","Driver do Process Explorer","low"),
      sig("mhyprot","mhyprot (Genshin)","low"),sig("asupio","Driver ASUS","low"),sig("aswarpot","Avast anti-rootkit","low"),
      sig("nvoclock","Overclock NVIDIA","low"),sig("amdryzenmaster","AMD Ryzen Master","low"),sig("elbycdio","Elaborate Bytes","low"),
      sig("interception","Driver Interception (macro)","medium"),
      ...["atillk64","amifldrv64","ntiolib","msio64","glckio2","rwdrv","physmem","phymemx64","inpoutx64","winio64","winio32","directio64",
        "rtkio64","eneio64","echo_driver","zamguard64","truesight","iobitunlocker","rzpnk","nicm","nscm","kevp64","pdfwkrnl","wnbios",
        "atszio64","bs_def64","viragt64","segwindrvx64","lgdcatcher","hwrwdrv","gpcidrv64","piddrv64","fiddrv64","msrhook","asrdrv101","dbutil_2_3"]
        .map(name=>sig(name,"Driver vulnerável conhecido ("+name+")","low"))
    ],
    modules:[
      sig("speedhack","Speedhack","high"),sig("vehdebug","Depurador do Cheat Engine","high"),
      sig("aimbot","Aimbot","high"),sig("cheat","DLL com nome de cheat","high"),sig("minhook","Gancho MinHook","medium"),
      sig("inject","DLL com nome de injeção","medium")
    ],
    // Aparelhos (ID de instância PnP). Hardware pode trocar os IDs: é sinal, não prova. Pesquisa 5.4.
    // Cronus Zen, XIM, Strike Pack e KMBox ainda sem IDs confirmados (plugar um de verdade e anotar).
    devices:[
      sig("VEN_10EE&DEV_0666","FPGA com ID padrão do pcileech (placa DMA)","high"),
      sig("VEN_10EE","Placa FPGA Xilinx (possível DMA; placas de áudio RME também usam)","medium"),
      sig("VID_2508&PID_0032","ConsoleTuner Titan Two","high"),sig("VID_2508&PID_8032","ConsoleTuner Titan Two (bootloader)","high"),
      sig("VID_2508","ConsoleTuner/Cronus (família Titan/CronusMax)","high"),
      sig("VID_16C0&PID_047E","Teensy Mouse","high"),sig("VID_16C0&PID_0482","Teensy Teclado+Mouse+Joystick","high"),
      sig("VID_16C0&PID_0487","Teensy Serial+Teclado+Mouse+Joystick","high"),sig("VID_16C0&PID_0478","Teensy em modo de gravação","medium"),
      sig("VID_2341","Arduino (pode emular mouse/teclado)","medium"),sig("VID_2A03","Arduino.org (pode emular mouse/teclado)","medium"),
      sig("VID_2E8A","Raspberry Pi Pico (pode emular mouse/teclado)","medium"),
      sig("VID_1A86","Chip CH340/CH9350 (clones de Arduino, caixas tipo KMBox)","low"),
      sig("VID_239A","Adafruit (placa programável)","low"),sig("VID_1209","pid.codes (hardware aberto)","low"),
      sig("kmbox","KMBox","high"),sig("cronus","Cronus","high"),sig("titan two","ConsoleTuner Titan","high")
    ],
    // App 1.9.1 (dono, 2026-12-02: arquivo "Cheater Xiater Hacker" em Downloads passou batido): NOME de qualquer
    // arquivo ou pasta em Downloads/Área de Trabalho (não só programa). Casa palavra inteira ("hack" não pega
    // "hackathon"); com 6+ letras casa também dentro da palavra ("XiaterHack" pega "xiater"). Mínimo 4 letras.
    // Nome é fácil de trocar e "cheat sheet.pdf" existe: no máximo MÉDIO, nunca bane — serve de pista para a staff.
    file_names:[
      ...["cheat","cheats","cheater","cheaters","xiter","xiters","xitado","xiado","xiater","xiterzinho","hack","hacks","hacker",
        "hackers","hackeado","aimbot","wallhack","triggerbot","injector","injetor","inject","spoofer","bypass","modmenu",
        "mod menu","norecoil","no recoil","aimlock","aim lock","antiban","anti ban","holograma","hitbox","regedit ff","painel ff",
        "silent aim","silentaim","unlocker","loader cheat","external cheat",
        // 2026-12-16 (dono): mapa de memória/dump e os tipos de cheat pedidos.
        "il2cpp","il2cppdumper","il2cppinspector","ffmod","aimlegit","aim legit","legitbot","aimmagnet","aim magnet",
        "magicbullet","magic bullet","bullet magnet","ghosthack","ghost hack","jetpack infinito","infinite jetpack",
        "keycrack","key crack","infinite key","key infinita","headtrick","head trick","speedhack"]
        .map(w=>sig(w,"Arquivo com nome de cheat","medium"))
    ],
    // v1.19: datas de compilacao das familias de cheat. A lista fixa e vazia; as familias vem do cofre
    // (src/hidra-assinaturas.js, peFamilies). [{ts,maq,label,severity}], severity no maximo "medium".
    pe_timestamps:[]
  }
});
// Política entregue aos apps = a fixa acima + as assinaturas cadastradas no painel (src/hidra-assinaturas.js).
const policy=()=>require("./hidra-assinaturas").policy();

// ---------------------------------------------------------------------------------------------
const sha256=value=>crypto.createHash("sha256").update(String(value)).digest("hex");
const clip=(value,max)=>String(value??"").replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,max);
/** "1.2.10" >= "1.2.3"? Partes não numéricas contam como 0. */
function versionAtLeast(version,min){
  const a=String(version||"").split(".").map(n=>parseInt(n,10)||0),b=String(min||"").split(".").map(n=>parseInt(n,10)||0);
  for(let i=0;i<Math.max(a.length,b.length);i++){if((a[i]||0)!==(b[i]||0))return (a[i]||0)>(b[i]||0);}
  return true;
}
/** Normaliza o que a pessoa digitou: tira espaço/traço, maiúsculas; null se não for um código possível. */
function normalizeCode(raw){
  const code=String(raw||"").toUpperCase().replace(/[\s-]/g,"");
  if(code.length!==8)return null;
  for(const ch of code)if(!CODE_ALPHABET.includes(ch))return null;
  return code;
}
const formatCode=code=>code.slice(0,4)+"-"+code.slice(4);
function hwidOf(raw){
  const pick=v=>{const s=String(v||"").toLowerCase();return HEX64.test(s)?s:"";};
  return {machine:pick(raw?.machine),board:pick(raw?.board),disk:pick(raw?.disk)};
}
function accountName(discordId){
  const a=store.row("SELECT display_name,username FROM user_accounts WHERE discord_id=?",String(discordId));
  return a?(a.display_name||a.username||"Jogador"):"Jogador";
}

// ---- banimentos -------------------------------------------------------------------------------
/** Banimento ativo que pega esta conta ou esta máquina (2+ componentes iguais). */
function activeBan({discordId,hw}={}){
  if(discordId&&ID.test(String(discordId))){
    const byAccount=store.row("SELECT * FROM hidra_bans WHERE lifted_at IS NULL AND kind='account' AND discord_id=? ORDER BY id DESC LIMIT 1",String(discordId));
    if(byAccount)return byAccount;
  }
  const h=hw?hwidOf(hw):null;
  if(!h)return null;
  const parts=[["hw_machine",h.machine],["hw_board",h.board],["hw_disk",h.disk]].filter(([,v])=>v);
  if(parts.length<2)return null;
  const where=parts.map(([col])=>`${col}=?`).join(" OR ");
  const candidates=store.all(`SELECT * FROM hidra_bans WHERE lifted_at IS NULL AND kind='machine' AND (${where})`,...parts.map(([,v])=>v));
  return candidates.find(b=>parts.filter(([col,v])=>b[col]===v).length>=2)||null;
}
const banMessage=b=>"Este PC ou esta conta está banido do Hidra AC. Motivo: "+(b.reason||"decisão da organização")+". Fale com a organização para contestar.";
// O app mostra a tela de banimento (trava de 40 s em todos os monitores) UMA vez por banimento: ban.id identifica.
const bannedError=b=>new HidraError(403,"banned",banMessage(b),{ban:{id:Number(b.id),reason:String(b.reason||""),since:new Date(Number(b.created_at)).toISOString()}});

// ---- pareamento -------------------------------------------------------------------------------
/** Gera um código de pareamento para a conta (invalida os anteriores ainda não usados). */
function createPairCode(discordId,now=Date.now()){
  if(!ID.test(String(discordId||"")))throw new HidraError(400,"invalid_account","Conta inválida.");
  const recent=store.row("SELECT COUNT(*) n FROM hidra_pair_codes WHERE discord_id=? AND created_at>?",String(discordId),now-3600000).n;
  if(recent>=CODES_PER_HOUR)throw new HidraError(429,"rate_limited","Você gerou muitos códigos na última hora. Espere um pouco e tente de novo.");
  const ban=activeBan({discordId});
  if(ban)throw bannedError(ban);
  let code="";
  const bytes=crypto.randomBytes(8);
  for(const b of bytes)code+=CODE_ALPHABET[b%CODE_ALPHABET.length];
  store.tx(()=>{
    store.run("UPDATE hidra_pair_codes SET used_at=? WHERE discord_id=? AND used_at IS NULL",now,String(discordId));
    store.run("INSERT INTO hidra_pair_codes(code_hash,discord_id,expires_at,created_at) VALUES(?,?,?,?)",sha256("code:"+code),String(discordId),now+CODE_MS,now);
  });
  return {code:formatCode(code),expiresAt:now+CODE_MS};
}

/**
 * Código da sala libera o download do anti-cheat no launcher (dono, 14 Dez 2026). Só vale o código desta conta,
 * ainda não usado e dentro dos 10 min; não gasta o código (o app usa o mesmo para conectar). Conta banida: não.
 */
function codeUnlocksDownload(discordId,raw,now=Date.now()){
  if(!ID.test(String(discordId||"")))return false;
  const code=normalizeCode(raw);
  if(!code)return false;
  if(activeBan({discordId}))return false;
  const row=store.row("SELECT 1 x FROM hidra_pair_codes WHERE code_hash=? AND discord_id=? AND used_at IS NULL AND expires_at>?",
    sha256("code:"+code),String(discordId),now);
  return Boolean(row);
}

/** Código do launcher colado direto no app: o erro diz onde colar (o app mostra a mensagem do site). */
const LAUNCHER_CODE_MSG={
  time:"Esse é o código do time. Cole no launcher, em HIDRA SECURITY, e clique em ATIVAR.",
  organizador:"Esse código é do launcher. Cole no launcher, em HIDRA SECURITY, e clique em ATIVAR.",
};
/** POST /api/ac/parear: troca o código por um token de aparelho. */
function pair(body,{ip="",now=Date.now()}={}){
  const code=normalizeCode(body?.code);
  if(!code)throw new HidraError(400,"invalid_code","Código inválido. Confira as 8 letras e números mostrados no site.");
  const appVersion=clip(body?.app_version,20);
  if(!versionAtLeast(appVersion,POLICY.min_app_version))throw new HidraError(426,"outdated","Seu Hidra AC está desatualizado. Baixe a versão nova no site.");
  const hw=hwidOf(body?.hwid);
  if(!hw.machine)throw new HidraError(400,"invalid_hwid","Não foi possível identificar este PC. Abra o Hidra AC como administrador.");
  const paired=store.tx(()=>{
    const row=store.row("SELECT * FROM hidra_pair_codes WHERE code_hash=?",sha256("code:"+code));
    if(!row){
      // Código do time (Sala de Espera) ou do organizador colado direto no app: ele só vale no launcher.
      let tipo=null;try{tipo=require("./hidra-painel").tipoDoCodigo(code);}catch{}
      if(tipo)throw new HidraError(400,"launcher_code",LAUNCHER_CODE_MSG[tipo]);
    }
    if(!row||row.used_at||row.expires_at<now)throw new HidraError(400,"invalid_code","Código inválido ou vencido. Gere outro no site.");
    store.run("UPDATE hidra_pair_codes SET used_at=? WHERE code_hash=?",now,row.code_hash);
    const ban=activeBan({discordId:row.discord_id,hw});
    if(ban)throw bannedError(ban);
    // O mesmo PC pareado de novo na mesma conta substitui o aparelho antigo.
    store.run("UPDATE hidra_devices SET revoked_at=?,revoked_by='repareado' WHERE discord_id=? AND hw_machine=? AND revoked_at IS NULL",now,row.discord_id,hw.machine);
    const active=store.all("SELECT id FROM hidra_devices WHERE discord_id=? AND revoked_at IS NULL ORDER BY id",row.discord_id);
    for(const old of active.slice(0,Math.max(0,active.length-(MAX_DEVICES_PER_ACCOUNT-1))))
      store.run("UPDATE hidra_devices SET revoked_at=?,revoked_by='limite' WHERE id=?",now,old.id);
    const token=crypto.randomBytes(32).toString("hex");
    const info=store.run(`INSERT INTO hidra_devices(discord_id,token_hash,device_name,hw_machine,hw_board,hw_disk,app_version,build_hash,created_at,last_ip)
      VALUES(?,?,?,?,?,?,?,?,?,?)`,row.discord_id,sha256("token:"+token),clip(body?.device_name,60)||"PC",hw.machine,hw.board,hw.disk,
      appVersion,HEX64.test(String(body?.build_hash||"").toLowerCase())?String(body.build_hash).toLowerCase():"",now,clip(ip,64));
    store.audit("hidra.paired",Number(info.lastInsertRowid),row.discord_id,clip(body?.device_name,60));
    return {token,player:{discord_id:row.discord_id,name:accountName(row.discord_id)},policy:policy(),deviceId:Number(info.lastInsertRowid)};
  });
  // Frente 3: uma peça igual à de um PC banido vira alerta grave (2 peças já bloquearam acima).
  const {deviceId,...out}=paired;
  try{require("./hidra-memoria").checkDevice(deviceId,{now});}catch(error){console.error("[HIDRA] memória (pareamento):",error.message);}
  return out;
}

/** Aparelho dono do token (Bearer). 401 revoked se não existir ou foi desconectado. */
function authDevice(header){
  const m=/^Bearer ([a-f0-9]{64})$/i.exec(String(header||""));
  if(!m)throw new HidraError(401,"revoked","Este PC não está conectado. Gere um código novo no site.");
  const device=store.row("SELECT * FROM hidra_devices WHERE token_hash=?",sha256("token:"+m[1].toLowerCase()));
  if(!device||device.revoked_at)throw new HidraError(401,"revoked","Este PC foi desconectado. Gere um código novo no site.");
  const ban=activeBan({discordId:device.discord_id,hw:{machine:device.hw_machine,board:device.hw_board,disk:device.hw_disk}});
  if(ban)throw bannedError(ban);
  return device;
}

// ---- sinal de vida ----------------------------------------------------------------------------
const START_TYPES=new Set(["auto","manual","disabled","unknown"]);
function cleanServices(list){
  const wanted=new Set(SERVICES.map(([n])=>n.toLowerCase()));
  const out=[];
  for(const s of Array.isArray(list)?list.slice(0,20):[]){
    const name=clip(s?.name,40);
    if(!wanted.has(name.toLowerCase()))continue;
    out.push({name,running:s.running===true,start:START_TYPES.has(s?.start)?s.start:"unknown"});
  }
  return out;
}
/*
 * Jogos adicionados pela staff (dono, 2026-12-05: "eu mesmo adicionar o arquivo e jogo ali e salvar"). Ficam em
 * hidra_settings('game_custom') = [{id,name,exe:[...]}] e entram na política servida aos apps: o app 1.x já segue a
 * lista que o site manda, sem atualizar. Cadastro e validação em src/hidra-assinaturas.js (addGame/removeGame).
 */
const GAME_ID=/^[a-z0-9][a-z0-9-]{1,39}$/;
let customCache=null;
function customGames(){
  if(customCache&&Date.now()-customCache.at<5000)return customCache.list;
  let list=[];
  try{
    const raw=JSON.parse(store.row("SELECT value FROM hidra_settings WHERE key='game_custom'")?.value||"[]");
    if(Array.isArray(raw))list=raw.filter(g=>g&&GAME_ID.test(String(g.id))&&typeof g.name==="string"&&Array.isArray(g.exe)&&g.exe.length)
      .map(g=>({id:String(g.id),name:String(g.name).slice(0,40),exe:g.exe.map(String).slice(0,8),added:true}));
  }catch{list=[];}
  customCache={at:Date.now(),list};
  return list;
}
function forgetCustomGames(){customCache=null;}
/** Os jogos fixos do Hidra + os adicionados pela staff (os fixos vêm primeiro). */
function allGames(){
  const fixed=new Set(POLICY.games.map(g=>g.id));
  return [...POLICY.games,...customGames().filter(g=>!fixed.has(g.id))];
}
const gameNameOf=id=>id?allGames().find(g=>g.id===id)?.name||null:null;
const gameIdOf=raw=>{const id=String(raw||"");return allGames().some(g=>g.id===id)?id:null;};

/** POST /api/ac/sinal. */
function heartbeat(device,body,{ip="",now=Date.now()}={}){
  const seq=Number(body?.seq),bootId=clip(body?.boot_id,64);
  if(!Number.isSafeInteger(seq)||seq<1||!/^[A-Za-z0-9-]{8,64}$/.test(bootId))throw new HidraError(400,"invalid_request","Sinal inválido.");
  if(device.boot_id===bootId&&seq<=device.last_seq)throw new HidraError(409,"stale","Sinal repetido.");
  if(!versionAtLeast(clip(body?.app_version,20)||device.app_version,POLICY.min_app_version))
    throw new HidraError(426,"outdated","Seu Hidra AC está desatualizado. Baixe a versão nova no site.");
  const state=["protegido","alerta","parado"].includes(body?.state)?body.state:"protegido";
  const game=body?.game&&body.game.running===true?gameIdOf(body.game.id):null;
  const services=cleanServices(body?.services);
  const build=String(body?.build_hash||"").toLowerCase();
  const monitors=Number.isInteger(body?.monitors)&&body.monitors>=0&&body.monitors<=16?body.monitors:0;
  // Informações do PC (protocolo v1.4): o app manda no 1º sinal de cada abertura.
  const pc=cleanPc(body?.pc);
  if(pc){
    store.run("UPDATE hidra_devices SET pc_json=? WHERE id=?",JSON.stringify(pc),device.id);
    // Fase 2: Hidra numa máquina virtual (burla: VM pega a senha da sala, cheat no PC de verdade).
    try{require("./hidra-vm").check(device,pc,{now});}catch(error){console.error("[HIDRA] máquina virtual:",error.message);}
  }
  // Saúde do app (protocolo v1.8): erros de varredura e contadores de envio.
  const health=cleanHealth(body);
  if(health){
    store.run("UPDATE hidra_devices SET health_json=? WHERE id=?",JSON.stringify({...health,at:now}),device.id);
    try{uploadLoss(device,health,now);}catch(error){console.error("[HIDRA] saúde:",error.message);}
  }
  // v1.11: primeira batida de uma abertura nova do app. Se a anterior não mandou "sair", o app conta como ela
  // terminou (prev_run). Roda ANTES de gravar o sinal novo: os achados ficam com o jogo e a análise da sessão velha.
  if(device.boot_id&&device.boot_id!==bootId)
    try{previousRun(device,body?.prev_run,now);}catch(error){console.error("[HIDRA] sessão anterior:",error.message);}
  store.run(`UPDATE hidra_devices SET boot_id=?,last_seq=?,last_seen=?,last_ip=?,state=?,game_id=?,services_json=?,admin=?,debugger=?,
      app_version=COALESCE(NULLIF(?,''),app_version),build_hash=CASE WHEN ? THEN ? ELSE build_hash END,stopped_at=NULL,command=NULL,
      monitors=CASE WHEN ?>0 THEN ? ELSE monitors END,game_seen_at=CASE WHEN ? THEN ? ELSE game_seen_at END WHERE id=?`,
    bootId,seq,now,clip(ip,64),state,game,JSON.stringify(services),body?.admin===true?1:0,body?.debugger===true?1:0,
    clip(body?.app_version,20),HEX64.test(build)?1:0,build,monitors,monitors,game?1:0,now,device.id);
  // Piloto (Fase 2): mede tempo ligado, tempo de jogo e quedas de cada PC. `device` ainda é a linha de antes deste sinal.
  try{require("./hidra-piloto").tick(device,{bootId,game,now});}catch(error){console.error("[HIDRA] piloto:",error.message);}
  // Segurança: versão oficial do app e mesmo PC do pareamento (achados do servidor).
  try{securityChecks(device,body,now);}catch(error){console.error("[HIDRA] segurança:",error.message);}
  const paused=isPaused();
  let command=!paused&&COMMANDS.includes(device.command)?device.command:null;
  // Dono (2026-12-02): teste de menu automático uma vez por partida, um pouco depois de o jogo abrir.
  if(!paused&&!command&&autoMenuProbeDue(device.id,game,now))command="teste-menu";
  // Auditoria 2026-12-06: guarda que o site pediu print/telagem a este PC (o envio "pedido" só vale com isso).
  if(command)noteAsk(device.id,command,now);
  // paused=true: a organização parou todas as análises — o app só manda sinal até voltar a false.
  const out={next_seconds:POLICY.heartbeat_seconds,policy_version:policy().version,command,paused};
  const notice=banNotice(device,now);
  if(notice)out.ban_notice=notice;
  // v1.11: PC em análise da staff — o app aperta a vigia (varredura a cada 10 s, prints a cada 1 min mesmo sem jogo,
  // cabo USB e limpeza de rastros vigiados na hora). O jogador não é avisado.
  if(!paused&&inReview(device,now))out.review=true;
  // v1.17 (app 1.15.0): cofre de cheats — arquivos que o site quer guardar e que este PC tem (só a impressão digital).
  if(!paused)try{const a=require("./hidra-cofre").asksFor(device,{now});if(a.length)out.amostras=a;}catch(error){console.error("[HIDRA] cofre:",error.message);}
  // v1.18 (app 1.16.0): atualização automática — só com o jogo fechado, sem análise, sem comando e fora da partida.
  try{const up=require("./hidra-atualizacao").offer(device,{appVersion:clip(body?.app_version,20),game,busy:Boolean(command||out.review),now});
    if(up)out.atualizacao=up;}catch(error){console.error("[HIDRA] atualização:",error.message);}
  return out;
}

/*
 * Aviso de banimento para os outros PCs (protocolo v1.10, app 1.8.0; dono, 2026-12-02): por 10 min depois de um
 * banimento, o sinal de todo PC conectado (menos os da conta banida) leva nome, motivo e o pedido para todos voltarem
 * ao Discord. O app mostra uma vez por id, pequeno no canto direito, com som, e fecha em 10 s.
 */
const BAN_NOTICE_MS=10*60000;
function banNotice(device,now=Date.now()){
  const b=store.row(`SELECT id,discord_id,reason,created_at FROM hidra_bans WHERE kind='account' AND lifted_at IS NULL AND created_at>=?
      AND discord_id<>? ORDER BY id DESC LIMIT 1`,now-BAN_NOTICE_MS,String(device.discord_id||""));
  if(!b)return null;
  try{if(require("./hidra-pc-teste").isTestAccount(b.discord_id,now))return null;}catch{/* sem marca */}
  return {id:Number(b.id),name:clip(accountName(b.discord_id),60),reason:clip(b.reason,200),at:new Date(Number(b.created_at)).toISOString(),
    message:"Todos os jogadores: voltem ao Discord para a análise."};
}

// ---- saúde do app (v1.8) ----------------------------------------------------------------------
const HEALTH_KINDS=["achados","prints","arquivos","relatorios"];
const count=v=>Number.isSafeInteger(v)&&v>=0?Math.min(v,1e9):null;
/** {scan_errors,counters:{tipo:{sent,acked}}} só com números válidos; null se o app (antigo) não mandou nada. */
function cleanHealth(body){
  const out={};
  const errors=count(body?.scan_errors);
  if(errors!==null)out.scan_errors=errors;
  const c=body?.counters;
  if(c&&typeof c==="object"&&!Array.isArray(c)){
    const counters={};
    for(const k of HEALTH_KINDS){
      const sent=count(c[k]?.sent),acked=count(c[k]?.acked);
      if(sent!==null&&acked!==null)counters[k]={sent,acked:Math.min(acked,sent)};
    }
    if(Object.keys(counters).length)out.counters=counters;
  }
  return Object.keys(out).length?out:null;
}
/**
 * Prints saindo do PC e não chegando (10+ tentativas, menos da metade aceita) com o sinal funcionando:
 * pode ser alguém barrando só o envio de prints. Médio — internet ruim faz o mesmo; a staff confere.
 */
function uploadLoss(device,health,now){
  const p=health.counters?.prints;
  if(!p||p.sent<10||p.acked*2>=p.sent)return;
  addFindings(device,{findings:[{code:"APP_UPLOAD_LOSS",severity:"medium",label:"Prints não estão chegando",
    detail:"o app tenta mandar prints e a maioria não chega, mas o sinal continua (bloqueio só dos prints ou internet ruim)",
    data:{enviados:p.sent,aceitos:p.acked}}]},{now});
}

// ---- informações do PC ------------------------------------------------------------------------
// Informações do PC (protocolo v1.5, dono 2026-12-02: "marca e modelo da placa de vídeo e etc", no estilo
// das ferramentas de telagem). Texto curto (número = tamanho máximo), 0 = número/booleano, listas com
// teto de itens e campos próprios. Campo desconhecido é descartado.
const PC_FIELDS={os:80,build:40,edition:60,install_date:40,last_boot:40,timezone:60,cpu:120,cpu_cores:0,cpu_threads:0,gpu:160,
  ram_gb:0,board:120,bios:80,system_model:120,system_uuid:60,resolution:120,monitors:0,disk_gb:0,windows_user_is_admin:0,vpn:0,scan_ms:0,
  windows_user:60};
const PC_LISTS={
  gpus:{max:6,fields:{name:120,vendor:40,vram_gb:0,driver:40,driver_date:40}},
  disks:{max:10,fields:{model:120,size_gb:0,type:20,serial_hash:64}},
  screens:{max:8,fields:{name:80,resolution:40,hz:0,primary:0}},
  steam:{max:20,fields:{id:24,name:60,last_login:40}},
  services_start:{max:20,fields:{name:40,started:40,state:20}},
  adapters:{max:10,fields:{name:100,vpn:0,up:0}}
};
const cleanValue=(v,max)=>max===0?(typeof v==="boolean"?v:Number.isFinite(Number(v))?Math.round(Number(v)*10)/10:undefined):clip(v,max);
function cleanPc(raw){
  if(!raw||typeof raw!=="object")return null;
  const out={};
  for(const [k,max] of Object.entries(PC_FIELDS)){
    if(raw[k]==null)continue;
    const v=cleanValue(raw[k],max);
    if(v!==undefined&&v!=="")out[k]=v;
  }
  for(const [k,spec] of Object.entries(PC_LISTS)){
    if(!Array.isArray(raw[k]))continue;
    out[k]=raw[k].slice(0,spec.max).filter(x=>x&&typeof x==="object").map(x=>{
      const o={};for(const [f,max] of Object.entries(spec.fields)){if(x[f]==null)continue;const v=cleanValue(x[f],max);if(v!==undefined&&v!=="")o[f]=v;}return o;
    }).filter(o=>Object.keys(o).length);
  }
  return Object.keys(out).length?out:null;
}

// ---- controles gerais: parar análise e limpar histórico (dono, 2026-12-02) --------------------
function isPaused(){
  return store.row("SELECT value FROM hidra_settings WHERE key='paused'")?.value==="1";
}
function setPaused(adminId,on,{now=Date.now()}={}){
  store.run(`INSERT INTO hidra_settings(key,value,updated_by,updated_at) VALUES('paused',?,?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at`,on?"1":"0",String(adminId),now);
  store.audit(on?"hidra.paused":"hidra.resumed",null,String(adminId),"");
  // Retomar = teste de menu rápido em todo PC que está com o jogo aberto agora.
  if(!on)queueMenuProbe("1=1",[],now);
}

/*
 * Teste de menu automático (dono, 2026-12-02): "deve acontecer assim que o jogo for aberto, ou assim que eu clicar
 * em iniciar ou retomar análise". Só em PC conectado COM o jogo aberto: as teclas do teste vão para o jogo; sem
 * jogo elas iriam para o que estiver na tela do jogador.
 */
const AUTO_PROBE_DELAY_MS=45*1000;  // espera o jogo carregar (menu de cheat costuma entrar depois)
const GAME_GAP_MS=3*60000;          // jogo sumido por mais que isso = partida nova
const gameRuns=new Map();           // id do PC -> {game,start,last,done}
/*
 * Fase 1 (2026-12-05): o "já testou nesta partida" ficava só na memória e cada deploy reiniciava a conta — todo PC
 * com jogo aberto levava outro teste de menu (e as teclas no meio da partida). Agora o teste feito fica anotado em
 * hidra_settings('menu-probe:<PC>'); nos 10 primeiros minutos depois de o servidor subir, partida do mesmo jogo
 * testada nas últimas 3 h conta como a mesma partida.
 */
const BOOT_AT=Date.now();
const PROBE_RESUME_MS=10*60000,PROBE_SAME_MATCH_MS=3*3600000;
function probedBeforeBoot(deviceId,game,now){
  if(now-BOOT_AT>PROBE_RESUME_MS)return false;
  try{
    const v=JSON.parse(store.row("SELECT value FROM hidra_settings WHERE key=?","menu-probe:"+deviceId)?.value||"null");
    return Boolean(v&&v.game===game&&now-Number(v.at||0)<PROBE_SAME_MATCH_MS);
  }catch{return false;}
}
function rememberProbe(deviceId,game,now){
  try{store.run(`INSERT INTO hidra_settings(key,value,updated_by,updated_at) VALUES(?,?,NULL,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`,"menu-probe:"+deviceId,JSON.stringify({game,at:now}),now);}
  catch(error){console.error("[HIDRA] teste de menu:",error.message);}
}
function autoMenuProbeDue(deviceId,game,now=Date.now()){
  if(!game){return false;}
  let run=gameRuns.get(deviceId);
  if(!run||run.game!==game||now-run.last>GAME_GAP_MS){
    run={game,start:now,last:now,done:!gameRuns.has(deviceId)&&probedBeforeBoot(deviceId,game,now)};gameRuns.set(deviceId,run);
  }
  run.last=now;
  if(run.done||now-run.start<AUTO_PROBE_DELAY_MS)return false;
  run.done=true;
  rememberProbe(deviceId,game,now);
  if(gameRuns.size>5000)for(const [k,v] of gameRuns)if(now-v.last>GAME_GAP_MS)gameRuns.delete(k);
  return true;
}
/** Põe o teste de menu na fila dos PCs conectados com jogo aberto (sem passar por cima de outro comando). */
function queueMenuProbe(where,args,now=Date.now()){
  const rows=store.all(`SELECT id FROM hidra_devices WHERE revoked_at IS NULL AND game_id IS NOT NULL AND last_seen>? AND command IS NULL AND (${where})`,now-ONLINE_MS,...args);
  for(const r of rows){
    store.run("UPDATE hidra_devices SET command='teste-menu' WHERE id=? AND command IS NULL",r.id);
    const run=gameRuns.get(r.id);if(run)run.done=true;
  }
  return rows.length;
}
function pausedInfo(){
  return store.row("SELECT s.updated_at,a.display_name,a.username FROM hidra_settings s LEFT JOIN user_accounts a ON a.discord_id=s.updated_by WHERE s.key='paused' AND s.value='1'")||null;
}
/** Apaga TODOS os dados coletados (alertas, prints, telagens, arquivos vistos). Mantém PCs, banimentos e assinaturas. */
/*
 * Fase 1 (2026-12-05): "Limpar" não apaga prova. Ficam os alertas marcados "É cheat" e TUDO de quem está banido
 * (alertas, prints, telagens, arquivos vistos) enquanto o ban estiver ativo. O resto sai como antes.
 */
function wipeCollected(adminId){
  const counts={};
  const rm=(dir,re,rows)=>{for(const r of rows)if(re.test(r.file))try{fs.unlinkSync(path.join(dir,r.file));}catch{/* já apagado */}};
  const keep=`discord_id NOT IN (${BANNED_IDS})`;
  store.tx(()=>{
    const prints=store.all(`SELECT file FROM hidra_prints WHERE ${keep}`);
    rm(printsDir(),/^[\w.-]+\.jpg$/,prints);counts.prints=prints.length;
    const reports=store.all(`SELECT file FROM hidra_reports WHERE ${keep}`);
    rm(require("./hidra-telagem").dir(),/^[\w.-]+\.json\.gz$/,reports);counts.reports=reports.length;
    counts.findings=store.run(`DELETE FROM hidra_findings WHERE status<>'confirmed' AND ${keep}`).changes;
    store.run(`DELETE FROM hidra_prints WHERE ${keep}`);store.run(`DELETE FROM hidra_reports WHERE ${keep}`);
    counts.files=store.run(`DELETE FROM hidra_file_sightings WHERE ${keep}`).changes;
    store.run("DELETE FROM hidra_files WHERE sha256 NOT IN (SELECT sha256 FROM hidra_file_sightings)");
    // v1.19: data de compilacao informada pelo app sai junto com os arquivos vistos (a do cofre fica com o cofre).
    store.run(PE_APP_ORPHANS);
    counts.kept_banned=store.row(`SELECT COUNT(*) n FROM (${BANNED_IDS})`).n;
    try{store.run("DELETE FROM hidra_rule_hits");}catch{/* tabela das regras ainda não existe */}
  });
  store.audit("hidra.wipe",null,String(adminId),JSON.stringify(counts));
  return counts;
}
/** Limpa o histórico de UMA conta (botão na página do jogador). Mantém PCs pareados, banimento e assinaturas. */
function wipePlayer(adminId,discordId){
  if(!ID.test(String(discordId||"")))throw new HidraError(400,"invalid_account","Conta inválida.");
  // Fase 1: a prova de quem está banido fica guardada enquanto o ban estiver ativo.
  if(activeBan({discordId:String(discordId)}))throw new HidraError(409,"banned_keep","Jogador banido: a prova fica guardada enquanto o banimento estiver ativo. Tire o banimento antes de limpar.");
  const id=String(discordId),counts={};
  const rm=(dir,re,rows)=>{for(const r of rows)if(re.test(r.file))try{fs.unlinkSync(path.join(dir,r.file));}catch{/* já apagado */}};
  store.tx(()=>{
    const prints=store.all("SELECT file FROM hidra_prints WHERE discord_id=?",id);
    rm(printsDir(),/^[\w.-]+\.jpg$/,prints);counts.prints=prints.length;
    const reports=store.all("SELECT file FROM hidra_reports WHERE discord_id=?",id);
    rm(require("./hidra-telagem").dir(),/^[\w.-]+\.json\.gz$/,reports);counts.reports=reports.length;
    counts.findings=store.run("DELETE FROM hidra_findings WHERE discord_id=? AND status<>'confirmed'",id).changes;
    store.run("DELETE FROM hidra_prints WHERE discord_id=?",id);
    store.run("DELETE FROM hidra_reports WHERE discord_id=?",id);
    counts.files=store.run("DELETE FROM hidra_file_sightings WHERE discord_id=?",id).changes;
    store.run("DELETE FROM hidra_files WHERE sha256 NOT IN (SELECT sha256 FROM hidra_file_sightings)");
    store.run("DELETE FROM hidra_pe_stamps WHERE source='app' AND device_id IN (SELECT id FROM hidra_devices WHERE discord_id=?)",id);
    store.run(PE_APP_ORPHANS);
    try{store.run("DELETE FROM hidra_rule_hits WHERE device_id IN (SELECT id FROM hidra_devices WHERE discord_id=?)",id);}catch{/* sem regras */}
  });
  store.audit("hidra.wipe.player",null,String(adminId),id+" "+JSON.stringify(counts));
  return counts;
}

// ---- segurança: app oficial, PC trocado e Hidra derrubado no meio da partida (dono, 2026-12-02) ----
/*
 * Versões oficiais = impressão digital (SHA-256) dos .exe publicados. O app manda build_hash (hash do próprio
 * .exe) no pareamento e no sinal; hash fora da lista = app modificado (alguém mexeu no Hidra para esconder
 * cheat) → alerta grave. A lista vem do índice do instalador publicado (data/hidra/HidraAC.json) e das
 * versões anteriores guardadas em hidra_settings('official_builds'), que crescem sozinhas a cada publicação.
 */
let buildsCache=null;
function officialBuilds(){
  if(buildsCache&&Date.now()-buildsCache.at<60000)return buildsCache.set;
  const set=new Set();
  try{const row=store.row("SELECT value FROM hidra_settings WHERE key='official_builds'");for(const h of JSON.parse(row?.value||"[]"))if(HEX64.test(h))set.add(h);}catch{/* vazio */}
  try{const m=JSON.parse(fs.readFileSync(path.join(path.dirname(printsDir()),"HidraAC.json"),"utf8"));
    if(HEX64.test(String(m.sha256||""))&&!set.has(m.sha256)){set.add(m.sha256);rememberBuilds([...set]);}}catch{/* sem instalador publicado */}
  buildsCache={at:Date.now(),set};
  return set;
}
function rememberBuilds(list,now=Date.now()){
  buildsCache=null;
  store.run(`INSERT INTO hidra_settings(key,value,updated_by,updated_at) VALUES('official_builds',?,'sistema',?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`,JSON.stringify(list.slice(-50)),now);
}
/** Confere o sinal: app oficial e mesmo PC do pareamento. Gera achados do servidor (não dá para o app esconder). */
function securityChecks(device,body,now){
  const out=[];
  const build=String(body?.build_hash||"").toLowerCase();
  const official=officialBuilds();
  // Só cobra quando há versão publicada (em teste local sem instalador não acusa) e o app mandou o hash.
  if(official.size&&HEX64.test(build)&&!official.has(build))
    out.push({code:"APP_UNOFFICIAL",severity:"high",label:"Hidra AC que não é o oficial",detail:"impressão digital "+build.slice(0,16)+"… (versão "+clip(body?.app_version,20)+")"});
  // O app oficial manda a impressão digital em todo sinal desde a 1ª versão: sinal sem ela não veio do app oficial.
  else if(official.size&&!HEX64.test(build))
    out.push({code:"APP_UNOFFICIAL",severity:"high",label:"Sinal sem a impressão digital do app",detail:"o Hidra AC oficial sempre informa (versão "+clip(body?.app_version,20)+")"});
  const hw=hwidOf(body?.hwid);
  if(hw.machine||hw.board||hw.disk){
    const parts=[["machine",device.hw_machine],["board",device.hw_board],["disk",device.hw_disk]].filter(([k,v])=>v&&hw[k]);
    const diff=parts.filter(([k,v])=>hw[k]!==v).length;
    if(parts.length>=2&&diff>=2)out.push({code:"DEVICE_MISMATCH",severity:"high",label:"Sinal vindo de outro PC",detail:`${diff} de ${parts.length} peças diferentes do PC pareado (${device.device_name||"PC"})`});
  }
  if(out.length)addFindings(device,{findings:out},{now});
}
/*
 * Vigia de 1 em 1 minuto (src/http.js): o Hidra fechado ou parado de responder COM O JOGO ABERTO é o
 * que alguém faz para jogar com cheat sem ser visto. v1.11: também durante a ANÁLISE da staff, com ou sem jogo
 * (é a hora do "cabo de pânico"), e aí é grave. Um alerta por queda (watch_flagged_seen = o último sinal acusado).
 */
/*
 * Fase 1 (2026-12-05): carência de 3 min depois de o servidor subir. No deploy os PCs ficam sem resposta por um
 * minuto e voltam sozinhos; sem a carência o vigia acusava "parou de responder" em todo mundo com jogo aberto.
 * Quem não voltar depois da carência é acusado normalmente (o silêncio continua contando).
 */
// Nos testes (node --test) a carência é zero, a não ser que HIDRA_BOOT_GRACE_MS diga outra coisa.
const BOOT_GRACE_MS=Number(process.env.HIDRA_BOOT_GRACE_MS??(process.env.NODE_TEST_CONTEXT?0:3*60000));
const inBootGrace=now=>now-BOOT_AT<BOOT_GRACE_MS;
function watchdog(now=Date.now()){
  if(inBootGrace(now))return 0;
  const rows=store.all(`SELECT * FROM hidra_devices WHERE revoked_at IS NULL AND last_seen BETWEEN ? AND ?
      AND (game_id IS NOT NULL OR (stopped_at IS NULL AND COALESCE(review_until,0)>=last_seen))
      AND COALESCE(watch_flagged_seen,0)<>last_seen`,now-15*60000,now-ONLINE_MS);
  let n=0;
  for(const d of rows){
    const game=d.game_id?gameNameOf(d.game_id)||d.game_id:null;
    const review=Number(d.review_until||0)>=Number(d.last_seen);
    let f=null;
    if(review&&!d.stopped_at){
      f={code:"APP_SILENT_IN_REVIEW",severity:"high",label:"Hidra AC caiu durante a análise",
        detail:(game?game+" aberto · ":"")+"último sinal "+shortUtc(d.last_seen)+" · quando voltar, o app conta se foi fechado à força, tomada puxada ou só internet"};
    }else if(!review&&game){
      // Silêncio sozinho é médio: queda de internet ou de energia dá o mesmo sintoma. O que distingue é a volta —
      // o app (v1.7) conta se ficou congelado (APP_SUSPENDED, grave) ou só sem rede (HEARTBEAT_GAP, informativo);
      // a partir do v1.11 conta também se foi encerrado à força (APP_KILLED) ou se o PC perdeu energia (PC_POWER_CUT).
      // Fechou pelo menu (stopped_at): stop() já acusou na hora (APP_CLOSED_IN_GAME ou APP_DISCONNECTED).
      f=d.stopped_at?null
        :{code:"APP_SILENT_IN_GAME",severity:"medium",label:"Hidra AC parou de responder com o jogo aberto",detail:game+" · último sinal "+new Date(d.last_seen).toISOString()+" · pode ser queda de internet/energia; veja se voltou com aviso de app congelado"};
    }
    // Fechou pelo menu durante a análise: stop() já acusou na hora.
    if(f)addFindings(d,{findings:[f]},{now});
    // Não repete: marca este silêncio como acusado e limpa o jogo do aparelho (volta quando o app mandar sinal de novo).
    store.run("UPDATE hidra_devices SET game_id=NULL,watch_flagged_seen=last_seen WHERE id=?",d.id);
    if(f)n++;
  }
  // Fase 1: vigia da partida ligado à senha da sala (src/hidra-portao.js).
  try{n+=require("./hidra-portao").matchWatch({now});}catch(error){console.error("[HIDRA] vigia da partida:",error.message);}
  // Fase 3: resumo de hora em hora dos médios fora da partida no Discord.
  try{discordDigest(now);}catch(error){console.error("[HIDRA] resumo do Discord:",error.message);}
  return n;
}

// ---- análise da staff e queda do Hidra (protocolo v1.11; dono, 2026-12-02) ----------------------
/*
 * Bypass comum nas ligas: "cabo de pânico" (USB que, ao ser puxado, roda um script) ou botão que mata o Hidra, apaga
 * rastros e desliga o PC — de preferência quando a staff chama para a análise. A defesa é não depender do que fica no
 * PC: o servidor sabe quando cada PC estava em análise, o vigia acusa a queda na hora e, quando o app volta, ele conta
 * como a sessão anterior terminou (diário em %ProgramData%\HidraAC\sessao.json + eventos do Windows 41/6008/1074/1000).
 * Diário sumido com o token no lugar = alguém apagou de propósito (os dois ficam na mesma pasta, só de administrador).
 * Nada aqui bane: vira aviso para a staff, com o contexto (análise, jogo aberto, aparelho USB puxado antes).
 */
const REVIEW_MS=30*60000;          // "Iniciar análise" na página do jogador
const REVIEW_COMMAND_MS=20*60000;  // staff mandou print, telagem, varredura ou teste de menu
const REVIEW_BAN_MS=15*60000;      // depois de um banimento: todos os PCs conectados ("voltem ao Discord")
const JOURNAL_APP_VERSION="1.9.0"; // primeira versão do app com o diário da sessão
const USB_PANIC_MS=60*1000;        // aparelho removido até 60 s antes do fim da sessão
/** "2026-12-02 14:31Z" (o mesmo formato curto que o app usa nos detalhes). */
// Horário de Brasília no formato curto do site ("2 Dez · 13:16"); antes era UTC ("2026-12-02 16:16Z") e confundia a staff.
const shortUtc=ms=>require("./security").fmtDayTime(new Date(Number(ms)).toISOString());
const isoMs=v=>{const t=Date.parse(String(v||""));return Number.isFinite(t)?t:null;};

function inReview(d,now=Date.now()){return Number(d?.review_until||0)>now;}
/** Abre (ou estende) a janela de análise. Nunca encurta uma janela já aberta; uma janela nova começa agora. */
function extendReview(ids,until,by,now){
  for(const id of ids)store.run(`UPDATE hidra_devices SET review_from=CASE WHEN COALESCE(review_until,0)>? THEN review_from ELSE ? END,
      review_until=MAX(COALESCE(review_until,0),?),review_by=? WHERE id=?`,now,now,until,String(by),Number(id));
}
/** Botão "Iniciar análise" (página do jogador): todos os PCs conectados da conta ficam em análise por 30 min. */
function startReview(adminId,discordId,{now=Date.now(),minutes=REVIEW_MS/60000}={}){
  if(!ID.test(String(discordId||"")))throw new HidraError(400,"invalid_account","Conta inválida.");
  const ids=store.all("SELECT id FROM hidra_devices WHERE discord_id=? AND revoked_at IS NULL",String(discordId)).map(r=>r.id);
  if(!ids.length)throw new HidraError(404,"not_found","Este jogador não tem PC conectado ao Hidra AC.");
  const until=now+Math.max(5,Math.min(120,Number(minutes)||30))*60000;
  for(const id of ids)store.run("UPDATE hidra_devices SET review_from=?,review_until=?,review_by=? WHERE id=?",now,until,String(adminId),id);
  store.audit("hidra.review.start",null,String(adminId),String(discordId));
  queueMenuProbe("discord_id=?",[String(discordId)],now);
  return until;
}
/*
 * Análise automática (dono, 2026-12-02: "queria evitar total manual... temos muitos botões já"): quando um alerta
 * novo deixa a conta "Suspeita" (veredito, src/hidra-veredito.js), os PCs conectados dela entram sozinhos em
 * análise por 30 min — fechar o Hidra, puxar cabo ou apagar rastros nesse tempo vira grave. Só abre janela nova
 * (não estica para sempre a cada alerta), sem teste de menu (não tira o mouse do jogador no meio da partida) e
 * nunca com a análise pausada.
 */
const AUTO_REVIEW_BY="automatica";
function autoReview(device,now=Date.now()){
  if(isPaused())return false;
  try{if(require("./hidra-pc-teste").isTestDevice(device.id,now))return false;}catch{/* sem marca */}
  const ids=store.all("SELECT id,review_until FROM hidra_devices WHERE discord_id=? AND revoked_at IS NULL AND stopped_at IS NULL AND last_seen>?",
    String(device.discord_id),now-ONLINE_MS);
  if(!ids.length||ids.some(d=>inReview(d,now)))return false;
  if(require("./hidra-veredito").verdictOf(device.discord_id,{now}).verdict!=="suspeito")return false;
  extendReview(ids.map(d=>d.id),now+REVIEW_MS,AUTO_REVIEW_BY,now);
  store.audit("hidra.review.auto",null,"hidra-auto",String(device.discord_id));
  return true;
}
function stopReview(adminId,discordId,{now=Date.now()}={}){
  if(!ID.test(String(discordId||"")))throw new HidraError(400,"invalid_account","Conta inválida.");
  store.run("UPDATE hidra_devices SET review_until=? WHERE discord_id=? AND review_until>?",now,String(discordId),now);
  store.audit("hidra.review.stop",null,String(adminId),String(discordId));
}
/** Análise aberta da conta (a maior janela entre os PCs) ou null. */
function reviewOf(discordId,now=Date.now()){
  const r=store.row(`SELECT review_from,review_until,review_by FROM hidra_devices WHERE discord_id=? AND revoked_at IS NULL AND review_until>?
    ORDER BY review_until DESC LIMIT 1`,String(discordId),now);
  return r?{from:Number(r.review_from),until:Number(r.review_until),by:r.review_by}:null;
}

/** Quem desligou o PC (evento 1074): script/linha de comando pesa mais que o menu Iniciar ou o Windows Update. */
const SCRIPTED_SHUTDOWN=/\\(shutdown|cmd|powershell|pwsh|wscript|cscript|mshta|python[w]?|autohotkey\w*|rundll32|taskkill)\.exe/i;
function scriptedShutdown(by){
  const s=String(by||"");
  if(!s)return false;
  return SCRIPTED_SHUTDOWN.test(s)||!/^[a-z]:\\windows\\/i.test(s.replace(/^"/,""))&&/\.exe/i.test(s);
}
const ENDED=new Set(["clean","killed","crash","power","shutdown","unknown"]);
const levelUp=s=>({info:"low",low:"medium",medium:"high",high:"high"})[s]||"medium";

/**
 * Primeira batida de uma abertura nova sem o "sair" da anterior. prev_run (app 1.9.0+, sempre na 1ª batida):
 * {boot_id, ended: clean|killed|crash|power|shutdown|unknown, reason, last_beat_at, game, review, by, kind,
 *  usb:[{at,name,id}], missing:true quando o diário não existe}.
 */
function previousRun(device,pr,now){
  if(device.stopped_at)return;                                               // fechou pelo menu: "sair" chegou
  if(!versionAtLeast(String(device.app_version||"0"),JOURNAL_APP_VERSION))return; // a sessão velha era de app sem diário
  if(!pr||typeof pr!=="object"||Array.isArray(pr))return;                    // app antigo (o oficial novo sempre manda)
  const lastSeen=Number(device.last_seen||0);
  const was={
    game:Boolean(device.game_seen_at&&lastSeen-Number(device.game_seen_at)<=60000)||pr.game===true,
    review:Number(device.review_until||0)>=lastSeen&&lastSeen>0||pr.review===true
  };
  const where=was.review?"durante a análise da staff":was.game?"com o jogo aberto":"";
  const hot=was.review||was.game;
  const out=[];
  const sameRun=String(pr.boot_id||"")===String(device.boot_id||"");
  if(pr.missing===true||!sameRun){
    out.push({code:"APP_TRACE_MISSING",severity:hot?"high":"medium",label:"Registro da sessão do Hidra apagado",
      detail:clip(`o Hidra parou sem fechar${where?" "+where:""} e o diário da sessão ${pr.missing===true?"sumiu do PC":"foi trocado"} (último sinal ${shortUtc(lastSeen)})`,300),
      data:{ultimo_sinal:new Date(lastSeen).toISOString(),jogo:was.game,analise:was.review}});
    addFindings(device,{findings:out},{now});
    return;
  }
  const ended=ENDED.has(pr.ended)?pr.ended:"unknown";
  const at=isoMs(pr.last_beat_at)||lastSeen;
  const tail=`${where?where+" · ":""}último sinal ${shortUtc(lastSeen)}`;
  if(ended==="killed"||ended==="unknown"){
    out.push({code:"APP_KILLED",severity:hot?"high":"medium",
      label:ended==="killed"?"Hidra AC encerrado à força":"Hidra AC parou sem fechar direito",
      detail:clip((ended==="killed"?"o processo foi finalizado sem o Hidra fechar (Gerenciador de Tarefas, taskkill ou outro programa); o Windows continuou ligado":"não deu para saber como (eventos do Windows ilegíveis)")+" · "+tail,300)});
  }else if(ended==="power"){
    out.push({code:"PC_POWER_CUT",severity:was.review?"high":was.game?"medium":"low",label:"PC desligou de repente (tomada, botão ou queda de energia)",
      detail:clip("o Windows registrou desligamento sem encerrar (evento 41/6008) com o Hidra aberto · "+tail,300)});
  }else if(ended==="shutdown"||(ended==="clean"&&pr.reason==="windows")){
    const scripted=scriptedShutdown(pr.by);
    // Análise: médio; jogo aberto: leve; fora disso só se foi por script (leve). Script sobe um nível.
    let sev=was.review?"medium":was.game?"low":null;
    if(scripted)sev=sev?levelUp(sev):"low";
    if(sev)out.push({code:"PC_SHUTDOWN",severity:sev,label:(pr.kind==="reiniciar"?"PC reiniciado":"PC desligado")+" com o Hidra aberto",
      detail:clip(`${pr.by?"pedido por "+clip(pr.by,120)+(scripted?" (script/linha de comando)":"")+" · ":""}${tail}`,300)});
  }else if(ended==="crash"){
    out.push({code:"APP_CRASHED",severity:"info",label:"Hidra AC travou e fechou",detail:clip("erro do próprio app registrado pelo Windows · "+tail,300)});
  }
  // "clean" com reason "sair": fechou pelo menu, mas o "sair" não chegou (sem internet na hora). Nada a acusar.

  // Cabo de pânico: aparelho USB removido nos últimos instantes antes de a sessão cair.
  if(["killed","unknown","power","shutdown"].includes(ended)||(ended==="clean"&&pr.reason==="windows")){
    const usb=(Array.isArray(pr.usb)?pr.usb:[]).slice(0,5).map(u=>({at:isoMs(u?.at),name:clip(u?.name,80),id:clip(u?.id,120)}))
      .filter(u=>u.at&&u.at>=at-USB_PANIC_MS&&u.at<=at+USB_PANIC_MS);
    if(usb.length)out.push({code:"USB_PANIC",severity:hot?"high":"medium",label:"Aparelho USB removido logo antes do Hidra cair",
      detail:clip(usb.map(u=>`${u.name||u.id||"aparelho"} às ${shortUtc(u.at)}`).join("; ")+` · depois: ${({killed:"Hidra encerrado",unknown:"Hidra parou",power:"PC desligou de repente",shutdown:"PC desligado",clean:"PC desligado"})[ended]}${where?" "+where:""}`,300),
      data:{aparelho:usb[0].name||usb[0].id,quando:new Date(usb[0].at).toISOString()}});
  }
  if(out.length)addFindings(device,{findings:out},{now});
}

/*
 * Limpeza de rastros (registros, diário USN, Prefetch, serviços, hora) acontecendo DURANTE a análise da staff vira
 * grave e ganha "Durante a análise:" no nome. A hora vem do próprio detalhe (o app escreve "2026-12-02 14:31Z");
 * achados de transição (diário recriado, serviço desligado no meio, limpeza agora) valem a hora em que chegaram;
 * Prefetch vazio/desligado só conta se apareceu pela primeira vez dentro da análise.
 */
const CLEANUP_CODES=new Set(["EVENTLOG_CLEARED","USN_JOURNAL_RESET","NTFS_USN_DELETED","PREFETCH_EMPTY","PREFETCH_DISABLED","EVENTLOG_SERVICE_RESTART",
  "TIME_CHANGED","SERVICE_TURNED_OFF_DURING_RUN","SERVICE_THREADS_SUSPENDED","CLEANUP_BURST"]);
const NAME_CODES=new Set(["PROCESS_MATCH","PREFETCH_MATCH","BAM_MATCH","WINDOW_MATCH"]);
const CLEANER=/limpa|apag|fsutil|wevtutil|ccleaner|bleachbit|sdelete|privazer|cabo de p[aâ]nico|buskill|usbkill/i;
const NOW_CODES=new Set(["USN_JOURNAL_RESET","SERVICE_TURNED_OFF_DURING_RUN","SERVICE_THREADS_SUSPENDED","CLEANUP_BURST"]);
const STATE_CODES=new Set(["PREFETCH_EMPTY","PREFETCH_DISABLED"]);
const SHORT_UTC=/(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})Z/;
function isCleanup(code,label){return CLEANUP_CODES.has(code)||(NAME_CODES.has(code)&&CLEANER.test(label));}
function cleanupAt(deviceId,code,detail,reviewFrom,now){
  const m=SHORT_UTC.exec(String(detail||""));
  if(m)return Date.UTC(+m[1],+m[2]-1,+m[3],+m[4],+m[5]);
  if(NOW_CODES.has(code))return now;
  if(STATE_CODES.has(code))
    return store.row("SELECT 1 FROM hidra_findings WHERE device_id=? AND code=? AND first_seen<?",deviceId,code,reviewFrom)?null:now;
  return null;
}
/** {severity,label,detail} depois de olhar a análise e o jogo aberto. row = linha atual do aparelho. */
/*
 * Dono, 2026-12-06: "muito aviso de cheater grave em coisa fútil... troca de horário ou arquivos deletados podiam ser
 * leves; assim fica confuso pra quem tá de fora". Antes de qualquer outra regra:
 *  - limpeza de rastros (relógio, registro do Windows, diário do disco, Prefetch, arquivos apagados) entra LEVE;
 *    weighCleanup logo abaixo sobe para médio com o jogo aberto e para grave durante a análise da staff (como antes);
 *  - aviso de prova fraca (aba Manual: "fraca") nunca passa de leve.
 * Cheat reconhecido (arquivo, programa, driver, injeção) não muda.
 */
function calm(code,severity){
  if(severity==="info")return severity;
  if(CLEANUP_CODES.has(code))return "low";
  let forca="";try{forca=require("../web/components/hidra-explica").EXPLAIN[code]?.[0]||"";}catch{/* sem tabela */}
  return forca==="fraca"&&severity!=="low"?"low":severity;
}
function weighCleanup(row,code,severity,label,detail,now){
  if(!row||!isCleanup(code,label))return {severity,label,detail};
  const from=Number(row.review_from||0),until=Number(row.review_until||0);
  if(from&&until){
    const t=cleanupAt(row.id,code,detail,from,now);
    // Minuto inteiro no detalhe: 60 s de folga antes do início.
    if(t!==null&&t>=from-60000&&t<=until)
      return {severity:"high",label:clip(/^Durante a análise/.test(label)?label:"Durante a análise: "+label,80),
        detail:clip(detail+" — durante a análise da staff",300)};
  }
  if(row.game_id&&(severity==="low"||severity==="info")){
    const t=cleanupAt(row.id,code,detail,Number.MAX_SAFE_INTEGER,now);
    if(t!==null&&now-t<=10*60000)return {severity:"medium",label,detail:clip(detail+" — com o jogo aberto",300)};
  }
  return {severity,label,detail};
}

/*
 * "Contexto do PC" (Fase 1, 2026-12-05): no PC de teste ~3/4 dos alertas eram ruído. Fora da partida e fora da
 * análise da staff, estes viram informativos (ficam na página do jogador, não somam no Suspeito nem tocam o painel):
 * Prefetch vazio/desligado e PCA desligado (otimizadores fazem isso), e telagem MÉDIA de arquivo em pasta
 * temporária ou de instalador do Windows. Com o jogo aberto ou durante a análise, continuam como estavam.
 */
const CONTEXT_CODES=new Set(["PREFETCH_EMPTY","PREFETCH_DISABLED","PCA_DISABLED"]);
const NOISY_DIR=/^(?:\\\\\?\\)?[a-z]:\\(?:windows\\(?:temp|installer|softwaredistribution)\\|users\\[^\\]+\\appdata\\local\\temp\\)/i;
function pcContext(row,code,severity,label,detail){
  if(row?.game_id||/^Durante a análise/.test(label)||severity==="info")return {severity,detail};
  const noisy=CONTEXT_CODES.has(code)
    ||(code==="REPORT_FLAG"&&severity==="medium"&&NOISY_DIR.test(String(detail||"").replace(/\//g,"\\")));
  return noisy?{severity:"info",detail:clip(detail+" — contexto do PC (fora da partida)",300)}:{severity,detail};
}

// ---- jogadores ----------------------------------------------------------------------------------
/** Todas as contas que já conectaram um PC (aba Jogadores), com busca por nome ou ID do Discord. */
function players({q="",now=Date.now(),limit=500}={}){
  const term="%"+String(q||"").trim().slice(0,60)+"%";
  // pcs = máquinas diferentes, não conexões (dono, 2026-12-05: reinstalar/reconectar o mesmo PC mostrava "6 PCs").
  // alerts: contados uma vez só, pelos alertas abertos (índice hidra_findings_status), e juntados por conta. Antes era
  // uma subconsulta por conta que lia TODOS os alertas dela (abertos ou não); o painel Ao vivo chama isto a cada 10 s.
  return store.all(`SELECT d.discord_id,a.display_name,a.username,
      COUNT(DISTINCT COALESCE(NULLIF(d.hw_machine,''),NULLIF(d.hw_board,''),'dev:'||d.id)) pcs,MAX(d.last_seen) last_seen,
      MAX(CASE WHEN d.revoked_at IS NULL AND d.stopped_at IS NULL AND d.last_seen>? THEN 1 ELSE 0 END) online,
      COALESCE(al.n,0) alerts,
      (SELECT COUNT(*) FROM hidra_reports r WHERE r.discord_id=d.discord_id) reports,
      (SELECT COUNT(*) FROM hidra_prints p WHERE p.discord_id=d.discord_id) prints,
      EXISTS(SELECT 1 FROM hidra_bans b WHERE b.discord_id=d.discord_id AND b.kind='account' AND b.lifted_at IS NULL) banned
    FROM hidra_devices d LEFT JOIN user_accounts a ON a.discord_id=d.discord_id
      LEFT JOIN (SELECT discord_id,COUNT(*) n FROM hidra_findings WHERE status='open' AND severity IN ('medium','high') GROUP BY discord_id) al ON al.discord_id=d.discord_id
    WHERE (?='%%' OR a.display_name LIKE ? OR a.username LIKE ? OR d.discord_id LIKE ? OR d.device_name LIKE ?)
    GROUP BY d.discord_id ORDER BY online DESC,alerts DESC,last_seen DESC LIMIT ?`,now-ONLINE_MS,term,term,term,term,term,limit>0?Math.floor(limit):-1)
    .map(p=>({...p,name:p.display_name||p.username||"Jogador",online:Boolean(p.online),banned:Boolean(p.banned)}));
}

/** POST /api/ac/sair: o jogador fechou o app normalmente. */
function stop(device,{now=Date.now(),motivo=""}={}){
  // App 1.14: "Desconectar este PC" avisa o site (motivo "desconectado"). O token NÃO é revogado aqui: o app guarda
  // esse token como vigia e continua perguntando se o PC foi banido (o ban aparece mesmo depois de desconectar).
  if(motivo==="desconectado"){
    const review=inReview(device,now);
    try{addFindings(device,{findings:[{code:"APP_DISCONNECTED",severity:review?"high":"medium",label:"Desconectou o PC do Hidra AC",
      detail:(review?"durante a análise · ":"")+"botão Desconectar às "+shortUtc(now)}]},{now});}
    catch(error){console.error("[HIDRA] desconectar:",error.message);}
  }
  // v1.11: fechar pelo menu DURANTE a análise da staff é grave (o vigia não repete: stopped_at fica gravado).
  if(inReview(device,now)){
    const game=device.game_id?gameNameOf(device.game_id)||device.game_id:null;
    try{addFindings(device,{findings:[{code:"APP_CLOSED_IN_REVIEW",severity:"high",label:"Fechou o Hidra AC durante a análise",
      detail:(game?game+" aberto · ":"")+"fechou pelo menu às "+shortUtc(now)}]},{now});}
    catch(error){console.error("[HIDRA] sair na análise:",error.message);}
  }else if(device.game_id&&motivo!=="desconectado"&&!isPaused()){
    // Fechou pelo menu COM O JOGO ABERTO: acusa na hora. Antes só o vigia acusava, depois de 45 s de silêncio — e a
    // "Hidra AC Guarda" do app reabre o Hidra em até 1 min com o jogo aberto, então fechar e voltar rápido não deixava
    // rastro (roteiro de burla, 5 Dez). "Desconectar" já acusa APP_DISCONNECTED acima. Jogo fechado há menos de 10 s
    // ainda conta como aberto (o sinal é a cada 10 s): por isso é médio, a staff confere.
    const game=gameNameOf(device.game_id)||device.game_id;
    try{addFindings(device,{findings:[{code:"APP_CLOSED_IN_GAME",severity:"medium",label:"Fechou o Hidra AC com o jogo aberto",
      detail:game+" · fechou pelo menu às "+shortUtc(now)}]},{now});}
    catch(error){console.error("[HIDRA] sair com o jogo:",error.message);}
  }else if(motivo!=="desconectado"&&!isPaused()&&!require("./hidra-atualizacao").downloadedRecently(device.id,now)){
    // Sem jogo aberto também fica anotado, leve (dono, 5 Dez: "deve funcionar com ou sem o jogo"): fechar o jogo,
    // fechar o Hidra e apagar o cheat deixa a hora marcada na linha do tempo, e o rastro do arquivo apagado (diário do
    // disco, Amcache, Prefetch) chega na abertura seguinte. Emulador que o Hidra não conhece cai aqui também. Leve
    // porque fechar o app depois de jogar é normal. Fechar sozinho para atualizar não conta.
    try{addFindings(device,{findings:[{code:"APP_CLOSED",severity:"low",label:"Fechou o Hidra AC (sem jogo aberto)",
      detail:"fechou pelo menu às "+shortUtc(now)}]},{now});}
    catch(error){console.error("[HIDRA] sair sem jogo:",error.message);}
  }
  store.run("UPDATE hidra_devices SET state='parado',stopped_at=?,last_seen=? WHERE id=?",now,now,device.id);
  return {};
}

// ---- aviso à staff (Discord) --------------------------------------------------------------------
// Achado GRAVE novo avisa o canal da staff (config.hidraChannel), no máximo 1 aviso por PC a cada
// 5 min. Fogo-e-esquece: o Discord fora do ar não atrapalha o app. Nos testes, setNotifier troca o envio.
const NOTIFY_GAP_MS=5*60*1000;
/*
 * Fase 1 (2026-12-05): o aviso também sai para os MÉDIOS da partida (jogo aberto, ou caiu/fechou/sumiu o jogo depois
 * da senha da sala). O "já avisei" só é gravado quando o Discord aceitou; falha fica em hidra_settings('discord_fail')
 * e aparece no painel (antes o canal faltando deixava tudo calado). Tentativas ficam a 1 min uma da outra por PC.
 */
const NOTIFY_RETRY_MS=60*1000;
const lastNotified=new Map(),lastTried=new Map();
let notifier=null,notifierImage=true;
// Testes trocam o envio; a imagem só é desenhada se o teste pedir ({image:true}), para o aviso sair na hora.
function setNotifier(fn,{image=false}={}){notifier=fn;notifierImage=!fn||image;lastNotified.clear();lastTried.clear();}
function discordFail(){
  try{const v=JSON.parse(store.row("SELECT value FROM hidra_settings WHERE key='discord_fail'")?.value||"null");return v&&v.at?v:null;}catch{return null;}
}
function saveDiscordState(ok,now){
  try{
    if(ok)store.run("DELETE FROM hidra_settings WHERE key='discord_fail'");
    else store.run(`INSERT INTO hidra_settings(key,value,updated_by,updated_at) VALUES('discord_fail',?,NULL,?)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`,
      JSON.stringify({at:now,why:require("./config").config.hidraChannel?"o Discord recusou ou está fora do ar":"canal do Hidra não configurado (HIDRA_CHANNEL_ID)"}),now);
  }catch(error){console.error("[HIDRA] estado do Discord:",error.message);}
}
// Jogador que entrou por campeonato de organizador (Hidra Controle): o aviso diz qual e de quem (dono, 17 Dez 2026).
function origemCampo(discordId){
  try{const o=require("./hidra-painel").origens().get(String(discordId));return o?[["Campeonato (Hidra Controle)",o.nome+" · organizador: "+o.dono]]:[];}
  catch{return [];}
}
function notifyStaff(device,list,now){
  if(!list.length)return;
  if(now-(lastNotified.get(device.id)||0)<NOTIFY_GAP_MS)return;
  if(now-(lastTried.get(device.id)||0)<NOTIFY_RETRY_MS)return;
  lastTried.set(device.id,now);
  const grave=list.some(f=>f.severity!=="medium");
  const base=String(require("./config").config.publicBaseUrl||"").replace(/\/+$/,"");
  const game=store.row("SELECT game_id FROM hidra_devices WHERE id=?",device.id)?.game_id;
  const alert={title:"Hidra AC · "+(grave?"alerta grave":"alerta na partida")+": "+accountName(device.discord_id),
    url:base?base+"/admin/hidra/jogador/"+device.discord_id:"",mention:grave,
    fields:[["PC",device.device_name||"PC"],["Jogo aberto",gameNameOf(game)||"nenhum"],
      ...origemCampo(device.discord_id),
      ...list.slice(0,5).map(f=>[f.label||f.code,f.detail||f.code])]};
  const send=notifier||require("./discord").sendHidraAlert;
  // Dashboard em imagem (encontrado + desabilitado); sem desenho (ou demorou), o aviso sai só em texto.
  const image=()=>Promise.race([require("./hidra-card").forAlert({player:accountName(device.discord_id),device,game:gameNameOf(game),list}),
    new Promise(r=>setTimeout(()=>r(null),8000).unref())]).catch(()=>null);
  (notifierImage?image():Promise.resolve(null)).then(png=>send(png?{...alert,image:png}:alert)).then(ok=>{
    if(ok!==false)lastNotified.set(device.id,now);
    else console.warn("[HIDRA] aviso no Discord não saiu (PC "+device.id+")");
    saveDiscordState(ok!==false,now);
  }).catch(error=>{console.warn("[HIDRA] aviso no Discord:",error?.message||error);saveDiscordState(false,now);});
}
/*
 * Discord em camadas (Fase 3, dono 2026-12-05): GRAVE sai na hora e marca o cargo da staff (HIDRA_STAFF_ROLE_ID);
 * MÉDIO da partida sai na hora sem marcar ninguém; os outros MÉDIOS (fora da partida) vão num resumo a cada hora
 * (HIDRA_RESUMO_MIN, mínimo 15). Leves e informativos nunca vão ao Discord. Roda no vigia de cada minuto.
 * Na 1ª vez só marca o ponto de partida (não despeja alertas antigos); falha tenta de novo em 10 min.
 */
const DIGEST_KEY="discord_resumo",DIGEST_RETRY_MS=10*60*1000;
let digestBusy=false;
function digestGapMs(){
  const m=Number(process.env.HIDRA_RESUMO_MIN||60);
  return Math.max(15,Number.isFinite(m)&&m>0?m:60)*60000;
}
function digestState(){
  try{const v=JSON.parse(store.row("SELECT value FROM hidra_settings WHERE key=?",DIGEST_KEY)?.value||"null");return v&&v.at?v:null;}catch{return null;}
}
function saveDigest(v,now){
  store.run(`INSERT INTO hidra_settings(key,value,updated_by,updated_at) VALUES(?,?,NULL,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`,DIGEST_KEY,JSON.stringify(v),now);
}
function discordDigest(now=Date.now()){
  if(digestBusy)return 0;
  const st=digestState();
  if(!st){saveDigest({at:now},now);return 0;}
  if(now-Number(st.at)<digestGapMs())return 0;
  if(st.tried&&now-Number(st.tried)<DIGEST_RETRY_MS)return 0;
  const codes=[...MATCH_CODES];
  const rows=store.all(`SELECT discord_id,code,label FROM hidra_findings WHERE status='open' AND severity='medium' AND game_id IS NULL
      AND code NOT IN (${codes.map(()=>"?").join(",")}) AND first_seen>? AND first_seen<=? ORDER BY first_seen`,...codes,Number(st.at),now);
  if(!rows.length){saveDigest({at:now},now);return 0;}
  const by=new Map();
  for(const r of rows){
    const k=String(r.discord_id);
    if(!by.has(k))by.set(k,{n:0,labels:new Set()});
    const g=by.get(k);g.n++;g.labels.add(String(r.label||r.code).slice(0,60));
  }
  const top=[...by.entries()].sort((a,b)=>b[1].n-a[1].n);
  const base=String(require("./config").config.publicBaseUrl||"").replace(/\/+$/,"");
  const fields=top.slice(0,8).map(([id,g])=>[accountName(id),`${g.n} ${g.n===1?"aviso":"avisos"}: ${[...g.labels].slice(0,3).join(" · ")}`]);
  if(top.length>8)fields.push(["E mais",`${top.length-8} ${top.length-8===1?"jogador":"jogadores"} no painel`]);
  const alert={title:`Hidra AC · resumo: ${rows.length} ${rows.length===1?"aviso médio":"avisos médios"} fora da partida`,
    url:base?base+"/admin/hidra?aba=alertas":"",mention:false,fields,
    footer:"Resumo a cada hora · fora da partida · quem decide é a staff"};
  digestBusy=true;
  const send=notifier||require("./discord").sendHidraAlert;
  Promise.resolve().then(()=>send(alert)).then(ok=>{
    saveDigest(ok!==false?{at:now}:{at:st.at,tried:now},now);
    saveDiscordState(ok!==false,now);
  }).catch(error=>{console.warn("[HIDRA] resumo no Discord:",error?.message||error);saveDigest({at:st.at,tried:now},now);saveDiscordState(false,now);})
    .finally(()=>{digestBusy=false;});
  return rows.length;
}

// ---- achados ----------------------------------------------------------------------------------
/** POST /api/ac/achados. Repetidos (mesma chave no mesmo aparelho em 30 min) só somam hits. */
/*
 * Programas da casa que o Hidra nunca acusa (dono, 2026-12-02): o próprio Hidra AC ("tá detectando o próprio
 * anti-cheat": a atualização troca o .exe e o build de desenvolvimento apaga/recria) e o Otimizador BLACK HOLE
 * ("deve ignorar o Otimizador em específico nomeado de Black Hole"). Só pelas pastas deles, que exigem
 * administrador; nunca só pelo nome do arquivo (um cheat poderia se chamar HidraAC.exe ou BlackHole.exe).
 */
/*
 * Fase 1 (2026-12-05): a pasta tem de estar NA RAIZ do disco. Antes bastava o trecho aparecer em qualquer ponto
 * do caminho, e "C:\Users\x\Program Files\HidraAC\cheat.exe" (pasta que qualquer um cria sem administrador)
 * passava calado. Agora: todo caminho absoluto do texto tem de começar numa pasta da casa, logo depois da letra
 * do disco; "..\" derruba; as pastas de desenvolvimento (hidra-ac\dist) só valem com HIDRA_TRUST_DEV=1.
 */
const TRUSTED_ROOTS=["\\program files\\hidraac\\","\\programdata\\hidraac\\",
  "\\program files\\blackhole\\","\\program files (x86)\\blackhole\\","\\programdata\\blackhole\\","\\programdata\\blackhole-"];
const TRUSTED_ENV=["%programfiles%\\hidraac\\","%programdata%\\hidraac\\","%programfiles%\\blackhole\\",
  "%programfiles(x86)%\\blackhole\\","%programdata%\\blackhole\\","%programdata%\\blackhole-"];
const TRUSTED_DEV=["\\hidra-ac\\src\\hidraac\\","\\hidra-ac\\dist\\"];
const PATH_START=/(?:\\\\\?\\)?(?:[a-z]:(?=\\)|\\device\\harddiskvolume\d+(?=\\)|%[a-z()0-9]+%(?=\\))/g;
// ProgramData aceita pasta nova de qualquer usuário: lá só valem arquivos que não rodam (diário, logs, backups).
// O .exe do Hidra e do Otimizador fica em Program Files, que exige administrador.
const RUNNABLE=/\.(exe|dll|sys|scr|com|pif|bat|cmd|ps1|vbs|js|jse|wsf|msi|lnk|cpl|ocx|drv)\b/;
const isProgramData=root=>root.includes("programdata");
function trustedPath(text){
  const v=String(text||"").toLowerCase().replace(/\//g,"\\");
  if(!v||/\\\.\.(\\|$|\s)/.test(v))return false;
  // Caminho de rede (\\servidor\...), \\.\ e \??\ nunca são da casa e derrubam o texto inteiro.
  if(/\\\\(?!\?\\[a-z]:)/.test(v)||v.includes("\\??\\"))return false;
  const starts=[...v.matchAll(PATH_START)];
  if(!starts.length)return false;
  const dev=process.env.HIDRA_TRUST_DEV==="1";
  return starts.every((m,i)=>{
    const piece=v.slice(m.index,i+1<starts.length?starts[i+1].index:v.length);
    const env=piece.startsWith("%"),rest=env?piece:piece.slice(m[0].length);
    const root=(env?TRUSTED_ENV:TRUSTED_ROOTS).find(d=>rest.startsWith(d));
    if(root)return !(isProgramData(root)&&RUNNABLE.test(rest));
    return dev&&TRUSTED_DEV.some(d=>rest.includes(d));
  });
}
// Médios que avisam o Discord mesmo sem jogo aberto no momento (a partida está rolando).
const MATCH_CODES=new Set(["APP_SILENT_IN_GAME","APP_CLOSED_IN_GAME","GAME_NOT_SEEN","APP_OFFLINE_IN_MATCH","APP_DISCONNECTED"]);
// Achados fortes nunca são descartados pela pasta: o conteúdo do arquivo é que acusa, não o lugar.
const NEVER_TRUSTED=new Set(["HASH_MATCH","STRING_MATCH","PE_PROFILE_MATCH","FINGERPRINT_NEAR","SELF_TAMPER","MODULE_SUSPICIOUS_DIR","CHEAT_PANEL","AUTO_BAN_HELD","VM_DETECTED"]);
function addFindings(device,body,{now=Date.now()}={}){
  const list=Array.isArray(body?.findings)?body.findings:null;
  if(!list||list.length>50)throw new HidraError(400,"invalid_request","Envie de 1 a 50 achados.");
  const fresh=store.row("SELECT id,game_id,review_from,review_until FROM hidra_devices WHERE id=?",device.id);
  let accepted=0,room=FINDINGS_PER_HOUR-store.row("SELECT COUNT(*) n FROM hidra_findings WHERE device_id=? AND first_seen>?",device.id,now-3600000).n,flooded=false,alerted=false;
  const graves=[];
  // PC de teste da staff (Fase 1): grava tudo, mas já descartado — fora dos Alertas, do Suspeito e do Discord.
  let testPc=false;try{testPc=require("./hidra-pc-teste").isTestDevice(device.id,now);}catch(error){console.error("[HIDRA] PC de teste:",error.message);}
  store.tx(()=>{
    for(const f of list){
      const code=String(f?.code||"");
      if(!FINDING_CODES.has(code))continue;
      let severity=calm(code,SEVERITIES.includes(f?.severity)?f.severity:"medium");
      const cap=SEVERITY_CAP[code];
      if(cap&&SEVERITIES.indexOf(severity)>SEVERITIES.indexOf(cap))severity=cap;
      let label=clip(f?.label,80),detail=clip(f?.detail,300);
      const rawLabel=label,rawDetail=detail;
      if(!code.startsWith("APP_")&&!NEVER_TRUSTED.has(code)&&trustedPath(detail))continue; // o próprio Hidra e o Otimizador BLACK HOLE
      if(code==="EVENTLOG_CLEARED"&&severity!=="info"&&clearedBeforeActivation(device,detail)){
        severity="low";label="Registros limpos antes de ativar o Hidra";
        detail=clip(detail+" — antes de ativar o Hidra neste PC (pode ser o otimizador)",300);
      }
      // v1.19: diario USN apagado (evento 501) antes do primeiro pareamento: o otimizador faz isso. Cai para leve.
      if(code==="NTFS_USN_DELETED"&&(severity==="high"||severity==="medium")&&clearedBeforeActivation(device,detail)){
        severity="low";label="Di\u00e1rio do disco apagado antes de ativar o Hidra";
        detail=clip(detail+" \u2014 antes de ativar o Hidra neste PC (pode ser o otimizador)",300);
      }
      // v1.11: limpeza de rastros durante a análise da staff vira grave (e média com o jogo aberto).
      ({severity,label,detail}=weighCleanup(fresh,code,severity,label,detail,now));
      ({severity,detail}=pcContext(fresh,code,severity,label,detail));
      ({severity,label,detail}=nearContext(code,f?.data,severity,label,detail));
      // Falso alarme que ensina (Fase 1): a staff marcou "não avisar mais" → só anota, como informativo.
      // Nunca durante a análise da staff; nunca em achado forte ou do próprio app (canLearn).
      if(severity!=="info"&&!/^Durante a análise/.test(label)){
        let ex=null;try{ex=require("./hidra-excecoes").match(device.id,code,rawLabel,rawDetail);}catch(error){console.error("[HIDRA] exceções:",error.message);}
        if(ex){severity="info";detail=clip(detail+" — falso alarme conhecido",300);}
      }
      const key=sha256(code+"|"+label.toLowerCase()+"|"+detail.toLowerCase());
      const existing=store.row("SELECT id FROM hidra_findings WHERE device_id=? AND dedupe_key=? AND last_seen>? ORDER BY id DESC LIMIT 1",device.id,key,now-DEDUPE_MS);
      if(existing)store.run("UPDATE hidra_findings SET last_seen=?,hits=hits+1 WHERE id=?",now,existing.id);
      else if(room<=0&&code!=="APP_FLOOD"){flooded=true;continue;}
      else{
        room--;
        store.run(`INSERT INTO hidra_findings(device_id,discord_id,code,severity,label,detail,dedupe_key,game_id,first_seen,last_seen,data_json,status,decided_by,decided_at,note)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,device.id,device.discord_id,code,severity,label,detail,key,fresh?.game_id||null,now,now,JSON.stringify(cleanData(f?.data)),
          testPc?"dismissed":"open",testPc?"hidra-teste":null,testPc?now:null,testPc?"PC de teste":"");
        if(testPc){accepted++;continue;}
        if(severity==="high"||(severity==="medium"&&(fresh?.game_id||MATCH_CODES.has(code))))graves.push({code,label,detail,severity});
        if(severity==="high"||severity==="medium"||severity==="low")alerted=true; // leves também somam (Frente 3)
      }
      accepted++;
    }
  });
  notifyStaff(device,graves,now);
  if(flooded)flood(device,"achados",now);
  // Regras da staff (src/hidra-regras.js) rodam de novo com os achados novos — menos quando quem
  // chamou foi o próprio motor de regras (evita laço).
  if(accepted&&!list.every(f=>f?.code==="RULE_MATCH"))
    try{require("./hidra-regras").evaluateDevice(device,{now});}catch(error){console.error("[HIDRA] regras:",error.message);}
  if(alerted)try{autoReview(device,now);}catch(error){console.error("[HIDRA] análise automática:",error.message);}
  return {accepted};
}
/*
 * Regra do campeonato (dono, 2026-12-02): o otimizador BLACK HOLE limpa registros do Windows, então é usado
 * ANTES de ativar o Hidra. O app olha 7 dias para trás: limpeza de antes da ativação vira aviso leve (a staff
 * vê, mas não é alerta grave); limpeza com o Hidra já ativo continua grave. "Ativação" = o primeiro
 * pareamento desta conta OU deste hardware — parear de novo não "lava" uma limpeza feita depois.
 */
const CLEARED_AT=/(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})Z/;
function clearedBeforeActivation(device,detail){
  const m=CLEARED_AT.exec(detail);
  if(!m)return false;
  const at=Date.UTC(+m[1],+m[2]-1,+m[3],+m[4],+m[5]);
  const hw=store.row("SELECT hw_machine,hw_board FROM hidra_devices WHERE id=?",device.id)||{};
  const first=store.row(`SELECT MIN(created_at) AS t FROM hidra_devices WHERE discord_id=?
    OR (?<>'' AND hw_machine=?) OR (?<>'' AND hw_board=?)`,
    String(device.discord_id||""),hw.hw_machine||"",hw.hw_machine||"",hw.hw_board||"",hw.hw_board||"")?.t;
  // Minuto inteiro antes da ativação (o evento só tem minuto): na dúvida, fica grave.
  return Number.isFinite(at)&&Number.isFinite(first)&&at+60000<=first;
}
/** Passou de um teto por PC: um alerta (dedupe de 30 min) em vez de guardar tudo. O app oficial nunca chega perto. */
function flood(device,what,now=Date.now()){
  try{addFindings(device,{findings:[{code:"APP_FLOOD",severity:"medium",label:"App mandando dados demais",detail:what+" acima do limite por hora; o excesso foi descartado (possível app adulterado)"}]},{now});}
  catch(error){console.error("[HIDRA] excesso:",error.message);}
}
/** Campos estruturados de um achado (protocolo v1.4): objeto plano, até 20 chaves, texto até 300. */
/*
 * Dono, 2026-12-06 (python.exe x blender-mcp.exe acusados como "cheat recompilado"): o app compara QUAISQUER dois
 * programas sem assinatura; lançadores do Python, instaladores etc. são quase iguais por natureza. Só vale alerta
 * quando um dos dois já é cheat conhecido (marcado pela staff, LOLDrivers malicioso ou 5+ antivírus no VirusTotal);
 * senão fica só anotado (informativo), fora dos Alertas e do Suspeito.
 */
function knownCheatSha(sha){
  const v=String(sha||"").toLowerCase();
  if(!/^[a-f0-9]{64}$/.test(v))return false;
  if(store.row("SELECT 1 x FROM hidra_signatures WHERE kind='hash' AND value=? AND removed_at IS NULL",v))return true;
  try{if(require("./hidra-loldrivers").lookup(v)?.malicious)return true;}catch{/* lista fora */}
  try{const r=require("./hidra-virustotal").resultOf(v);if(r?.status==="ok"&&r.malicious>=require("./hidra-virustotal").MIN_ALERT)return true;}catch{/* sem VirusTotal */}
  return false;
}
function nearContext(code,data,severity,label,detail){
  if(code!=="FINGERPRINT_NEAR"||severity==="info")return {severity,label,detail};
  const a=data&&typeof data==="object"?data:{};
  if(knownCheatSha(a.sha_a)||knownCheatSha(a.sha_b))
    return {severity:severity==="high"?"high":"medium",label:"Parecido com um cheat conhecido",detail};
  return {severity:"info",label,detail:clip(detail+" — nenhum dos dois é cheat conhecido",300)};
}
function cleanData(raw){
  const out={};
  if(!raw||typeof raw!=="object"||Array.isArray(raw))return out;
  for(const [k,v] of Object.entries(raw).slice(0,20)){
    const key=String(k).toLowerCase().replace(/[^a-z0-9_]/g,"").slice(0,30);
    if(!key)continue;
    if(typeof v==="boolean"||(typeof v==="number"&&Number.isFinite(v)))out[key]=v;
    else if(typeof v==="string")out[key]=clip(v,300);
    // Única exceção ao objeto plano (v1.6): o resultado do teste de menu, tecla por tecla.
    else if(key==="keys"&&Array.isArray(v))out.keys=v.slice(0,10).filter(x=>x&&typeof x==="object").map(cleanProbeKey);
  }
  return out;
}

// O app manda os campos da janela em português (titulo, classe, assinatura, caminho, captura, retangulo —
// PROTOCOLO v1.6/v1.8); aqui viram os nomes que o painel usa. Os nomes em inglês continuam aceitos.
const WINDOW_TEXT={exe:["exe"],path:["caminho","path"],class:["classe","class"],title:["titulo","title"],signature:["assinatura","signature"],
  signer:["assinante","signer"],rect:["retangulo","rect"]};
const cleanWindow=w=>{const o={};
  for(const [k,names] of Object.entries(WINDOW_TEXT)){const v=names.map(n=>w?.[n]).find(x=>typeof x==="string"&&x);if(v)o[k]=clip(v,k==="path"?260:120);}
  for(const k of ["pid","affinity"])if(w?.[k]!=null&&Number.isFinite(Number(w[k])))o[k]=Number(w[k]);
  for(const k of ["hidden","visible","layered","topmost"])if(typeof w?.[k]==="boolean")o[k]=w[k];
  if(w?.captura==="escondida")o.hidden=true;
  return o;};
const cleanProbeKey=k=>({key:clip(k.key,20),...(k.sem_foco===true?{sem_foco:true}:{}),diff_pct:Number.isFinite(Number(k.diff_pct))?Math.round(Number(k.diff_pct)*10)/10:0,
  closed_diff_pct:Number.isFinite(Number(k.closed_diff_pct))?Math.round(Number(k.closed_diff_pct)*10)/10:0,
  new_windows:(Array.isArray(k.new_windows)?k.new_windows:[]).slice(0,8).map(cleanWindow),
  changed_windows:(Array.isArray(k.changed_windows)?k.changed_windows:[]).slice(0,8).map(cleanWindow)});

// ---- disco: prints + telagens (auditoria 2026-12-06) -----------------------------------------------
/*
 * Um app adulterado com token válido mandava ~360 MB/h de "prints" (motivo achado/pedido sem intervalo) e enchia o
 * disco do site, onde também fica o banco. Agora (ajustado na 2ª rodada):
 *  - freio principal: o espaço LIVRE de verdade no disco (fs.statfsSync). Sobrando menos que a reserva
 *    (HIDRA_DISCO_RESERVA_MB, padrão 1024), 507 (o app trata como falha passageira e tenta depois) e um aviso no
 *    log por hora;
 *  - limite extra: teto fixo somando prints e telagens (HIDRA_PRINTS_MAX_MB, padrão 10000), porque o disco que o
 *    contêiner da Square mostra pode não ser a cota do plano. Provas de contas banidas não contam: elas não vencem
 *    (purgeOld guarda enquanto o ban durar) e travariam o anti-cheat de todo mundo para sempre;
 *  - teto por PC a cada 24 h (500 MB). Medido: print JPEG de 130–280 KB (1 a 2 monitores), 1 por minuto em jogo,
 *    dá 8–16 MB/h; 500 MB cobre um dia inteiro de jogo com 2 monitores mais as telagens. Passou: só 429, sem alerta
 *    (um jogador honesto que joga o dia todo não pode virar "possível app adulterado");
 *  - "pedido" só vale quando o site de fato pediu (comando print/teste-menu entregue no sinal a este PC);
 *  - "achado" também tem intervalo mínimo (menor que o periódico).
 */
const STORAGE_PC_DAY_BYTES=500*1024*1024;
const PRINT_ACHADO_GAP_MS=5*1000;
const ASK_KEEP_MS=10*60*1000;
const storageCapBytes=()=>Math.max(100,Number(process.env.HIDRA_PRINTS_MAX_MB)||10000)*1024*1024;
const diskReserveBytes=()=>{
  const raw=String(process.env.HIDRA_DISCO_RESERVA_MB??"").trim(),v=Number(raw);
  return (raw!==""&&Number.isFinite(v)&&v>=0?v:1024)*1024*1024;
};
/** Bytes livres no disco onde ficam prints, telagens e o banco. null = não deu para medir (fica só o teto fixo). */
function freeDiskBytes(){
  for(const d of [printsDir(),path.dirname(path.dirname(printsDir()))]){
    try{const st=fs.statfsSync(d);return Number(st.bavail)*Number(st.bsize);}catch{/* pasta ainda não existe: tenta a de cima */}
  }
  return null;
}
let storageWarnedAt=0;
function storageFull(now,why){
  if(now-storageWarnedAt>=3600000){
    storageWarnedAt=now;
    console.warn("[HIDRA] ALERTA disco: "+why+"; novos prints e telagens recusados até liberar espaço.");
  }
  throw new HidraError(507,"storage_full","O servidor está sem espaço para guardar agora. Tente mais tarde.");
}
/** Lança HidraError se guardar mais `bytes` deste PC deixaria o disco sem reserva ou passaria do teto fixo (507), ou do teto do PC em 24 h (429). */
function checkStorage(device,bytes,{now=Date.now()}={}){
  const free=freeDiskBytes();
  if(free!==null&&free-bytes<diskReserveBytes())storageFull(now,"o disco do site chegou à reserva (HIDRA_DISCO_RESERVA_MB)");
  // BANNED_IDS (lá embaixo, junto do purgeOld): provas de conta banida ficam guardadas, mas fora desta soma.
  const used=Number(store.row(`SELECT COALESCE(SUM(bytes),0) n FROM hidra_prints WHERE COALESCE(discord_id,'') NOT IN (${BANNED_IDS})`).n)
    +Number(store.row(`SELECT COALESCE(SUM(bytes),0) n FROM hidra_reports WHERE COALESCE(discord_id,'') NOT IN (${BANNED_IDS})`).n);
  if(used+bytes>storageCapBytes())storageFull(now,"prints e telagens chegaram ao teto (HIDRA_PRINTS_MAX_MB)");
  const since=now-24*3600000;
  const mine=Number(store.row("SELECT COALESCE(SUM(bytes),0) n FROM hidra_prints WHERE created_at>? AND device_id=?",since,device.id).n)
    +Number(store.row("SELECT COALESCE(SUM(bytes),0) n FROM hidra_reports WHERE created_at>? AND device_id=?",since,device.id).n);
  // Só recusa (o app tenta de novo mais tarde). Sem APP_FLOOD: aqui chega também quem joga o dia todo.
  if(mine+bytes>STORAGE_PC_DAY_BYTES)throw new HidraError(429,"rate_limited","Envios demais hoje.");
}
// Pedidos entregues no sinal (comando print/teste-menu/report): o envio "pedido" só passa sem intervalo se houver um.
const asks=new Map();
const ASK_ALLOW={print:2,"teste-menu":12,report:1};
const ASK_KIND={print:"print","teste-menu":"print",report:"report"};
/** O sinal entregou o comando `command` a este PC agora. */
function noteAsk(deviceId,command,now=Date.now()){
  const kind=ASK_KIND[command];
  if(!kind||!deviceId)return;
  const k=deviceId+"|"+kind,prev=asks.get(k);
  const left=(prev&&prev.until>now?prev.left:0)+ASK_ALLOW[command];
  asks.set(k,{until:now+ASK_KEEP_MS,left:Math.min(left,24)});
  if(asks.size>5000)for(const [key,v] of asks)if(v.until<=now)asks.delete(key);
}
/** Gasta um pedido de `kind` (print | report) deste PC. false = o site não pediu (ou já foi usado/venceu). */
function takeAsk(deviceId,kind,now=Date.now()){
  const k=deviceId+"|"+kind,v=asks.get(k);
  if(!v||v.until<=now||v.left<=0){asks.delete(k);return false;}
  if(--v.left<=0)asks.delete(k);
  return true;
}

// ---- prints -----------------------------------------------------------------------------------
function printsDir(){
  return path.join(path.dirname(path.resolve(process.env.DB_PATH||"./data/winnerscup.sqlite")),"hidra","prints");
}
/** POST /api/ac/print. Corpo = JPEG cru. */
function savePrint(device,buffer,{reason="periodico",note="",monitors=0,hidden=0,now=Date.now()}={}){
  if(!Buffer.isBuffer(buffer)||buffer.length<100||buffer.length>PRINT_MAX_BYTES)throw new HidraError(413,"invalid_image","Imagem vazia ou maior que 3 MB.");
  if(buffer[0]!==0xFF||buffer[1]!==0xD8||buffer[2]!==0xFF)throw new HidraError(400,"invalid_image","O print precisa ser JPEG.");
  // JPEG inteiro termina em FF D9 (fim da imagem): lixo que só começa como JPEG é recusado.
  if(buffer[buffer.length-2]!==0xFF||buffer[buffer.length-1]!==0xD9)throw new HidraError(400,"invalid_image","O print precisa ser JPEG.");
  let why=PRINT_REASONS.has(reason)?reason:"periodico";
  // "pedido" sem pedido do site entregue a este PC conta como periódico (com o intervalo mínimo).
  if(why==="pedido"&&!takeAsk(device.id,"print",now))why="periodico";
  const last=store.row("SELECT created_at FROM hidra_prints WHERE device_id=? ORDER BY id DESC LIMIT 1",device.id);
  if(why==="periodico"&&last&&now-last.created_at<PRINT_MIN_GAP_MS)throw new HidraError(429,"rate_limited","Prints muito seguidos.");
  if(why==="achado"){
    const lastAchado=store.row("SELECT created_at FROM hidra_prints WHERE device_id=? AND reason='achado' ORDER BY id DESC LIMIT 1",device.id);
    if(lastAchado&&now-lastAchado.created_at<PRINT_ACHADO_GAP_MS)throw new HidraError(429,"rate_limited","Prints muito seguidos.");
  }
  // Teto por hora para qualquer motivo.
  if(store.row("SELECT COUNT(*) n FROM hidra_prints WHERE device_id=? AND created_at>?",device.id,now-3600000).n>=PRINTS_PER_HOUR){
    flood(device,"prints",now);
    throw new HidraError(429,"rate_limited","Prints demais nesta hora.");
  }
  checkStorage(device,buffer.length,{now});
  const dir=printsDir();
  fs.mkdirSync(dir,{recursive:true});
  const file=`${device.id}-${now}-${crypto.randomBytes(4).toString("hex")}.jpg`;
  // Criptografado no disco quando HIDRA_DATA_KEY existe (src/hidra-crypto.js).
  fs.writeFileSync(path.join(dir,file),require("./hidra-crypto").seal(buffer),{mode:0o600});
  const game=store.row("SELECT game_id FROM hidra_devices WHERE id=?",device.id)?.game_id||null;
  // note: aviso do app sobre a imagem (ex.: "tela-preta" = o jogo não deixou capturar).
  const screens=Number.isInteger(Number(monitors))&&Number(monitors)>=0&&Number(monitors)<=16?Number(monitors):0;
  const hiddenWindows=Number.isInteger(Number(hidden))&&Number(hidden)>0?Math.min(99,Number(hidden)):0;
  const info=store.run("INSERT INTO hidra_prints(device_id,discord_id,file,bytes,reason,game_id,created_at,note,monitors,hidden_windows) VALUES(?,?,?,?,?,?,?,?,?,?)",
    device.id,device.discord_id,file,buffer.length,why,game,now,/^[\w :.-]{1,40}$/.test(String(note))?String(note):"",screens,hiddenWindows);
  // Pedido da staff atendido: limpa o comando.
  if(why==="pedido")store.run("UPDATE hidra_devices SET command=NULL WHERE id=? AND command='print'",device.id);
  return {id:Number(info.lastInsertRowid)};
}
/** Parede de telas: o último print de cada PC ativo (mais recente primeiro). */
// ids: só estas contas, filtradas no SQL antes do LIMIT (Hidra Controle, 16 Dez 2026).
const idsSql=(col,ids)=>ids?` AND ${col} IN (SELECT value FROM json_each(?))`:"";
const idsArg=ids=>ids?[JSON.stringify([...ids].map(String))]:[];
function latestScreens({tournamentId=null,now=Date.now(),ids=null}={}){
  const only=tournamentId?new Set(participants(tournamentId)):null;
  return store.all(`SELECT p.id,p.reason,p.game_id,p.created_at,p.note,p.monitors,p.hidden_windows,d.id device_id,d.discord_id,d.device_name,d.last_seen,d.stopped_at,d.revoked_at,d.command,
        a.display_name,a.username
      FROM hidra_prints p JOIN hidra_devices d ON d.id=p.device_id LEFT JOIN user_accounts a ON a.discord_id=d.discord_id
      WHERE p.id IN (SELECT MAX(id) FROM hidra_prints GROUP BY device_id) AND d.revoked_at IS NULL${idsSql("d.discord_id",ids)}
      ORDER BY p.created_at DESC LIMIT 200`,...idsArg(ids))
    .filter(r=>!only||only.has(String(r.discord_id)))
    .map(r=>({...r,name:r.display_name||r.username||"Jogador",online:isOnline(r,now)}));
}
/** Bytes do print já decifrados (para a staff). null se não existir ou não abrir. */
function readPrint(id){
  const f=printFile(id);
  if(!f)return null;
  try{return {row:f.row,data:require("./hidra-crypto").open(fs.readFileSync(f.full))};}catch(error){console.error("[HIDRA] print:",error.message);return null;}
}
/** Arquivo do print no disco (pode estar criptografado: para ler use readPrint). null se não existir. */
function printFile(id){
  const row=store.row("SELECT * FROM hidra_prints WHERE id=?",Number(id));
  if(!row||!/^[\w.-]+\.jpg$/.test(row.file))return null;
  const full=path.join(printsDir(),row.file);
  return fs.existsSync(full)?{row,full}:null;
}

// ---- área do jogador --------------------------------------------------------------------------
// Conectado = mandou sinal há pouco e não fechou o app (POST /api/ac/sair grava stopped_at).
// O "state" do sinal NÃO decide isso: o app manda "parado" antes da 1ª varredura e segue vivo.
function isOnline(d,now=Date.now()){return Boolean(!d.revoked_at&&d.last_seen&&now-d.last_seen<=ONLINE_MS&&!d.stopped_at);}
function devicesFor(discordId,now=Date.now()){
  return store.all("SELECT id,device_name,app_version,created_at,last_seen,state,game_id,stopped_at FROM hidra_devices WHERE discord_id=? AND revoked_at IS NULL ORDER BY id DESC",String(discordId))
    .map(d=>({...d,online:isOnline(d,now)}));
}
function revokeDevice(discordId,deviceId,{by=discordId,now=Date.now()}={}){
  const r=store.run("UPDATE hidra_devices SET revoked_at=?,revoked_by=? WHERE id=? AND discord_id=? AND revoked_at IS NULL",now,String(by),Number(deviceId),String(discordId));
  if(r.changes)store.audit("hidra.revoked",Number(deviceId),String(by),String(discordId));
  return r.changes>0;
}

// ---- painel da staff --------------------------------------------------------------------------
const SEV_RANK={info:0,low:1,medium:2,high:3};
/** Contas que jogam um campeonato: capitães, jogadores vinculados e membros da guilda inscrita. */
function participants(tournamentId){
  // Número negativo = campeonato de organizador do Hidra Controle (dono, 17 Dez 2026): quem entrou com os códigos dele.
  if(Number(tournamentId)<0)return require("./hidra-painel").membrosSala(-Number(tournamentId));
  const ids=new Set();
  const regs=store.all("SELECT id,captain_discord_id,esports_guild_id FROM registrations WHERE tournament_id=? AND status IN ('pending','confirmed')",Number(tournamentId));
  for(const r of regs){
    if(ID.test(String(r.captain_discord_id)))ids.add(String(r.captain_discord_id));
    for(const p of store.all("SELECT discord_id FROM players WHERE registration_id=? AND discord_id IS NOT NULL",r.id))ids.add(String(p.discord_id));
    if(r.esports_guild_id)for(const m of store.all("SELECT discord_id FROM esports_guild_members WHERE guild_id=?",r.esports_guild_id))ids.add(String(m.discord_id));
  }
  return [...ids];
}
/** Visão "Ao vivo": um item por aparelho ativo, com situação e alertas abertos. */
function liveBoard({tournamentId=null,now=Date.now(),ids=null}={}){
  const only=tournamentId?new Set(participants(tournamentId)):null;
  const rows=store.all(`SELECT d.*,a.display_name,a.username,
      (SELECT COUNT(*) FROM hidra_findings f WHERE f.device_id=d.id AND f.status='open' AND f.severity IN ('medium','high')) open_alerts,
      (SELECT MAX(CASE f.severity WHEN 'high' THEN 3 WHEN 'medium' THEN 2 WHEN 'low' THEN 1 ELSE 0 END) FROM hidra_findings f WHERE f.device_id=d.id AND f.status='open') worst,
      (SELECT id FROM hidra_prints p WHERE p.device_id=d.id ORDER BY p.id DESC LIMIT 1) last_print
    FROM hidra_devices d LEFT JOIN user_accounts a ON a.discord_id=d.discord_id
    WHERE d.revoked_at IS NULL${idsSql("d.discord_id",ids)} ORDER BY d.last_seen DESC NULLS LAST LIMIT 500`,...idsArg(ids));
  const devices=rows.filter(d=>!only||only.has(String(d.discord_id))).map(d=>{
    let services=[];try{services=JSON.parse(d.services_json||"[]");}catch{services=[];}
    const servicesOff=services.filter(s=>!s.running).map(s=>s.name);
    const online=isOnline(d,now);
    // Situação para a staff: fora do ar / fechou o app / alerta / serviços / protegido.
    let status="protegido";
    if(!online)status=d.stopped_at?"fechou":"sem-sinal";
    else if(Number(d.worst)>=2||d.debugger)status="alerta";
    else if(servicesOff.length)status="servicos";
    return {id:d.id,discord_id:d.discord_id,name:d.display_name||d.username||"Jogador",device_name:d.device_name,app_version:d.app_version,
      online,status,last_seen:d.last_seen,game_id:online?d.game_id:null,servicesOff,admin:Boolean(d.admin),debugger:Boolean(d.debugger),
      open_alerts:Number(d.open_alerts||0),last_print:d.last_print||null,command:d.command||null,monitors:Number(d.monitors||0)};
  });
  // Ordem do painel: o que pede atenção primeiro (alerta, serviços, sem sinal), depois protegidos e quem fechou.
  const RANK={alerta:0,servicos:1,"sem-sinal":2,protegido:3,fechou:4};
  devices.sort((x,y)=>(RANK[x.status]-RANK[y.status])||((y.last_seen||0)-(x.last_seen||0)));
  // Quem joga o campeonato mas nunca abriu o Hidra AC aparece também (é o que a staff mais precisa ver).
  const missing=only?[...only].filter(id=>!devices.some(d=>d.discord_id===id)).map(id=>({discord_id:id,name:accountName(id)})):[];
  return {devices,missing};
}
function findings({status="open",discordId=null,limit=200,ids=null}={}){
  const where=[],args=[];
  if(ids){where.push("f.discord_id IN (SELECT value FROM json_each(?))");args.push(...idsArg(ids));}
  if(status!=="all"){where.push("f.status=?");args.push(status);}
  if(discordId){where.push("f.discord_id=?");args.push(String(discordId));}
  if(status==="open"&&!discordId)where.push("f.severity IN ('medium','high')");
  return store.all(`SELECT f.*,a.display_name,a.username,d.device_name FROM hidra_findings f
      LEFT JOIN user_accounts a ON a.discord_id=f.discord_id LEFT JOIN hidra_devices d ON d.id=f.device_id
      ${where.length?"WHERE "+where.join(" AND "):""}
      ORDER BY CASE f.severity WHEN 'high' THEN 0 WHEN 'medium' THEN 1 WHEN 'low' THEN 2 ELSE 3 END,f.last_seen DESC LIMIT ?`,...args,Number(limit))
    .map(f=>({...f,name:f.display_name||f.username||"Jogador"}));
}
function countOpenAlerts(){
  return store.row("SELECT COUNT(*) n FROM hidra_findings WHERE status='open' AND severity IN ('medium','high')").n;
}
function decideFinding(adminId,findingId,action,{note="",now=Date.now()}={}){
  const status={dismiss:"dismissed",confirm:"confirmed",reopen:"open"}[action];
  if(!status)throw new HidraError(400,"invalid_action","Ação inválida.");
  const r=store.run("UPDATE hidra_findings SET status=?,decided_by=?,decided_at=?,note=? WHERE id=?",status,String(adminId),now,clip(note,300),Number(findingId));
  if(!r.changes)throw new HidraError(404,"not_found","Alerta não encontrado.");
  store.audit("hidra.finding."+status,Number(findingId),String(adminId),clip(note,300));
}
function requestCommand(adminId,deviceId,command,{now=Date.now()}={}){
  if(!COMMANDS.includes(command))throw new HidraError(400,"invalid_action","Comando inválido.");
  const r=store.run("UPDATE hidra_devices SET command=? WHERE id=? AND revoked_at IS NULL",command,Number(deviceId));
  if(!r.changes)throw new HidraError(404,"not_found","Aparelho não encontrado.");
  // v1.11: a staff mexendo no PC = ele está sendo analisado (20 min). Cair agora pesa mais.
  extendReview([Number(deviceId)],now+REVIEW_COMMAND_MS,adminId,now);
  store.audit("hidra.command."+command,Number(deviceId),String(adminId),"");
}
/*
 * "Teste de menu" para TODOS (painel de controle, dono 2026-12-04): o mesmo comando "teste-menu" do botão por PC,
 * mandado em laço para cada PC conectado agora. Só com o Hidra System ligado. Não passa por cima de outro comando
 * que o PC ainda não buscou (print, varredura, telagem ou um teste já pedido). Devolve quantos PCs receberam.
 */
function menuTestAll(adminId,{now=Date.now()}={}){
  if(isPaused())throw new HidraError(409,"paused","O Hidra System está desligado. Clique em “Iniciar Hidra System” antes do teste de menu.");
  const rows=store.all("SELECT id,command FROM hidra_devices WHERE revoked_at IS NULL AND stopped_at IS NULL AND last_seen>?",now-ONLINE_MS);
  let sent=0,skipped=0;
  for(const d of rows){
    if(d.command){skipped++;continue;}
    try{requestCommand(adminId,d.id,"teste-menu",{now});sent++;}catch{skipped++;}
  }
  store.audit("hidra.command.teste-menu.todos",null,String(adminId),`${sent} PC(s) receberam · ${skipped} com outro pedido na fila`);
  return {sent,skipped,online:rows.length};
}
/** Bane a conta e as máquinas dela (todas as já pareadas). Reversível em liftBan. */
function ban(adminId,discordId,reason,{now=Date.now()}={}){
  if(!ID.test(String(discordId||"")))throw new HidraError(400,"invalid_account","Conta inválida.");
  const why=clip(reason,200);
  if(why.length<3)throw new HidraError(400,"invalid_reason","Escreva o motivo do banimento.");
  // Conta com PC de teste: bane só a conta (o PC real do dono continua liberado), sem acusar outros PCs nem chamar todos.
  let testAccount=false;try{testAccount=require("./hidra-pc-teste").isTestAccount(discordId,now);}catch{testAccount=false;}
  const machines=testAccount?[]:store.all("SELECT DISTINCT hw_machine,hw_board,hw_disk FROM hidra_devices WHERE discord_id=?",String(discordId));
  store.tx(()=>{
    store.run("INSERT INTO hidra_bans(kind,discord_id,reason,created_by,created_at) VALUES('account',?,?,?,?)",String(discordId),why,String(adminId),now);
    for(const m of machines)store.run("INSERT INTO hidra_bans(kind,discord_id,hw_machine,hw_board,hw_disk,reason,created_by,created_at) VALUES('machine',?,?,?,?,?,?,?)",
      String(discordId),m.hw_machine,m.hw_board,m.hw_disk,why,String(adminId),now);
  });
  store.audit("hidra.ban",null,String(adminId),String(discordId)+": "+why+(testAccount?" (PC de teste)":""));
  if(testAccount)return 0;
  // Frente 3: PCs de outras contas com alguma peça igual aos do banido viram alerta.
  try{require("./hidra-memoria").afterBan(discordId,{now});}catch(error){console.error("[HIDRA] memória (banimento):",error.message);}
  // v1.11: depois de um banimento todo mundo é chamado ao Discord (aviso v1.10) — é a hora de quem tem cheat puxar
  // o cabo/limpar. Todos os outros PCs conectados ficam em análise por 15 min.
  try{
    const online=store.all("SELECT id FROM hidra_devices WHERE revoked_at IS NULL AND stopped_at IS NULL AND last_seen>? AND discord_id<>?",
      now-ONLINE_MS,String(discordId)).map(r=>r.id);
    extendReview(online,now+REVIEW_BAN_MS,"banimento",now);
  }catch(error){console.error("[HIDRA] análise depois do banimento:",error.message);}
  return machines.length;
}
/** Tira o banimento da conta e das máquinas ligadas a ela. */
function liftBan(adminId,discordId,{now=Date.now()}={}){
  if(!ID.test(String(discordId||"")))throw new HidraError(400,"invalid_account","Conta inválida.");
  const r=store.run("UPDATE hidra_bans SET lifted_by=?,lifted_at=? WHERE lifted_at IS NULL AND discord_id=?",String(adminId),now,String(discordId));
  store.audit("hidra.unban",null,String(adminId),String(discordId));
  return r.changes;
}
function bans(){
  return store.all(`SELECT b.*,a.display_name,a.username FROM hidra_bans b LEFT JOIN user_accounts a ON a.discord_id=b.discord_id
    WHERE b.lifted_at IS NULL AND b.kind='account' ORDER BY b.id DESC LIMIT 200`).map(b=>({...b,name:b.display_name||b.username||"Jogador"}));
}
function playerDetail(discordId,now=Date.now()){
  const devices=store.all("SELECT * FROM hidra_devices WHERE discord_id=? ORDER BY id DESC LIMIT 20",String(discordId)).map(d=>{
    let services=[];try{services=JSON.parse(d.services_json||"[]");}catch{services=[];}
    return {...d,services,online:isOnline(d,now)};
  });
  const prints=store.all("SELECT id,reason,game_id,created_at,bytes,note,monitors,hidden_windows FROM hidra_prints WHERE discord_id=? ORDER BY id DESC LIMIT 60",String(discordId));
  return {discord_id:String(discordId),name:accountName(discordId),devices,prints,findings:findings({status:"all",discordId,limit:300}),
    ban:activeBan({discordId}),review:reviewOf(discordId,now)};
}

// ---- limpeza ----------------------------------------------------------------------------------
/** Prints com mais de 7 dias e códigos vencidos saem. Chamado de hora em hora pelo servidor. */
// Auditoria do Hidra zera todo dia à meia-noite de Brasília (dono, 2026-12-03). Chamado a cada minuto pelo servidor.
// Só eventos hidra.*: pagamentos e pontuação ficam. Brasília = UTC-3 (sem horário de verão desde 2019).
const DAY_MS=24*60*60*1000,BRT_MS=3*60*60*1000;
const lastMidnightBrt=now=>Math.floor((now-BRT_MS)/DAY_MS)*DAY_MS+BRT_MS;
// Faixa event>='hidra.' AND event<'hidra/' ('/' vem logo depois de '.') = "começa com hidra.", e usa o índice
// audit_logs_event_time (LIKE não usa). Todo evento do Hidra é gravado em minúsculas (teste em opt-servidor.test.js).
function auditMidnight(now=Date.now()){
  return Number(store.run("DELETE FROM audit_logs WHERE event>='hidra.' AND event<'hidra/' AND created_at<?",
    new Date(lastMidnightBrt(now)).toISOString().slice(0,19).replace("T"," ")).changes||0);
}
// v1.19 (revisao 2026-12-06): a data de compilacao que o app informou ('app') nao fica para sempre: sai quando o
// arquivo nao e mais visto em nenhum PC (retencao de 60 dias e os "Limpar").
const PE_APP_ORPHANS="DELETE FROM hidra_pe_stamps WHERE source='app' AND sha256 NOT IN (SELECT sha256 FROM hidra_file_sightings)";
const BANNED_IDS="SELECT discord_id FROM hidra_bans WHERE kind='account' AND lifted_at IS NULL AND discord_id IS NOT NULL";
function purgeOld(now=Date.now()){
  // Fase 1: prints, telagens e alertas de conta banida não vencem enquanto o ban estiver ativo (são a prova).
  const old=store.all(`SELECT id,file FROM hidra_prints WHERE created_at<? AND discord_id NOT IN (${BANNED_IDS})`,now-PRINT_KEEP_MS);
  // Uma transação para o lote (uma gravação em disco, não uma por print). Se cair no meio, as linhas voltam com
  // alguns arquivos já apagados: printFile/readPrint devolvem null e a próxima limpeza apaga as linhas.
  store.tx(()=>{
    for(const p of old){
      if(/^[\w.-]+\.jpg$/.test(p.file))try{fs.unlinkSync(path.join(printsDir(),p.file));}catch{/* já apagado */}
      store.run("DELETE FROM hidra_prints WHERE id=?",p.id);
    }
  });
  store.run("DELETE FROM hidra_pair_codes WHERE expires_at<?",now-86400000);
  store.run("DELETE FROM hidra_settings WHERE key LIKE 'menu-probe:%' AND updated_at<?",now-86400000);
  try{require("./hidra-pc-teste").purgeExpired(now);}catch(error){console.error("[HIDRA] PC de teste:",error.message);}
  // O banco não cresce para sempre: avisos informativos/leves saem em 7 dias; médios e graves em 60 dias.
  // Alerta CONFIRMADO pela staff nunca sai sozinho (é a prova de um banimento).
  store.run(`DELETE FROM hidra_findings WHERE status!='confirmed' AND severity IN ('info','low') AND last_seen<? AND discord_id NOT IN (${BANNED_IDS})`,now-FINDINGS_KEEP_LOW_MS);
  store.run(`DELETE FROM hidra_findings WHERE status!='confirmed' AND last_seen<? AND discord_id NOT IN (${BANNED_IDS})`,now-FINDINGS_KEEP_MS);
  try{store.run("DELETE FROM hidra_rule_hits WHERE fired_at<?",now-FINDINGS_KEEP_LOW_MS);}catch{/* sem regras */}
  // Arquivos vistos há mais de 60 dias saem (os marcados como cheat continuam em hidra_signatures).
  store.run("DELETE FROM hidra_file_sightings WHERE last_seen<?",now-FINDINGS_KEEP_MS);
  store.run("DELETE FROM hidra_files WHERE sha256 NOT IN (SELECT sha256 FROM hidra_file_sightings)");
  store.run(PE_APP_ORPHANS);
  // Cofre de cheats: arquivo não marcado como cheat sai em 30 dias (o marcado fica: é o banco de cheats).
  try{require("./hidra-cofre").purge(now);}catch(error){console.error("[HIDRA] cofre:",error.message);}
  auditMidnight(now);
  return old.length;
}

module.exports={HidraError,trustedPath,POLICY,policy,normalizeCode,versionAtLeast,createPairCode,codeUnlocksDownload,pair,authDevice,heartbeat,stop,addFindings,
  savePrint,printFile,readPrint,printsDir,accountName,devicesFor,revokeDevice,participants,liveBoard,findings,countOpenAlerts,decideFinding,requestCommand,menuTestAll,
  ban,liftBan,bans,activeBan,playerDetail,purgeOld,auditMidnight,lastMidnightBrt,isOnline,setNotifier,discordFail,discordDigest,NEVER_TRUSTED,MATCH_CODES,allGames,customGames,forgetCustomGames,gameNameOf,GAME_ID,isPaused,setPaused,pausedInfo,wipeCollected,wipePlayer,watchdog,officialBuilds,rememberBuilds,securityChecks,players,cleanPc,latestScreens,ONLINE_MS,PRINT_MAX_BYTES,
  startReview,stopReview,autoReview,AUTO_REVIEW_BY,reviewOf,inReview,scriptedShutdown,REVIEW_MS,REVIEW_COMMAND_MS,REVIEW_BAN_MS,JOURNAL_APP_VERSION,
  checkStorage,noteAsk,takeAsk,STORAGE_PC_DAY_BYTES};
