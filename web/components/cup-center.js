"use strict";
/*
 * Central do campeonato por quedas (dono, 2026-12-02) — /torneio/:id/chave.
 * Abas: Classificação · Quedas · Times · Guildas · Jogadores. Sem JavaScript, as abas viram
 * seções empilhadas e cada detalhe abre com <details> (nada depende de script para funcionar).
 * Os dados vêm de src/cup-center.js (só quedas homologadas).
 */
const c=require("./index");
const center=require("../../src/cup-center");
const community=require("../../src/community");
const {html:h,fmtDay}=require("../../src/security");
const {assetUrl}=require("../../src/static-assets");
const fs=require("fs"),path=require("path");
// Banner do troféu (dono, 2026-12-02) para todos os campeonatos; o do jogo fica de reserva.
const artFor=id=>{for(const f of ["central-trofeu.webp",`heroi-${id}.webp`,`jogo-${id}.webp`])if(fs.existsSync(path.join(__dirname,"..","images",f)))return assetUrl("images/"+f);return "";};
let ME="",MYREG=null;
const isMe=tm=>(MYREG!=null&&tm.id===MYREG)||(ME&&(tm.captainId===ME||tm.players.some(p=>p.discordId===ME)));
const formingTag=tm=>tm.forming?`<em class="bh-cc-forming" title="Time ainda montando a sala">Montando ${n0(tm.filled)}/${n0(tm.size)}</em>`:"";

const n0=v=>Number(v)||0;
const ord=v=>v==null?"—":n0(v)+"º";
const initials=s=>String(s||"?").trim().split(/\s+/).slice(0,2).map(w=>w[0]||"").join("").toUpperCase()||"?";
const prize=v=>{const s=String(v||"").trim();return s&&s!=="-"?s:"A definir";};
const plural=(v,one,many)=>`${n0(v)} ${n0(v)===1?one:many}`;

function guildMark(g,size="sm"){
  if(!g)return `<span class="bh-cc-gl bh-cc-gl--${size} is-none" aria-hidden="true">—</span>`;
  const src=community.guildLogo(g);
  return src?`<span class="bh-cc-gl bh-cc-gl--${size}"><img src="${h(src)}" alt="" loading="lazy" referrerpolicy="no-referrer"></span>`
    :`<span class="bh-cc-gl bh-cc-gl--${size}" aria-hidden="true">${h(String(g.tag||g.name||"?").slice(0,4))}</span>`;
}
const guildLine=g=>g?`<a class="bh-cc-guild" href="/guilda/${n0(g.id)}">${h(g.name)} <b>${h(g.tag)}</b></a>`:`<span class="bh-cc-guild is-none">Sem guilda</span>`;
const medal=rank=>`<span class="bh-cc-pos" data-rank="${rank<=3?rank:"n"}">${rank}</span>`;
const playerName=p=>p.discordId?`<a href="/perfil/${h(p.discordId)}">${h(p.name)}</a>`:h(p.name);

function statusChip(t,s){
  if(t.status==="cancelled")return `<span class="bh-cc-status" data-s="off">Cancelado</span>`;
  if(s.roundsTotal&&s.roundsDone>=s.roundsTotal)return `<span class="bh-cc-status" data-s="end">Encerrado</span>`;
  const startsAt=Date.parse(t.starts_at||"");
  if(s.roundsDone===0&&Number.isFinite(startsAt)&&startsAt>Date.now())return `<span class="bh-cc-status" data-s="open">Começa ${h(fmtDay(t.starts_at))}</span>`;
  if(t.status==="closed"||s.roundsDone>0)return `<span class="bh-cc-status" data-s="live"><i aria-hidden="true"></i>Em andamento</span>`;
  return `<span class="bh-cc-status" data-s="open">Inscrições abertas</span>`;
}

