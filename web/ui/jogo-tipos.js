/* Página do jogo: barras de vagas e a caixa "Recebeu um convite?" (código da sala). */
(function(){
  "use strict";
  document.querySelectorAll(".bh-gt-bar i[data-pct]").forEach(function(i){i.style.width=Math.max(0,Math.min(100,Number(i.getAttribute("data-pct"))||0))+"%";});
  // Contagem da próxima copa na lateral: "2d 05:41:12", a cada segundo.
  var clock=document.querySelector(".bh-gx-next [data-start]");
  if(clock){
    var start=Date.parse(clock.getAttribute("data-start"));
    var pad=function(n){return(n<10?"0":"")+n;};
    var tick=function(){
      var s=Math.floor((start-Date.now())/1000);if(!(s>0)){clock.textContent="começando";return;}
      var d=Math.floor(s/86400);
      clock.textContent=(d?d+"d ":"")+pad(Math.floor(s%86400/3600))+":"+pad(Math.floor(s%3600/60))+":"+pad(s%60);
    };
    tick();setInterval(tick,1000);
  }
  // Só a primeira fileira de cards aparece; a setinha embaixo abre o resto (dono, 2026-12-02).
  var cards=document.querySelector("[data-gx-cards]"),more=document.querySelector("[data-gx-more]");
  if(cards&&more){
    var clamp=function(){
      if(cards.classList.contains("is-open"))return;
      var items=cards.children,top=items.length?items[0].offsetTop:0,hidden=0;
      for(var i=0;i<items.length;i++){items[i].hidden=false;}
      for(var j=0;j<items.length;j++){if(items[j].offsetTop>top+4){items[j].hidden=true;hidden++;}}
      more.hidden=!hidden;
      if(hidden)more.querySelector("span").textContent="Ver mais "+hidden+(hidden===1?" campeonato":" campeonatos");
    };
    clamp();
    var t;window.addEventListener("resize",function(){clearTimeout(t);t=setTimeout(clamp,150);});
    more.addEventListener("click",function(){
      cards.classList.add("is-open");
      for(var i=0;i<cards.children.length;i++){cards.children[i].hidden=false;}
      more.hidden=true;
      var next=cards.children[cards.children.length>4?4:cards.children.length-1];
      if(next&&next.scrollIntoView)next.scrollIntoView({behavior:"smooth",block:"start"});
    });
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
