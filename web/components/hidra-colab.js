"use strict";
/*
 * Página /hidra/cofre — cofre colaborativo do Hidra (dono, 2026-12-07). Só quem tem o cargo do Discord.
 * Três coisas, de cima para baixo: mandar arquivo, ver o que já mandou (com o veredito do nosso banco) e a chave da API.
 */
const c=require("./index");
const {html:h,fmtDayTime}=require("../../src/security");
const C=require("../../src/hidra-colab");

const VEREDITO={
  cheat_confirmado:["Hacker confirmado","is-red"],
  cheat:["Cheat","is-red"],
  driver_malicioso:["Driver malicioso","is-red"],
  driver_vulneravel:["Driver vulnerável","is-amber"],
  suspeito:["Suspeito","is-amber"],
  em_analise:["Em análise","is-violet"],
  sem_deteccao:["Sem detecção","is-gray"],
  desconhecido:["Desconhecido","is-gray"],
  invalido:["Inválido","is-gray"]
};
const pill=v=>{const [t,cls]=VEREDITO[v]||VEREDITO.desconhecido;return `<span class="bh-colab-pill ${cls}">${h(t)}</span>`;};
const kb=n=>n>=1048576?(n/1048576).toFixed(1).replace(".",",")+" MB":Math.max(1,Math.round(n/1024))+" KB";

function envios(session){
  const list=C.meusEnvios(session.userId);
  if(!list.length)return '<p class="bh-colab-empty">Você ainda não mandou nenhum arquivo.</p>';
  return `<ul class="bh-colab-list">${list.map(r=>{
    const vt=r.fontes?.virustotal;
    const vtTxt=vt?.na_fila?"VirusTotal: na fila":vt?`VirusTotal: ${Number(vt.acusam)}/${Number(vt.total)}`:"";
    return `<li><div class="bh-colab-row"><b title="${h(r.name)}">${h(r.name)}</b>${pill(r.veredito)}</div>
      <small>${h(fmtDayTime(r.created_at))} · ${h(kb(Number(r.size)||0))}${r.via==="api"?" · pela API":""}${vtTxt?" · "+h(vtTxt):""}</small>
      <small class="bh-colab-text">${h(r.texto)}</small>
      ${r.note?`<small class="bh-colab-note">Sua nota: ${h(r.note)}</small>`:""}
      <code class="bh-colab-sha">${h(r.sha256)}</code></li>`;}).join("")}</ul>`;
}

function apiBox(session,newKey){
  const k=C.chaveDe(session.userId);
  const csrf=`<input type="hidden" name="csrf" value="${h(session.csrf)}">`;
  const show=newKey?`<div class="bh-colab-key" role="status"><p><b>Chave criada.</b> Copie e guarde agora: ela só aparece nesta resposta.</p>
      <div class="bh-colab-key-row"><code id="bh-colab-key">${h(newKey)}</code><button type="button" class="bh-colab-btn" data-copy="bh-colab-key">Copiar chave</button></div></div>`:"";
  const status=k?`<p class="bh-colab-muted">Chave ativa terminando em <b>…${h(k.hint)}</b> · criada ${h(fmtDayTime(k.created_at))}${k.last_used?` · usada ${Number(k.uses)}× (última ${h(fmtDayTime(k.last_used))})`:" · ainda não usada"}</p>`
    :'<p class="bh-colab-muted">Você ainda não tem chave.</p>';
  return `<dialog class="bh-colab-dialog" id="bh-colab-api" aria-labelledby="bh-colab-api-title"${newKey?' data-auto-open="true"':""}>
    <div class="bh-colab-dialog-head"><div><small>Integração do Cofre</small><h2 id="bh-colab-api-title">Chave de API</h2></div><button type="button" class="bh-colab-close" data-api-close aria-label="Fechar painel da API">×</button></div>
    <p class="bh-colab-dialog-lead">Consulte arquivos e envie amostras pelo seu programa. A chave é pessoal.</p>
    ${show}<div class="bh-colab-key-status">${status}</div>
    <div class="bh-colab-actions">
      <form method="post" action="/hidra/cofre/chave">${csrf}<input type="hidden" name="acao" value="nova"><button class="bh-colab-btn" type="submit">${k?"Gerar nova chave":"Gerar chave"}</button></form>
      ${k?`<form method="post" action="/hidra/cofre/chave">${csrf}<input type="hidden" name="acao" value="apagar"><button class="bh-colab-btn is-ghost" type="submit">Revogar chave</button></form>`:""}
    </div>
    ${k?'<p class="bh-colab-muted">Gerar outra chave invalida a anterior imediatamente.</p>':""}
    <details class="bh-colab-api-guide"><summary>Como usar a API</summary>
    <p class="bh-colab-muted">Consultar se um arquivo é cheat (pela impressão digital SHA-256, até 120 por minuto):</p>
    <pre>curl -H "Authorization: Bearer SUA_CHAVE" "https://blackholecup.com.br/api/cofre/consulta?sha256=HASH"</pre>
    <p class="bh-colab-muted">Vários de uma vez (até ${C.MAX_BATCH}):</p>
    <pre>curl -X POST -H "Authorization: Bearer SUA_CHAVE" -H "Content-Type: application/json" -d '{"sha256":["HASH1","HASH2"]}' https://blackholecup.com.br/api/cofre/consulta</pre>
    <p class="bh-colab-muted">Consultar por nome (programa, janela, driver, DLL ou arquivo):</p>
    <pre>curl -H "Authorization: Bearer SUA_CHAVE" "https://blackholecup.com.br/api/cofre/consulta?nome=kdmapper.exe"</pre>
    <p class="bh-colab-muted">Mandar um arquivo para o cofre (até 25 MB):</p>
    <pre>curl -X POST -H "Authorization: Bearer SUA_CHAVE" --data-binary @arquivo.exe "https://blackholecup.com.br/api/cofre/enviar?nome=arquivo.exe&amp;nota=achei%20na%20telagem"</pre>
    <p class="bh-colab-muted">Resposta: <code>veredito</code> = cheat_confirmado, cheat, driver_malicioso, driver_vulneravel, suspeito, em_analise, sem_deteccao ou desconhecido, mais o <code>texto</code> explicando. O arquivo nunca sai do cofre pela API.</p>
    </details>
  </dialog>`;
}

