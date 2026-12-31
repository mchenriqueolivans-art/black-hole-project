/*
 * BLACK HOLE — roda de jogos do /ranking (dono, 2026-11-24): as cartas da aba Jogos num
 * arco em 3D, 3 à vista. Setas (botões, teclado) e arrastar giram a roda; clicar numa
 * carta do lado traz ela para a frente; clicar na da frente abre o ranking do jogo.
 * A busca (ui/interactions.js) esconde cartas com [hidden]; a roda gira só entre as que
 * sobram. Sem este script, a lista é uma faixa que rola para o lado (CSS).
 */
(function(){
  "use strict";
  // Celular (dono, 30 Dez 2026): setas, arrastar a faixa, a lista de jogos e Jogadores/Guildas trocam o ranking sem
  // recarregar a página. Os vizinhos ficam prontos na memória; a escolha é gravada (cookie) quando a pessoa para de trocar.
  (function(){
    var faixa=document.querySelector(".bh-rk-faixa");if(!faixa||!faixa.offsetWidth)return;
    var pronto={},vez=0,grava=0,pendente="";
    function busca(u){
      var m=pronto[u];if(m&&Date.now()-m.em<60000)return m.p;
      var p=fetch(u,{credentials:"same-origin",headers:{"X-BH-Adiantar":"1"}}).then(function(r){if(!r.ok||r.redirected)throw 0;return r.text();});
      pronto[u]={p:p,em:Date.now()};p.catch(function(){delete pronto[u];});return p;
    }
    function lembra(keep){if(!pendente)return;var u=pendente;pendente="";fetch(u,{credentials:"same-origin",cache:"no-store",keepalive:!!keep}).then(function(){document.dispatchEvent(new Event("bh:renova"));}).catch(function(){});}
    function troca(u,foco){
      var n=++vez,velho=document.querySelector(".bh-rk");velho.setAttribute("aria-busy","true");
      busca(u).then(function(html){
        if(n!==vez)return;
        var novo=new DOMParser().parseFromString(html,"text/html").querySelector(".bh-rk");if(!novo)throw 0;
        velho.replaceWith(document.importNode(novo,true));history.replaceState(null,"",u);
        var f=foco&&document.querySelector(foco);if(f)f.focus({preventScroll:true});
        pendente=u;clearTimeout(grava);grava=setTimeout(lembra,1200);vizinhos();
      }).catch(function(){location.href=u;});
    }
    function vizinhos(){document.querySelectorAll(".bh-rk-faixa a,.bh-rk-switch a").forEach(function(a){if(a.getAttribute("aria-current")!=="page")busca(a.pathname+a.search).catch(function(){});});}
    document.addEventListener("click",function(e){
      var a=e.target.closest&&e.target.closest(".bh-rk-faixa a,.bh-rk-switch a");if(!a||e.button||e.metaKey||e.ctrlKey||e.shiftKey)return;
      e.preventDefault();if(a.getAttribute("aria-current")!=="page")troca(a.pathname+a.search,a.className?".bh-rk-faixa ."+a.className:'.bh-rk-switch [aria-current="page"]');
    });
    document.addEventListener("change",function(e){if(e.target.matches&&e.target.matches("[data-rk-jogo]"))troca(e.target.value,"[data-rk-jogo]");});
    var x0=null,y0=0;
    document.addEventListener("touchstart",function(e){x0=null;if(e.touches.length===1&&e.target.closest&&e.target.closest(".bh-rk-faixa")){x0=e.touches[0].clientX;y0=e.touches[0].clientY;}},{passive:true});
    document.addEventListener("touchend",function(e){
      if(x0===null)return;var t=e.changedTouches[0],dx=t.clientX-x0,dy=t.clientY-y0;x0=null;
      if(Math.abs(dx)<45||Math.abs(dx)<Math.abs(dy)*1.4)return;
      if(e.cancelable)e.preventDefault();var a=document.querySelector(".bh-rk-faixa "+(dx<0?".is-vai":".is-volta"));troca(a.pathname+a.search);
    });
    window.addEventListener("pagehide",function(){clearTimeout(grava);lembra(true);});
    window.addEventListener("load",function(){setTimeout(vizinhos,500);});
  })();
  var stage=document.querySelector("[data-rk-ring]");
  if(!stage||!stage.offsetWidth)return;   // no celular a roda não aparece
  var ring=stage.querySelector(".bh-rk-ring");
  var slots=[].slice.call(ring.children);
  if(!slots.length)return;
  var count=stage.querySelector("[data-rk-count]");
  var title=stage.querySelector("[data-rk-title]");
  var glow=stage.querySelector(".bh-rk-stage-glow");
  var prev=stage.querySelector("[data-rk-prev]"),next=stage.querySelector("[data-rk-next]");
  var front=Math.max(0,slots.findIndex(function(li){return li.classList.contains("is-front");}));
  stage.classList.add("is-ring");

  function shown(){return slots.filter(function(li){return !li.hidden;});}
  function paint(){
    var vis=shown(),n=vis.length;
    stage.classList.toggle("is-empty",!n);
    if(!n)return;
    var fi=vis.indexOf(slots[front]);
    if(fi<0){fi=0;front=slots.indexOf(vis[0]);}
    var w=ring.clientWidth||220;
    var step=window.innerWidth<760?w*.62:w*.8;
    vis.forEach(function(li,i){
      var d=i-fi;
      if(n>2){if(d>n/2)d-=n;if(d<-n/2)d+=n;}
      var ad=Math.abs(d),far=ad>1;
      li.style.transform="translateX("+(d*step).toFixed(1)+"px) translateZ("+(-ad*110)+"px) rotateY("+(-Math.max(-2,Math.min(2,d))*26)+"deg) scale("+(1-Math.min(ad,2)*.1).toFixed(2)+")";
      li.style.opacity=far?"0":"1";
      li.style.zIndex=String(10-ad);
      li.style.pointerEvents=far?"none":"auto";
      li.classList.toggle("is-front",d===0);
      li.classList.toggle("is-side",ad===1);
      var a=li.querySelector("a");if(a)a.tabIndex=far?-1:0;
    });
    var cur=slots[front];
    if(count)count.textContent=String(vis.indexOf(cur)+1).padStart(2,"0")+" / "+String(n).padStart(2,"0");
    if(title)title.textContent=cur.getAttribute("data-name")||"";
    var card=cur.querySelector(".bh-gc");
    var rgb=card?getComputedStyle(card).getPropertyValue("--gc").trim():"";
    if(rgb){
      stage.style.setProperty("--rk-c",rgb);
      if(glow)glow.style.background="radial-gradient(closest-side,rgba("+rgb+",.42),rgba("+rgb+",.1) 60%,transparent 78%)";
    }
    if(prev)prev.disabled=n<2;
    if(next)next.disabled=n<2;
  }
  function go(step){
    var vis=shown(),n=vis.length;if(n<2)return;
    var fi=vis.indexOf(slots[front]);
    front=slots.indexOf(vis[(fi+step+n)%n]);
    paint();
  }
  if(prev)prev.addEventListener("click",function(){go(-1);});
  if(next)next.addEventListener("click",function(){go(1);});
  // Carta do lado: vem para a frente em vez de abrir o link.
  var swiped=false;
  ring.addEventListener("click",function(event){
    if(swiped){event.preventDefault();swiped=false;return;}
    var li=event.target instanceof Element&&event.target.closest(".bh-rk-slot");
    if(li&&!li.classList.contains("is-front")){event.preventDefault();front=slots.indexOf(li);paint();}
  });
  stage.addEventListener("keydown",function(event){
    if(event.target instanceof HTMLInputElement)return;
    if(event.key==="ArrowLeft"){go(-1);event.preventDefault();}
    else if(event.key==="ArrowRight"){go(1);event.preventDefault();}
  });
  // Arrastar com o dedo ou o mouse gira a roda.
  var x0=null;
  ring.addEventListener("pointerdown",function(event){x0=event.clientX;swiped=false;});
  ring.addEventListener("pointerup",function(event){
    if(x0===null)return;
    var dx=event.clientX-x0;x0=null;
    if(Math.abs(dx)>40){swiped=true;go(dx<0?1:-1);setTimeout(function(){swiped=false;},350);}
  });
  ring.addEventListener("pointercancel",function(){x0=null;});
  ring.addEventListener("dragstart",function(event){event.preventDefault();});
  // Rolar com o mouse EM CIMA das cartas gira a roda, como na aba Jogos; fora dela a página
  // rola normal (dono, 2026-12-01). Um passo por gesto, com pausa curta para não pular jogos.
  var acc=0,lock=0;
  ring.addEventListener("wheel",function(event){
    if(shown().length<2||event.ctrlKey)return;
    var d=Math.abs(event.deltaY)>=Math.abs(event.deltaX)?event.deltaY:event.deltaX;
    if(!d)return;
    event.preventDefault();
    var now=Date.now();
    if(now<lock){acc=0;return;}
    acc+=event.deltaMode===1?d*33:d;
    if(Math.abs(acc)>=50){go(acc>0?1:-1);acc=0;lock=now+260;}
  },{passive:false});
  // A busca roda depois do filtro de ui/interactions.js.
  document.addEventListener("input",function(event){
    var el=event.target;
    if(!(el instanceof HTMLInputElement)||!el.hasAttribute("data-game-search"))return;
    var scope=document.querySelector(el.getAttribute("data-game-search"));
    if(scope&&scope.contains(stage))setTimeout(function(){
      var vis=shown();if(vis.length&&vis.indexOf(slots[front])<0)front=slots.indexOf(vis[0]);
      if(el.value&&vis.length)front=slots.indexOf(vis[0]);
      paint();
    },0);
  });
  document.addEventListener("click",function(event){
    if(event.target instanceof Element&&event.target.closest("[data-game-search-clear]"))setTimeout(paint,0);
  });
  var t=0;
  window.addEventListener("resize",function(){cancelAnimationFrame(t);t=requestAnimationFrame(paint);});
  stage.classList.add("is-still");
  paint();
  requestAnimationFrame(function(){requestAnimationFrame(function(){stage.classList.remove("is-still");});});
})();
