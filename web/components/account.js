"use strict";
/*
 * DASHBOARD — "Minha conta" (conta real e preview da organização em
 * /admin/preview/conta). Tema VOID (roxo e preto): o buraco negro novo
 * (motion/void-hole.js) fica FIXO atrás da página inteira; a identidade abre
 * num cartão de vidro e Ficha, Perfil competitivo e Histórico são painéis de
 * vidro por cima da cena. Visual em web/account.css. Os formulários (perfil por jogo) seguem POSTs com CSRF,
 * inclusive sem JavaScript (disclosures nativos).
 */
const c=require("./index");
const {GAMES,findGame}=require("../../src/games");
const community=require("../../src/community");
const profiles=require("../../src/profiles");
const {PLATFORMS,REGIONS}=profiles;
const {html:h,fmtDay}=require("../../src/security");
const identity=require("./identity");
const {competitiveBlock}=require("./player-competitive");
const {localPlayerPhoto}=require("../../src/player-profile-uploads");

const csrf=s=>`<input type="hidden" name="csrf" value="${h(s.csrf)}">`;
const opt=(value,label,sel)=>`<option value="${h(value)}"${sel===value?" selected":""}>${h(label)}</option>`;
const SOCIALS=[["youtube","YouTube"],["tiktok","TikTok"],["twitch","Twitch"],["instagram","Instagram"],["livepix","LivePix"],["discord","Discord"]];
// Sugestões (datalist) pra nivelar os valores sem travar: o jogador ainda pode digitar o seu.
const DEVICE_SUGGESTIONS=["PC","Notebook","PlayStation 5","PlayStation 4","Xbox Series X/S","Xbox One","Celular Android","iPhone","Nintendo Switch"];
const COUNTRIES=["Brasil","Portugal","Argentina","Chile","Uruguai","Paraguai","Colômbia","Peru","México","Estados Unidos","Espanha"];
const UF_STATES=["Acre","Alagoas","Amapá","Amazonas","Bahia","Ceará","Distrito Federal","Espírito Santo","Goiás","Maranhão","Mato Grosso","Mato Grosso do Sul","Minas Gerais","Pará","Paraíba","Paraná","Pernambuco","Piauí","Rio de Janeiro","Rio Grande do Norte","Rio Grande do Sul","Rondônia","Roraima","Santa Catarina","São Paulo","Sergipe","Tocantins"];
const datalistOf=(id,items)=>`<datalist id="${id}">${items.map(v=>`<option value="${h(v)}"></option>`).join("")}</datalist>`;

/**
 * Painel de CONFIGURAÇÃO do perfil (abre no modal pela engrenagem). Reúne tudo que
 * o jogador edita: bio, idade, aparelho, país, estado, atuação (criador/jogador pro)
 * e redes sociais. Títulos NÃO entram — são só do ADM (community.adminSetTitles).
 * Pré-preenche com account; o backend (community.updateFicha) valida e saneia.
 */
