"use strict";
// Executavel PE sintetico para os testes da data de compilacao (Hidra v1.19). Nao e teste (nao termina em .test.js).
const crypto=require("node:crypto");
/**
 * PE sintetico: MZ, e_lfanew=0x80, "PE\0\0", COFF, opcional PE32 ou PE32+, 16 diretorios, 1 secao (.text em 0x200).
 * debug: entrada no diretorio 6 (tipo 16 = REPRO, senao 2 = CODEVIEW). clr: diretorio 14 preenchido (.NET).
 * extra: bytes gravados depois do lixo aleatorio do fim (ex.: assinatura do bundle do apphost do .NET).
 */
function makePe({ts=1733412345,machine=0x8664,plus=true,repro=false,debug=true,clr=false,tail=64,extra=null}={}){
  const more=extra?Buffer.from(extra):Buffer.alloc(0);
  const buf=Buffer.alloc(0x400+tail+more.length);
  crypto.randomBytes(tail).copy(buf,0x400);
  more.copy(buf,0x400+tail);
  buf.write("MZ",0,"latin1");
  buf.writeUInt32LE(0x80,0x3c);
  const e=0x80;
  buf.writeUInt32LE(0x00004550,e);
  buf.writeUInt16LE(machine,e+4);
  buf.writeUInt16LE(1,e+6);
  buf.writeUInt32LE(ts>>>0,e+8);
  const optSize=plus?240:224;
  buf.writeUInt16LE(optSize,e+20);
  const opt=e+24;
  buf.writeUInt16LE(plus?0x20b:0x10b,opt);
  buf.writeUInt32LE(16,opt+(plus?108:92));
  const dirs=opt+(plus?112:96);
  if(debug){buf.writeUInt32LE(0x1000,dirs+6*8);buf.writeUInt32LE(28,dirs+6*8+4);}
  if(clr){buf.writeUInt32LE(0x1100,dirs+14*8);buf.writeUInt32LE(72,dirs+14*8+4);}
  const sec=opt+optSize;
  buf.write(".text",sec,"latin1");
  buf.writeUInt32LE(0x1000,sec+8);buf.writeUInt32LE(0x1000,sec+12);buf.writeUInt32LE(0x200,sec+16);buf.writeUInt32LE(0x200,sec+20);
  buf.writeUInt32LE(repro?16:2,0x200+12);
  return buf;
}
/** apphost.exe/singlefilehost.exe sintetico: PE nativo (sem diretorio CLR) com a assinatura do bundle do .NET. */
const BUNDLE_SIG=Buffer.from("8b1202b96a612038727b930214d7a03213f5b9e6efae3318ee3b2dce24b36aae","hex");
const makeAppHost=(opts={})=>makePe({...opts,extra:Buffer.concat([Buffer.alloc(8),BUNDLE_SIG,Buffer.from("hostfxr.dll","utf16le")])});
module.exports={makePe,makeAppHost,BUNDLE_SIG};
