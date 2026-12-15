"use strict";
// Aba GUILDA do launcher (dono, 15 Dez 2026): página só da guilda e do chat dela, sem o topo nem o rodapé do site.
// O launcher abre /launcher/guilda e não deixa sair dela (ver MainWindow.xaml.cs, aba "guilda").
const c=require("./index");
const community=require("../../src/community");
const social=require("../../src/social");
const {findGame}=require("../../src/games");
const {html:h,fmtDay}=require("../../src/security");

const ICO={plus:'<path d="M12 5v14M5 12h14"/>',key:'<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3M15 8l2 2"/>',
  shield:'<path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z"/>'};
const ico=(k,sz)=>`<svg viewBox="0 0 24 24" width="${sz}" height="${sz}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICO[k]}</svg>`;

/** Entrada da aba (dono, 15 Dez): 2 módulos no meio — CRIAR GUILDA / MINHA GUILDA — e Entrar com convite embaixo. */
function hub(session,mine){
  const G=require("./guilds");
  const minha=!mine.length
    ?`<div class="lgh-card is-off"><span class="lgh-ico">${ico("shield",44)}</span><b>MINHA GUILDA</b><small>Você ainda não está em nenhuma guilda.</small></div>`
    :mine.length===1
      ?`<a class="lgh-card" href="/guilda/${Number(mine[0].id)}"><span class="lgh-ico">${community.guildLogo(mine[0])?`<img src="${h(community.guildLogo(mine[0]))}" alt="" referrerpolicy="no-referrer">`:ico("shield",44)}</span><b>MINHA GUILDA</b><small>${h(mine[0].name)} · membros, chat, times e mais</small></a>`
      :`<div class="lgh-card lgh-card--list"><span class="lgh-ico">${ico("shield",44)}</span><b>MINHAS GUILDAS</b><div class="lgh-list">${mine.map(x=>{const xg=findGame(x.game_id,{includeLegacy:true});
        return `<a href="/guilda/${Number(x.id)}">${h(x.name)}<small>${h(xg?xg.name:"")}</small></a>`;}).join("")}</div></div>`;
  const body=`<div class="lgh" data-guild-root data-guild-page="mine">
  <div class="lgh-in">
    <span class="lg-eyebrow">BLACK HOLE · GUILDAS</span>
    <h1 class="lgh-title">Guildas</h1>
    <div class="lgh-grid">
      <button type="button" class="lgh-card" data-bh-open="guild-create"><span class="lgh-ico">${ico("plus",44)}</span><b>CRIAR GUILDA</b><small>Monte o seu time: nome, tag e logo.</small></button>
      ${minha}
    </div>
    <button type="button" class="lgh-join" data-bh-open="guild-join">${ico("key",20)}<span>Entrar com convite</span></button>
  </div>
  ${G.createDialog(session,"")+G.joinDialog(session)+G.photoDialog("create",session)}
</div>`;
  return c.page({title:"Guilda",bare:true,motion:false,styles:["guildas.css","launcher-guilda.css"],scripts:["ui/guildas.js"],body});
}

function launcherGuildPage(session,wanted){
  const mine=community.guildsFor(session.userId);
  const g=wanted?mine.find(x=>Number(x.id)===Number(wanted))||null:null;
  if(!g)return hub(session,mine);
  const game=findGame(g.game_id,{includeLegacy:true})||{id:String(g.game_id||""),name:"Jogo"};
  const leader=g.role==="owner"||g.owner_discord_id===session.userId;
  const logo=community.guildLogo(g);
  const members=community.guildMembers(g.id).map(m=>({...social.person(m.discord_id,game.id),
    role:m.role==="owner"?"Líder":m.is_staff?"Oficial":(m.custom_role||"Membro")}));
  members.sort((a,b)=>Number(b.online)-Number(a.online)||a.name.localeCompare(b.name,"pt-BR"));
  const online=members.filter(m=>m.online||m.id===String(session.userId)).length;
  const av=(p,cls="")=>`<span class="lg-av ${cls}">${p.avatar?`<img src="${h(p.avatar)}" alt="" loading="lazy" referrerpolicy="no-referrer">`:h(String(p.name||"?").charAt(0))}</span>`;
  const tabs=mine.length>1?`<nav class="lg-tabs" aria-label="Suas guildas">${mine.map(x=>{
    const xg=findGame(x.game_id,{includeLegacy:true});const xl=community.guildLogo(x);
    return `<a class="lg-tab${x.id===g.id?" is-on":""}" href="/launcher/guilda?g=${Number(x.id)}">${xl?`<img src="${h(xl)}" alt="" referrerpolicy="no-referrer">`:""}<span>${h(x.name)}</span><small>${h(xg?xg.name:"")}</small></a>`;}).join("")}</nav>`:"";
  const body=`<div class="lg lg-full" data-guild="${Number(g.id)}" data-me="${h(session.userId)}">
  <aside class="lg-side">
    <div class="lg-id">
      <span class="lg-logo">${logo?`<img src="${h(logo)}" alt="" referrerpolicy="no-referrer">`:`<b>${h(String(g.tag||"").slice(0,4))}</b>`}</span>
      <div><span class="lg-tag">${h(g.tag)}</span><h1>${h(g.name)}</h1><span class="lg-game">${h(game.name)}</span></div>
    </div>
    <dl class="lg-stats">
      <div><dt>Membros</dt><dd>${members.length}</dd></div>
      <div><dt>Online</dt><dd class="lg-on">${online}</dd></div>
      <div><dt>Cargo</dt><dd>${leader?"Líder":"Integrante"}</dd></div>
      <div><dt>Desde</dt><dd>${h(fmtDay(g.joined_at))}</dd></div>
    </dl>
    ${tabs}
    <h2 class="lg-h">Membros</h2>
    <ul class="lg-members">${members.map(m=>`<li>${av(m)}<i class="lg-dot" data-on="${m.online||m.id===String(session.userId)?1:0}"></i><span><b>${h(m.name)}</b><small>${h(m.role)}</small></span></li>`).join("")}</ul>
    <a class="lg-manage" href="/launcher/guilda">← Voltar às guildas</a>
    <a class="lg-manage" href="/guilda/${Number(g.id)}">${leader?"Gerenciar guilda":"Página da guilda"} →</a>
  </aside>
  <section class="lg-chat" aria-label="Chat da guilda">
    <header class="lg-chat-head"><b># geral</b><span>${h(g.name)} · ${online} online de ${members.length}</span></header>
    <div class="lg-msgs" data-msgs aria-live="polite"><p class="lg-hint">Carregando o chat…</p></div>
    <form class="lg-form" data-form>
      <input data-input maxlength="500" autocomplete="off" placeholder="Mensagem para a guilda" aria-label="Mensagem">
      <button type="submit" data-send aria-label="Enviar">Enviar</button>
    </form>
    <p class="lg-ttl">As mensagens somem sozinhas depois de 48 horas.</p>
  </section>
</div>`;
  return c.page({title:"Guilda",bare:true,motion:false,styles:["launcher-guilda.css"],scripts:["ui/launcher-guilda.js"],body});
}
module.exports={launcherGuildPage};
