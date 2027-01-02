"use strict";
// Apoio dos testes: para sacar, doar o saldo ou alugar jogador a conta precisa de CPF e senha de saque (dono, 29 Dez 2026).
const SENHA="482913";
let n=0;
/** CPF válido e diferente a cada chamada (um CPF por conta). */
function cpf(){
  const base=String(123456000+(++n)).split("").map(Number);
  const dv=d=>{let s=0;for(let i=0;i<d.length;i++)s+=d[i]*(d.length+1-i);const r=(s*10)%11;return r===10?0:r;};
  const a=dv(base),b=dv([...base,a]);
  return base.join("")+a+b;
}
/** Cadastra CPF e senha na conta e devolve o CPF. */
function comSenha(id,doc=cpf()){require("../src/senha-saque").cadastrar(id,{cpf:doc,senha:SENHA,repetir:SENHA});return String(doc).replace(/\D/g,"");}
module.exports={SENHA,cpf,comSenha};
