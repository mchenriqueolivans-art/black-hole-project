"use strict";
// Hidra Controle (16 Dez 2026): botão Copiar do código do jogador e, em Ao vivo/Telas, recarrega a cada 20 s
// (menos quando a pessoa está digitando, com um menu aberto ou com a aba escondida).
(function(){
  var copy=document.querySelector("[data-hc-copy]");
  if(copy)copy.addEventListener("click",function(){
    var v=(document.querySelector("[data-hc-code]")||{}).textContent||"";
    var done=function(){copy.textContent="Copiado!";setTimeout(function(){copy.textContent="Copiar";},1800);};
    if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(v.trim()).then(done,function(){});
  });
  if(!document.querySelector("[data-hc-vivo]"))return;
  setInterval(function(){
    if(document.hidden)return;
    var a=document.activeElement;
    if(a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))return;
    if(document.querySelector("details[open]"))return;
    if(document.querySelector("dialog[open]"))return;
    document.cookie="bh_auto=1;path=/;max-age=2;samesite=lax"; // recarga automática não conta como uso do painel
    location.reload();
  },20000);
})();
