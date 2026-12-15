"use strict";
// Aba GUILDA do launcher (dono, 15 Dez 2026): página só da guilda e do chat dela, sem o topo nem o rodapé do site.
// O launcher abre /launcher/guilda e não deixa sair dela (ver MainWindow.xaml.cs, aba "guilda").
const c=require("./index");
const community=require("../../src/community");
const social=require("../../src/social");
const {findGame}=require("../../src/games");
const {html:h,fmtDay}=require("../../src/security");

function launcherGuildPage(session,wanted){
  const mine=community.guildsFor(session.userId);
  const g=mine.find(x=>Number(x.id)===Number(wanted))||mine[0]||null;
  if(!g){
    return c.page({title:"Guilda",bare:true,styles:["launcher-guilda.css"],motion:false,body:`<div class="lg lg-empty">
  <div class="lg-empty-card">
    <span class="lg-eyebrow">SUA GUILDA</span>
    <h1>Você ainda não tem guilda</h1>
    <p>Crie a sua ou entre numa com o convite do líder. Depois, a guilda e o chat dela aparecem aqui.</p>
    <a class="lg-btn" href="/minhas-guildas">Criar ou entrar numa guilda</a>
  </div></div>`});
  }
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
  const body=`<div class="lg" data-guild="${Number(g.id)}" data-me="${h(session.userId)}">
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
