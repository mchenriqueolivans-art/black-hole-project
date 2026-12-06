"use strict";
/*
 * Meu perfil › Missões: resgatar sem recarregar a página, com animação.
 * O formulário continua funcionando sem este arquivo (o servidor redireciona de volta).
 * Larguras vêm de data-p pelo CSSOM: a CSP do site não deixa style no HTML.
 */
(()=>{
  const raiz=document.querySelector("[data-mv]");
  if(!raiz)return;
  const fmt=v=>Number(v||0).toLocaleString("pt-BR");
  const largura=i=>{i.style.width=Math.max(0,Math.min(100,Number(i.dataset.p)||0))+"%";};
  raiz.querySelectorAll("[data-p]").forEach(largura);

  let niveis=[];
  try{niveis=JSON.parse(raiz.dataset.niveis||"[]");}catch{niveis=[];}
  const xpCamp=Number(raiz.dataset.xpCamp)||100;
  let xp=Number(raiz.dataset.xp)||0;
  const barra=raiz.querySelector("[data-mv-barra]");
  const texto=raiz.querySelector("[data-mv-texto]");
  const pill=raiz.querySelector("[data-mv-nivel]");
  const hero=raiz.querySelector("[data-mv-hero]");
  const prontasEl=raiz.querySelector("[data-mv-prontas]");
  const trilha=raiz.querySelector("[data-mv-trilha]");
  const todasBtn=raiz.querySelector("[data-mv-todas] button");
  const reduz=window.matchMedia&&matchMedia("(prefers-reduced-motion: reduce)").matches;

  const estado=total=>{
    let atual=niveis[0]||{n:1,xp:0},idx=-1;
    niveis.forEach((d,i)=>{if(total>=d.xp)atual=d;else if(idx<0)idx=i;});
    const prox=idx>=0?niveis[idx]:null;
    const pct=prox?Math.round((total-atual.xp)/(prox.xp-atual.xp)*100):100;
    // Trilha: posição entre os degraus (0 a 100% da linha).
    const passos=niveis.length-1||1;
    const trilhaPct=prox?((idx-1)+(total-atual.xp)/(prox.xp-atual.xp))/passos*100:100;
    return {atual,prox,pct,trilhaPct};
  };
  const pintar=(total,{subiu=false}={})=>{
    const e=estado(total);
    if(barra){barra.dataset.p=e.pct;largura(barra);}
    if(trilha){trilha.dataset.p=Math.round(e.trilhaPct);largura(trilha);}
    if(pill){pill.textContent=`Nível ${e.atual.n}`;}
    if(texto){
      texto.replaceChildren();
      const b=document.createElement("b");b.textContent=`${fmt(total)} XP`;texto.append(b);
      if(e.prox){
        const falta=e.prox.xp-total;
        texto.append(" · faltam ");
        const b2=document.createElement("b");b2.textContent=`${fmt(falta)} XP`;
        texto.append(b2,` para o nível ${e.prox.n} (${e.prox.premio}) ≈ ${Math.ceil(falta/xpCamp)} campeonatos`);
      }else texto.append(" · você chegou ao topo do passe");
    }
    raiz.querySelectorAll("[data-mv-nv]").forEach(li=>{
      const d=niveis.find(x=>String(x.n)===li.dataset.mvNv);if(!d)return;
      const ganho=total>=d.xp,proximo=e.prox&&e.prox.n===d.n;
      li.classList.toggle("is-ganho",ganho);li.classList.toggle("is-proximo",Boolean(proximo));li.classList.toggle("is-bloq",!ganho&&!proximo);
      const info=li.querySelector(".bh-mv-info");if(info)info.textContent=ganho?"Ganho":`faltam ${fmt(d.xp-total)} XP`;
    });
    if(subiu&&hero&&!reduz){hero.classList.remove("is-subiu");void hero.offsetWidth;hero.classList.add("is-subiu");}
    if(pill&&!reduz){pill.classList.remove("is-pulo");void pill.offsetWidth;pill.classList.add("is-pulo");}
  };
  pintar(xp);

  const atualizarProntas=()=>{
    const n=raiz.querySelectorAll(".bh-mv-item.is-pronta").length;
    if(prontasEl)prontasEl.textContent=n?`${n} ${n===1?"pronta":"prontas"} para resgatar`:"Tudo resgatado";
    if(todasBtn)todasBtn.disabled=!n;
  };
  const CORES=["#facc15","#a78bfa","#f0abfc","#4ade80","#ffffff","#38bdf8"];
  const festa=(item,ganho)=>{
    item.classList.remove("is-pronta","is-pulo");void item.offsetWidth;item.classList.add("is-feita","is-pulo");
    const barraItem=item.querySelector(".bh-mv-bar i");if(barraItem){barraItem.dataset.p=100;largura(barraItem);}
    const acao=item.querySelector(".bh-mv-acao");
    if(acao){
      const ok=document.createElement("span");ok.className="bh-mv-ok";
      const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
      svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("width","14");svg.setAttribute("height","14");svg.setAttribute("aria-hidden","true");
      const path=document.createElementNS("http://www.w3.org/2000/svg","path");
      path.setAttribute("d","M5 12l5 5L20 7");path.setAttribute("fill","none");path.setAttribute("stroke","currentColor");path.setAttribute("stroke-width","3");path.setAttribute("stroke-linecap","round");path.setAttribute("stroke-linejoin","round");
      svg.append(path);ok.append(svg,"Feita");acao.replaceChildren(ok);
    }
    if(reduz)return;
    const voa=document.createElement("span");voa.className="bh-mv-voa";voa.textContent=`+${fmt(ganho)} XP`;voa.setAttribute("aria-hidden","true");
    item.append(voa);
    CORES.forEach((cor,i)=>{
      const f=document.createElement("span");f.className="bh-mv-faisca";f.setAttribute("aria-hidden","true");
      const ang=(i/CORES.length)*Math.PI*2+Math.random()*.6,dist=34+Math.random()*22;
      f.style.setProperty("--dx",Math.round(Math.cos(ang)*dist)+"px");f.style.setProperty("--dy",Math.round(Math.sin(ang)*dist)+"px");
      f.style.background=cor;item.append(f);
    });
    setTimeout(()=>item.querySelectorAll(".bh-mv-voa,.bh-mv-faisca").forEach(el=>el.remove()),1200);
  };

  raiz.addEventListener("submit",async e=>{
    const form=e.target.closest("[data-mv-form]");
    if(!form||!window.fetch)return;
    e.preventDefault();
    const botao=form.querySelector("button");if(botao)botao.disabled=true;
    const todas=form.hasAttribute("data-mv-todas");
    try{
      const r=await fetch(form.action,{method:"POST",credentials:"same-origin",headers:{"Accept":"application/json","Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams(new FormData(form))});
      const dados=await r.json().catch(()=>({}));
      if(!r.ok||!dados.ok){if(botao)botao.disabled=false;alertar(dados.error||"Não foi possível resgatar agora.");return;}
      const antes=estado(xp).atual.n;
      xp=Number(dados.total)||xp+Number(dados.xp||0);
      const itens=todas?[...raiz.querySelectorAll(".bh-mv-item.is-pronta")]:[form.closest("[data-mv-item]")].filter(Boolean);
      itens.forEach(it=>it.classList.remove("is-pronta"));
      itens.forEach((it,i)=>setTimeout(()=>festa(it,Number(it.dataset.xp)||0),i*140));
      pintar(xp,{subiu:estado(xp).atual.n>antes});
      atualizarProntas();
    }catch{
      if(botao)botao.disabled=false;
      alertar("Sem conexão. Tente de novo.");
    }
  });
  function alertar(msg){
    let el=raiz.querySelector("[data-mv-erro]");
    if(!el){el=document.createElement("p");el.className="bh-set-flash is-error";el.setAttribute("role","alert");el.dataset.mvErro="";raiz.querySelector(".bh-mv-wrap").prepend(el);}
    el.textContent=msg;
  }
})();
