"use strict";
/*
 * Central do campeonato por quedas — /torneio/:id/chave (dono, 2026-12-03, layout "contraluz").
 * Troféu à direita; à esquerda o título, o seletor de quedas (padrão: todas), a tabela, a faixa
 * da premiação e o MVP. Clicar no nome do time abre os jogadores com as kills (um time por vez).
 * Sem JavaScript: as quedas aparecem empilhadas e cada time abre com <details>.
 * Os dados vêm de src/cup-center.js (só quedas homologadas).
 */
const center=require("../../src/cup-center");
const {html:h,fmtDay}=require("../../src/security");
const {assetUrl}=require("../../src/static-assets");
const fs=require("fs"),path=require("path");

// Banner do troféu (dono, 2026-12-02) para todos os campeonatos; o do jogo fica de reserva.
const artFor=id=>{for(const f of ["central-trofeu.webp",`heroi-${id}.webp`,`jogo-${id}.webp`])if(fs.existsSync(path.join(__dirname,"..","images",f)))return assetUrl("images/"+f);return "";};
const n0=v=>Number(v)||0;
const two=v=>String(v).padStart(2,"0");
const plural=(v,one,many)=>`${n0(v)} ${n0(v)===1?one:many}`;
const playerName=p=>p.discordId?`<a href="/perfil/${h(p.discordId)}">${h(p.name)}</a>`:h(p.name);

/* Premiação: "R$ 1.500,50" → 1500.5; texto sem número (ex.: "A definir") → null. */
function money(v){
  const s=String(v||"").trim();
  if(!s||s==="-"||!/\d/.test(s))return null;
  const m=/(\d[\d.]*)(?:,(\d{1,2}))?/.exec(s);
  if(!m)return null;
  const n=Number(m[1].replace(/\./g,"")+(m[2]?"."+m[2]:""));
  return Number.isFinite(n)?n:null;
}
function brl(n){
  const int=Math.floor(n),cents=Math.round((n-int)*100);
  return "R$ "+String(int).replace(/\B(?=(\d{3})+(?!\d))/g,".")+(cents?","+String(cents).padStart(2,"0"):"");
}
const prizeText=v=>{const s=String(v||"").trim();return s&&s!=="-"?s:"A definir";};

function statusChip(t,s){
  if(t.status==="cancelled")return `<span class="bh-cc-status" data-s="off">Cancelado</span>`;
  if(s.roundsTotal&&s.roundsDone>=s.roundsTotal)return `<span class="bh-cc-status" data-s="end">Encerrado</span>`;
  const startsAt=Date.parse(t.starts_at||"");
  if(s.roundsDone===0&&Number.isFinite(startsAt)&&startsAt>Date.now())return `<span class="bh-cc-status" data-s="open">Começa ${h(fmtDay(t.starts_at))}</span>`;
  if(t.status==="closed"||s.roundsDone>0)return `<span class="bh-cc-status" data-s="live"><i aria-hidden="true"></i>Em andamento</span>`;
  return `<span class="bh-cc-status" data-s="open">Inscrições abertas</span>`;
}

/* Jogadores do time, um por linha, com as kills (o que mais matou ganha a coroa). */
function playersList(players){
  const list=players.slice().sort((a,b)=>n0(b.kills)-n0(a.kills));
  if(!list.length)return `<li class="is-empty"><span aria-hidden="true">└</span><span>Sem jogadores cadastrados neste time.</span></li>`;
  if(list.every(p=>p.kills==null||p.kills===""))return `<li class="is-empty"><span aria-hidden="true">└</span><span>Kills por jogador ainda não lançados.</span></li>`;
  return list.map((p,i)=>`<li><span aria-hidden="true">└</span><span class="bh-cc-pname">${playerName(p)}${i===0&&n0(p.kills)>0?' <span class="bh-cc-crown" title="Mais kills do time">👑</span>':""}</span><b>${p.kills==null||p.kills===""?"–":plural(p.kills,"kill","kills")}</b></li>`).join("");
}

/* Uma linha da tabela: <details> com o grupo da queda (um time aberto por vez). */
function row({pos,team,kills,booyah,points,players,isMe,group}){
  const forming=team.forming?`<em class="bh-cc-forming" title="Time ainda montando a sala">Montando ${n0(team.filled)}/${n0(team.size)}</em>`:"";
  return `<details class="bh-cc-row${isMe?" is-me":""}${team.forming?" is-forming":""}" name="${group}" data-cc-row>
    <summary><b class="bh-cc-pos" data-rank="${pos<=3?pos:"n"}">${two(pos)}</b><span class="bh-cc-team"><b>${h(team.name)}</b>${isMe?'<em class="bh-cc-you">Seu time</em>':""}${forming}<i class="bh-cc-chev" aria-hidden="true"></i></span><span class="bh-cc-kills">${plural(kills,"kill","kills")}</span><span class="bh-cc-booyah">${n0(booyah)} booyah</span><b class="bh-cc-pts">${n0(points)}</b></summary>
    <ul class="bh-cc-players">${playersList(players)}</ul></details>`;
}

function empty(title,text){return `<div class="bh-cc-empty"><b>${h(title)}</b><p>${h(text)}</p></div>`;}

