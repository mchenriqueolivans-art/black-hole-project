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
  let xp=Number(raiz.dataset.xp)||0;
  const barra=raiz.querySelector("[data-mv-barra]");
  const nivelEl=raiz.querySelector("[data-mv-nivel]");
  const texto=raiz.querySelector("[data-mv-texto]");
  const hero=raiz.querySelector("[data-mv-hero]");
  const prontasEl=raiz.querySelector("[data-mv-prontas]");
  const todasBtn=raiz.querySelector("[data-mv-todas] button");

  const estado=total=>{
    let atual=niveis[0]||{n:1,xp:0},idx=-1;
    niveis.forEach((d,i)=>{if(total>=d.xp)atual=d;else if(idx<0)idx=i;});
    const prox=idx>=0?niveis[idx]:null;
    const pct=prox?Math.round((total-atual.xp)/(prox.xp-atual.xp)*100):100;
    return {atual,prox,pct,idx:idx>=0?idx:niveis.length-1};
  };
  const pintar=(total,{subiu=false}={})=>{
    const e=estado(total);
    if(barra){barra.dataset.p=e.pct;largura(barra);}
    if(nivelEl)nivelEl.textContent=`Nível ${e.atual.n}`;
    if(texto){
      if(e.prox){const b=document.createElement("b");b.textContent=`${fmt(e.prox.xp-total)} XP`;texto.replaceChildren("Faltam ",b);}
      else texto.textContent="Nível máximo";
    }
    const temElite=raiz.dataset.elite==="1";
    raiz.querySelectorAll("[data-mv-nv]").forEach(li=>{   // prêmio grátis, placa do nível e prêmio do Elite
      const d=niveis.find(x=>String(x.n)===li.dataset.mvNv);if(!d)return;
      // Trilha Elite: sem o passe, fica trancada (dono, 2026-12-11).
      if(li.hasAttribute("data-mv-elite")&&!temElite)return;
      const ganho=total>=d.xp,proximo=e.prox&&e.prox.n===d.n;
      li.classList.toggle("is-ganho",ganho);li.classList.toggle("is-proximo",Boolean(proximo));li.classList.toggle("is-bloq",!ganho&&!proximo);
      const info=li.querySelector(".bh-mv-info");if(info)info.textContent=ganho?"Ganho":`Faltam ${fmt(d.xp-total)} XP`;
    });
    if(subiu&&hero){hero.classList.remove("is-subiu");void hero.offsetWidth;hero.classList.add("is-subiu");}
  };
  pintar(xp);

  // Passe: as setas andam uma tela de níveis (10 no computador), os tracinhos embaixo também, e no celular dá para arrastar
  // com o dedo. Abre já na tela do próximo prêmio.
  const faixa=raiz.querySelector("[data-mv-faixa]"),cols=faixa?[...faixa.children]:[];
  const setas=[...raiz.querySelectorAll("[data-mv-seta]")],paginasBox=raiz.querySelector("[data-mv-paginas]");
  const calmo=matchMedia("(prefers-reduced-motion:reduce)");
  const passo=()=>cols.length>1?cols[1].offsetLeft-cols[0].offsetLeft:1;
  const porTela=()=>Math.max(1,Math.floor((faixa.clientWidth-16)/passo()+.2));
  const ir=(i,suave=true)=>{
    const k=Math.max(0,Math.min(cols.length-porTela(),i));
    faixa.scrollTo({left:k*passo(),behavior:suave&&!calmo.matches?"smooth":"instant"});
  };
  let por=0;
  const tracinhos=()=>{                                   // um tracinho por tela: muda com o tamanho da janela
    const t=porTela();if(t===por)return;
    por=t;if(!paginasBox)return;
    paginasBox.replaceChildren(...Array.from({length:Math.ceil(cols.length/t)},(_,i)=>{
      const b=document.createElement("button");b.type="button";b.dataset.mvPagina=String(i*t);
      b.setAttribute("aria-label",`Níveis ${niveis[i*t].n} a ${niveis[Math.min(cols.length,(i+1)*t)-1].n}`);return b;
    }));
  };
  const marcar=()=>{
    tracinhos();
    const i=Math.round(faixa.scrollLeft/passo()),fim=faixa.scrollLeft>=faixa.scrollWidth-faixa.clientWidth-4;
    setas.forEach(b=>{b.disabled=Number(b.dataset.mvSeta)<0?i<=0:fim;});
    if(!paginasBox)return;
    const ult=paginasBox.children.length-1,k=fim?ult:Math.min(ult,Math.round(i/por));
    [...paginasBox.children].forEach((b,j)=>{if(j===k)b.setAttribute("aria-current","true");else b.removeAttribute("aria-current");});
  };
  const grupoDe=i=>porTela()===10?Math.floor(i/10)*10:i-1;   // tela menor: o próximo prêmio logo no começo
  if(faixa&&cols.length===niveis.length&&cols.length){
    raiz.classList.add("is-js");setas.forEach(b=>{b.hidden=false;});if(paginasBox)paginasBox.hidden=false;
    setas.forEach(b=>b.addEventListener("click",()=>ir(Math.round(faixa.scrollLeft/passo())+Number(b.dataset.mvSeta)*porTela())));
    if(paginasBox)paginasBox.addEventListener("click",e=>{const b=e.target.closest("[data-mv-pagina]");if(b)ir(Number(b.dataset.mvPagina));});
    let q=0;const depois=()=>{if(aberto&&aberto.matches(":focus-visible"))mostrar(aberto,true);else fechar();cancelAnimationFrame(q);q=requestAnimationFrame(marcar);};
    faixa.addEventListener("scroll",depois,{passive:true});window.addEventListener("resize",depois);
    ir(grupoDe(estado(xp).idx),false);marcar();
  }

  // Balão do prêmio: nome inteiro e quanto falta. Abre ao passar o mouse, ao focar e ao tocar.
  const balao=raiz.querySelector("[data-mv-balao]");
  let aberto=null;
  function fechar(){if(!aberto)return;aberto.classList.remove("is-aberto");aberto=null;balao.hidden=true;}
  const mostrar=(p,denovo)=>{
    if(!balao||p===aberto&&!denovo)return;
    fechar();aberto=p;p.classList.add("is-aberto");
    const info=p.querySelector(".bh-mv-info"),b=document.createElement("b"),s=document.createElement("span");
    b.textContent=p.querySelector("[data-mv-nome]").textContent;
    s.textContent=`Nível ${p.dataset.mvNv} · ${info.textContent}`;
    s.className=p.classList.contains("is-ganho")?"is-ganho":p.classList.contains("is-proximo")?"is-proximo":p.hasAttribute("data-mv-elite")&&raiz.dataset.elite!=="1"?"is-elite":"";
    balao.replaceChildren(b,s);balao.hidden=false;
    const base=balao.offsetParent.getBoundingClientRect(),q=p.querySelector(".bh-mv-ic").getBoundingClientRect(),L=balao.offsetWidth;
    const meio=q.left+q.width/2-L/2,x=Math.max(12,Math.min(document.documentElement.clientWidth-12-L,meio));
    balao.style.left=`${Math.round(x-base.left)}px`;
    balao.style.top=`${Math.round(q.bottom-base.top+6)}px`;   // por cima do nome curto, que ele repete inteiro
  };
  if(faixa&&balao){
    faixa.addEventListener("pointerover",e=>{if(e.pointerType==="touch")return;const p=e.target.closest(".bh-mv-p");if(p)mostrar(p);else fechar();});
    faixa.addEventListener("pointerleave",e=>{if(e.pointerType!=="touch")fechar();});
    faixa.addEventListener("focusin",e=>{const p=e.target.closest(".bh-mv-p");if(p&&p.matches(":focus-visible"))mostrar(p);});
    faixa.addEventListener("focusout",fechar);
    faixa.addEventListener("click",e=>{const p=e.target.closest(".bh-mv-p");if(p)mostrar(p);});
    document.addEventListener("click",e=>{if(!e.target.closest(".bh-mv-p"))fechar();});
    document.addEventListener("keydown",e=>{if(e.key==="Escape")fechar();});
  }

  // Abas: uma lista por vez. Abre na primeira que tem missão pronta.
  const abasBox=raiz.querySelector("[data-mv-abas]");
  const abas=[...raiz.querySelectorAll("[data-mv-aba]")];
  const grupos=[...raiz.querySelectorAll("[data-mv-grupo]")];
  const abrir=(tipo,foco)=>{
    abas.forEach(a=>{const on=a.dataset.mvAba===tipo;a.setAttribute("aria-selected",String(on));a.tabIndex=on?0:-1;if(on&&foco)a.focus();});
    grupos.forEach(g=>{g.hidden=g.dataset.mvGrupo!==tipo;});
  };
  if(abasBox&&abas.length){
    abasBox.hidden=false;raiz.classList.add("is-abas");
    const comPronta=grupos.find(g=>g.querySelector(".bh-mv-item.is-pronta"));
    abrir(comPronta?comPronta.dataset.mvGrupo:abas[0].dataset.mvAba);
    abasBox.addEventListener("click",e=>{const a=e.target.closest("[data-mv-aba]");if(a)abrir(a.dataset.mvAba);});
    abasBox.addEventListener("keydown",e=>{
      if(e.key!=="ArrowRight"&&e.key!=="ArrowLeft")return;
      const i=abas.findIndex(a=>a.getAttribute("aria-selected")==="true");
      const j=(i+(e.key==="ArrowRight"?1:-1)+abas.length)%abas.length;
      e.preventDefault();abrir(abas[j].dataset.mvAba,true);
    });
  }

  const atualizarProntas=()=>{
    const n=raiz.querySelectorAll(".bh-mv-item.is-pronta").length;
    if(prontasEl)prontasEl.textContent=n?` · ${n}`:"";
    raiz.querySelectorAll("[data-mv-conta]").forEach(el=>{
      const k=raiz.querySelectorAll(`[data-mv-grupo="${el.dataset.mvConta}"] .bh-mv-item.is-pronta`).length;
      el.textContent=String(k);el.hidden=!k;
    });
    if(todasBtn)todasBtn.disabled=!n;
  };
  const CORES=["#facc15","#a78bfa","#f0abfc","#4ade80","#ffffff","#38bdf8"];
  const festa=(item,ganho)=>{
    const prog=item.querySelector(".bh-mv-prog");if(prog){const t=prog.textContent.split("/")[1];if(t)prog.textContent=`${t}/${t}`;}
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
      const subiu=estado(xp).atual.n>antes;
      pintar(xp,{subiu});if(subiu&&faixa)ir(grupoDe(estado(xp).idx));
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
