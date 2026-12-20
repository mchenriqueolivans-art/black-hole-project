/* Partida Valendo (dono, 20 Dez 2026): lobby e página da partida.
   Atualiza enquanto espera alguém, conta o tempo para pagar e o tempo na fila, copia o código do squad
   e fecha o menu de valor ao clicar fora. */
(function(){
  "use strict";
  var go=document.querySelector("[data-pv-go]");
  if(go){location.href=go.getAttribute("data-pv-go");return;}
  var pad=function(n){return(n<10?"0":"")+n;};
  document.querySelectorAll("[data-pv-clock]").forEach(function(clock){
    var end=Number(clock.getAttribute("data-pv-clock"));
    var tick=function(){var s=Math.max(0,Math.floor((end-Date.now())/1000));clock.textContent=Math.floor(s/60)+":"+pad(s%60);};
    tick();setInterval(tick,1000);
  });
  var since=document.querySelector("[data-pv-since]");
  if(since){
    var start=Number(since.getAttribute("data-pv-since"));
    var up=function(){var s=Math.max(0,Math.floor((Date.now()-start)/1000));since.textContent=pad(Math.floor(s/60))+":"+pad(s%60);};
    up();setInterval(up,1000);
  }
  document.querySelectorAll("[data-pv-copy]").forEach(function(b){
    b.addEventListener("click",function(){
      var t=b.getAttribute("data-pv-copy");
      var done=function(){b.textContent="Copiado!";setTimeout(function(){b.textContent="Copiar";},1800);};
      if(navigator.clipboard)navigator.clipboard.writeText(t).then(done,function(){});
    });
  });
  var dds=document.querySelectorAll("[data-gf-dd]");
  dds.forEach(function(d){d.addEventListener("toggle",function(){if(d.open)dds.forEach(function(o){if(o!==d)o.open=false;});});});
  document.addEventListener("click",function(e){dds.forEach(function(d){if(d.open&&!d.contains(e.target))d.open=false;});});
  if(!document.querySelector("[data-pv-auto]"))return;
  // Não recarrega enquanto a pessoa digita, escolhe algo ou está com o menu de valor aberto.
  var mexendo=false;
  document.addEventListener("input",function(){mexendo=true;});
  setInterval(function(){
    var a=document.activeElement;
    if(mexendo||document.hidden||(a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))||document.querySelector("details[open]"))return;
    location.reload();
  },5000);
})();
