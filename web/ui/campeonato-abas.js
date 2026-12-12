/* Tela padrão do campeonato (12 Dez 2026): as abas trocam no lugar, sem descer a página (igual na guilda). */
(function(){
  "use strict";
  // Abertura: clique ou tecla pula; depois do fim sai da tela (n\u00e3o fica por cima de nada).
  var intro=document.querySelector("[data-bh-intro]");
  if(intro){
    var gone=function(){if(intro.parentNode)intro.parentNode.removeChild(intro);};
    intro.addEventListener("animationend",function(e){if(e.target===intro)gone();});
    intro.addEventListener("click",function(){intro.classList.add("is-skip");setTimeout(gone,260);});
    document.addEventListener("keydown",function(){if(intro.parentNode){intro.classList.add("is-skip");setTimeout(gone,260);}},{once:true});
    setTimeout(gone,4000);
  }
  var box=document.querySelector(".bh-live-sections");
  var nav=document.querySelector(".bh-live-nav");
  if(!box||!nav)return;
  var ids=Array.prototype.map.call(box.querySelectorAll(".bh-live-section[id]"),function(s){return s.id;});
  function show(id,keepUrl){
    if(ids.indexOf(id)<0)id=ids[0];
    box.setAttribute("data-tab",id);
    nav.querySelectorAll('a[href^="#"]').forEach(function(a){
      if(a.getAttribute("href")==="#"+id)a.setAttribute("aria-current","page");else a.removeAttribute("aria-current");
    });
    if(!keepUrl&&history.replaceState)history.replaceState(null,"","#"+id);
  }
  nav.addEventListener("click",function(event){
    var a=event.target.closest?event.target.closest('a[href^="#"]'):null;
    if(!a)return;
    event.preventDefault();
    show(a.getAttribute("href").slice(1));
  });
  show((location.hash||"").slice(1),true);
})();
