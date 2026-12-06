"use strict";
/*
 * Hidra AC — aba Arquivos na página do jogador (dono, 2026-12-06: "uma área de Arquivos ali do lado de Discord, para
 * arquivos suspeitos encontrados, e um botão de enviar para análise no VirusTotal... precisamos de algo prático, muito
 * botão atrapalha").
 *
 * Suspeito = sem assinatura digital, ou já conhecido (assinatura/LOLDrivers), ou acusado no VirusTotal.
 * Um botão por arquivo, conforme a situação:
 *   - ainda não analisado  -> "Enviar para análise" (só a impressão digital vai ao VirusTotal);
 *   - acusado (5+)         -> "Hacker confirmado" (o resto já é automático: alerta em todo PC e o cofre pede o arquivo);
 *   - o resto              -> só o resultado.
 * A lista completa (com os botões antigos) fica recolhida embaixo.
 */
const c=require("./index");
const {html:h,fmtDayTime}=require("../../src/security");
const ass=require("../../src/hidra-assinaturas");
const vt=require("../../src/hidra-virustotal");

const kit=()=>require("./admin");
const when=ms=>ms?fmtDayTime(new Date(Number(ms)).toISOString())||"—":"—";
const WHERE={process:"aberto",driver:"driver",module:"dentro do jogo",downloads:"Downloads",desktop:"Área de Trabalho",temp:"Temp"};

function suspects(discordId){
  return ass.filesFor(discordId).map(f=>({...f,vt:vt.resultOf(f.sha256),lol:require("../../src/hidra-loldrivers").lookup(f.sha256)}))
    .filter(f=>!f.signer||f.signature_id||f.lol||(f.vt&&f.vt.malicious>0));
}
const count=discordId=>{try{return suspects(discordId).length;}catch{return 0;}};

function form(session,action,fields,label,variant,back){
  return `<form method="post" action="${h(action)}" class="bh-hd-inline">${kit().csrf(session)}<input type="hidden" name="voltar" value="${h(back)}">`
    +Object.entries(fields).map(([k,v])=>`<input type="hidden" name="${h(k)}" value="${h(v)}">`).join("")
    +c.button({label,variant,type:"submit",size:"sm"})+"</form>";
}

/** Anel com a porcentagem de antivírus que acusaram (SVG, sem script). */
function ring(pct){
  const r=26,len=2*Math.PI*r,on=Math.max(0,Math.min(1,pct/100))*len;
  return `<svg class="bh-hd-vt-ring" viewBox="0 0 64 64" width="64" height="64" role="img" aria-label="${pct}% acusaram">
    <circle cx="32" cy="32" r="${r}" fill="none" stroke="rgba(255,255,255,.1)" stroke-width="7"/>
    <circle cx="32" cy="32" r="${r}" fill="none" stroke="currentColor" stroke-width="7" stroke-linecap="round"
      stroke-dasharray="${on.toFixed(1)} ${len.toFixed(1)}" transform="rotate(-90 32 32)"/>
    <text x="32" y="37" text-anchor="middle" font-size="14" font-weight="700" fill="currentColor">${pct}%</text></svg>`;
}

function card(session,f,back){
  const v=f.vt;
  const bank=f.auto_ban?"Hacker confirmado":f.signature_id?"Marcado como cheat":f.lol?(f.lol.malicious?"Driver malicioso (LOLDrivers)":"Driver vulnerável (LOLDrivers)"):"Desconhecido";
  let vtText="Não analisado",big="",action="",sevAttr="";
  if(v?.status==="fila")vtText=`Na fila (posição ${v.pos}) · atualize a página em ${Math.max(1,Math.ceil(v.pos*16/60))} min`;
  else if(v?.status==="nao_achou")vtText="Nunca visto pelo VirusTotal (arquivo raro: vale pedir o arquivo ao cofre)";
  else if(v?.status==="ok"){
    const pct=v.total?Math.round(v.malicious*100/v.total):0;
    vtText=v.malicious?`${v.malicious} de ${v.total} antivírus acusam`:`Nenhum dos ${v.total} antivírus acusa`;
    sevAttr=v.malicious>=vt.MIN_HIGH?"high":v.malicious>=vt.MIN_ALERT?"medium":v.malicious?"low":"";
    big=`<div class="bh-hd-vt-score"><div><b>${v.malicious}/${v.total}</b><small>antivírus acusaram · ${h(when(v.checked_at))}</small></div>${ring(pct)}</div>`
      +(v.engines.length?`<ul class="bh-hd-vt-engines">${v.engines.map(([e,r])=>`<li><span>${h(e)}</span><span>${h(r)}</span></li>`).join("")}</ul>`:"");
  }
  const recommended=f.auto_ban?"Nada: bane sozinho se aparecer de novo"
    :v?.status==="ok"&&v.malicious>=vt.MIN_ALERT?"Conferir os prints e, se for cheat, confirmar"
    :v?.status==="ok"&&!v.malicious?"Provavelmente limpo"
    :!v?"Enviar para análise":"Aguardar";
  if(!f.auto_ban){
    if(!v)action=form(session,"/admin/hidra/virustotal",{sha:f.sha256},"Enviar para análise",undefined,back);
    else if(v.status==="ok"&&v.malicious>=vt.MIN_ALERT)
      action=require("./hidra-assinaturas").markForm(session,f.sha256,v.label||f.name,back,"Hacker confirmado",true);
  }
  const rows=[["Onde",WHERE[f.source]||f.source],["Assinatura digital",f.signer||"Nenhuma"],["Classificação",v?.label||"—"],
    ["Banco HIDRA",bank],["VirusTotal",vtText],["Ação recomendada",recommended]];
  return `<li class="bh-hd-vt-card"${sevAttr?` data-sev="${sevAttr}"`:""}>
    <div class="bh-hd-vt-head"><b>${h(f.name||"(sem nome)")}</b><small class="bh-hd-sub">${h(f.path||"")}</small></div>
    ${big}<dl class="bh-hd-vt-rows">${rows.map(([k,x])=>`<div><dt>${h(k)}</dt><dd>${h(x)}</dd></div>`).join("")}</dl>
    ${action?`<div class="bh-hd-actions">${action}</div>`:""}</li>`;
}

function tab(session,discordId,back){
  const {panel}=kit();
  const list=suspects(discordId);
  const off=vt.ligado()?"":'<p class="bh-hd-flash is-error">VirusTotal desligado: falta a variável <code>VIRUSTOTAL_API_KEY</code> no app do site na Square.</p>';
  const cards=list.map(f=>card(session,f,back)).join("");
  return panel("Arquivos suspeitos",off+(cards?`<ul class="bh-hd-vt-list">${cards}</ul>`:'<p class="bh-adm-empty">Nenhum arquivo suspeito neste PC.</p>'),
    {hint:"Programas sem assinatura digital, já conhecidos do nosso banco ou acusados no VirusTotal. Primeiro o Hidra confere o nosso banco; desconhecido vai ao VirusTotal (só a impressão digital, nunca o arquivo). 5 ou mais antivírus acusando vira alerta em todo PC que tiver o arquivo e o cofre pede uma cópia, sozinho. “Hacker confirmado” é o único passo da staff: daí em diante bane sozinho quem aparecer com ele."})
    +`<details class="bh-hd-al-more"><summary>Todos os arquivos vistos neste PC</summary>${require("./hidra-assinaturas").filesPanel(session,discordId,back)}</details>`;
}

module.exports={tab,count};
