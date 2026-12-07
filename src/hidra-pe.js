"use strict";
/*
 * Hidra AC - data de compilacao do executavel (TimeDateStamp do cabecalho COFF/PE). Modulo puro, sem banco.
 * Protocolo v1.19 (app 1.17.0). Uso: o cofre le a data do proprio arquivo guardado (bytes conferidos pelo SHA-256)
 * e a politica manda aos apps as datas das "familias" (cheats marcados pela staff). E PISTA, nunca prova:
 *  - builds reproduziveis (.NET/Rust/Go deterministico) guardam um hash no lugar da data: entrada REPRO (tipo 16)
 *    no diretorio de debug -> descartado;
 *  - assembly .NET (diretorio CLR) e o apphost do .NET repetem a mesma data em todo app da mesma versao -> descartado;
 *    o apphost.exe/singlefilehost.exe e nativo (sem diretorio CLR): reconhecido pela assinatura do bundle ou pelas
 *    strings "hostfxr"/"DOTNET_ROOT" (ASCII ou UTF-16) -> "managed" tambem (revisao 2026-12-06: antes so a DENY do
 *    8.0.33 cobria; um cheat em C# feito com outra versao do SDK virava "familia" de todo app .NET daquela versao);
 *  - pela mesma razao, executavel empacotado por PyInstaller (cookie "MEI" 0C 0B 0A 0B 0E) ou AutoIt ("AU3!EA06")
 *    tem a data do stub do empacotador, igual em todo programa da versao -> "managed" (stub comum);
 *  - 0, 0xFFFFFFFF, 0x2A425E19 (Delphi), antes de 2005 e no futuro -> descartados.
 * A lista DENY tem de ser a mesma do app (src/HidraAC). As datas do apphost/singlefilehost vieram dos packs do SDK
 * (Microsoft.NETCore.App.Host.win-x64/x86/arm64 8.0.33): o site tambem marca como comum a data vista em arquivos
 * assinados de 2 ou mais contas, o que cobre as outras versoes.
 */

const MIN_TS=1104537600;           // 2005-01-01T00:00:00Z
const MAX_FUTURE_S=2*86400;        // ate 2 dias no futuro (relogio do PC do autor)
const DENY=Object.freeze(new Set([
  0,0xFFFFFFFF,0x2A425E19,
  // .NET 8.0.33 apphost.exe / singlefilehost.exe (x64, x86, arm64)
  0x6ada71a9,0x6ada6f8e,0x6ada712a,0x6ada6eff,0x6ada6ff1,0x6ada6d34
]));
const MACHINES=Object.freeze({332:"x86",34404:"x64",43620:"arm64",452:"arm"});
const DEBUG_TYPE_REPRO=16;
const MAX_DEBUG_ENTRIES=32;
// Marcas de "stub comum" (a data do cabecalho e a do host/empacotador, nao a do programa). Bytes fixos, sem regex.
const utf16=t=>Buffer.from(t,"utf16le");
const STUB_MARKS=Object.freeze([
  // assinatura de 32 bytes do bundle do .NET (apphost/singlefilehost)
  Buffer.from("8b1202b96a612038727b930214d7a03213f5b9e6efae3318ee3b2dce24b36aae","hex"),
  Buffer.from("hostfxr","latin1"),utf16("hostfxr"),
  Buffer.from("DOTNET_ROOT","latin1"),utf16("DOTNET_ROOT"),
  Buffer.from([0x4d,0x45,0x49,0x0c,0x0b,0x0a,0x0b,0x0e]), // PyInstaller
  Buffer.from("AU3!EA06","latin1"),Buffer.from("AU3!EA05","latin1"), // AutoIt (script compilado)
  // Mesmas marcas do app (PeStamp.StubMarkers): AutoHotkey, NSIS, Inno Setup, SFX de 7-Zip/WinRAR e Electron.
  Buffer.from(">AUTOHOTKEY SCRIPT<","latin1"),utf16(">AUTOHOTKEY SCRIPT<"),
  Buffer.from("NullsoftInst","latin1"),
  Buffer.from("rDlPtS","latin1"),Buffer.from("InnoSetupLdrWindow","latin1"),utf16("InnoSetupLdrWindow"),
  Buffer.from([0x37,0x7a,0xbc,0xaf,0x27,0x1c]),          // 7z (SFX)
  Buffer.from([0x52,0x61,0x72,0x21,0x1a,0x07]),          // Rar! (SFX)
  Buffer.from("electron.asar","latin1")
]);
/** Data "comum": na DENY ou com os 16 bits de baixo zerados (o SDK do .NET grava o apphost assim, ex. 0x6ADA0000).
 *  Mesma regra do app (PeStampRules.IsCommon). */
const isCommonTs=ts=>DENY.has(ts)||(ts&0xffff)===0;
/** O executavel e um host/stub compartilhado (apphost do .NET, PyInstaller, AutoIt)? Procura no arquivo todo. */
const isSharedStub=buf=>Buffer.isBuffer(buf)&&STUB_MARKS.some(m=>buf.indexOf(m)>=0);