function configForm(session,account){
  const profile=account&&account.profile&&typeof account.profile==="object"?account.profile:{};
  const birthdate=typeof profile.birthdate==="string"?profile.birthdate:"";
  const soc=profile.socials&&typeof profile.socials==="object"?profile.socials:{};
  const highlights=Array.isArray(profile.highlights)?profile.highlights:[];
  const extraRaw=profile.socialExtra&&typeof profile.socialExtra==="object"?profile.socialExtra:{};
  const extra={name:typeof extraRaw.name==="string"?extraRaw.name:"",url:typeof extraRaw.url==="string"?extraRaw.url:""};
  const roles=Array.isArray(profile.roles)?profile.roles:[];
  const device=typeof profile.device==="string"?profile.device:"";
  const country=typeof profile.country==="string"?profile.country:"";
  const state=typeof profile.state==="string"?profile.state:"";
  const bio=typeof account.bio==="string"?account.bio:"";
  const today=new Date().toISOString().slice(0,10);
  const check=(name,label,on,locked=false)=>`<label class="bh-check"${locked?' data-locked="1"':""}><input type="checkbox" name="${name}" value="on"${on&&!locked?" checked":""}${locked?" disabled":""}><span>${h(label)}</span></label>`;
  const inGuild=community.guildsFor(account.discord_id).length>0;
  const setup=identity.setupOf(account);
  return `<form class="bh-stack" method="post" action="/perfil/ficha" data-config-form>${csrf(session)}
    <div class="bh-field"><label for="cfg-bio">Biografia</label>
      <textarea class="bh-input" id="cfg-bio" name="bio" rows="3" maxlength="240" placeholder="Escreva o que quiser sobre você." data-char-input>${h(bio)}</textarea>
      <span class="bh-muted bh-char-count" data-char-count>${bio.length}/240</span></div>
    <div class="bh-row">
      <div class="bh-field"><label for="cfg-bd">Data de nascimento</label>
        <input class="bh-input" id="cfg-bd" name="birthdate" type="date" max="${h(today)}" value="${h(birthdate)}">
        <span class="bh-muted">Só a idade aparece.</span></div>
      <div class="bh-field"><label for="cfg-device">Aparelho</label>
        <input class="bh-input" id="cfg-device" name="device" maxlength="48" value="${h(device)}" list="cfg-aparelhos" placeholder="Ex.: PC, PS5, iPhone 13"></div>
    </div>
    <div class="bh-row">
      <div class="bh-field"><label for="cfg-country">País</label>
        <input class="bh-input" id="cfg-country" name="country" maxlength="56" value="${h(country)}" list="cfg-paises" placeholder="Ex.: Brasil"></div>
      <div class="bh-field"><label for="cfg-state">Estado</label>
        <input class="bh-input" id="cfg-state" name="state" maxlength="56" value="${h(state)}" list="cfg-estados" placeholder="Ex.: São Paulo"></div>
    </div>
    <fieldset class="bh-field"><legend>Atuação</legend>
      <div class="bh-check-row">${check("creator","Criador de conteúdo",roles.includes("creator"))}${check("pro","Jogador profissional",roles.includes("pro"))}${check("lfg","Busco guilda",roles.includes("lfg"),inGuild)}</div>${inGuild?'<p class="bh-hint">“Busco guilda” fica travado enquanto você estiver em uma guilda.</p>':""}</fieldset>
    <fieldset class="bh-field bh-setup"><legend>Setup</legend>
      <p class="bh-hint">Toque no ícone do que você usa e escreva o modelo.</p>
      <div class="bh-setup-pick">${setup.map(item=>`<label class="bh-setup-chip"><input type="checkbox" name="setup_on_${item.key}" value="on" data-setup-toggle="${item.key}"${item.name?" checked":""}>${item.icon}<span>${h(item.label)}</span></label>`).join("")}</div>
      <div class="bh-setup-fields">${setup.map(item=>`<div class="bh-field bh-setup-field" data-setup-field="${item.key}"><label for="ficha-setup-${item.key}">${h(item.label)}</label><input class="bh-input" id="ficha-setup-${item.key}" name="setup_${item.key}" maxlength="48" autocomplete="off" placeholder="Modelo do seu ${h(item.label.toLowerCase())}" value="${h(item.name)}"></div>`).join("")}</div></fieldset>
    <fieldset class="bh-field"><legend>Redes sociais</legend>
      ${SOCIALS.map(([key,label])=>`<div class="bh-field"><label for="ficha-social-${key}">${label}</label>
        <input class="bh-input" id="ficha-social-${key}" name="social_${key}" type="url" inputmode="url" maxlength="300" placeholder="https://..." value="${h(typeof soc[key]==="string"?soc[key]:"")}"></div>`).join("")}
      <div class="bh-field bh-social-extra"><label for="ficha-social-extra-name">Extra</label>
        <span class="bh-hint">Tem algo que não está na lista (Kick, X, site, portfólio)? Dê um nome e cole o link.</span>
        <div class="bh-social-extra-row">
          <input class="bh-input" id="ficha-social-extra-name" name="social_extra_name" maxlength="24" autocomplete="off" placeholder="Nome (ex.: Kick)" aria-label="Nome do link extra" value="${h(extra.name)}">
          <input class="bh-input" name="social_extra_url" type="url" inputmode="url" maxlength="300" placeholder="https://..." aria-label="Link extra" value="${h(extra.url)}">
        </div></div>
      <span class="bh-muted">Só links https. Deixe em branco para esconder a rede.</span></fieldset>
    <fieldset class="bh-field"><legend>Highlights (vídeos)</legend>
      <span class="bh-muted">Até 4 vídeos das suas melhores jogadas (YouTube, TikTok, Twitch, Instagram…). Eles aparecem no seu perfil.</span>
      ${[0,1,2,3].map(i=>{const hl=highlights[i]||{};const n=i+1;return `<div class="bh-row bh-hl-fields">
        <div class="bh-field"><label for="ficha-hl-url-${n}">Vídeo ${n}</label>
          <input class="bh-input" id="ficha-hl-url-${n}" name="highlight_url_${n}" type="url" inputmode="url" maxlength="300" placeholder="https://youtube.com/watch?v=..." value="${h(typeof hl.url==="string"?hl.url:"")}"></div>
        <div class="bh-field"><label for="ficha-hl-title-${n}">Título do vídeo ${n}</label>
          <input class="bh-input" id="ficha-hl-title-${n}" name="highlight_title_${n}" maxlength="60" placeholder="Ex.: Clutch 1v4" value="${h(typeof hl.title==="string"?hl.title:"")}"></div></div>`;}).join("")}</fieldset>
    <p class="bh-config-msg" data-config-msg role="status" aria-live="polite" hidden></p>
    <div class="bh-dash-form-actions">${c.button({label:"Salvar",type:"submit"})}
      <button class="bh-btn" data-variant="ghost" type="button" data-bh-close>Cancelar</button></div>
    ${datalistOf("cfg-aparelhos",DEVICE_SUGGESTIONS)}${datalistOf("cfg-paises",COUNTRIES)}${datalistOf("cfg-estados",UF_STATES)}</form>`;
}

