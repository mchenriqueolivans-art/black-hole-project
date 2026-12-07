"use strict";
/*
 * Hidra AC — aba Cofre (dono, 2026-12-05): os próprios arquivos de cheat que os PCs mandaram, guardados cifrados.
 * Regras em src/hidra-cofre.js. Baixar e apagar: só o dono (HIDRA_OWNER_IDS).
 */
const c=require("./index");
const V=require("../../src/hidra-cofre");
const {html:h,fmtDayTime}=require("../../src/security");

const kit=()=>require("./admin");
const when=ms=>ms?fmtDayTime(new Date(Number(ms)).toISOString())||"—":"—";
const size=n=>Number(n)>=1048576?(Number(n)/1048576).toFixed(1)+" MB":Math.max(1,Math.round(Number(n||0)/1024))+" KB";
const mb=n=>Number(n||0)<1e6?Math.round(Number(n||0)/1e3)+" KB":(Number(n)/1e6).toFixed(Number(n)<1e7?1:0)+" MB";
const isOwner=session=>require("../../src/hidra-pc-teste").canMark(session?.userId);
const accountName=id=>{try{return require("../../src/hidra-ac").accountName(id);}catch{return id;}};

/** Botão "Pedir o arquivo" (lista de arquivos do jogador) ou a situação do arquivo no cofre. */
function sampleCell(session,sha,back){
  const s=V.statusOf(sha);
  if(s?.status==="stored")return '<a class="bh-hd-sev bh-hd-vault-in" data-sev="low" href="/admin/hidra?aba=cofre">No cofre</a>';
  if(s?.status==="wanted")return '<span class="bh-hd-sub">Pedido ao PC…</span>';
  return `<form method="post" action="/admin/hidra/cofre/pedir" class="bh-hd-inline">${kit().csrf(session)}<input type="hidden" name="voltar" value="${h(back)}"><input type="hidden" name="sha" value="${h(sha)}">${c.button({label:"Pedir o arquivo",variant:"ghost",type:"submit",size:"sm"})}</form>`;
}

function mark(r){
  if(r.auto_ban)return '<span class="bh-hd-sev" data-sev="high">Hacker confirmado</span>';
  if(r.signature_id)return '<span class="bh-hd-sev" data-sev="medium">Marcado como cheat</span>';
  return '<span class="bh-hd-sub">Não marcado</span>';
}
function situation(r){
  if(r.status==="stored")return `<b>Guardado</b><small class="bh-hd-sub">${h(when(r.stored_at))} · ${r.place==="blob"?"Blob storage":"disco do site"}${r.sealed?" · cifrado":""}</small>`
    +(r.last_error?`<small class="bh-hd-warn">${h(r.last_error)}</small>`:"");
  let m={};try{m=JSON.parse(r.misses||"{}");}catch{m={};}
  const why=Object.values(m).map(x=>V.missText(x?.why));
  if(Number(r.size)>V.MAX_BYTES)return '<b>Grande demais</b><small class="bh-hd-sub">Maior que 16 MB: o Hidra não pede.</small>';
  return `<b>Esperando o PC mandar</b><small class="bh-hd-sub">Pedido em ${h(when(r.requested_at))}${why.length?" · "+h([...new Set(why)].join(", ")):" · chega quando um PC com o arquivo estiver com o Hidra ligado"}</small>`
    +(r.last_error?`<small class="bh-hd-warn">${h(r.last_error)}</small>`:"");
}
function actions(session,r,back){
  const out=[];
  if(r.status==="stored"&&isOwner(session))out.push(`<a class="bh-btn" data-variant="ghost" data-size="sm" href="/admin/hidra/cofre/${h(r.sha256)}.zip" download>Baixar .zip</a>`);
  out.push(`<a class="bh-btn" data-variant="ghost" data-size="sm" href="https://www.virustotal.com/gui/file/${h(r.sha256)}" target="_blank" rel="noopener noreferrer">VirusTotal</a>`);
  if(isOwner(session))out.push(`<form method="post" action="/admin/hidra/cofre/apagar" class="bh-hd-inline" data-bh-confirm="O arquivo sai do cofre. A marcação de cheat (se houver) continua." data-bh-confirm-title="Apagar do cofre?" data-bh-confirm-ok="Apagar">${kit().csrf(session)}<input type="hidden" name="voltar" value="${h(back)}"><input type="hidden" name="sha" value="${h(r.sha256)}">${c.button({label:"Apagar",variant:"ghost",type:"submit",size:"sm"})}</form>`);
  return `<div class="bh-hd-vault-acts">${out.join("")}</div>`;
}

