"use strict";
/*
 * Abas do Meu perfil (dono, 2026-12-06): Visão geral · Missões · Aparência · Configurações.
 * O número vermelho em Missões conta as missões prontas para resgatar.
 */
const {html:h}=require("../../src/security");

const ABAS=[["geral","Visão geral","/minha-conta"],["missoes","Missões","/minha-conta/missoes"],["aparencia","Aparência","/minha-conta/aparencia"],["config","Configurações","/minha-conta/configuracoes"]];

function profileTabs(ativa,{prontas=0}={}){
  return `<nav class="bh-pt" aria-label="Meu perfil">${ABAS.map(([id,t,href])=>`<a class="bh-pt-a" href="${href}"${id===ativa?' aria-current="page"':""}>${h(t)}${id==="missoes"&&prontas>0?`<span class="bh-pt-n" aria-label="${prontas} para resgatar">${prontas}</span>`:""}</a>`).join("")}</nav>`;
}
/** Quantas missões estão prontas (0 se der qualquer problema: as abas nunca quebram a página). */
function prontasDe(discordId){
  try{const p=require("../../src/missions").painel(discordId);return p?p.prontas:0;}catch{return 0;}
}
module.exports={profileTabs,prontasDe};