/** Modal do painel de configuração (nativo <dialog>; abre pela engrenagem). */
function configModal(session,account){
  return `<dialog class="bh-modal bh-config-modal" id="config-perfil" aria-labelledby="config-perfil-titulo">${c.glassCard(
    `<button type="button" class="bh-id-x" data-bh-close aria-label="Fechar">×</button>
     <div class="bh-stack"><h3 id="config-perfil-titulo">Configurar perfil</h3>
     ${configForm(session,account)}</div>`)}</dialog>`;
}

/** Professional facts keep their existing config.js update hooks. */
function fichaProBlock(account,extras){
  const profile=account&&account.profile&&typeof account.profile==="object"?account.profile:{};
  const roles=Array.isArray(profile.roles)?profile.roles:[];
  const vazio=t=>`<span class="bh-id-empty">${h(t)}</span>`;
  const txt=v=>(typeof v==="string"&&v.trim())?`<b class="bh-num">${h(v.trim())}</b>`:vazio("Não informado");
  const idade=extras.age===null?vazio("Não informada"):`<b class="bh-num">${extras.age}</b> anos`;
  const badges=[
    roles.includes("creator")?`<span class="bh-fp-badge" data-role="creator">Criador de conteúdo</span>`:"",
    roles.includes("pro")?`<span class="bh-fp-badge" data-role="pro">Jogador profissional</span>`:"",
  ].filter(Boolean).join("");
  return `<div class="bh-fp"><dl class="bh-fp-grid">
    <div><dt>Idade</dt><dd data-fp="idade">${idade}</dd></div>
    <div><dt>Aparelho</dt><dd data-fp="device">${txt(profile.device)}</dd></div>
    <div><dt>País</dt><dd data-fp="country">${txt(profile.country)}</dd></div>
    <div><dt>Estado</dt><dd data-fp="state">${txt(profile.state)}</dd></div>
  </dl><div class="bh-fp-roles" data-fp-roles>${badges}</div>${identity.setupBlock(account,{keepEmpty:true})}</div>`;
}

