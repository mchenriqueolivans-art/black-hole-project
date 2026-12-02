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
  if(typeof v==="boolean")return v?"sim":"não";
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
  // Seções conhecidas na ordem fixa; as novas (protocolo v1.4: processos, janelas, acessos...) depois.
  const sections=[...Object.keys(COLS),...Object.keys(data.sections||{}).filter(k=>!COLS[k])].filter(k=>Array.isArray(data.sections?.[k]));
  const colsOf=k=>COLS[k]||(telagem.SECTIONS[k]?.fields||Object.keys(data.sections[k][0]||{})).map(c=>[c,c.charAt(0).toUpperCase()+c.slice(1).replace(/_/g," ")]);
  const nav=sections.map(k=>{const n=flags.filter(f=>f.section===k).length;
    return `<a href="#tl-${k}">${h(telagem.LABEL[k])} <span>${data.sections[k].length}</span>${n?`<b class="bh-hd-tl-flagcount">${n} suspeito(s)</b>`:""}</a>`;}).join("");
  const blocks=sections.map(k=>{
    const rows=data.sections[k];
    const flagged=new Map(flags.filter(f=>f.section===k).map(f=>[f.index,f]));
    // Linhas suspeitas primeiro; o resto na ordem do relatório.
    const order=[...flagged.keys(),...rows.map((_,i)=>i).filter(i=>!flagged.has(i))];
    const body=order.map(i=>{const r=rows[i]||{},f=flagged.get(i);
      return `<tr${f?` data-sev="${h(f.severity)}"`:""}>${f?`<td><span class="bh-hd-sev" data-sev="${h(f.severity)}">${h(f.why)}</span></td>`:"<td></td>"}${colsOf(k).map(([col])=>`<td>${cell(k,col,r)}</td>`).join("")}</tr>`;}).join("");
    const trunc=data.truncated?.[k]?'<p class="bh-hd-sub">Lista cortada no limite do relatório (os itens mais recentes vêm primeiro).</p>':"";
    return `<section class="bh-adm-panel bh-hd-tl" id="tl-${k}"><div class="bh-adm-panel-head"><div><h2>${h(telagem.LABEL[k])}</h2><p>${rows.length} item(ns)${flagged.size?` · ${flagged.size} suspeito(s) no topo`:""}</p></div></div>${trunc}
      <div class="bh-table-scroll" tabindex="0" role="region" aria-label="${h(telagem.LABEL[k])}"><table class="bh-table" data-hidra-tl><thead><tr><th>Destaque</th>${colsOf(k).map(([,l])=>`<th>${h(l)}</th>`).join("")}</tr></thead>
      <tbody>${body||`<tr><td colspan="${colsOf(k).length+1}" class="bh-adm-empty-row">Nada nesta seção.</td></tr>`}</tbody></table></div></section>`;
  }).join("");
  const top=`<div class="bh-hd-tl-top"><input class="bh-input" type="search" placeholder="Filtrar por nome, caminho ou data (ex.: .exe, cheat, Downloads)" data-hidra-tl-filter aria-label="Filtrar o relatório">
      <nav class="bh-hd-tl-nav" aria-label="Seções do relatório">${nav}</nav></div>
    <p class="bh-hd-sub">Gerado ${h(REASON[row.reason]||row.reason)} · ${h(when(Number(row.created_at)))} · ${h(row.device_name||"PC")} · janela de ${Number(data.window_hours)||48} h · ${flags.length} linha(s) suspeita(s). Só nomes e datas de arquivos; o conteúdo dos arquivos não é lido.</p>`;
  return shell(session,"hidra-ao-vivo",{title:"Telagem · "+player,pageTitle:"Telagem · "+player,crumbs:[["Hidra AC","/admin/hidra"],[player,"/admin/hidra/jogador/"+row.discord_id],["Telagem"]],
    lead:"Rastros recentes do PC, no estilo das ferramentas de telagem das ligas.",content:top+timeline(data,flags)+blocks,styles:["hidra.css"],scripts:["ui/hidra-telagem.js"]});
}

/*
 * "Siga o rastro": tudo numa linha do tempo só, do mais recente ao mais antigo — baixou, criou, executou,
 * apagou, apagou o Prefetch. Cada passo na ordem em que aconteceu; os suspeitos em destaque.
 */
const USN_ACTION={FILE_DELETE:"Apagado",FILE_CREATE:"Criado",RENAME_OLD_NAME:"Renomeado (de)",RENAME_NEW_NAME:"Renomeado (para)",DATA_OVERWRITE:"Alterado",CLOSE:"Alterado"};
function timelineEvents(data,flags){
  const out=[],s=data.sections||{};
  const flagOf=(sec,i)=>flags.find(f=>f.section===sec&&f.index===i);
  const push=(t,action,where,sec,i,source)=>{const ms=Date.parse(t||"");if(ms)out.push({ms,action,where,flag:flagOf(sec,i),source});};
  (s.usn||[]).forEach((r,i)=>{const a=String(r.reason||"").split("|").map(x=>USN_ACTION[x]).find(Boolean)||"Alterado";push(r.t,a,r.path||r.name,"usn",i,"USN");});
  (s.prefetch||[]).forEach((r,i)=>push(r.last_run,"Executado",r.exe||r.name,"prefetch",i,"Prefetch"));
  (s.bam||[]).forEach((r,i)=>push(r.last_run,"Executado",r.path,"bam",i,"BAM"));
  (s.pca||[]).forEach((r,i)=>push(r.t,"Executado",r.path,"pca",i,"PCA"));
  (s.recycle||[]).forEach((r,i)=>push(r.deleted_at,"Para a lixeira",r.original||r.name,"recycle",i,"Lixeira"));
  (s.downloads||[]).forEach((r,i)=>push(r.t,"Baixado",r.path||r.name,"downloads",i,"Downloads"));
  (s.recent||[]).forEach((r,i)=>push(r.t,"Aberto",r.target||r.name,"recent",i,"Recentes"));
  return out.sort((a,b)=>b.ms-a.ms).slice(0,4000);
}
function timeline(data,flags){
  const ev=timelineEvents(data,flags);
  if(!ev.length)return "";
  const hm=ms=>new Date(ms).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo",day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"});
  const rows=ev.map(e=>`<tr${e.flag?` data-sev="${h(e.flag.severity)}"`:""}><td>${h(hm(e.ms))}</td><td><b>${h(e.action)}</b></td><td>${h(e.where)}</td><td>${h(e.source)}</td>
      <td>${e.flag?`<span class="bh-hd-sev" data-sev="${h(e.flag.severity)}">${h(e.flag.why)}</span>`:""}</td></tr>`).join("");
  return `<section class="bh-adm-panel bh-hd-tl" id="tl-linha"><div class="bh-adm-panel-head"><div><h2>Linha do tempo</h2><p>Siga o rastro: criações, execuções, renomeações e exclusões na ordem em que aconteceram (${ev.length} passo(s)). Use a busca acima para seguir um arquivo.</p></div></div>
    <div class="bh-table-scroll" tabindex="0" role="region" aria-label="Linha do tempo"><table class="bh-table" data-hidra-tl><thead><tr><th>Quando</th><th>O que</th><th>Arquivo</th><th>Fonte</th><th>Destaque</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}
module.exports={reportPage};
