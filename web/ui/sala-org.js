/* Sala de espera do organizador (dono, 18 Dez 2026): copiar o link e atualizar sozinha a cada 20 s. */
(function(){
  "use strict";
  document.addEventListener("click",function(e){
    var b=e.target.closest&&e.target.closest("[data-org-copy]");if(!b)return;
    var el=document.querySelector(b.getAttribute("data-org-copy"));if(!el)return;
    var ok=function(){b.textContent="Copiado!";setTimeout(function(){b.textContent="Copiar link";},1800);};
    var reserva=function(){el.select();try{document.execCommand("copy");ok();}catch(x){}};
    if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(el.value).then(ok,reserva);else reserva();
  });
  setInterval(function(){if(!document.hidden&&document.activeElement&&document.activeElement.tagName!=="INPUT"){document.cookie="bh_auto=1;path=/;max-age=2;samesite=lax";location.reload();}},20000);
})();
