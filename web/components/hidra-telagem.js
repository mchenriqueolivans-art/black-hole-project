"use strict";
/*
 * Tela do relatório de telagem do Hidra AC (/admin/hidra/telagem/:id), dono 2026-12-02.
 * Uma seção por artefato (USN, Prefetch, BAM, PCA, lixeira, downloads, recentes, logs de jogo), linhas
 * suspeitas em destaque no topo de cada tabela e um campo de busca que filtra tudo (ui/hidra-telagem.js).
 */
const store=require("../../src/store");
const telagem=require("../../src/hidra-telagem");
const {html:h,fmtDayTime}=require("../../src/security");

const COLS={
  usn:[["t","Quando"],["name","Arquivo"],["reason","O que aconteceu"],["path","Caminho"]],
  prefetch:[["exe","Programa"],["last_run","Última execução"],["runs","Vezes"],["name","Arquivo .pf"]],
  bam:[["path","Programa"],["last_run","Última execução"]],
  pca:[["path","Programa"],["t","Quando"]],
  recycle:[["name","Arquivo"],["original","Estava em"],["deleted_at","Apagado em"],["size","Tamanho"]],
  downloads:[["name","Arquivo"],["t","Data"],["size","Tamanho"],["path","Caminho"]],
  recent:[["name","Atalho"],["target","Abre"],["t","Data"]],
  game_logs:[["game","Jogo"],["name","Log"],["t","Data"],["size","Tamanho"]]
};
const USN_REASON={FILE_DELETE:"Apagado",FILE_CREATE:"Criado",RENAME_OLD_NAME:"Renomeado (nome antigo)",RENAME_NEW_NAME:"Renomeado (nome novo)",DATA_OVERWRITE:"Sobrescrito",CLOSE:"Fechado"};
const REASON={inicio:"ao abrir o app",jogo:"quando o jogo abriu",pedido:"pedido pela staff"};
const when=v=>{const d=new Date(v);return Number.isNaN(d.getTime())?"—":fmtDayTime(d.toISOString());};
const size=n=>Number.isFinite(Number(n))?(Number(n)>=1048576?(Number(n)/1048576).toFixed(1)+" MB":Math.max(1,Math.round(Number(n)/1024))+" KB"):"—";
function cell(key,col,row){
  const v=row[col];
  if(v==null||v==="")return "—";
  if(["t","last_run","deleted_at"].includes(col))return h(when(v));
  if(col==="size")return h(size(v));
  if(key==="usn"&&col==="reason")return h(String(v).split("|").map(x=>USN_REASON[x]||x).join(", "));
  return h(String(v));
}

function reportPage(session,id){
  const {shell,panel}=require("./admin");
  const loaded=telagem.loadReport(id);
  if(!loaded)return shell(session,"hidra-ao-vivo",{title:"Relatório não encontrado",crumbs:[["Hidra AC","/admin/hidra"],["Telagem"]],
    content:panel("Relatório",'<p class="bh-adm-empty">Este relatório não existe ou já saiu (relatórios ficam 7 dias).</p>'),styles:["hidra.css"]});
  const {row,data}=loaded;
  const name=store.row("SELECT display_name,username FROM user_accounts WHERE discord_id=?",row.discord_id);
  const player=name?.display_name||name?.username||"Jogador";
  const flags=Array.isArray(data.flags)?data.flags:[];
  const sections=Object.keys(COLS).filter(k=>Array.isArray(data.sections?.[k]));
  const nav=sections.map(k=>{const n=flags.filter(f=>f.section===k).length;
    return `<a href="#tl-${k}">${h(telagem.LABEL[k])} <span>${data.sections[k].length}</span>${n?`<b class="bh-hd-tl-flagcount">${n} suspeito(s)</b>`:""}</a>`;}).join("");
  const blocks=sections.map(k=>{
    const rows=data.sections[k];
    const flagged=new Map(flags.filter(f=>f.section===k).map(f=>[f.index,f]));
    // Linhas suspeitas primeiro; o resto na ordem do relatório.
    const order=[...flagged.keys(),...rows.map((_,i)=>i).filter(i=>!flagged.has(i))];
    const body=order.map(i=>{const r=rows[i]||{},f=flagged.get(i);
      return `<tr${f?` data-sev="${h(f.severity)}"`:""}>${f?`<td><span class="bh-hd-sev" data-sev="${h(f.severity)}">${h(f.why)}</span></td>`:"<td></td>"}${COLS[k].map(([col])=>`<td>${cell(k,col,r)}</td>`).join("")}</tr>`;}).join("");
    const trunc=data.truncated?.[k]?'<p class="bh-hd-sub">Lista cortada no limite do relatório (os itens mais recentes vêm primeiro).</p>':"";
    return `<section class="bh-adm-panel bh-hd-tl" id="tl-${k}"><div class="bh-adm-panel-head"><div><h2>${h(telagem.LABEL[k])}</h2><p>${rows.length} item(ns)${flagged.size?` · ${flagged.size} suspeito(s) no topo`:""}</p></div></div>${trunc}
      <div class="bh-table-scroll" tabindex="0" role="region" aria-label="${h(telagem.LABEL[k])}"><table class="bh-table" data-hidra-tl><thead><tr><th>Destaque</th>${COLS[k].map(([,l])=>`<th>${h(l)}</th>`).join("")}</tr></thead>
      <tbody>${body||`<tr><td colspan="${COLS[k].length+1}" class="bh-adm-empty-row">Nada nesta seção.</td></tr>`}</tbody></table></div></section>`;
  }).join("");
  const top=`<div class="bh-hd-tl-top"><input class="bh-input" type="search" placeholder="Filtrar por nome, caminho ou data (ex.: .exe, cheat, Downloads)" data-hidra-tl-filter aria-label="Filtrar o relatório">
      <nav class="bh-hd-tl-nav" aria-label="Seções do relatório">${nav}</nav></div>
    <p class="bh-hd-sub">Gerado ${h(REASON[row.reason]||row.reason)} · ${h(when(Number(row.created_at)))} · ${h(row.device_name||"PC")} · janela de ${Number(data.window_hours)||48} h · ${flags.length} linha(s) suspeita(s). Só nomes e datas de arquivos; o conteúdo dos arquivos não é lido.</p>`;
  return shell(session,"hidra-ao-vivo",{title:"Telagem · "+player,pageTitle:"Telagem · "+player,crumbs:[["Hidra AC","/admin/hidra"],[player,"/admin/hidra/jogador/"+row.discord_id],["Telagem"]],
    lead:"Rastros recentes do PC, no estilo das ferramentas de telagem das ligas.",content:top+blocks,styles:["hidra.css"],scripts:["ui/hidra-telagem.js"]});
}
module.exports={reportPage};
