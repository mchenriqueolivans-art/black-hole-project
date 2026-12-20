/* Partida Valendo (dono, 20 Dez 2026): atualiza a página enquanto espera alguém e conta o tempo para pagar. */
(function(){
  "use strict";
  var go=document.querySelector("[data-pv-go]");
  if(go){location.href=go.getAttribute("data-pv-go");return;}
  var clock=document.querySelector("[data-pv-clock]");
  if(clock){
    var end=Number(clock.getAttribute("data-pv-clock"));
    var pad=function(n){return(n<10?"0":"")+n;};
    var tick=function(){var s=Math.max(0,Math.floor((end-Date.now())/1000));clock.textContent=Math.floor(s/60)+":"+pad(s%60);};
    tick();setInterval(tick,1000);
  }
  if(!document.querySelector("[data-pv-auto]"))return;
  // Não recarrega enquanto a pessoa digita ou escolhe algo num formulário.
  var mexendo=false;
  document.addEventListener("input",function(){mexendo=true;});
  setInterval(function(){
    var a=document.activeElement;
    if(mexendo||document.hidden||(a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)))return;
    location.reload();
  },6000);
})();
