"use strict";
// Hidra Controle · Ao vivo (16 Dez 2026): recarrega a cada 20 s, menos quando a pessoa está digitando ou com a aba escondida.
(function(){
  setInterval(function(){
    if(document.hidden)return;
    var a=document.activeElement;
    if(a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))return;
    if(document.querySelector("details[open]"))return;
    location.reload();
  },20000);
})();
