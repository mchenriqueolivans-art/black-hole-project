/* Página do jogo: barras de vagas e a caixa "Recebeu um convite?" (código da sala). */
(function(){
  "use strict";
  document.querySelectorAll(".bh-gt-bar i[data-pct]").forEach(function(i){i.style.width=Math.max(0,Math.min(100,Number(i.getAttribute("data-pct"))||0))+"%";});
  // Contagem da próxima copa na lateral: "2d 05:41:12", a cada segundo.
  document.querySelectorAll(".bh-gx-next [data-start],[data-gn-clock]").forEach(function(clock){
    var start=Date.parse(clock.getAttribute("data-start")||clock.getAttribute("data-gn-clock"));
    var pad=function(n){return(n<10?"0":"")+n;};
    var tick=function(){
      var s=Math.floor((start-Date.now())/1000);if(!(s>0)){clock.textContent="começando";return;}
      var d=Math.floor(s/86400);
      clock.textContent=(d?d+"d ":"")+pad(Math.floor(s%86400/3600))+":"+pad(Math.floor(s%3600/60))+":"+pad(s%60);
    };
    tick();setInterval(tick,1000);
  });
  // Celular: o filtro escolhido fica à vista na fila, e "Código da sala" abre o campo ali embaixo (dono, 30 Dez 2026).
  document.querySelectorAll("[data-cm-fila]").forEach(function(f){var on=f.querySelector(".is-on");if(on)f.scrollLeft=on.offsetLeft-(f.clientWidth-on.offsetWidth)/2;});
  var abre=document.querySelector("[data-cm-codigo]"),caixa=document.querySelector(".bh-gt-code.is-bar");
  if(abre&&caixa)abre.addEventListener("click",function(){
    var on=caixa.classList.toggle("is-on");abre.setAttribute("aria-expanded",on?"true":"false");
    if(on){caixa.scrollIntoView({block:"center",behavior:"smooth"});var i=caixa.querySelector("input");if(i&&!i.disabled)i.focus({preventScroll:true});}
  });
  // Capa da lateral: clique deixa em pé, outro clique volta a inclinar; lembra a escolha (dono, 2026-12-07).
  var lv=document.querySelector("[data-lv]"),unit=lv&&lv.querySelector(".bh-lv-unit");
  if(unit){
    var setUp=function(up){lv.classList.toggle("is-up",up);unit.setAttribute("aria-pressed",up?"true":"false");};
    try{setUp(localStorage.getItem("bh-lv-up")==="1");}catch(e){}
    var flip=function(){var up=!lv.classList.contains("is-up");setUp(up);try{localStorage.setItem("bh-lv-up",up?"1":"0");}catch(e){}};
    unit.addEventListener("click",flip);
    unit.addEventListener("keydown",function(e){if(e.key==="Enter"||e.key===" "){e.preventDefault();flip();}});
  }
  // Só a primeira fileira de cards aparece; a setinha embaixo abre o resto (dono, 2026-12-02).
  var cards=document.querySelector("[data-gx-cards]"),more=document.querySelector("[data-gx-more]");
  if(cards&&more){
    var clamp=function(){
      if(cards.classList.contains("is-open"))return;
      var items=cards.children,top=items.length?items[0].offsetTop:0,hidden=0,cel=window.matchMedia("(max-width:899px)").matches,linhas=0;
      for(var i=0;i<items.length;i++){items[i].hidden=false;}
      // Celular: seis linhas (o que está no destaque não conta); no computador, a primeira fileira.
      if(cel){for(var k=0;k<items.length;k++){if(!items[k].classList.contains("is-dest")&&++linhas>6){items[k].hidden=true;hidden++;}}}
      else for(var j=0;j<items.length;j++){if(items[j].offsetTop>top+4){items[j].hidden=true;hidden++;}}
      more.hidden=!hidden;
      if(hidden)more.querySelector("span").textContent="Ver mais "+hidden+(hidden===1?" campeonato":" campeonatos");
    };
    clamp();
    var t;window.addEventListener("resize",function(){clearTimeout(t);t=setTimeout(clamp,150);});
    more.addEventListener("click",function(){
      cards.classList.add("is-open");
      for(var i=0;i<cards.children.length;i++){cards.children[i].hidden=false;}
      more.hidden=true;
      if(window.matchMedia("(max-width:899px)").matches)return;
      var next=cards.children[cards.children.length>4?4:cards.children.length-1];
      if(next&&next.scrollIntoView)next.scrollIntoView({behavior:"smooth",block:"start"});
    });
  }
  // Menus Modo ▾ / Quando ▾ / Preço ▾: abrir um fecha os outros; clicar fora ou Esc fecha (dono, 20 Dez 2026).
  var dds=document.querySelectorAll("[data-gf-dd]");
  if(dds.length){
    dds.forEach(function(d){d.addEventListener("toggle",function(){if(d.open)dds.forEach(function(o){if(o!==d)o.open=false;});});});
    document.addEventListener("click",function(e){dds.forEach(function(d){if(d.open&&!d.contains(e.target))d.open=false;});});
    document.addEventListener("keydown",function(e){if(e.key==="Escape")dds.forEach(function(d){if(d.open){d.open=false;d.querySelector("summary").focus();}});});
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