/* ---------- Classificação ---------- */
function standingsPanel(d,myReg){
  const {teams,rounds}=d;
  if(!teams.length)return empty("Nenhum time inscrito ainda","A classificação aparece assim que os primeiros squads entrarem.");
  const head=`<div class="bh-cc-lb-head" aria-hidden="true"><span>#</span><span>Squad</span><span class="bh-cc-lb-rounds">Pontos por queda</span><span>Kills</span><span>Booyah</span><span>Total</span></div>`;
  const rows=teams.map(tm=>{
    const strip=rounds.map(r=>{const m=tm.byRound[r.no];
      return m?`<span class="bh-cc-rp" title="${h(r.label)}: ${m.placement}º lugar · ${m.kills} kills · ${m.points} pts"><b>${m.points}</b><small>${m.placement}º</small></span>`
        :`<span class="bh-cc-rp is-empty" title="${h(r.label)}: sem resultado">–</span>`;}).join("");
    const roster=tm.players.length?`<div class="bh-cc-scroll"><table class="bh-cc-mini"><thead><tr><th scope="col">Jogador</th>${rounds.map(r=>`<th scope="col" title="${h(r.label)}">Q${r.no}</th>`).join("")}<th scope="col">Kills</th></tr></thead><tbody>
      ${tm.players.map(p=>`<tr><th scope="row"><span class="bh-cc-av" aria-hidden="true">${h(initials(p.name))}</span>${playerName(p)}${p.discordId&&p.discordId===tm.captainId?' <span class="bh-cc-cap" title="Capitão">C</span>':""}</th>${rounds.map(r=>{const s=p.byRound[r.no];return `<td>${s?`<b>${s.kills}</b>`:'<span class="bh-cc-mute">–</span>'}</td>`;}).join("")}<td class="bh-cc-strong">${p.kills}</td></tr>`).join("")}
      </tbody></table></div>`:`<p class="bh-cc-mute">Sem jogadores cadastrados neste time.</p>`;
    const perRound=`<ul class="bh-cc-rlist">${rounds.map(r=>{const m=tm.byRound[r.no];return `<li${m?"":' class="is-empty"'}><span>${h(r.label)}</span>${m?`<b>${m.placement}º</b><span>${m.kills} kills</span><strong>${m.points} pts</strong>`:'<span class="bh-cc-mute">sem resultado</span>'}</li>`;}).join("")}</ul>`;
    return `<details class="bh-cc-row${isMe(tm)?" is-me":""}${tm.forming?" is-forming":""}${tm.rank<=3&&tm.played?" is-top":""}" data-rank="${tm.rank}">
      <summary>${d.summary.roundsDone?medal(tm.rank):`<span class="bh-cc-pos" data-rank="n">${tm.rank}</span>`}<span class="bh-cc-team">${guildMark(tm.guild)}<span><b>${h(tm.name)}</b>${isMe(tm)?'<em class="bh-cc-you">seu time</em>':""}${formingTag(tm)}<small>${tm.guild?h(tm.guild.name):"Sem guilda"}</small></span></span>
        <span class="bh-cc-lb-rounds">${strip}</span><span class="bh-cc-num">${tm.kills}</span><span class="bh-cc-num">${tm.wins}</span><span class="bh-cc-total">${tm.points}<small>pts</small></span><span class="bh-cc-chev" aria-hidden="true"></span></summary>
      <div class="bh-cc-open">
        <div class="bh-cc-kpis"><div><small>Colocação média</small><b>${tm.avg!=null?tm.avg.toFixed(1).replace(".",",")+"º":"—"}</b></div><div><small>Melhor colocação</small><b>${ord(tm.best)}</b></div><div><small>Quedas jogadas</small><b>${tm.played}/${rounds.length}</b></div><div><small>Mortes</small><b>${tm.deaths}</b></div></div>
        <div class="bh-cc-open-grid"><section><h4>Kills de cada jogador</h4>${roster}</section><section><h4>Queda a queda</h4>${perRound}</section></div>
      </div></details>`;
  }).join("");
  return `<div class="bh-cc-lb">${head}${rows}</div>
    <p class="bh-cc-foot">Desempate: pontos, Booyahs, kills e menos mortes. Só entram quedas homologadas pela organização. Clique num time para ver os kills de cada jogador.</p>`;
}

