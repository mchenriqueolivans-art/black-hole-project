/*
 * BLACK HOLE — parallax por scroll (genérico, dirigido por data-attributes).
 * Cada elemento [data-parallax="<velocidade>"] recebe --parallax-y conforme a
 * distância do centro da viewport × velocidade (positivo = fundo, move mais devagar;
 * negativo = contra o scroll). O CSS aplica o translate; aqui só CSSOM (setProperty),
 * nada inline — compatível com a CSP (style-src 'self'). Desligado com html.bh-reduce
 * e prefers-reduced-motion. rAF + listeners passivos pra não travar o scroll.
 */
(function(){
  "use strict";
  var root=document.documentElement;
  var reduceMq=window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)");
  function reduced(){return root.classList.contains("bh-reduce")||(reduceMq&&reduceMq.matches);}

  var nodes=[].slice.call(document.querySelectorAll("[data-parallax]"));
  if(!nodes.length||!("requestAnimationFrame" in window))return;
  var items=nodes.map(function(el){
    var sp=parseFloat(el.getAttribute("data-parallax"));
    return {el:el, speed:isFinite(sp)?sp:0};
  });

  var raf=0;
  function apply(){
    raf=0;
    var vh=window.innerHeight||1;
    var off=reduced();
    for(var i=0;i<items.length;i++){
      var it=items[i];
      if(off){it.el.style.setProperty("--parallax-y","0px");continue;}
      var r=it.el.getBoundingClientRect();
      var center=r.top+r.height/2-vh/2;   // 0 = elemento no centro da tela
      it.el.style.setProperty("--parallax-y", (-center*it.speed).toFixed(1)+"px");
    }
  }
  function queue(){ if(!raf)raf=window.requestAnimationFrame(apply); }

  window.addEventListener("scroll",queue,{passive:true});
  window.addEventListener("resize",queue,{passive:true});
  if(reduceMq&&reduceMq.addEventListener)reduceMq.addEventListener("change",queue);
  queue();
})();
