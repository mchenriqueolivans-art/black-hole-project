/*
 * Loja — rodízio de anúncios de parceiros (dono, 2026-11-23): o destaque do topo
 * passa sozinho de um parceiro para o outro (P3ninha, NoPing, …), como um carrossel.
 * Pausa quando o mouse está em cima ou algo ali está focado. As setas e as bolinhas
 * trocam na mão. Sem JavaScript, aparece só o primeiro parceiro (os outros ficam no HTML).
 */
(function(){
  "use strict";
  var promo=document.querySelector("[data-shop-promo]");
  if(!promo)return;
  var slides=[].slice.call(promo.querySelectorAll("[data-shop-slide]"));
  var dots=[].slice.call(promo.querySelectorAll("[data-shop-dot]"));
  var n=slides.length;
  if(n<2)return;

  var INTERVAL=3000; // troca a cada 3s (pedido do dono, 2026-11-23)
  var at=0,timer=0,paused=false;

  function show(i){
    i=((i%n)+n)%n;
    if(i===at&&slides[i].classList.contains("is-on"))return;
    slides.forEach(function(s,k){
      var on=k===i;
      s.classList.toggle("is-on",on);
      if(on)s.removeAttribute("hidden");else s.setAttribute("hidden","");
    });
    dots.forEach(function(d,k){
      var on=k===i;
      d.classList.toggle("is-on",on);
      d.setAttribute("aria-current",on?"true":"false");
    });
    at=i;
  }
  function next(step){show(at+(step||1));}
  function stop(){if(timer){clearInterval(timer);timer=0;}}
  function start(){stop();if(!paused&&n>1)timer=setInterval(function(){next(1);},INTERVAL);}
  function restart(){stop();start();}

  dots.forEach(function(d,i){d.addEventListener("click",function(){show(i);restart();});});
  var prev=promo.querySelector("[data-shop-prev]"),fwd=promo.querySelector("[data-shop-next]");
  if(prev)prev.addEventListener("click",function(){next(-1);restart();});
  if(fwd)fwd.addEventListener("click",function(){next(1);restart();});

  // Pausa com o mouse em cima ou com foco dentro (ex.: tabulando até o botão do parceiro).
  function pause(){paused=true;stop();}
  function resume(){paused=false;start();}
  promo.addEventListener("mouseenter",pause);
  promo.addEventListener("mouseleave",resume);
  promo.addEventListener("focusin",pause);
  promo.addEventListener("focusout",function(e){if(!promo.contains(e.relatedTarget))resume();});
  document.addEventListener("visibilitychange",function(){if(document.hidden)stop();else start();});

  // Setas do teclado quando o foco está no carrossel.
  promo.addEventListener("keydown",function(e){
    if(e.key==="ArrowRight"){e.preventDefault();next(1);restart();}
    else if(e.key==="ArrowLeft"){e.preventDefault();next(-1);restart();}
  });

  show(0);
  start();
})();