function profileEditor(session,p,game){
  const name=h(game?.name||"Jogo");
  return `<details class="bh-dash-edit"><summary aria-label="Editar perfil de ${name}">Editar perfil</summary>
    <div class="bh-dash-editor">${profileForm(session,p)}
      <details class="bh-dash-remove" data-bh-center><summary aria-label="Remover perfil de ${name}">Remover perfil</summary>
        <div class="bh-dash-remove-body"><p>Remover o perfil de ${name}?</p><p>Os outros perfis não serão alterados.</p>
          <form class="bh-dash-remove-form" method="post" action="/perfil/jogo/remover">${csrf(session)}<input type="hidden" name="game" value="${h(p.game_id)}">${c.button({label:"Confirmar remoção",variant:"danger",type:"submit"})}</form></div>
      </details></div></details>`;
}

function profileForm(session,existing){
  const taken=new Set(profiles.profilesFor(session.userId).map(p=>p.game_id));
  // Novo: só jogos ainda sem perfil. Editar: trava o jogo.
  const options=GAMES.filter(g=>existing?g.id===existing.game_id:!taken.has(g.id));
  if(!options.length&&!existing)return "";
  const p=existing||{};
  const uid=h(p.game_id||"novo");
  const gameField=existing
    ? `<input type="hidden" name="game" value="${h(existing.game_id)}"><p class="bh-label">${h(findGame(existing.game_id)?.name||existing.game_id)}</p>`
    : `<select class="bh-input" id="game-novo" name="game" required><option value="" disabled selected>Escolha o jogo</option>${options.map(g=>opt(g.id,g.name)).join("")}</select>`;
  // Só foto enviada ao site; link externo antigo não é exibido nem editável.
  const photo=localPlayerPhoto(p.photo_url);
  return `<form class="bh-stack bh-career-form" method="post" action="/perfil/jogo" enctype="multipart/form-data" data-career-form data-photo-default="upload">${csrf(session)}
    <div class="bh-field"><label${existing?"":' for="game-novo"'}>Jogo</label>${gameField}</div>
    <fieldset class="bh-field bh-career-photo"><legend>Foto do jogador</legend>
      <div class="bh-career-photo-row"><span class="bh-career-photo-preview" data-career-photo-preview>${photo?`<img src="${h(photo)}" alt="Prévia da foto do jogador" referrerpolicy="no-referrer">`:'<span aria-hidden="true">+</span>'}</span>
        <div><p class="bh-muted">Opcional e específica deste jogo.</p><div class="bh-career-photo-actions"><button class="bh-btn" data-variant="ghost" type="button" data-career-photo-mode="upload" aria-pressed="true">Enviar imagem</button></div></div></div>
      <div data-career-photo-panel="upload"><label for="photo-${uid}">Arquivo PNG, JPG ou WebP</label><input class="bh-input" id="photo-${uid}" name="photo" type="file" accept="image/png,image/jpeg,image/webp"><span class="bh-muted">Até 10 MB.</span></div>
      ${existing&&photo?`<label class="bh-check bh-career-remove"><input type="checkbox" name="remove_photo" value="1"><span>Remover foto deste jogo</span></label>`:""}
      <p class="bh-career-photo-msg" data-career-photo-msg role="alert" hidden></p>
    </fieldset>
    <div class="bh-field"><label for="nick-${uid}">Apelido no jogo</label>
      <input class="bh-input" id="nick-${uid}" name="nickname" required minlength="2" maxlength="32" value="${h(p.nickname||"")}" placeholder="Seu nome competitivo"></div>
    <div class="bh-field"><label for="ingame-${uid}">ID no jogo (opcional)</label><input class="bh-input" id="ingame-${uid}" name="ingame_id" maxlength="40" value="${h(p.ingame_id||"")}" placeholder="Ex.: Nome#BR1"></div>
    <div class="bh-row">
      <div class="bh-field"><label for="platform-${uid}">Plataforma</label><select class="bh-input" id="platform-${uid}" name="platform"><option value="">—</option>${PLATFORMS.map(x=>opt(x,x.toUpperCase(),p.platform)).join("")}</select></div>
      <div class="bh-field"><label for="region-${uid}">Região</label><select class="bh-input" id="region-${uid}" name="region"><option value="">—</option>${REGIONS.map(x=>opt(x,x,p.region)).join("")}</select></div>
    </div>
    <div class="bh-dash-form-actions">${c.button({label:existing?"Salvar perfil":"Criar perfil",type:"submit"})}
      <button class="bh-btn" data-variant="ghost" type="reset" data-account-cancel>Cancelar</button></div></form>`;
}

