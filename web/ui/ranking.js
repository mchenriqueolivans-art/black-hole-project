/*
 * BLACK HOLE — /ranking. As setas, a lista de jogos e Jogadores/Guildas trocam o ranking sem recarregar a página (celular:
 * dono, 30 Dez 2026; computador: 1 Jan 2027). Os vizinhos ficam prontos na memória, com a imagem baixada, para a troca não
 * piscar; a escolha é gravada (cookie) quando a pessoa para de trocar. Sem este script, tudo é link comum.
 */
(function(){
  "use strict";
  if(!document.querySelector(".bh-rk-faixa"))return;
  var pronto={},vez=0,grava=0,pendente="",largo=matchMedia("(min-width:761px)");
  function busca(u){
    var m=pronto[u];if(m&&Date.now()-m.em<60000)return m.p;
    var p=fetch(u,{credentials:"same-origin",headers:{"X-BH-Adiantar":"1"}}).then(function(r){if(!r.ok||r.redirected)throw 0;return r.text();})
      .then(function(html){var d=new DOMParser().parseFromString(html,"text/html");if(!d.querySelector(".bh-rk .bh-wrap"))throw 0;var i=arte(d);return {doc:d,img:i,arte:i.decode().catch(function(){})};});
    pronto[u]={p:p,em:Date.now()};p.catch(function(){delete pronto[u];});return p;
  }
  // Baixa a imagem do jogo na versão desta tela e fica com ela na memória (senão a troca mostra um quadro vazio). Nunca
  // segura a troca por mais de 400 ms.
  function arte(d){
    var img=d.querySelector(".bh-rk-faixa img"),s=d.querySelector(".bh-rk-faixa source"),i=new Image();
    if(!largo.matches)i.src=s.getAttribute("srcset");
    else{if(img.hasAttribute("srcset")){i.sizes=img.getAttribute("sizes");i.srcset=img.getAttribute("srcset");}i.src=img.getAttribute("src");}
    return i;
  }
  function espera(ms){return new Promise(function(r){setTimeout(r,ms);});}
  function lembra(keep){if(!pendente)return;var u=pendente;pendente="";fetch(u,{credentials:"same-origin",cache:"no-store",keepalive:!!keep}).then(function(){document.dispatchEvent(new Event("bh:renova"));}).catch(function(){});}
  function troca(u,foco){
    var n=++vez,rk=document.querySelector(".bh-rk");rk.setAttribute("aria-busy","true");
    busca(u).then(function(x){return Promise.race([x.arte,espera(400)]).then(function(){return x.doc;});}).then(function(d){
      if(n!==vez)return;
      // Troca só o miolo: o fundo continua o mesmo.
      var novo=d.querySelector(".bh-rk");rk.setAttribute("data-game",novo.getAttribute("data-game"));
      var miolo=document.importNode(novo.querySelector(".bh-wrap"),true);miolo.querySelector(".bh-rk-faixa img").decoding="sync";
      rk.querySelector(".bh-wrap").replaceWith(miolo);
      rk.removeAttribute("aria-busy");document.title=d.title;history.replaceState(null,"",u);encurta();
      if(largo.matches&&scrollY>0){var l=window.BHMotion&&window.BHMotion.lenis;if(l)l.scrollTo(0,{immediate:true});else scrollTo(0,0);}
      var f=foco&&document.querySelector(foco);if(f)f.focus({preventScroll:true});
      pendente=u;clearTimeout(grava);grava=setTimeout(lembra,1200);vizinhos();
    }).catch(function(){location.href=u;});
  }
  function vizinhos(){document.querySelectorAll(".bh-rk-faixa a,.bh-rk-switch a").forEach(function(a){if(a.getAttribute("aria-current")!=="page")busca(a.pathname+a.search).catch(function(){});});}
  // Computador: mostra os 15 primeiros e um botão para abrir o resto.
  function encurta(){
    var l=document.querySelector(".bh-rk-list"),n=l?l.querySelectorAll(".bh-rk-row").length:0;if(n<=20)return;
    l.classList.add("is-curta");
    var b=document.createElement("button");b.type="button";b.className="bh-rk-mais";b.textContent="Ver os "+n;
    b.addEventListener("click",function(){l.classList.remove("is-curta");b.remove();var a=l.children[15].querySelector("a");if(a)a.focus({preventScroll:true});});
    l.after(b);
  }
  document.addEventListener("click",function(e){
    var a=e.target.closest&&e.target.closest(".bh-rk-faixa a,.bh-rk-switch a");if(!a||e.button||e.metaKey||e.ctrlKey||e.shiftKey)return;
    e.preventDefault();if(a.getAttribute("aria-current")!=="page")troca(a.pathname+a.search,a.className?".bh-rk-faixa ."+a.className:'.bh-rk-switch [aria-current="page"]');
  });
  document.addEventListener("change",function(e){if(e.target.matches&&e.target.matches("[data-rk-jogo]"))troca(e.target.value,"[data-rk-jogo]");});
  function lado(dir,foco){var a=document.querySelector(".bh-rk-faixa "+(dir>0?".is-vai":".is-volta"));troca(a.pathname+a.search,foco);}
  // Setas do teclado com o foco num dos botões da placa.
  document.addEventListener("keydown",function(e){
    var d=e.key==="ArrowRight"?1:e.key==="ArrowLeft"?-1:0;if(!d||!e.target.closest||!e.target.closest(".bh-rk-faixa a"))return;
    e.preventDefault();lado(d,".bh-rk-faixa "+(d>0?".is-vai":".is-volta"));
  });
  // Celular: arrastar a faixa.
  var x0=null,y0=0;
  document.addEventListener("touchstart",function(e){x0=null;if(e.touches.length===1&&e.target.closest&&e.target.closest(".bh-rk-faixa")){x0=e.touches[0].clientX;y0=e.touches[0].clientY;}},{passive:true});
  document.addEventListener("touchend",function(e){
    if(x0===null)return;var t=e.changedTouches[0],dx=t.clientX-x0,dy=t.clientY-y0;x0=null;
    if(Math.abs(dx)<45||Math.abs(dx)<Math.abs(dy)*1.4)return;
    if(e.cancelable)e.preventDefault();lado(dx<0?1:-1);
  });
  window.addEventListener("pagehide",function(){clearTimeout(grava);lembra(true);});
  window.addEventListener("load",function(){setTimeout(vizinhos,500);});
  encurta();
})();
