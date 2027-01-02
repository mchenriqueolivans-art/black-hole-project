"use strict";
/*
 * Meu perfil › Aparência (dono, 2026-12-06, layout 8 "Vitrine com 3 vagas"): abas à esquerda
 * (Fundo, Moldura, Nome, Título, Medalhas) com o resumo do que está escolhido; no meio a prévia do
 * cartão do perfil e as miniaturas da aba aberta; à direita as 3 vagas da vitrine de medalhas.
 * É um formulário comum (rádios e caixas): sem JavaScript tudo aparece aberto e salva igual.
 * ui/aparencia.js troca as abas, atualiza a prévia na hora e segura o limite de 3 medalhas.
 * Os desenhos de fundo, moldura e nome são as mesmas classes do perfil (bh-look-*, player-hub.css).
 */
const c=require("./index");
const {html:h}=require("../../src/security");
const community=require("../../src/community");
const hubData=require("../../src/player-hub");
const ph=require("./player-hub");
const missions=require("../../src/missions");

const csrf=s=>`<input type="hidden" name="csrf" value="${h(s.csrf)}">`;
const nomeDe=(lista,id)=>(lista.find(([k])=>k===id)||[])[1]||"";
const ABAS=[["fundo","Fundo"],["moldura","Moldura"],["nome","Nome"],["titulo","Título"],["medalhas","Medalhas"]];

function fundoHtml(id){
  return `<span class="bh-look-fundo" data-bh-vista data-fundo="${h(id)}" aria-hidden="true"><i></i><i></i><i></i></span>`;
}

