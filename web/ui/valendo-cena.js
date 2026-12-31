/* Lobby da Partida Valendo (escolhido pelo dono, 30 Dez 2026): o botão que liga as animações e a troca de modo "Cubo".
   O fundo com câmera lenta é só CSS (valendo.css) e o personagem com vento fica em valendo-vivo.js. A troca usa a Web
   Animations API: dura menos de 1 s e nunca segura o clique.
   Movimento: vale o botão do topo (lembrado neste navegador). Sem escolha, segue o aparelho: com os efeitos de animação
   do Windows ou do celular desligados, abre parado e o botão aparece escrito "Ligar animações". O CSS lê html[data-mov]. */
(function(){
  "use strict";
  var raiz=document.documentElement,calmo=window.matchMedia?matchMedia("(prefers-reduced-motion:reduce)"):{matches:false},quer=null,fora=null,fim=0;
  try{quer=localStorage.getItem("bh-pv-mov");}catch(e){}
  var mexendo=function(){return quer==null?!calmo.matches:quer==="1";};
  var pinta=function(){
    var on=mexendo(),t=on?"Animações ligadas":"Animações paradas";
    raiz.setAttribute("data-mov",on?"on":"off");
    [].forEach.call(document.querySelectorAll("[data-pv-mov]"),function(b){b.setAttribute("aria-pressed",String(on));b.setAttribute("aria-label",t);b.title=t;b.classList.toggle("is-off",!on);b.classList.toggle("is-chama",!on&&quer==null);});
    if(window.BHVivo)window.BHVivo.acha();
  };
  pinta();
  // A entrada dos cartões roda uma vez, ao abrir a página. Sem isto ela repetia (piscava) no fim de cada troca de modo.
  setTimeout(function(){raiz.setAttribute("data-entrou","");},900);
  if(calmo.addEventListener)calmo.addEventListener("change",pinta);
  document.addEventListener("click",function(e){
    if(!e.target.closest||!e.target.closest("[data-pv-mov]"))return;
    quer=mexendo()?"0":"1";try{localStorage.setItem("bh-pv-mov",quer);}catch(x){}pinta();
  });
  var modo=function(c){var m=/\bn-(\d)\b/.exec(c?c.className:"");return m?Number(m[1]):0;};
  var palco=function(r){var c=r.querySelector(".bh-lob-stage>.bh-lob-cards");return c&&!c.classList.contains("is-vs")?c:null;};
  var mexe=function(el,quadros,o){return el.animate(quadros,Object.assign({easing:"cubic-bezier(.55,.05,.2,1)",fill:"backwards"},o));};
  var limpa=function(){clearTimeout(fim);if(fora){fora.remove();fora=null;}var c=palco(document);if(c)c.style.transformOrigin="";};
  // Cópia fiel do cartão: o desenho em movimento não vem no cloneNode, então o quadro atual é copiado à mão.
  var copia=function(el){
    var r=el.getBoundingClientRect(),n=el.cloneNode(true),de=el.querySelectorAll("canvas"),para=n.querySelectorAll("canvas");
    [].forEach.call(de,function(c,i){try{para[i].width=c.width;para[i].height=c.height;para[i].getContext("2d").drawImage(c,0,0);}catch(e){para[i].remove();}});
    n.classList.add("is-carta");n.style.left=r.left+"px";n.style.top=r.top+"px";n.style.width=r.width+"px";return n;
  };
  window.BHCena={
    /** Antes de trocar a tela: guarda a foto de cada cartão. null = não há o que animar. */
    antes:function(velho,novo){
      var a=palco(velho),b=palco(novo);
      if(!a||!b||!mexendo()||document.hidden||!a.animate)return null;
      var de=modo(a),para=modo(b),chaves=[].map.call(a.querySelectorAll(".bh-lob-card:not(.is-empty)"),function(x){return x.getAttribute("data-pv-k");});
      return de===para?{chaves:chaves}:{chaves:chaves,cartas:[].map.call(a.children,copia)};
    },
    /** Depois da troca: o palco gira como um cubo, ou quem aceitou o convite entra com um brilho. */
    depois:function(tela,g){
      var c=palco(tela);if(!c)return;
      if(window.BHVivo)window.BHVivo.acha(true);   // os cartões novos já nascem se mexendo
      if(!g.cartas){
        [].forEach.call(c.querySelectorAll(".bh-lob-card:not(.is-empty)"),function(x){
          if(g.chaves.indexOf(x.getAttribute("data-pv-k"))<0)mexe(x,[{opacity:.2,transform:"scale(1.12)",filter:"brightness(2.4)"},{opacity:1,transform:"none",filter:"brightness(1)"}],{duration:520,easing:"cubic-bezier(.2,.9,.25,1)"});});
        return;
      }
      limpa();
      fora=document.createElement("div");fora.className="bh-cena-fora";fora.setAttribute("aria-hidden","true");fora.inert=true;
      var cubo=document.createElement("div");cubo.className="bh-cena-cubo";g.cartas.forEach(function(e){cubo.appendChild(e);});fora.appendChild(cubo);document.body.appendChild(fora);
      var L=innerWidth*.31,lado=function(a){return "perspective(1700px) translateZ("+-L+"px) rotateY("+a+"deg) translateZ("+L+"px)";};
      c.style.transformOrigin=innerWidth/2-c.getBoundingClientRect().left+"px 50%";
      mexe(cubo,[{transform:lado(0),opacity:1},{transform:lado(-50),opacity:1,offset:.5},{transform:lado(-78),opacity:0,offset:.8},{transform:lado(-90),opacity:0}],{duration:700,fill:"both"});
      mexe(c,[{transform:lado(90),opacity:0},{transform:lado(66),opacity:0,offset:.2},{transform:lado(44),opacity:1,offset:.42},{transform:lado(0),opacity:1}],{duration:760});
      [].forEach.call(tela.querySelectorAll('[data-pv-tut="modo"]>summary .bh-lob-bon path'),function(x,i){mexe(x,[{opacity:0,transform:"translateY(9px)"},{opacity:1,transform:"none"}],{duration:300,delay:120+i*70});});
      fim=setTimeout(limpa,800);
    },
    pinta:pinta
  };
})();