/* ---------- Quedas ---------- */
function roundsPanel(d){
  const {rounds}=d;
  const first=(rounds.slice().reverse().find(r=>r.status==="done")||rounds.find(r=>r.status==="live")||rounds[0]||{}).no;
  const chips=`<div class="bh-cc-chips" role="tablist" aria-label="Quedas">${rounds.map(r=>`<button type="button" role="tab" class="bh-cc-chip" data-cc-round="${r.no}" data-s="${r.status}" aria-selected="${r.no===first}"><b>${h(r.label)}</b><small>${r.status==="done"?"Finalizada":r.status==="live"?"Ao vivo":"Aguardando"}</small></button>`).join("")}</div>`;
  const panes=rounds.map(r=>{
    const meta=`<div class="bh-cc-rmeta"><span><small>Mapa</small><b>${h(r.map)}</b></span><span><small>Booyah</small><b>${r.booyah?h(r.booyah):"—"}</b></span><span><small>Kills na queda</small><b>${r.kills}</b></span><span><small>MVP</small><b>${r.mvp?`${h(r.mvp.name)} · ${r.mvp.kills} kills`:"—"}</b></span></div>`;
    const body=r.status!=="done"
      ?empty(r.status==="live"?"Queda em andamento":"Queda ainda não jogada",r.status==="live"?"O resultado aparece aqui assim que a organização homologar.":"Quando a queda for jogada e homologada, o histórico completo aparece aqui.")
      :`<div class="bh-cc-qt">${r.rows.map((row,i)=>`<details class="bh-cc-qrow">
          <summary><span class="bh-cc-pos" data-rank="${row.placement<=3?row.placement:"n"}">${row.placement}º</span><span class="bh-cc-team">${guildMark(row.team.guild)}<span><b>${h(row.team.name)}</b><small>${row.team.guild?h(row.team.guild.tag):"Sem guilda"}</small></span></span>
            <span class="bh-cc-num" title="Kills">${row.kills}<small>kills</small></span><span class="bh-cc-total">${row.points}<small>pts</small></span><span class="bh-cc-chev" aria-hidden="true"></span></summary>
          <ul class="bh-cc-plist">${row.players.map(p=>`<li><span class="bh-cc-av" aria-hidden="true">${h(initials(p.name))}</span><span>${playerName(p)}</span><b>${p.kills==null?"–":p.kills+" kills"}</b></li>`).join("")||'<li class="bh-cc-mute">Kills por jogador não lançados nesta queda.</li>'}</ul>
        </details>`).join("")}</div>`;
    return `<section class="bh-cc-round" data-cc-round-pane="${r.no}"${r.no===first?"":" data-cc-hide"}><h3 class="bh-cc-sr">${h(r.label)}</h3>${meta}${body}</section>`;
  }).join("");
  return `${chips}<div class="bh-cc-rounds">${panes}</div>`;
}

/* ---------- Times inscritos ---------- */
function teamsPanel(d,myReg){
  if(!d.teams.length)return empty("Nenhum time inscrito ainda","Os squads aparecem aqui assim que criarem a sala do campeonato.");
  const list=d.teams.slice().sort((a,b)=>String(a.createdAt).localeCompare(String(b.createdAt))||a.id-b.id);
  return `<ul class="bh-cc-teams">${list.map(tm=>`<li class="bh-cc-tcard${isMe(tm)?" is-me":""}${tm.forming?" is-forming":""}">
      <header>${guildMark(tm.guild,"md")}<div><h4>${h(tm.name)} ${formingTag(tm)}</h4>${guildLine(tm.guild)}</div><span class="bh-cc-tpos" title="Colocação atual">${tm.played?tm.rank+"º":"—"}</span></header>
      <ul>${tm.players.map(p=>`<li><span class="bh-cc-av" aria-hidden="true">${h(initials(p.name))}</span>${playerName(p)}${p.discordId&&p.discordId===tm.captainId?' <span class="bh-cc-cap" title="Capitão">C</span>':""}${p.role==="reserva"?' <small class="bh-cc-mute">reserva</small>':""}</li>`).join("")||`<li class="bh-cc-mute">Capitão: ${h(tm.captain)}</li>`}</ul>
      <footer><span><b>${tm.points}</b> pts</span><span><b>${tm.kills}</b> kills</span><span><b>${tm.wins}</b> booyah</span></footer></li>`).join("")}</ul>`;
}

/* ---------- Guildas ---------- */
function guildsPanel(d){
  if(!d.guilds.length)return empty("Nenhuma guilda ainda","As guildas aparecem aqui com a soma dos pontos dos seus times.");
  return `<ol class="bh-cc-guilds">${d.guilds.map(g=>`<li class="bh-cc-gcard${g.rank<=3&&g.points?" is-top":""}">
      ${medal(g.rank)}${guildMark(g.guild,"lg")}
      <div class="bh-cc-gname"><h4>${g.guild?h(g.guild.name):"Sem guilda"}</h4><small>${g.guild?`${h(g.guild.tag)} · `:""}${plural(g.teams.length,"time","times")}: ${g.teams.map(tm=>h(tm.name)).join(", ")}</small></div>
      <dl><div><dt>Pontos</dt><dd>${g.points}</dd></div><div><dt>Kills</dt><dd>${g.kills}</dd></div><div><dt>Booyah</dt><dd>${g.wins}</dd></div><div><dt>Melhor queda</dt><dd>${ord(g.best)}</dd></div><div><dt>Melhor time</dt><dd>${g.bestRank?g.bestRank+"º":"—"}</dd></div></dl>
      ${g.guild?`<a class="bh-cc-glink" href="/guilda/${n0(g.guild.id)}" aria-label="Ver guilda ${h(g.guild.name)}">Ver guilda</a>`:""}</li>`).join("")}</ol>`;
}

