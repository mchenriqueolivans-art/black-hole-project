/* Partida Valendo (dono, 20 Dez 2026): lobby, salas e página da partida.
   Janelas na frente (lista de amigos, criar sala), aviso flutuante que some sozinho, código da equipe escondido,
   contador de pagar e de fila, e atualização sozinha enquanto espera alguém (nunca com janela aberta ou digitando). */
(function(){
  "use strict";
  var go=document.querySelector("[data-pv-go]");
  if(go){location.href=go.getAttribute("data-pv-go");return;}
  var pad=function(n){return(n<10?"0":"")+n;};
  // Aviso e janelas abertas pelo endereço (?ok=, ?erro=, ?abrir=) não voltam quando a página atualiza.
  try{
    var u=new URL(location.href),mudou=false;
    ["ok","erro","abrir"].forEach(function(k){if(u.searchParams.has(k)){u.searchParams.delete(k);mudou=true;}});
    if(mudou)history.replaceState(null,"",u.pathname+(u.searchParams.toString()?"?"+u.searchParams.toString():"")+u.hash);
  }catch(e){}
  document.querySelectorAll("[data-pv-toast]").forEach(function(t){
    var fecha=function(){t.classList.add("is-out");setTimeout(function(){t.remove();},350);};
    var x=t.querySelector("[data-pv-toast-x]");if(x)x.addEventListener("click",fecha);
    setTimeout(fecha,t.classList.contains("is-err")?7000:4500);
  });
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
  // Código da equipe: escondido por padrão.
  document.querySelectorAll("[data-pv-reveal]").forEach(function(b){
    var code=b.parentNode.querySelector("[data-pv-code]");if(!code)return;
    b.addEventListener("click",function(){
      var on=b.getAttribute("aria-pressed")!=="true";
      code.textContent=on?code.getAttribute("data-pv-code"):code.getAttribute("data-pv-mask");
      b.setAttribute("aria-pressed",on?"true":"false");b.textContent=on?"Esconder":"Mostrar";
    });
  });
  // Janelas na frente (<dialog>): o + abre a lista de amigos; Criar sala abre o formulário.
  var abre=function(d){if(!d)return;document.querySelectorAll("details[open]").forEach(function(x){x.open=false;});
    if(typeof d.showModal==="function"){if(!d.open)d.showModal();}else d.setAttribute("open","");
};
  document.querySelectorAll("[data-pv-open]").forEach(function(b){
    b.addEventListener("click",function(){abre(document.getElementById(b.getAttribute("data-pv-open")));});
  });
  document.querySelectorAll("dialog").forEach(function(d){
    d.addEventListener("click",function(e){if(e.target===d)d.close();});   // clicar fora fecha
    if(d.hasAttribute("data-pv-start-open")){
      // Aviso que veio junto (erro ao criar, pedido de amizade): vai para dentro da janela, senão fica atrás do fundo escuro.
      var t=document.querySelector("[data-pv-toast]");
      if(t){t.classList.add("is-in");var h2=d.querySelector("h2");d.insertBefore(t,h2?h2.nextSibling:d.firstChild);}
      abre(d);
    }
  });
  var filtro=document.querySelector("[data-pv-filter]");
  if(filtro)filtro.addEventListener("input",function(){
    var q=filtro.value.trim().toLowerCase();
    document.querySelectorAll("[data-pv-name]").forEach(function(li){li.hidden=Boolean(q)&&li.getAttribute("data-pv-name").indexOf(q)<0;});
  });
  // Caixas que abrem (Squad, Valor, Código da equipe): uma por vez, fecha ao clicar fora ou no Esc.
  var dds=document.querySelectorAll("[data-gf-dd]");
  dds.forEach(function(d){d.addEventListener("toggle",function(){if(d.open)dds.forEach(function(o){if(o!==d)o.open=false;});});});
  document.addEventListener("click",function(e){dds.forEach(function(d){if(d.open&&!d.contains(e.target))d.open=false;});});
  document.addEventListener("keydown",function(e){if(e.key==="Escape")dds.forEach(function(d){d.open=false;});});
  if(!document.querySelector("[data-pv-auto]"))return;
  // Não recarrega enquanto a pessoa digita, escolhe algo, está com um menu aberto ou com uma janela na frente.
  var mexeu=0;
  document.addEventListener("input",function(){mexeu=Date.now();});
  setInterval(function(){
    var a=document.activeElement;
    if(Date.now()-mexeu<15000||document.hidden||(a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))||document.querySelector("details[open],dialog[open],.bh-inv"))return;
    location.reload();
  },5000);
})();