function cofreTab(session,back){
  const {panel,table}=kit();
  const s=V.stats();
  const pct=Math.min(100,Math.round(s.bytes/s.cap*100));
  const where=s.blob?"Blob storage da Square (separado do site)":"disco do site — crie a chave do Blob storage para separar";
  const head=`<section class="bh-hd-vault-head" aria-label="Resumo do cofre">
      <div><b>${s.stored}</b><span>${s.stored===1?"arquivo guardado":"arquivos guardados"}</span></div>
      <div><b>${s.wanted}</b><span>esperando o PC mandar</span></div>
      <div><b>${h(mb(s.bytes))}</b><span>de ${h(mb(s.cap))} usados</span><meter class="bh-hd-vault-bar" min="0" max="100" value="${pct}" aria-label="Espaço usado do cofre">${pct}%</meter></div>
      <div><b>${s.blob?"Blob":"Disco"}</b><span>${h(where)}</span></div>
    </section>`
    +(s.sealed?"":'<p class="bh-hd-warn">A chave HIDRA_DATA_KEY não está no site: os arquivos ficam guardados sem cifra.</p>')
    +`<details class="bh-hd-pilot-how"><summary>Como funciona</summary><ul>
      <li>O site pede o arquivo quando alguém marca “Marcar como cheat” ou “Hacker confirmado”, quando um alerta aponta para um programa, ou no botão “Pedir o arquivo” (página do jogador → Arquivos).</li>
      <li>O PC que tem o arquivo manda sozinho no próximo sinal, com o Hidra ligado. Só sai executável que o Hidra já tinha listado: documento e foto nunca.</li>
      <li>O site confere a impressão digital, cifra e guarda. Até 16 MB por arquivo.</li>
      <li>Baixar: vem num .zip com a senha <b>infected</b>. Dentro, o arquivo termina em .amostra para não abrir com dois cliques. Abra só num PC de testes ou máquina virtual.</li>
      <li>VirusTotal mostra se antivírus já conhecem o arquivo (procura só pela impressão digital, nada é enviado).</li>
      <li>Arquivo não marcado como cheat sai sozinho em 30 dias. Marcado fica guardado.</li></ul></details>`;
  const rows=V.list().map(r=>`<tr${r.auto_ban?' data-sev="high"':""}>
      <td><b>${h(r.name||"(sem nome)")}</b><small class="bh-hd-sub"><code class="bh-hd-hash" title="${h(r.sha256)}">${h(r.sha256.slice(0,16))}…</code>${r.size?" · "+h(size(r.size)):""}${r.signer?" · assinado: "+h(r.signer):""}</small></td>
      <td>${situation(r)}</td>
      <td>${mark(r)}${r.reason==="pedido"||r.reason==="alerta"||r.reason==="colab"?`<small class="bh-hd-sub">${h(V.REASONS[r.reason])}</small>`:""}</td>
      <td>${r.holder?`<a href="/admin/hidra/jogador/${h(r.holder)}?aba=pc">${h(accountName(r.holder))}</a>`:"—"}<small class="bh-hd-sub">visto em ${Number(r.accounts||0)} conta(s)</small></td>
      <td>${actions(session,r,back)}</td></tr>`).join("");
  return panel("Resumo",head)
    +panel("Arquivos",table("Arquivos do cofre",'<th>Arquivo</th><th>Situação</th><th>Marcação</th><th>De quem</th><th></th>',rows,
      "O cofre está vazio. Marque um arquivo como cheat ou use “Pedir o arquivo” na página do jogador.",5),{flush:true});
}

module.exports={cofreTab,sampleCell};