// embed (12 Dez 2026): dentro da aba Partidas da tela padr\u00e3o do campeonato. Sem arte, t\u00edtulo, bot\u00f5es e pr\u00eamios
// (esses j\u00e1 est\u00e3o no topo e na aba Premia\u00e7\u00e3o); fica a classifica\u00e7\u00e3o por queda e o MVP.
function cupCenter(tid,{myReg=null,me="",gameName="",formatTag="",actions="",embed=false,data=null}={}){
  const d=data||center.build(tid),t=d.t,s=d.summary;
  const mine=n0(myReg)||null,meId=String(me||"");
  const isMe=tm=>(mine!=null&&tm.id===mine)||(meId&&(tm.captainId===meId||tm.players.some(p=>p.discordId===meId)));
  const art=artFor(t.game_id);

  // Todas as quedas: classificação geral (com os times ainda montando a sala no fim).
  const allRows=d.teams.length
    ?d.teams.map((tm,i)=>row({pos:i+1,team:tm,kills:tm.kills,booyah:tm.wins,points:tm.points,players:tm.players.map(p=>({...p,kills:p.played?p.kills:null})),isMe:isMe(tm),group:"cc-all"})).join("")
    :"";
  let views=[{id:"all",label:embed?"Hist\u00f3rico geral":"Todas as quedas",body:allRows?`<div class="bh-cc-table">${allRows}</div>`:empty("Nenhum time inscrito ainda","A classificação aparece assim que os primeiros squads entrarem.")}]
    .concat(d.rounds.map(r=>({id:String(r.no),label:r.label,
      body:r.status!=="done"
        ?empty(r.status==="live"?"Queda em andamento":"Queda ainda não jogada",r.status==="live"?"O resultado aparece aqui assim que a organização homologar.":"Quando a queda for jogada e homologada, o resultado aparece aqui.")
        :`<div class="bh-cc-table">${r.rows.map((x,i)=>row({pos:i+1,team:x.team,kills:x.kills,booyah:x.placement===1?1:0,points:x.points,players:x.players,isMe:isMe(x.team),group:"cc-q"+r.no})).join("")}</div>`})));

  // Tela do campeonato: Queda 1, 2, 3\u2026 e o Hist\u00f3rico geral por \u00faltimo; abre na \u00faltima queda jogada.
  let sel="all";
  if(embed&&views.length>1){views=views.slice(1).concat(views[0]);const played=d.rounds.filter(r=>r.status==="done");sel=played.length?String(played[played.length-1].no):"all";}
  const nav=`<nav class="bh-cc-q" role="tablist" aria-label="Escolher a queda">${views.map((v,i)=>`<button type="button" role="tab" data-cc-q="${v.id}" aria-selected="${v.id===sel}">${h(v.label)}</button>`).join("")}</nav>`;
  const panes=views.map((v,i)=>`<section class="bh-cc-view" data-cc-view="${v.id}"${v.id===sel?"":" data-cc-hide"} aria-label="${h(v.label)}">${v.body}</section>`).join("");

  // Premiação: total + 1º/2º/3º (quem levou só depois de encerrar).
  const finished=s.roundsTotal>0&&s.roundsDone>=s.roundsTotal;
  const podium=d.teams.filter(tm=>!tm.forming);
  const prizes=[["1º lugar",t.prize_first,"1"],["2º lugar",t.prize_second,"2"],["3º lugar",t.prize_third,"3"]];
  const values=prizes.map(p=>money(p[1])).filter(v=>v!=null);
  const total=values.length?brl(values.reduce((a,v)=>a+v,0)):"A definir";
  const band=`<div class="bh-cc-prize"><div class="bh-cc-prize-total"><span>🏆 Premiação total</span><b>${h(total)}</b></div>${prizes.map(([label,v,k],i)=>`<div class="bh-cc-prize-item" data-p="${k}"><span>${label}</span><b>${h(prizeText(v))}</b><small>${finished&&podium[i]?h(podium[i].name):"Em disputa"}</small></div>`).join("")}</div>`;

  // MVP: o que mais matou em todas as quedas (padrão) ou na queda escolhida.
  const mvpLine=(id,m)=>`<p class="bh-cc-mvp" data-cc-mvp="${id}"${id===sel?"":" data-cc-hide"}><span class="bh-cc-mvp-tag">MVP</span>${m?`<b class="bh-cc-mvp-name">${h(m.name)}</b><span class="bh-cc-mvp-team">${h(m.team||"")}</span><b class="bh-cc-mvp-kills">${plural(m.kills,"kill","kills")}</b>`:`<span class="bh-cc-mvp-team">aparece quando as kills forem lançadas</span>`}</p>`;
  const top=s.topKiller;
  const mvps=mvpLine("all",top?{name:top.name,team:top.team,kills:top.kills}:null)+d.rounds.map(r=>mvpLine(String(r.no),r.mvp)).join("");

  const meta=`${formatTag}<span>${h(gameName)} · ${h(fmtDay(t.starts_at))} · ${plural(s.teams,"time","times")} · ${plural(s.roundsTotal,"queda","quedas")}</span>${statusChip(t,s)}`;
  if(embed)return `<div class="bh-cc bh-cc--embed" data-cc><div class="bh-cc-main">${nav}${panes}<div class="bh-cc-award"><div class="bh-cc-mvps">${mvps}</div></div></div></div>`;
  return `<div class="bh-cc" data-cc>
    ${art?`<div class="bh-cc-art" aria-hidden="true"><img src="${h(art)}" alt="" fetchpriority="high"></div>`:""}
    <div class="bh-cc-actions">${actions}</div>
    <div class="bh-cc-main">
      <header class="bh-cc-head"><div class="bh-cc-meta">${meta}</div><h1>${h(t.title)}</h1></header>
      ${nav}${panes}
      <div class="bh-cc-award">${band}<div class="bh-cc-mvps">${mvps}</div></div>
    </div></div>`;
}
module.exports={cupCenter,money,brl};