/** Converte um RVA em posicao no arquivo, pela tabela de secoes. -1 se nao cai em nenhuma secao. */
function rvaToOffset(buf,secStart,nSec,rva){
  for(let i=0;i<nSec;i++){
    const s=secStart+i*40;
    if(s+40>buf.length)return -1;
    const vsize=buf.readUInt32LE(s+8),va=buf.readUInt32LE(s+12),rawSize=buf.readUInt32LE(s+16),raw=buf.readUInt32LE(s+20);
    const span=Math.max(vsize,rawSize);
    if(rva>=va&&rva<va+span){
      const off=raw+(rva-va);
      return off<raw+rawSize?off:-1;
    }
  }
  return -1;
}

/**
 * {ts, machine, repro, managed} de um executavel PE, ou null se nao e PE. Confere MZ, e_lfanew e "PE\0\0";
 * le Machine e TimeDateStamp do COFF; magic PE32/PE32+; diretorio 6 (debug) com entrada tipo 16 = repro;
 * diretorio 14 (CLR) = managed. Buffer cortado no meio do debug: repro fica false (o cofre tem o arquivo inteiro).
 */
function peStamp(buf){
  if(!Buffer.isBuffer(buf)||buf.length<64)return null;
  if(buf[0]!==0x4d||buf[1]!==0x5a)return null;
  const e=buf.readUInt32LE(0x3c);
  if(e<4||e>0x10000000||e+24>buf.length)return null;
  if(buf.readUInt32LE(e)!==0x00004550)return null;
  const machine=buf.readUInt16LE(e+4),nSec=buf.readUInt16LE(e+6),ts=buf.readUInt32LE(e+8),optSize=buf.readUInt16LE(e+20);
  const opt=e+24;
  if(opt+2>buf.length)return null;
  const magic=buf.readUInt16LE(opt);
  if(magic!==0x10b&&magic!==0x20b)return null;
  const plus=magic===0x20b;
  const countAt=opt+(plus?108:92),dirs=opt+(plus?112:96);
  let repro=false,managed=false;
  const nDirs=countAt+4<=buf.length?Math.min(16,buf.readUInt32LE(countAt)):0;
  const dir=i=>{
    const at=dirs+i*8;
    if(i>=nDirs||at+8>buf.length||at+8>opt+optSize)return null;
    return {rva:buf.readUInt32LE(at),size:buf.readUInt32LE(at+4)};
  };
  const clr=dir(14);
  if(clr&&clr.rva&&clr.size)managed=true;
  else if(isSharedStub(buf))managed=true;
  const dbg=dir(6);
  if(dbg&&dbg.rva&&dbg.size){
    const off=rvaToOffset(buf,opt+optSize,Math.min(nSec,96),dbg.rva);
    if(off>=0){
      const n=Math.min(MAX_DEBUG_ENTRIES,Math.floor(dbg.size/28));
      for(let i=0;i<n;i++){
        const at=off+i*28;
        if(at+28>buf.length)break;
        if(buf.readUInt32LE(at+12)===DEBUG_TYPE_REPRO){repro=true;break;}
      }
    }
  }
  return {ts,machine,repro,managed};
}

/** A data serve para comparar familia? (2005 <= ts <= agora+2 d, fora da DENY, sem REPRO, nao .NET). */
function usable(info,now=Date.now()){
  if(!info)return false;
  const ts=Number(info.ts);
  if(!Number.isInteger(ts)||ts<MIN_TS||ts>Math.floor(now/1000)+MAX_FUTURE_S)return false;
  if(isCommonTs(ts))return false;
  return !info.repro&&!info.managed;
}

/** "2026-11-30T21:14:05Z" */
const iso=ts=>Number.isInteger(Number(ts))&&Number(ts)>0?new Date(Number(ts)*1000).toISOString().replace(/\.\d{3}Z$/,"Z"):"";

/** Por que a data NAO serve (texto honesto para a tela), ou "" se serve. ts 0 = o cofre leu e nao era executavel. */
function whyUnusable(info,now=Date.now()){
  const ts=info?Number(info.ts):0;
  if(!Number.isInteger(ts)||ts<=0)return "sem data (n\u00e3o \u00e9 execut\u00e1vel)";
  if(isCommonTs(ts)||ts<MIN_TS)return "data padr\u00e3o do compilador (n\u00e3o serve para comparar)";
  if(ts>Math.floor(now/1000)+MAX_FUTURE_S)return "data no futuro (rel\u00f3gio errado no PC de quem compilou)";
  if(info.repro)return "build reproduz\u00edvel: a data \u00e9 um hash";
  if(info.managed)return ".NET ou empacotado: a data se repete em todo programa da mesma vers\u00e3o";
  return "";
}

module.exports={peStamp,usable,whyUnusable,isSharedStub,isCommonTs,iso,DENY,MIN_TS,MACHINES};
