/* Dashboard financeiro (dono, 21 Dez 2026).
 * 1) Balões na hora: "quando passa o mouse por cima demora muito para aparecer as informações". O title do navegador
 *    espera ~1 s; aqui o balão aparece no mesmo instante, segue o mouse e mostra as linhas com a cor de cada série.
 *    No celular, tocar mostra; tocar fora esconde.
 * 2) Fundo Preto ou Branco: troca na hora e grava o cookie bh_fin_tema (a próxima visita já vem no tema certo).
 * Texto sempre com textContent (nada de HTML vindo dos atributos). */
(function(){
  "use strict";
  var root=document.querySelector(".bh-fin");
  if(!root)return;

  /* ---------- tema ---------- */
  var botoes=document.querySelectorAll("[data-fin-tema]");
  function tema(v){
    var branco=v==="branco";
    root.classList.toggle("is-branco",branco);
    tip.classList.toggle("is-branco",branco);
    for(var i=0;i<botoes.length;i++)botoes[i].setAttribute("aria-pressed",String(botoes[i].getAttribute("data-fin-tema")===v));
    document.cookie="bh_fin_tema="+(branco?"branco":"preto")+";path=/"+location.pathname.split("/")[1]+";max-age=31536000;SameSite=Lax"; // o painel pode estar no endereço secreto
  }
  for(var b=0;b<botoes.length;b++)botoes[b].addEventListener("click",function(){tema(this.getAttribute("data-fin-tema"));});

  /* ---------- balão ---------- */
  var tip=document.createElement("div");
  tip.className="bh-fin-tip"+(root.classList.contains("is-branco")?" is-branco":"");
  tip.setAttribute("role","tooltip");tip.hidden=true;
  document.body.appendChild(tip);
  var atual=null,hot=null,area=document.querySelector(".bh-adm")||root;

  function montar(el){
    tip.textContent="";
    var t=document.createElement("b");t.textContent=el.getAttribute("data-fin-tip")||"";tip.appendChild(t);
    var rows=[];try{rows=JSON.parse(el.getAttribute("data-fin-rows")||"[]");}catch(e){rows=[];}
    for(var i=0;i<rows.length;i++){
      var r=rows[i]||[],linha=document.createElement("span");
      var cor=document.createElement("i");if(r[0])cor.className=String(r[0]);else cor.className="is-none";linha.appendChild(cor);
      var nome=document.createElement("em");nome.textContent=r[1]||"";linha.appendChild(nome);
      var val=document.createElement("strong");val.textContent=r[2]||"";linha.appendChild(val);
      tip.appendChild(linha);
    }
    var txt=el.getAttribute("data-fin-txt");
    if(txt){var p=document.createElement("small");p.textContent=txt;tip.appendChild(p);}
  }
  function posicionar(x,y){
    var w=tip.offsetWidth,h=tip.offsetHeight,vw=document.documentElement.clientWidth,vh=document.documentElement.clientHeight;
    var left=x+16,top=y-h-14;
    if(left+w>vw-8)left=x-w-16;
    if(left<8)left=8;
    if(top<8)top=y+20;
    if(top+h>vh-8)top=Math.max(8,vh-h-8);
    tip.style.left=left+"px";tip.style.top=top+"px";
  }
  function mostrar(el,x,y){
    if(el!==atual){
      atual=el;montar(el);
      if(hot)hot.classList.remove("is-hot");
      hot=el;el.classList.add("is-hot");
    }
    tip.hidden=false;posicionar(x,y);
  }
  function esconder(){
    atual=null;tip.hidden=true;
    if(hot){hot.classList.remove("is-hot");hot=null;}
  }
  function alvo(t){
    var el=t&&t.closest?t.closest("[data-fin-tip]"):null;
    return el&&area.contains(el)?el:null;
  }
  area.addEventListener("pointermove",function(e){
    if(e.pointerType==="touch")return;
    var el=alvo(e.target);
    if(el)mostrar(el,e.clientX,e.clientY);else if(atual)esconder();
  });
  // No toque, o navegador manda "saiu" logo depois de levantar o dedo: aí o balão fica até tocar fora.
  area.addEventListener("pointerleave",function(e){if(e.pointerType!=="touch")esconder();});
  // Celular: tocar mostra o balão; tocar fora (ou rolar) esconde.
  document.addEventListener("pointerdown",function(e){
    if(e.pointerType!=="touch")return;
    var el=alvo(e.target);
    if(el)mostrar(el,e.clientX,e.clientY);else esconder();
  },{passive:true});
  window.addEventListener("scroll",function(){if(atual)esconder();},{passive:true,capture:true});
  document.addEventListener("keydown",function(e){if(e.key==="Escape")esconder();});

  /* ---------- janelas (dono, 27 Dez 2026): "Ver detalhes" de cada número e as taxas na engrenagem ---------- */
  var det=document.getElementById("fin-detalhe"),pedido=0;
  function abrir(d){if(d&&typeof d.showModal==="function"&&!d.open){esconder();d.showModal();}}
  function aviso(corpo,txt){corpo.textContent="";var e=document.createElement("p");e.className="bh-fin-empty";e.textContent=txt;corpo.appendChild(e);}
  function detalhe(b){
    if(!det)return;
    var corpo=det.querySelector("[data-fd-corpo]"),meu=++pedido;
    document.getElementById("fin-detalhe-t").textContent=b.getAttribute("data-fin-titulo")||"Detalhes";
    aviso(corpo,"Carregando…");abrir(det);
    fetch(det.getAttribute("data-fin-url")+encodeURIComponent(b.getAttribute("data-fin-detalhe")),{credentials:"same-origin",cache:"no-store"}).then(function(r){
      if(r.status===401)throw new Error("O cofre fechou por falta de uso. Recarregue a página e digite a senha.");
      if(!r.ok)throw new Error("Não deu para carregar agora. Feche e tente de novo.");
      return r.text();
    }).then(function(t){
      if(meu!==pedido)return;
      var novo=new DOMParser().parseFromString(t,"text/html").querySelector(".bh-fd");
      if(!novo)throw new Error("Não deu para carregar agora. Feche e tente de novo.");
      corpo.textContent="";corpo.appendChild(document.importNode(novo,true));corpo.scrollTop=0;
    }).catch(function(e){if(meu===pedido)aviso(corpo,e instanceof TypeError?"Sem conexão. Feche e tente de novo.":e.message);});
  }
  // Ordenar: número e data pelo valor puro (data-v), nome em português. Empate mantém a ordem que estava.
  function ordenar(caixa,col,desc){
    var tb=caixa.querySelector("table[data-fd]"),b=tb.querySelector('[data-fd-col="'+col+'"]');if(!b)return;
    var n=b.getAttribute("data-fd-tipo")==="num",corpo=tb.tBodies[0],linhas=[].slice.call(corpo.rows);
    var v=function(tr){var x=tr.cells[col].getAttribute("data-v")||"";return n?Number(x)||0:x;};
    linhas.sort(function(a,c){var x=v(a),y=v(c),r=n?x-y:String(x).localeCompare(String(y),"pt-BR",{sensitivity:"base"});return desc?-r:r;}).forEach(function(tr){corpo.appendChild(tr);});
    tb.querySelectorAll("th[aria-sort]").forEach(function(th){th.removeAttribute("aria-sort");});
    b.parentNode.setAttribute("aria-sort",desc?"descending":"ascending");
    var s=caixa.querySelector("[data-fd-ord]");if(s)s.value=col+":"+(desc?"desc":"asc");
  }
  // Cada lista (busca + ordem + tabela) mora numa aba ou, sem abas, na janela inteira.
  function caixaDe(el){return el.closest("[data-fd-painel]")||el.closest(".bh-fd");}
  var limpo=function(t){return String(t).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"");};
  document.addEventListener("click",function(e){
    var t=e.target;if(!t||!t.closest)return;
    var b=t.closest("[data-fin-detalhe]");if(b){detalhe(b);return;}
    b=t.closest("[data-fin-abre]");if(b){abrir(document.getElementById(b.getAttribute("data-fin-abre")));return;}
    if(t.closest("[data-fin-fecha]")){t.closest("dialog").close();return;}
    if(t.tagName==="DIALOG"&&t.classList.contains("bh-fin-dlg")){t.close();return;}   // clicar fora fecha
    b=t.closest("[data-fd-aba]");
    if(b){
      var raiz=b.closest(".bh-fd");
      raiz.querySelectorAll("[data-fd-aba]").forEach(function(x){x.setAttribute("aria-selected",String(x===b));});
      raiz.querySelectorAll("[data-fd-painel]").forEach(function(x){x.hidden=x.getAttribute("data-fd-painel")!==b.getAttribute("data-fd-aba");});
      return;
    }
    b=t.closest("[data-fd-col]");
    if(b){var atual=b.parentNode.getAttribute("aria-sort"),txt=b.getAttribute("data-fd-tipo")==="txt";
      ordenar(caixaDe(b),Number(b.getAttribute("data-fd-col")),atual?atual==="ascending":!txt);}
  });
  document.addEventListener("change",function(e){
    if(!e.target.matches||!e.target.matches("[data-fd-ord]"))return;
    var p=e.target.value.split(":");ordenar(caixaDe(e.target),Number(p[0]),p[1]==="desc");
  });
  document.addEventListener("input",function(e){
    if(!e.target.matches||!e.target.matches("[data-fd-q]"))return;
    var c=caixaDe(e.target),q=limpo(e.target.value.trim()),n=0;
    [].slice.call(c.querySelector("table[data-fd]").tBodies[0].rows).forEach(function(tr){var ok=!q||limpo(tr.textContent).indexOf(q)>=0;tr.hidden=!ok;if(ok)n++;});
    c.querySelector("[data-fd-n]").textContent=n+(n===1?" linha":" linhas");
  });
  var ja=document.querySelector("dialog[data-fin-ja-aberta]");
  if(ja){abrir(ja);try{var u=new URL(location.href);u.searchParams.delete("taxa");u.searchParams.delete("taxa_erro");history.replaceState(null,"",u.pathname+u.search);}catch(e){}}
})();