function appearancePage(session,{saved=false,error=""}={}){
  const account=community.account(session.userId);
  const hub=hubData.hub(session.userId);
  const look=hub.look;
  const avatar=community.avatarUrl(account);
  const medalhas=hubData.achievementsFor(session.userId);
  const escolhidas=hubData.showcaseFor(medalhas,hub.showcase).filter(a=>a.unlocked);
  const ids=new Set(escolhidas.map(a=>a.id));
  const nome=h(account.display_name);
  const L=hubData.LOOK;
  // Itens do passe da temporada ficam trancados até o nível (src/missions.js).
  const nivel=missions.nivelAtual(session.userId);
  // pede: número = nível do passe; "caixa" = só sai nas Box (dono, 2 Jan 2027)
  // "elite" = só com o Passe Elite (dono, 2026-12-11). O item que a pessoa já usa nunca aparece trancado.
  const temElite=missions.elite(session.userId);
  const trava=(campo,id)=>look[campo]===id?0:missions.trava(session.userId,campo,id,{nivel,temElite});
  const cadeado=pede=>pede==="caixa"?`<span class="bh-ap-lock bh-ap-lock--caixa">Box</span>`:pede==="elite"?`<span class="bh-ap-lock bh-ap-lock--elite">Elite</span>`:pede?`<span class="bh-ap-lock">Nv ${pede}</span>`:"";
  const off=pede=>pede?" disabled":"";

  const abas=ABAS.map(([id,t],i)=>`<button type="button" class="bh-ap-tab" role="tab" id="ap-tab-${id}" aria-controls="ap-painel-${id}" aria-selected="${i===0?"true":"false"}" data-ap-tab="${id}">${t}</button>`).join("");

  const painelFundo=L.fundo.map(([id,t])=>{const pede=trava("fundo",id);return `<label class="bh-ap-op bh-ap-op--fundo${pede?" is-locked":""}">
      <input type="radio" name="fundo" value="${h(id)}" data-nome="${h(t)}"${look.fundo===id?" checked":""}${off(pede)}>
      <span class="bh-ap-thumb">${fundoHtml(id)}${cadeado(pede)}</span><span class="bh-ap-op-t">${h(t)}</span></label>`;}).join("");
  const painelMoldura=L.moldura.map(([id,t])=>{const pede=trava("moldura",id);return `<label class="bh-ap-op bh-ap-op--moldura${pede?" is-locked":""}">
      <input type="radio" name="moldura" value="${h(id)}" data-nome="${h(t)}"${look.moldura===id?" checked":""}${off(pede)}>
      <span class="bh-ap-ring bh-look-ava" data-moldura="${h(id)}"><img src="${h(avatar)}" alt="" width="64" height="64" referrerpolicy="no-referrer">${cadeado(pede)}</span><span class="bh-ap-op-t">${h(t)}</span></label>`;}).join("");
  const painelNome=L.efeito.map(([id,t])=>{const pede=trava("efeito",id);return `<label class="bh-ap-op bh-ap-op--nome${pede?" is-locked":""}">
      <input type="radio" name="efeito" value="${h(id)}" data-nome="${h(t)}"${look.efeito===id?" checked":""}${off(pede)}>
      <span class="bh-look-nome bh-ap-nick" data-efeito="${h(id)}">${nome}</span><span class="bh-ap-op-t">${h(t)}${pede==="caixa"?" (só nas Box)":pede==="elite"?" (Passe Elite)":pede?` (libera no Nv ${pede})`:""}</span></label>`;}).join("");
  const painelTitulo=L.titulo.map(([id,t])=>{const pede=trava("titulo",id);return `<label class="bh-ap-op bh-ap-op--nome${pede?" is-locked":""}">
      <input type="radio" name="titulo" value="${h(id)}" data-nome="${h(t)}"${look.titulo===id?" checked":""}${off(pede)}>
      <span class="bh-ap-nick">${id==="nenhum"?"Sem título":`<span class="bh-look-titulo" data-titulo="${h(id)}">${h(t)}</span>`}</span><span class="bh-ap-op-t">${id==="nenhum"?"Só o nome":id==="vazio"?"Sai na Box Lendária":"Sai na Box Singularidade"}</span></label>`;}).join("");
  const painelMedalhas=medalhas.filter(a=>!a.onlyWhenOwned||a.unlocked).map(a=>`<label class="bh-ap-op bh-ap-op--medalha${a.unlocked?"":" is-locked"}" title="${h(a.desc)}">
      <input type="checkbox" name="medalha" value="${h(a.id)}"${ids.has(a.id)?" checked":""}${a.unlocked?"":" disabled"}>
      <span class="bh-ap-mi" data-ap-medal="${h(a.id)}">${ph.medal(a,48)}</span>
      <span class="bh-ap-mt"><b>${h(a.name)}</b><small>${a.unlocked?h(a.tierName):"Bloqueada · "+h(a.desc)}</small></span></label>`).join("");

  const vaga=a=>a?`<li class="bh-ap-vaga">${ph.medal(a,52)}<b>${h(a.name)}</b></li>`:`<li class="bh-ap-vaga is-vazia"><span class="bh-ap-vaga-plus" aria-hidden="true">+</span><b>Vaga livre</b></li>`;
  const flash=error?`<p class="bh-set-flash is-error" role="alert">${h(error)}</p>`:saved?'<p class="bh-set-flash" role="status">Aparência salva. Já está no seu perfil.</p>':"";

  const body=`<div class="bh-set bh-ap">
  <div class="bh-wrap bh-ap-wrap">
    <a class="bh-set-back" href="/minha-conta">Voltar ao meu perfil</a>
    <p class="bh-ap-k">MEU PERFIL › APARÊNCIA · NÍVEL ${nivel}</p>
    <h1 class="bh-set-title">Aparência</h1>
    <p class="bh-set-lead">Escolha o fundo, a moldura da foto, o efeito do nome, o título e até 3 medalhas para a vitrine. Os itens com cadeado liberam no passe da temporada, em <a href="/minha-conta/missoes">Missões</a>. Os marcados “Box” só saem nas <a href="/minha-conta/boxes">Boxes</a>.</p>
    ${flash}
    <form class="bh-ap-grid" method="post" action="/minha-conta/aparencia" data-ap>
      ${csrf(session)}
      <div class="bh-ap-side">
        <div class="bh-ap-tabs" role="tablist" aria-label="Categorias" data-ap-tabs hidden>${abas}</div>
        <dl class="bh-ap-resumo">
          <div><dt>Fundo</dt><dd data-ap-nome="fundo">${h(nomeDe(L.fundo,look.fundo))}</dd></div>
          <div><dt>Moldura</dt><dd data-ap-nome="moldura">${h(nomeDe(L.moldura,look.moldura))}</dd></div>
          <div><dt>Nome</dt><dd data-ap-nome="efeito">${h(nomeDe(L.efeito,look.efeito))}</dd></div>
          <div><dt>Título</dt><dd data-ap-nome="titulo">${h(nomeDe(L.titulo,look.titulo))}</dd></div>
        </dl>
      </div>

      <div class="bh-ap-main">
        <div class="bh-ap-prev" aria-label="Prévia do seu perfil">
          <span class="bh-look-fundo" data-bh-vista data-fundo="${h(look.fundo)}" data-ap-prev="fundo" aria-hidden="true"><i></i><i></i><i></i></span>
          <span class="bh-ap-prev-ava bh-hx-ava bh-look-ava" data-moldura="${h(look.moldura)}" data-ap-prev="moldura"><img src="${h(avatar)}" alt="" width="102" height="102" referrerpolicy="no-referrer"></span>
          <span class="bh-ap-prev-who">
            <span class="bh-look-nome bh-ap-prev-nome" data-efeito="${h(look.efeito)}" data-ap-prev="efeito">${nome}</span>
            <span class="bh-look-titulo" data-titulo="${h(look.titulo)}" data-ap-prev="titulo">${look.titulo==="nenhum"?"":h(nomeDe(L.titulo,look.titulo))}</span>
            ${hub.handle?`<span class="bh-ap-prev-at">@${h(hub.handle)}</span>`:""}
            <span class="bh-ap-prev-medals" data-ap-prev="medalhas">${escolhidas.map(a=>ph.medal(a,34)).join("")}</span>
          </span>
        </div>

        <fieldset class="bh-ap-painel" id="ap-painel-fundo" role="tabpanel" aria-labelledby="ap-tab-fundo" data-ap-painel="fundo"><legend>Fundo</legend><div class="bh-ap-ops bh-ap-ops--fundo">${painelFundo}</div></fieldset>
        <fieldset class="bh-ap-painel" id="ap-painel-moldura" role="tabpanel" aria-labelledby="ap-tab-moldura" data-ap-painel="moldura"><legend>Moldura</legend><div class="bh-ap-ops bh-ap-ops--moldura">${painelMoldura}</div></fieldset>
        <fieldset class="bh-ap-painel" id="ap-painel-nome" role="tabpanel" aria-labelledby="ap-tab-nome" data-ap-painel="nome"><legend>Nome</legend><div class="bh-ap-ops bh-ap-ops--nome">${painelNome}</div></fieldset>
        <fieldset class="bh-ap-painel" id="ap-painel-titulo" role="tabpanel" aria-labelledby="ap-tab-titulo" data-ap-painel="titulo"><legend>Título</legend><div class="bh-ap-ops bh-ap-ops--nome">${painelTitulo}</div></fieldset>
        <fieldset class="bh-ap-painel" id="ap-painel-medalhas" role="tabpanel" aria-labelledby="ap-tab-medalhas" data-ap-painel="medalhas"><legend>Medalhas <small data-ap-conta>${escolhidas.length}/3</small></legend>
          <div class="bh-ap-ops bh-ap-ops--medalha">${painelMedalhas}</div>
          <p class="bh-ap-aviso" data-ap-aviso role="status" aria-live="polite"></p>
        </fieldset>
      </div>

      <aside class="bh-ap-vitrine">
        <p class="bh-ap-k">SUA VITRINE</p>
        <ol class="bh-ap-vagas" data-ap-vagas>${[0,1,2].map(i=>vaga(escolhidas[i])).join("")}</ol>
        <p class="bh-ap-dica">Marque as medalhas na aba Medalhas para pôr ou tirar.</p>
        <button class="bh-btn bh-ap-salvar" type="submit">Salvar</button>
      </aside>
    </form>
  </div>
</div>`;
  return c.page({title:"Aparência",body,styles:["account.css","identity.css","player-hub.css"],scripts:["ui/aparencia.js"]});
}

module.exports={appearancePage};
