"use strict";
/*
 * Hidra AC — "falta um arquivo" (dono, 2027-01-02). Muito cheat em .NET vem em duas partes: o .exe só abre o programa
 * e o código de verdade fica num .dll ao lado. Foi assim com o Vênus Assist: veio o .exe e o .dll ficou para trás.
 * O abridor do .NET (apphost) guarda dentro dele o nome desse .dll num espaço fixo de 1024 bytes (UTF-8, resto zerado).
 * Módulo puro: só lê bytes, nunca executa nada.
 */
// Assinatura do pacote do .NET. Os 8 bytes antes dela dizem onde começa o pacote: 0 = o .dll está fora do .exe.
const BUNDLE=Buffer.from("8b1202b96a612038727b930214d7a03213f5b9e6efae3318ee3b2dce24b36aae","hex");
const DLL_END=Buffer.from(".dll\0","latin1");
const SLOT=1000; // nome + zeros: nomes da tabela de importação nunca têm tanto espaço vazio depois
const MAX_NAME=260;

/** Nome do .dll de que o .exe depende e que não está dentro dele, ou null. */
function dllQueFalta(data){
  if(!Buffer.isBuffer(data)||data.length<1024||data[0]!==0x4d||data[1]!==0x5a)return null;
  const mark=data.indexOf(BUNDLE);
  if(mark<8||data.readBigInt64LE(mark-8)!==0n)return null;
  for(let at=data.indexOf(DLL_END);at>=0;at=data.indexOf(DLL_END,at+DLL_END.length)){
    const end=at+4,low=Math.max(0,end-MAX_NAME*3);
    let start=at;while(start>low&&data[start-1]!==0)start--;
    let stop=end;while(stop<data.length&&stop-start<SLOT&&data[stop]===0)stop++;
    if(stop-start<SLOT)continue;
    const text=data.toString("utf8",start,end);
    const name=text.split(/[\\/]/).pop();
    if(name.length<5||name.length>MAX_NAME||/[\u0000-\u001f\u007f\ufffd<>:"|?*]/.test(text))continue;
    return name;
  }
  return null;
}
module.exports={dllQueFalta};
