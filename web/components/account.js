"use strict";
/*
 * DASHBOARD — "Minha conta". Tema VOID (roxo e preto): o buraco negro novo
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
const {localPlayerPhoto}=require("../../src/player-profile-uploads");
const ph=require("./player-hub");
const hp=require("./hole-profile");
const doar=require("./doar");
const hubData=require("../../src/player-hub");

const {assetUrl}=require("../../src/static-assets");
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
function configForm(session,account,{page=false}={}){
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
  // Página de Configurações (dono, 2026-12-06): cada grupo vira uma seção com título e linha.
  const sec=(id,title,text)=>page?`<header class="bh-set-h" id="${id}"><h2>${h(title)}</h2><p>${h(text)}</p></header>`:"";
  return `<form class="bh-stack${page?" bh-set-form":""}" method="post" action="/perfil/ficha" data-config-form>${csrf(session)}
    ${sec("sobre","Sobre você","Bio, idade, aparelho e de onde você é. Só a idade aparece, nunca a data.")}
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
    ${sec("atuacao","Atuação","Os selos que aparecem no seu perfil.")}
    <fieldset class="bh-field"><legend>Atuação</legend>
      <div class="bh-check-row">${check("creator","Criador de conteúdo",roles.includes("creator"))}${check("pro","Jogador profissional",roles.includes("pro"))}${check("lfg","Busco guilda",roles.includes("lfg"),inGuild)}</div>${inGuild?'<p class="bh-hint">“Busco guilda” fica travado enquanto você estiver em uma guilda.</p>':""}</fieldset>
    ${sec("setup","Setup","Os periféricos que você usa. Até 5.")}
    <fieldset class="bh-field bh-setup"><legend>Setup <small class="bh-muted">até 5 periféricos</small></legend>
      <p class="bh-hint">Toque no ícone do que você usa e escreva o modelo.</p>
      <div class="bh-setup-pick">${setup.map(item=>`<label class="bh-setup-chip"><input type="checkbox" name="setup_on_${item.key}" value="on" data-setup-toggle="${item.key}" data-ph-max="5" data-ph-group="setup"${item.name?" checked":""}>${item.icon}<span>${h(item.label)}</span></label>`).join("")}</div>
      <div class="bh-setup-fields">${setup.map(item=>`<div class="bh-field bh-setup-field" data-setup-field="${item.key}"><label for="ficha-setup-${item.key}">${h(item.label)}</label><input class="bh-input" id="ficha-setup-${item.key}" name="setup_${item.key}" maxlength="48" autocomplete="off" placeholder="Modelo do seu ${h(item.label.toLowerCase())}" value="${h(item.name)}"></div>`).join("")}</div></fieldset>
    ${sec("redes","Redes sociais","Aparecem no seu perfil e na sua página de links.")}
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
    ${sec("highlights","Highlights","Vídeos das suas melhores jogadas.")}
    <fieldset class="bh-field"><legend>Highlights (vídeos)</legend>
      <span class="bh-muted">Até 4 vídeos das suas melhores jogadas (YouTube, TikTok, Twitch, Instagram…). Eles aparecem no seu perfil.</span>
      ${[0,1,2,3].map(i=>{const hl=highlights[i]||{};const n=i+1;return `<div class="bh-row bh-hl-fields">
        <div class="bh-field"><label for="ficha-hl-url-${n}">Vídeo ${n}</label>
          <input class="bh-input" id="ficha-hl-url-${n}" name="highlight_url_${n}" type="url" inputmode="url" maxlength="300" placeholder="https://youtube.com/watch?v=..." value="${h(typeof hl.url==="string"?hl.url:"")}"></div>
        <div class="bh-field"><label for="ficha-hl-title-${n}">Título do vídeo ${n}</label>
          <input class="bh-input" id="ficha-hl-title-${n}" name="highlight_title_${n}" maxlength="60" placeholder="Ex.: Clutch 1v4" value="${h(typeof hl.title==="string"?hl.title:"")}"></div></div>`;}).join("")}</fieldset>
    <p class="bh-config-msg" data-config-msg role="status" aria-live="polite" hidden></p>
    <div class="bh-dash-form-actions${page?" bh-set-save":""}">${c.button({label:page?"Salvar alterações":"Salvar",type:"submit"})}
      ${page?"":'<button class="bh-btn" data-variant="ghost" type="button" data-bh-close>Cancelar</button>'}</div>
    ${datalistOf("cfg-aparelhos",DEVICE_SUGGESTIONS)}${datalistOf("cfg-paises",COUNTRIES)}${datalistOf("cfg-estados",UF_STATES)}</form>`;
}

/** Jogo padrão (dono, 29 Dez 2026): cada cartão é um botão de envio, então um clique já salva (e funciona sem JS). */
function jogoPadraoForm(session,atual){
  const cartao=(id,nome,capa,texto)=>{
    const on=id===atual;
    return `<button class="bh-set-jogo" type="submit" name="jogo" value="${h(id)}" aria-pressed="${on}">${capa}<span><b>${h(nome)}</b><small>${h(on&&id?"É o seu padrão":texto)}</small></span></button>`;
  };
  const inicio='<span class="bh-set-jogo-ini" aria-hidden="true"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l9-8 9 8M5 9.5V21h14V9.5"/></svg></span>';
  return `<form class="bh-set-jogos" method="post" action="/perfil/jogo-padrao">${csrf(session)}
    ${GAMES.map(g=>cartao(g.id,g.name,`<img src="${assetUrl("images/jogo-"+g.id+"-chip.webp")}" alt="" width="56" height="56" loading="lazy">`,"Abrir direto aqui")).join("")}
    ${cartao("","Nenhum",inicio,"Abrir no Início")}</form>`;
}

