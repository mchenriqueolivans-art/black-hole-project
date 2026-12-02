/*
 * Hidra AC — página do jogador (/hidra): tocar no código copia para a área de transferência.
 */
(function(){
  "use strict";
  var code=document.querySelector("[data-hidra-code]");
  if(!code||!navigator.clipboard)return;
  code.setAttribute("tabindex","0");
  code.setAttribute("title","Copiar código");
  function copy(){
    navigator.clipboard.writeText(code.textContent.trim()).then(function(){
      code.setAttribute("data-copied","1");
      setTimeout(function(){code.removeAttribute("data-copied");},1600);
    }).catch(function(){});
  }
  code.addEventListener("click",copy);
  code.addEventListener("keydown",function(e){if(e.key==="Enter"||e.key===" "){e.preventDefault();copy();}});
})();
