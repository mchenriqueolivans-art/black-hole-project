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
  const show=newKey?`<div class="bh-colab-key" role="status"><p><b>Sua chave nova.</b> Copie agora: ela não aparece de novo. Não mande para ninguém.</p>
      <code id="bh-colab-key">${h(newKey)}</code><button type="button" class="bh-colab-btn is-ghost" data-copy="bh-colab-key">Copiar</button></div>`:"";
  const status=k?`<p class="bh-colab-muted">Chave ativa terminando em <b>…${h(k.hint)}</b> · criada ${h(fmtDayTime(k.created_at))}${k.last_used?` · usada ${Number(k.uses)}× (última ${h(fmtDayTime(k.last_used))})`:" · ainda não usada"}</p>`
    :'<p class="bh-colab-muted">Você ainda não tem chave.</p>';
  return `<details class="bh-colab-api"${newKey?" open":""}><summary>API para o seu programa</summary>
    ${show}${status}
    <div class="bh-colab-actions">
      <form method="post" action="/hidra/cofre/chave">${csrf}<input type="hidden" name="acao" value="nova"><button class="bh-colab-btn" type="submit">${k?"Gerar chave nova (a antiga para)":"Gerar chave"}</button></form>
      ${k?`<form method="post" action="/hidra/cofre/chave">${csrf}<input type="hidden" name="acao" value="apagar"><button class="bh-colab-btn is-ghost" type="submit">Apagar chave</button></form>`:""}
    </div>
    <p class="bh-colab-muted">Consultar se um arquivo é cheat (pela impressão digital SHA-256, até 120 por minuto):</p>
    <pre>curl -H "Authorization: Bearer SUA_CHAVE" "https://blackholecup.com.br/api/cofre/consulta?sha256=HASH"</pre>
    <p class="bh-colab-muted">Vários de uma vez (até ${C.MAX_BATCH}):</p>
    <pre>curl -X POST -H "Authorization: Bearer SUA_CHAVE" -H "Content-Type: application/json" -d '{"sha256":["HASH1","HASH2"]}' https://blackholecup.com.br/api/cofre/consulta</pre>
    <p class="bh-colab-muted">Consultar por nome (programa, janela, driver, DLL ou arquivo):</p>
    <pre>curl -H "Authorization: Bearer SUA_CHAVE" "https://blackholecup.com.br/api/cofre/consulta?nome=kdmapper.exe"</pre>
    <p class="bh-colab-muted">Baixar o banco inteiro em JSON (até 10 por minuto):</p>
    <pre>curl -H "Authorization: Bearer SUA_CHAVE" https://blackholecup.com.br/api/cofre/banco</pre>
    <p class="bh-colab-muted">Mandar um arquivo para o cofre (até 25 MB):</p>
    <pre>curl -X POST -H "Authorization: Bearer SUA_CHAVE" --data-binary @arquivo.exe "https://blackholecup.com.br/api/cofre/enviar?nome=arquivo.exe&amp;nota=achei%20na%20telagem"</pre>
    <p class="bh-colab-muted">Resposta: <code>veredito</code> = cheat_confirmado, cheat, driver_malicioso, driver_vulneravel, suspeito, em_analise, sem_deteccao ou desconhecido, mais o <code>texto</code> explicando. O arquivo nunca sai do cofre pela API.</p>
  </details>`;
}