/** Professional facts keep their existing config.js update hooks. */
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

function careerBody(session,gameProfiles,careerError=""){
  const profilesHtml=gameProfiles.length?gameProfiles.map(p=>{
    const game=findGame(p.game_id,{includeLegacy:true}),name=game?.name||"Jogo";
    return `<article class="bh-career-item"><div class="bh-career-item-head">${localPlayerPhoto(p.photo_url)?`<img src="${h(localPlayerPhoto(p.photo_url))}" alt="" referrerpolicy="no-referrer">`:""}<div><strong>${h(name)}</strong><span>${h(p.nickname)}</span></div></div>${profileEditor(session,p,game)}</article>`;
  }).join(""):'<p class="bh-muted">Você ainda não adicionou um jogo à sua carreira.</p>';
  const add=profileForm(session,null);
  return `${careerError?`<p class="bh-career-photo-msg" data-career-server-error role="alert">${h(careerError)}</p>`:""}<div class="bh-career-list">${profilesHtml}</div>${add?`<details class="bh-career-add"><summary>Adicionar perfil de jogo</summary><div class="bh-dash-editor">${add}</div></details>`:'<p class="bh-muted">Você já tem perfil em todos os jogos disponíveis.</p>'}`;
}

/** Data curta pt-BR (ex.: "14 de nov. de 2026"). */
function fmtDate(iso){
  const d=new Date(String(iso||"").replace(" ","T"));
  if(Number.isNaN(d.getTime()))return "";
  return d.toLocaleDateString("pt-BR",{day:"2-digit",month:"short",year:"numeric"});
}
/** Linha do histórico: foto + nome + data do campeonato e o resultado do time. */
function historyRow(ch,curta){
  const photo=hp.fotoCamp(ch);
  const badge=ch.result==="campeao"
    ?`<span class="bh-hist-result" data-result="win">Campeão</span>`
    :ch.result==="derrota"
      ?`<span class="bh-hist-result" data-result="loss">${Number(ch.placement)}º lugar</span>`
      :`<span class="bh-hist-result" data-result="pending">${curta?"Aguardando":"Aguardando resultado"}</span>`;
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

function myAccount(session,{preview=false,careerError="",hubSaved="",hubError=""}={}){
  const account=community.account(session.userId);
  const gameProfiles=profiles.profilesFor(session.userId);
  const guilds=community.guildsFor(session.userId);
  const championships=community.championshipsFor(session.userId);
  const competitiveRecords=community.competitiveRecordsFor(session.userId);

  const extras=identity.extrasOf(account);
  const hub=hubData.hub(session.userId);
  const achievements=hubData.achievementsFor(session.userId);
  const showcase=hubData.showcaseFor(achievements,hub.showcase);
  const career=hubData.careerOf(session.userId);
  // Só na primeira visita depois de criar a conta: a engrenagem pulsa e mostra um balão por ~4 s.
  const firstVisit=!preview&&community.claimWelcomeHint(session.userId);
  const body=`${preview?'<div class="bh-preview-flag">Pré-visualização de Minha conta — ainda não publicada</div>':""}
  <div class="bh-dash bh-pf-pg">
    ${firstVisit?'<p class="bh-visually-hidden" role="status">Dica: use o botão Configurações para finalizar o seu perfil.</p>':""}
    <div class="bh-wrap bh-dash-body bh-ph" id="visao-geral">
      ${hp.layout({account,avatar:community.avatarUrl(account),guild:guilds[0]||null,extras,hub,achievements,showcase,career,
        gameProfiles,records:competitiveRecords,editable:true,session,donateBtn:doar.button({logged:true,profileId:account.discord_id}),
        flash:hubError?`<p class="bh-ph-flash is-error" role="alert">${h(hubError)}</p>`:hubSaved?'<p class="bh-ph-flash" role="status">Salvo.</p>':"",
        highlights:extras.highlights,historyCount:championships.length,
        ultimosHtml:championships.length?`<div class="bh-dash-hist is-curta">${championships.slice(0,4).map(ch=>historyRow(ch,true)).join("")}</div>`:emptyState("Seu próximo desafio está lá fora.","Você ainda não jogou um campeonato.",["Ver campeonatos","/campeonatos"]),
        historyHtml:`<div class="bh-dash-hist">${championships.map(ch=>historyRow(ch)).join("")||emptyState("Seu próximo desafio está lá fora.","Você ainda não jogou um campeonato.",["Explorar campeonatos","/campeonatos"])}</div>`})}
    </div>
  </div>
  ${ph.cardModal({profileId:account.discord_id})}
  ${doar.modal({account,hub,own:true})}
  ${identity.socialsModal(extras)}
  ${championships.map(ch=>historyModal(ch,account)).join("")}`;
  return c.page({title:"Minha conta",body,styles:["account.css","identity.css","player-hub.css","doar.css","perfil.css"],scripts:["ui/identity.js","ui/config.js","ui/player.js","ui/career.js","ui/player-hub.js","ui/doar.js"]});
}

/**
 * CONFIGURAÇÕES (/minha-conta/configuracoes). Dono, 2026-12-06: "um cadastro normal, pegada
 * formulário do Facebook": fundo preto, roxo nos detalhes, sem vidro e sem janelas. Cada categoria
 * é uma seção com título e linha; a pessoa rola e vai preenchendo. Editar a ficha só acontece aqui.
 */
function settingsPage(session,{careerError="",hubSaved="",hubError=""}={}){
  const account=community.account(session.userId);
  const gameProfiles=profiles.profilesFor(session.userId);
  const guilds=community.guildsFor(session.userId);
  const hub=hubData.hub(session.userId);
  const showcase=hubData.showcaseFor(hubData.achievementsFor(session.userId),hub.showcase);
  const career=hubData.careerOf(session.userId);
  const id=h(account.discord_id);
  const head=(anchor,title,text)=>`<header class="bh-set-h" id="${anchor}"><h2>${h(title)}</h2><p>${h(text)}</p></header>`;
  const flash=hubError?`<p class="bh-set-flash is-error" role="alert">${h(hubError)}</p>`:hubSaved?'<p class="bh-set-flash" role="status">Salvo.</p>':"";
  const nav=[["padrao","Jogo padrão"],["sobre","Sobre você"],["atuacao","Atuação"],["setup","Setup"],["redes","Redes"],["highlights","Highlights"],["time","Funções"],["links","Página de links"],["carreira","Carreira"],["compartilhar","Compartilhar"],["conta","Conta"]];
  const body=`<div class="bh-set">
    <div class="bh-wrap bh-set-wrap">
      <a class="bh-set-back" href="/minha-conta">← Voltar ao meu perfil</a>
      <h1 class="bh-set-title">Configurações</h1>
      <p class="bh-set-lead">Preencha com calma: tudo o que você salvar aqui aparece no seu perfil.</p>
      <nav class="bh-set-nav" aria-label="Categorias">${nav.map(([a,t])=>`<a href="#${a}">${h(t)}</a>`).join("")}</nav>
      ${flash}
      <section class="bh-set-sec" aria-labelledby="padrao-t">
        <header class="bh-set-h" id="padrao"><h2 id="padrao-t">Jogo padrão</h2><p>Toda vez que você abrir a BLACK HOLE, vai direto para este jogo. Toque em um para escolher.</p></header>
        ${jogoPadraoForm(session,hub.jogo)}
      </section>
      ${configForm(session,account,{page:true})}
      <section class="bh-set-sec" aria-labelledby="time-t">
        <header class="bh-set-h" id="time"><h2 id="time-t">Funções e horários</h2><p>Como você joga no time.</p></header>
        ${ph.hubForm(session,hub)}
      </section>
      <section class="bh-set-sec" aria-labelledby="links-t">
        <header class="bh-set-h" id="links"><h2 id="links-t">Página de links</h2><p>Um endereço só com todas as suas redes. Ele já foi criado com o seu nome do Discord.</p></header>
        ${ph.linksPanel(session,account,hub)}
      </section>
      <section class="bh-set-sec" aria-labelledby="carreira-t">
        <header class="bh-set-h" id="carreira"><h2 id="carreira-t">Carreira</h2><p>Seus perfis por jogo: apelido, ID, plataforma e foto.</p></header>
        ${careerBody(session,gameProfiles,careerError)}
      </section>
      <section class="bh-set-sec" aria-labelledby="compartilhar-t">
        <header class="bh-set-h" id="compartilhar"><h2 id="compartilhar-t">Compartilhar</h2><p>O link e o QR Code do seu perfil.</p></header>
        <div class="bh-set-share">
          <img class="bh-set-qr" src="/perfil/${id}/qr.svg" width="112" height="112" alt="QR Code do seu perfil" loading="lazy">
          <div class="bh-set-share-t">
            <label class="bh-label" for="set-link">Link do perfil</label>
            <input class="bh-input" id="set-link" readonly value="blackholecup.com.br/perfil/${id}">
            <div class="bh-set-btns">
              <button class="bh-btn" type="button" data-bh-copy="/perfil/${id}" data-bh-copy-ok="Link do perfil copiado!">Copiar link</button>
              <button class="bh-btn" data-variant="ghost" type="button" data-bh-open="cartao-jogador" data-ph-card-open>Cartão de jogador</button>
              <a class="bh-btn" data-variant="ghost" href="/perfil/${id}" title="Ver como público">Ver como público</a>
            </div>
          </div>
        </div>
      </section>
      <section class="bh-set-sec" aria-labelledby="conta-t">
        <header class="bh-set-h" id="conta"><h2 id="conta-t">Conta</h2><p>Guildas, afiliados e saída.</p></header>
        <ul class="bh-set-rows">
          <li><a href="/minhas-guildas"><span>Minhas guildas</span><small>${guilds.length?`${guilds.length} ${guilds.length===1?"guilda":"guildas"}`:"Criar ou entrar com convite"}</small></a></li>
          <li><a href="/afiliados"><span>Afiliados</span><small>Seu link de convite e saques</small></a></li>
        </ul>
        <form method="post" action="/sair">${csrf(session)}<button type="submit" class="bh-set-logout">Sair da conta</button></form>
      </section>
    </div>
  </div>
  ${ph.cardModal({profileId:account.discord_id})}`;
  return c.page({title:"Configurações",body,styles:["account.css","identity.css","player.css","player-hub.css"],scripts:["ui/config.js","ui/career.js","ui/player-hub.js"]});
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
module.exports={myAccount,settingsPage,logoutConfirmation};