function careerModal(session,gameProfiles,careerError=""){
  const profilesHtml=gameProfiles.length?gameProfiles.map(p=>{
    const game=findGame(p.game_id,{includeLegacy:true}),name=game?.name||"Jogo";
    return `<article class="bh-career-item"><div class="bh-career-item-head">${localPlayerPhoto(p.photo_url)?`<img src="${h(localPlayerPhoto(p.photo_url))}" alt="" referrerpolicy="no-referrer">`:""}<div><strong>${h(name)}</strong><span>${h(p.nickname)}</span></div></div>${profileEditor(session,p,game)}</article>`;
  }).join(""):'<p class="bh-muted">Você ainda não adicionou um jogo à sua carreira.</p>';
  const add=profileForm(session,null);
  return `<dialog class="bh-modal bh-career-modal" id="carreira-perfil" aria-labelledby="carreira-perfil-titulo">${c.glassCard(
    `<button type="button" class="bh-id-x" data-bh-close aria-label="Fechar">×</button><div class="bh-stack"><h3 id="carreira-perfil-titulo">Painel de carreira</h3><p class="bh-muted">Organize seus perfis por jogo.</p>${careerError?`<p class="bh-career-photo-msg" data-career-server-error role="alert">${h(careerError)}</p>`:""}<div class="bh-career-list">${profilesHtml}</div>${add?`<details class="bh-career-add"><summary>Adicionar perfil</summary><div class="bh-dash-editor">${add}</div></details>`:'<p class="bh-muted">Você já tem perfil em todos os jogos disponíveis.</p>'}</div>`)}</dialog>`;
}