/* ---------- Jogadores ---------- */
function playersPanel(d){
  if(!d.killers.length)return empty("Nenhum kill registrado ainda","O ranking de kills aparece quando a organização lançar os kills de cada jogador.");
  const max=Math.max(1,...d.killers.map(p=>p.kills));
  return `<ol class="bh-cc-killers">${d.killers.map((p,i)=>`<li${i<3&&p.kills?' class="is-top"':""}>${medal(i+1)}<span class="bh-cc-av" aria-hidden="true">${h(initials(p.name))}</span>
      <span class="bh-cc-kname"><b>${playerName(p)}</b><small>${h(p.team)} · ${plural(p.played,"queda","quedas")}</small></span>
      <span class="bh-cc-kbar" aria-hidden="true"><i data-w="${Math.round(p.kills/max*20)*5}"></i></span>
      <span class="bh-cc-total">${p.kills}<small>kills</small></span></li>`).join("")}</ol>`;
}

function empty(title,text){return `<div class="bh-cc-empty"><span aria-hidden="true"></span><b>${h(title)}</b><p>${h(text)}</p></div>`;}

/** Conteúdo completo da central (cabeçalho + abas). actions: HTML dos botões do topo. */
function cupCenter(tid,{myReg=null,me="",gameName="",formatTag="",actions=""}={}){
  const d=center.build(tid),t=d.t,s=d.summary;
  ME=String(me||"");MYREG=myReg==null?null:Number(myReg);
  const art=artFor(t.game_id);
  const tabs=[["classificacao","Classificação",s.teams],["quedas","Quedas",`${s.roundsDone}/${s.roundsTotal}`],["times","Times inscritos",s.teams],["guildas","Guildas",d.guilds.filter(g=>g.guild).length],["jogadores","Jogadores",d.killers.length]];
  const tiles=[
    ["Times inscritos",s.forming?`${s.teams}<small>${s.confirmed} confirmados</small>`:s.teams,s.forming?"html":""],
    ["Quedas",`${s.roundsDone}<small>/${s.roundsTotal}</small>`,"html"],
    // Dono (2026-12-02): no topo, as premiações no lugar de kills/líder.
    ["🥇 Top 1",prize(t.prize_first),""],
    ["🥈 Top 2",prize(t.prize_second),""],
    ["🥉 Top 3",prize(t.prize_third),""]];
  const hero=`<header class="bh-cc-hero${art?" has-art":""}">${art?`<img class="bh-cc-art" src="${h(art)}" alt="" aria-hidden="true" fetchpriority="high">`:""}<div class="bh-cc-hero-in">
      <div class="bh-cc-hero-top"><span class="bh-cc-kicker">${formatTag}<span>${h(gameName)} · ${h(fmtDay(t.starts_at))}</span></span>${statusChip(t,s)}</div>
      <div class="bh-cc-hero-row"><div><p class="bh-cc-eyebrow">Central do campeonato</p><h1>${h(t.title)}</h1></div><div class="bh-cc-actions">${actions}</div></div>
      <dl class="bh-cc-tiles">${tiles.map(([k,v,mode])=>`<div><dt>${k}</dt><dd>${mode?v:h(String(v))}</dd></div>`).join("")}</dl>
      <div class="bh-cc-progress" aria-label="${s.roundsDone} de ${s.roundsTotal} quedas homologadas"><i data-w="${s.roundsTotal?Math.round(s.roundsDone/s.roundsTotal*20)*5:0}"></i></div>
    </div></header>`;
  const nav=`<nav class="bh-cc-tabs" role="tablist" aria-label="Seções do campeonato">${tabs.map(([id,label,count],i)=>`<a role="tab" href="#${id}" data-cc-tab="${id}" aria-selected="${i===0}">${label}<span>${h(String(count))}</span></a>`).join("")}</nav>`;
  const panels=[["classificacao","Classificação geral",standingsPanel(d,myReg)],["quedas","Histórico de quedas",roundsPanel(d)],["times","Times inscritos",teamsPanel(d,myReg)],["guildas","Classificação das guildas",guildsPanel(d)],["jogadores","Ranking de kills",playersPanel(d)]]
    .map(([id,title,html],i)=>`<section class="bh-cc-panel" id="${id}" data-cc-panel="${id}"${i===0?"":" data-cc-hide"}><h2 class="bh-cc-ptitle">${title}</h2>${html}</section>`).join("");
  return `<div class="bh-cc" data-cc>${hero}${nav}<div class="bh-cc-body">${panels}</div></div>`;
}
module.exports={cupCenter};
