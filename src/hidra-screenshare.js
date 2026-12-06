"use strict";
/*
 * Hidra AC — nomes de cheat vindos do ScreenShare-Signatures (github.com/Catusse2k/ScreenShare-Signatures),
 * usado com consentimento do autor (dono, 2026-12-06: "de tudo para alimentar nosso cofre").
 * Lista CURADA à mão: só as regras de confiança alta e pouco falso positivo. Ficaram de fora palavras soltas
 * ("Stand", "Nexus", "XIM", "FPGA", "Reach"...), APIs do Windows que programa normal também usa, e drivers de
 * fabricante (MSI Afterburner, CPU-Z, Gigabyte etc. usam vários; esses o LOLDrivers já cobre por impressão digital).
 * O app compara por trecho contido (processo, janela, driver, módulo, aparelho) e palavra inteira (nome de arquivo);
 * "strings" = texto procurado dentro de programas sem assinatura (Downloads, Área de Trabalho, Temp).
 * Nada aqui bane sozinho: é alerta para a staff. Repetidos com a lista fixa são ignorados em hidra-assinaturas.js.
 */
const S="ScreenShare-Signatures";
const sig=(match,label,severity)=>({match,label:`${label} (${S})`,severity});

module.exports=Object.freeze({
  fonte:"github.com/Catusse2k/ScreenShare-Signatures (com consentimento do autor)",
  signatures:{
    processes:[
      // Leitura de memória por placa DMA (segundo PC)
      sig("pcileech","PCILeech (cheat por placa DMA)","high"),sig("leechagent","LeechAgent (cheat por placa DMA)","high"),
      sig("memprocfs","MemProcFS (leitura de memória por DMA)","high"),
      // Carregadores de driver / desligar proteção do Windows
      sig("drvmap","drvmap (carrega driver sem assinatura)","high"),sig("dsefix","DSEFix (desliga a checagem de driver)","high"),
      sig("byepg","ByePg (desliga a proteção do kernel)","high"),sig("efiguard","EfiGuard (desliga proteções no boot)","high"),
      sig("hyperhide","HyperHide (esconde depurador)","high"),sig("hyperdbg","HyperDbg (depurador por hipervisor)","medium"),
      // Troca de HWID / fugir de ban
      sig("hwid_spoofer","Spoofer de HWID","high"),sig("hwid changer","Troca de HWID","high"),sig("unbantool","Ferramenta de desbanir","high"),
      sig("trace cleaner","Limpador de rastros de ban","high"),
      // FiveM
      sig("luaexecutor","Executor de Lua (FiveM)","high"),sig("resourcedumper","Dumper de recursos (FiveM)","high"),
      sig("serverdumper","Dumper de servidor (FiveM)","high"),sig("ac_bypass","Bypass de anti-cheat","high"),
      sig("anticheat_bypass","Bypass de anti-cheat","high"),sig("redengine","RedEngine (cheat de FiveM)","high"),
      sig("eulencheats","Eulen (cheat de FiveM)","high"),sig("hammafia","HamMafia (cheat de FiveM)","high"),
      // Minecraft (clientes de cheat conhecidos)
      sig("liquidbounce","LiquidBounce (cliente de cheat)","high"),sig("meteor-client","Meteor Client (cliente de cheat)","high"),
      sig("rusherhack","RusherHack (cliente de cheat)","high"),sig("bleachhack","BleachHack (cliente de cheat)","high"),
      sig("thunderhack","ThunderHack (cliente de cheat)","high"),
      // Autoclicker
      sig("op auto clicker","OP Auto Clicker (macro)","medium"),sig("gs auto clicker","GS Auto Clicker (macro)","medium"),
      sig("speed autoclicker","Speed AutoClicker (macro)","medium"),sig("tinytask","TinyTask (macro)","medium"),
    ],
    windows:[
      sig("kdmapper","kdmapper (carrega driver)","high"),sig("liquidbounce","LiquidBounce (cliente de cheat)","high"),
      sig("hwid spoofer","Spoofer de HWID","high"),
    ],
    drivers:[
      sig("kprocesshacker","Driver do Process Hacker","low"),sig("efiguarddxe","EfiGuard (boot)","high"),
      sig("mhyprot2","mhyprot2 (driver usado para matar anti-cheat)","high"),sig("mhyprot3","mhyprot3 (driver usado para matar anti-cheat)","high"),
    ],
    modules:[
      sig("leechcore","LeechCore (cheat por placa DMA)","high"),sig("kmboxnet","KMBox Net (mouse/teclado por hardware)","high"),
      sig("kmbox.dll","KMBox (mouse/teclado por hardware)","high"),sig("dmalibrary","Biblioteca de cheat DMA","high"),
    ],
    devices:[
      sig("VEN_10EE&DEV_7011","Placa FPGA Xilinx (padrão de placa DMA)","medium"),
      sig("VEN_10EE&DEV_7021","Placa FPGA Xilinx (padrão de placa DMA)","medium"),
      sig("VEN_10EE&DEV_7024","Placa FPGA Xilinx (padrão de placa DMA)","medium"),
      sig("VID_0403&PID_601E","Ponte USB FT600 (usada por placa DMA)","medium"),
      sig("VID_0403&PID_601F","Ponte USB FT601 (usada por placa DMA)","medium"),
      sig("MAKCU","MAKCU (mouse por hardware)","high"),sig("Strike Pack","Strike Pack (macro no controle)","high"),
      sig("Screamer","Placa DMA Screamer","high"),sig("LambdaConcept","Placa DMA LambdaConcept","high"),
      sig("Captain DMA","Placa Captain DMA","high"),sig("Enigma X1","Placa DMA Enigma X1","high"),
    ],
    strings:[
      sig("VMMDLL_Initialize","Código de cheat DMA (MemProcFS)","high"),sig("VMMDLL_MemRead","Código de cheat DMA (MemProcFS)","high"),
      sig("VMMDLL_Scatter_Initialize","Código de cheat DMA (MemProcFS)","high"),sig("VMMDLL_PidGetFromName","Código de cheat DMA (MemProcFS)","high"),
      sig("VMMDLL_ProcessGetModuleBase","Código de cheat DMA (MemProcFS)","high"),
      sig("kmNet_init","Código de KMBox Net (mouse por hardware)","high"),sig("kmNet_mouse_move","Código de KMBox Net (mouse por hardware)","high"),
    ],
    file_names:[
      sig("pcileech","PCILeech (cheat por placa DMA)","high"),sig("memprocfs","MemProcFS (leitura de memória por DMA)","high"),
      sig("kdmapper","kdmapper (carrega driver)","high"),sig("dsefix","DSEFix","high"),sig("efiguard","EfiGuard","high"),
      sig("hyperhide","HyperHide","high"),sig("kmbox","KMBox (mouse por hardware)","high"),sig("makcu","MAKCU (mouse por hardware)","high"),
      sig("hwid spoofer","Spoofer de HWID","high"),sig("unban tool","Ferramenta de desbanir","high"),sig("unbantool","Ferramenta de desbanir","high"),
      sig("trace cleaner","Limpador de rastros de ban","high"),sig("liquidbounce","LiquidBounce","high"),sig("meteor client","Meteor Client","high"),
      sig("rusherhack","RusherHack","high"),sig("redengine","RedEngine (FiveM)","high"),sig("hammafia","HamMafia (FiveM)","high"),
      sig("eulen","Eulen (FiveM)","medium"),sig("susano","Susano (FiveM)","medium"),
    ],
  },
});
