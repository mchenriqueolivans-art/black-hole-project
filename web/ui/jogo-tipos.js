/* Página do jogo: barras de vagas e a caixa "Recebeu um convite?" (código da sala). */
(function(){
  "use strict";
  document.querySelectorAll(".bh-gt-bar i[data-pct]").forEach(function(i){i.style.width=Math.max(0,Math.min(100,Number(i.getAttribute("data-pct"))||0))+"%";});
  // Contagem regressiva da próxima copa (o servidor manda o texto; aqui só mantém atualizado).
  var clock=document.querySelector(".bh-gt-next [data-start]");
  if(clock){
    var start=Date.parse(clock.getAttribute("data-start"));
    var pad=function(n){return(n<10?"0":"")+n;};
    var tick=function(){
      var ms=start-Date.now();if(!(ms>0)){clock.textContent="agora";return;}
      var m=Math.floor(ms/60000),d=Math.floor(m/1440),hh=Math.floor(m%1440/60),mm=m%60;
      clock.textContent=(d?d+"d ":"")+pad(hh)+"h "+pad(mm)+"m";
    };
    setInterval(tick,30000);
  }
  var form=document.querySelector("[data-gt-code]");
  var csrfMeta=document.querySelector('meta[name="bh-csrf"]');
  if(!form||!csrfMeta)return;
  var input=form.querySelector("input"),err=form.querySelector(".bh-gt-code-error");
  input.addEventListener("input",function(){input.value=input.value.toUpperCase().replace(/[^A-Z0-9-]/g,"");});
  form.addEventListener("submit",function(ev){
    ev.preventDefault();err.hidden=true;
    var code=input.value.trim();if(!code){input.focus();return;}
    fetch("/api/salas/entrar",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json","Accept":"application/json","X-CSRF-Token":csrfMeta.getAttribute("content")},body:JSON.stringify({codigo:code})})
      .then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error(j.message||"Código não encontrado.");return j;});})
      .then(function(r){location.href="/sala/"+r.room_id;})
      .catch(function(e){err.textContent=e.message;err.hidden=false;});
  });
})();