/** O banco inteiro (dono, 2026-12-07): tudo o que temos + tudo o que o VirusTotal acusou. */
function bankBox(){
  let b;try{b=C.resumoBanco();}catch(error){console.error("[HIDRA] banco do cofre:",error.message);return "";}
  const n=v=>Number(v||0).toLocaleString("pt-BR");
  const tile=(num,label,sub)=>`<div class="bh-colab-tile"><b>${n(num)}</b><span>${h(label)}</span>${sub?`<small>${h(sub)}</small>`:""}</div>`;
  return `<div class="bh-colab-section-head"><div><h2 class="bh-colab-h2">Nosso banco</h2><p>Indicadores usados na análise dos arquivos.</p></div></div>
    <div class="bh-colab-tiles">
      ${tile(b.hashes,"Impressões digitais do Hidra",n(b.confirmados)+" Hacker confirmado")}
      ${tile(b.nomes,"Nomes de cheat",b.porTipo.filter(x=>x[1]).map(x=>n(x[1])+" "+x[0].toLowerCase()).join(" · "))}
      ${tile(b.screenshare,"Do ScreenShare-Signatures","já dentro dos nomes")}
      ${tile(b.lolMal+b.lolVul,"Drivers do LOLDrivers",n(b.lolMal)+" maliciosos · "+n(b.lolVul)+" vulneráveis")}
      ${tile(b.vt,"Acusados no VirusTotal",n(b.vtFortes)+" com 5 ou mais antivírus")}
      ${tile(b.cofre,"Arquivos guardados no cofre","")}
    </div>`;
}

function page(session,{newKey="",msg=""}={}){
  const flash=msg==="chave-apagada"?'<p class="bh-dl-flash" role="status">Chave apagada. Ela não funciona mais.</p>':"";
  const body=`<div class="bh-dl bh-colab-page"><div class="bh-dl-glow" aria-hidden="true"></div><div class="bh-wrap bh-dl-wrap">
  <div class="bh-dl-card bh-colab">
    <header class="bh-colab-head"><div><span class="bh-dl-eyebrow">Hidra AC · colaboradores</span><h1>Cofre de cheats</h1>
    <p class="bh-dl-lead">Envie arquivos suspeitos para análise e acompanhe seus envios.</p></div>
    <button class="bh-colab-btn is-ghost bh-colab-api-trigger" type="button" data-api-open aria-haspopup="dialog" aria-controls="bh-colab-api">Chave de API <span aria-hidden="true">↗</span></button></header>
    ${flash}
    <div class="bh-colab-grid"><section class="bh-colab-panel" aria-labelledby="bh-colab-send-title"><div class="bh-colab-section-head"><div><h2 id="bh-colab-send-title">Enviar arquivo</h2><p>Cheat, injetor, spoofer ou driver suspeito.</p></div></div>
    <form class="bh-colab-send" id="bh-colab-send">
      <label class="bh-colab-drop" for="bh-colab-file"><input type="file" id="bh-colab-file" multiple>
        <b>Escolher arquivos</b><small>ou arraste para cá · até 25 MB cada · até ${C.PER_DAY()} por dia</small></label>
      <input class="bh-colab-input" type="text" id="bh-colab-nota" maxlength="300" placeholder="Nota sobre o arquivo (opcional)">
      <button class="bh-colab-btn" type="submit">Enviar para o cofre</button>
      <ul class="bh-colab-progress" id="bh-colab-progress" aria-live="polite"></ul>
    </form>
    <p class="bh-dl-note">Mande só programas, sem fotos ou documentos. O arquivo fica cifrado; só a impressão digital vai para o VirusTotal. A staff decide os banimentos.</p></section>
    <section class="bh-colab-panel" aria-labelledby="bh-colab-my-title"><div class="bh-colab-section-head"><div><h2 id="bh-colab-my-title">Seus envios</h2><p>Resultado e histórico dos arquivos que você enviou.</p></div></div>
    ${envios(session)}</section></div>
    <section class="bh-colab-bank" aria-label="Resumo do banco">${bankBox()}</section>
    ${apiBox(session,newKey)}
  </div></div></div>`;
  return c.page({title:"Cofre de cheats · Hidra AC",description:"Cofre colaborativo do Hidra AC.",body,styles:["hidra.css"],scripts:["ui/cofre-colab.js"]});
}

module.exports={page,VEREDITO};