/** Data curta pt-BR (ex.: "14 de nov. de 2026"). */
function fmtDate(iso){
  const d=new Date(String(iso||"").replace(" ","T"));
  if(Number.isNaN(d.getTime()))return "";
  return d.toLocaleDateString("pt-BR",{day:"2-digit",month:"short",year:"numeric"});
}
/** Linha do histórico: foto + nome + data do campeonato e o resultado do time. */
function historyRow(ch){
  const photo=ch.banner_url
    ?`<img class="bh-hist-photo" src="${h(ch.banner_url)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
    :`<span class="bh-hist-photo bh-hist-photo--empty" aria-hidden="true"></span>`;
  const badge=ch.result==="campeao"
    ?`<span class="bh-hist-result" data-result="win">Campeão</span>`
    :ch.result==="derrota"
      ?`<span class="bh-hist-result" data-result="loss">${Number(ch.placement)}º lugar</span>`
      :`<span class="bh-hist-result" data-result="pending">Aguardando resultado</span>`;
  const meta=[fmtDay(String(ch.starts_at||"").replace(" ","T")),ch.totalTeams?`${ch.totalTeams} ${ch.totalTeams===1?"time":"times"}`:""].filter(Boolean).join(" · ");
  const inner=`${photo}
    <span class="bh-hist-body"><span class="bh-hist-title">${h(ch.title)}</span>
      ${meta?`<span class="bh-hist-meta">${h(meta)}</span>`:""}</span>
    ${badge}`;
  // Com o desempenho guardado, a linha abre o painel do jogador (o campeonato pode nem existir mais).
  return ch.archive
    ?`<button type="button" class="bh-hist-row" aria-haspopup="dialog" data-bh-open="hist-${Number(ch.id)}">${inner}</button>`
    :`<a class="bh-hist-row" href="/torneio/${Number(ch.id)}">${inner}</a>`;
}
/** Painel do jogador num campeonato do histórico: guilda, abates e posição individual. */
function historyModal(ch,account){
  if(!ch.archive)return "";
  const a=ch.archive;
  const guild=a.guildId?community.guild(a.guildId):null;
  const stat=(label,value,note="")=>`<div><dt>${h(label)}</dt><dd>${value}${note?`<small>${h(note)}</small>`:""}</dd></div>`;
  return `<dialog class="bh-modal bh-id-modal bh-hist-modal" id="hist-${Number(ch.id)}" aria-labelledby="hist-${Number(ch.id)}-titulo">${c.glassCard(
    `<button type="button" class="bh-id-x" data-bh-close aria-label="Fechar">×</button>
     <div class="bh-hist-card">
       <span class="bh-hist-kicker">${ch.result==="campeao"?"Campeão":"Campeonato disputado"}</span>
       <h3 id="hist-${Number(ch.id)}-titulo">${h(ch.title)}</h3>
       <p class="bh-hist-date">${h(fmtDay(String(ch.starts_at||"").replace(" ","T")))}${ch.totalTeams?` · ${Number(ch.totalTeams)} equipes`:""}</p>
       <div class="bh-hist-who"><strong>${h(a.playerName||account.display_name)}</strong><span>${h(guild?`[${guild.tag}] ${guild.name}`:a.teamName)}</span></div>
       <dl class="bh-hist-stats">
         ${stat("Abates",`<b>${Number(a.kills)}</b>`,`${Number(a.deaths)} mortes`)}
         ${stat("Posição individual",a.position?`<b>${Number(a.position)}º</b>`:"<b>—</b>",a.position?`de ${Number(a.rankedPlayers)} jogadores`:"sem números lançados")}
         ${stat("Sua equipe",a.teamPosition?`<b>${Number(a.teamPosition)}º</b>`:"<b>—</b>",a.teamPosition===1?"campeã":"lugar")}
       </dl>
       ${a.champion?`<p class="bh-hist-foot">Campeão: <b>${h(a.champion)}</b>${a.mvp?` · MVP: <b>${h(a.mvp)}</b>`:""}</p>`:""}
     </div>
     <div class="bh-modal-actions">${a.purged?"":c.button({label:"Abrir campeonato",variant:"ghost",href:"/torneio/"+Number(ch.id)})}${c.button({label:"Fechar",variant:"ghost",data:{"bh-close":""}})}</div>`)}</dialog>`;
}

function emptyState(title,text,link){
  return `<div class="bh-dash-empty"><strong>${h(title)}</strong><p>${h(text)}${link?` <a href="${h(link[1])}">${h(link[0])}</a>`:""}</p></div>`;
}

/** Olhinho "Ver como público" (dono, 2026-11-24): troca a antiga entrada "Meu perfil público" do menu. */
function publicView(userId){
  return `<a class="bh-id-public" href="/perfil/${h(userId)}" title="Veja o seu perfil como os outros jogadores veem"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg><span>Ver como público</span></a>`;
}

function myAccount(session,{preview=false,careerError=""}={}){
  const account=community.account(session.userId);
  const gameProfiles=profiles.profilesFor(session.userId);
  const guilds=community.guildsFor(session.userId);
  const championships=community.championshipsFor(session.userId);
  const competitiveRecords=community.competitiveRecordsFor(session.userId);

  const extras=identity.extrasOf(account);
  // Só na primeira visita depois de criar a conta: a engrenagem pulsa e mostra um balão por ~4 s.
  const firstVisit=!preview&&community.claimWelcomeHint(session.userId);
  const body=`${preview?'<div class="bh-preview-flag">Pré-visualização de Minha conta — ainda não publicada</div>':""}
  <div class="bh-dash">
    <div class="bh-dash-scene" aria-hidden="true"></div>
    <section class="bh-dash-hero" id="visao-geral">
      <div class="bh-wrap bh-dash-hero-inner">
        <div class="bh-dash-card${firstVisit?" bh-dash-card--first":""}">
          ${identity.identityCard({account,avatar:community.avatarUrl(account),guild:guilds[0]||null,showCareer:true,showShare:true,showConfig:true})}
          ${publicView(session.userId)}
          ${require("./referrals").playerLevelCard(session.userId)}
          ${firstVisit?'<p class="bh-visually-hidden" role="status">Dica: use o botão Configurar perfil, a engrenagem, para finalizar o seu perfil.</p>':""}
          <p class="bh-dash-bio${account.bio?"":" bh-muted"}" data-fp-bio data-bio-prompt="Sua bio aparece aqui — use a engrenagem para editar.">${account.bio?h(account.bio):"Sua bio aparece aqui — use a engrenagem para editar."}</p>
        </div>
      </div>
    </section>
    <div class="bh-wrap bh-dash-body">
      <section class="bh-dash-sec" id="ficha" aria-labelledby="ficha-title">
        <div class="bh-dash-sec-head"><h2 id="ficha-title">Ficha Profissional</h2></div>
        ${fichaProBlock(account,extras)}
      </section>
      <section class="bh-dash-sec" id="highlights" aria-labelledby="highlights-title" data-hl-section>
        <div class="bh-dash-sec-head"><h2 id="highlights-title">Highlights</h2><span class="bh-dash-count">${String(extras.highlights.length).padStart(2,"0")}</span></div>
        ${identity.highlightsGrid(extras.highlights,{emptyText:"Adicione vídeos das suas melhores jogadas pela engrenagem. Eles aparecem aqui e no seu perfil público."})}
      </section>
      ${competitiveBlock({gameProfiles,extras,records:competitiveRecords})}
      <section class="bh-dash-sec bh-player-history" id="historico" aria-labelledby="historico-title">
        <div class="bh-dash-sec-head"><h2 id="historico-title">Histórico</h2><span class="bh-dash-count">${String(championships.length).padStart(2,"0")}</span></div>
        <div class="bh-dash-hist">${championships.map(historyRow).join("")||emptyState("Seu próximo desafio está lá fora.","Você ainda não jogou um campeonato.",["Explorar campeonatos","/jogos"])}</div>
      </section>
    </div>
  </div>
  ${identity.socialsModal(extras)}
  ${identity.shareModal(account)}
  ${championships.map(ch=>historyModal(ch,account)).join("")}
  ${careerModal(session,gameProfiles,careerError)}
  ${configModal(session,account)}`;
  return c.page({title:"Minha conta",body,styles:["account.css","identity.css","player.css"],scripts:["ui/identity.js","ui/config.js","ui/player.js","ui/career.js"]});
}

function logoutConfirmation(session){
  const body=`<section class="bh-section"><div class="bh-wrap bh-stack">
    <h1>Sair da sua conta?</h1><p>Você precisará entrar com Discord novamente para acessar o site.</p>
    <form class="bh-row" method="post" action="/sair">${csrf(session)}
      ${c.button({label:"Confirmar saída",type:"submit"})}
      ${c.button({label:"Permanecer conectado",variant:"ghost",href:"/minha-conta"})}
    </form></div></section>`;
  return c.page({title:"Sair da conta",body,motion:false});
}
module.exports={myAccount,logoutConfirmation};