/** O banco inteiro (dono, 2026-12-07): tudo o que temos + tudo o que o VirusTotal acusou. */
function bankBox(){
  let b;try{b=C.resumoBanco();}catch(error){console.error("[HIDRA] banco do cofre:",error.message);return "";}
  const n=v=>Number(v||0).toLocaleString("pt-BR");
  const tile=(num,label,sub)=>`<div class="bh-colab-tile"><b>${n(num)}</b><span>${h(label)}</span>${sub?`<small>${h(sub)}</small>`:""}</div>`;
  const vt=b.ultimosVt.length?`<ul class="bh-colab-list">${b.ultimosVt.map(r=>`<li><div class="bh-colab-row"><b title="${h(r.nome)}">${h(r.nome||"arquivo")}</b>${pill(r.acusam>=5?"cheat":"suspeito")}</div>
      <small>VirusTotal: ${Number(r.acusam)} de ${Number(r.total)} antivírus acusam${r.classificacao?" · "+h(r.classificacao):""}</small><code class="bh-colab-sha">${h(r.sha256)}</code></li>`).join("")}</ul>`
    :'<p class="bh-colab-empty">O VirusTotal ainda não acusou nenhum arquivo.</p>';
  return `<h2 class="bh-colab-h2">Nosso banco</h2>
    <div class="bh-colab-tiles">
      ${tile(b.hashes,"Impressões digitais do Hidra",n(b.confirmados)+" Hacker confirmado")}
      ${tile(b.nomes,"Nomes de cheat",b.porTipo.filter(x=>x[1]).map(x=>n(x[1])+" "+x[0].toLowerCase()).join(" · "))}
      ${tile(b.screenshare,"Do ScreenShare-Signatures","já dentro dos nomes")}
      ${tile(b.lolMal+b.lolVul,"Drivers do LOLDrivers",n(b.lolMal)+" maliciosos · "+n(b.lolVul)+" vulneráveis")}
      ${tile(b.vt,"Acusados no VirusTotal",n(b.vtFortes)+" com 5 ou mais antivírus")}
      ${tile(b.cofre,"Arquivos guardados no cofre","")}
    </div>
    <a class="bh-colab-btn is-ghost" href="/hidra/cofre/banco.json" download>Baixar o banco inteiro (JSON)</a>
    <details class="bh-colab-api"><summary>Últimos acusados pelo VirusTotal</summary>${vt}</details>`;
}

function page(session,{newKey="",msg=""}={}){
  const flash=msg==="chave-apagada"?'<p class="bh-dl-flash" role="status">Chave apagada. Ela não funciona mais.</p>':"";
  const body=`<div class="bh-dl"><div class="bh-dl-glow" aria-hidden="true"></div><div class="bh-wrap bh-dl-wrap">
  <section class="bh-dl-card bh-colab">
    <span class="bh-dl-eyebrow">Hidra AC · colaboradores</span><h1>Cofre de cheats</h1>
    <p class="bh-dl-lead">Achou um cheat na telagem ou no seu anti-cheat? Mande aqui. Ele entra no nosso cofre, passa no VirusTotal e alimenta o Hidra.</p>
    ${flash}
    <form class="bh-colab-send" id="bh-colab-send">
      <label class="bh-colab-drop" for="bh-colab-file"><input type="file" id="bh-colab-file" multiple>
        <b>Escolher arquivos</b><small>ou arraste para cá · até 25 MB cada · até ${C.PER_DAY()} por dia</small></label>
      <input class="bh-colab-input" type="text" id="bh-colab-nota" maxlength="300" placeholder="Nota (opcional): onde achou, de qual jogo, nome do cheat…">
      <button class="bh-colab-btn" type="submit">Enviar para o cofre</button>
      <ul class="bh-colab-progress" id="bh-colab-progress" aria-live="polite"></ul>
    </form>
    <p class="bh-dl-note">Mande só programas (cheat, injetor, spoofer, driver). Nada de foto, documento ou arquivo pessoal. O arquivo fica cifrado no cofre; para o VirusTotal vai só a impressão digital. Quem decide se vira ban é a staff.</p>
    <h2 class="bh-colab-h2">Seus envios</h2>
    ${envios(session)}
    ${bankBox()}
    ${apiBox(session,newKey)}
  </section></div></div>`;
  return c.page({title:"Cofre de cheats · Hidra AC",description:"Cofre colaborativo do Hidra AC.",body,styles:["hidra.css"],scripts:["ui/cofre-colab.js"]});
}

module.exports={page,VEREDITO};
