/*
 * BLACK HOLE — identidade do jogador (perfil público e Minha conta).
 * Inclinação suave do cartão de identidade com o ponteiro. Só CSSOM
 * (element.style.setProperty), nada inline (CSP). Desligado com
 * html.bh-reduce e em dispositivos sem ponteiro fino (toque).
 */
(function(){
  "use strict";
  var root=document.documentElement;
  var fine=window.matchMedia&&window.matchMedia("(hover:hover) and (pointer:fine)").matches;
  if(!fine)return;
  var MAX=6; // graus máximos de inclinação

  function off(){return root.classList.contains("bh-reduce");}

  var cards=document.querySelectorAll("[data-id-tilt]");
  for(var i=0;i<cards.length;i++)(function(el){
    var raf=0,nx=0,ny=0;
    function apply(){
      raf=0;
      if(off()){el.style.setProperty("--id-tilt-x","0deg");el.style.setProperty("--id-tilt-y","0deg");return;}
      el.style.setProperty("--id-tilt-x",(ny*-MAX).toFixed(2)+"deg");
      el.style.setProperty("--id-tilt-y",(nx*MAX).toFixed(2)+"deg");
    }
    function queue(){if(!raf)raf=window.requestAnimationFrame(apply);}
    el.addEventListener("pointermove",function(e){
      if(off())return;
      var r=el.getBoundingClientRect();
      if(!r.width||!r.height)return;
      nx=((e.clientX-r.left)/r.width)*2-1;
      ny=((e.clientY-r.top)/r.height)*2-1;
      queue();
    });
    el.addEventListener("pointerleave",function(){nx=0;ny=0;queue();});
  })(cards[i]);
})();
