/*
 * Hidra AC — painel mais calmo (dono, 2026-12-04: "poluição visual"). Explicação longa embaixo do título de cada
 * quadro fica numa linha só, com "ver mais" para abrir. Sem JS a explicação aparece inteira (nada se perde).
 */
(function(){
  "use strict";
  Array.prototype.forEach.call(document.querySelectorAll(".bh-adm-panel-head p"),function(p){
    if(p.textContent.length<110)return;
    p.classList.add("bh-hd-clamp");
    var b=document.createElement("button");
    b.type="button";b.className="bh-hd-clamp-btn";b.textContent="ver mais";b.setAttribute("aria-expanded","false");
    b.addEventListener("click",function(){
      var open=p.classList.toggle("is-open");
      b.textContent=open?"ver menos":"ver mais";b.setAttribute("aria-expanded",open?"true":"false");
    });
    p.insertAdjacentElement("afterend",b);
  });
})();
/* Filtros da aba Alertas (dono, 2026-12-04): escolher o jogo ou o campeonato com o mouse já filtra; pelo teclado, Enter ou "Filtrar". */
(function(){
  "use strict";
  Array.prototype.forEach.call(document.querySelectorAll("[data-hd-autosend]"),function(select){
    var keys=false;
    select.addEventListener("keydown",function(e){keys=true;if(e.key==="Enter"&&select.form){e.preventDefault();select.form.submit();}});
    select.addEventListener("pointerdown",function(){keys=false;});
    select.addEventListener("change",function(){if(!keys&&select.form)select.form.submit();});
  });
})();
