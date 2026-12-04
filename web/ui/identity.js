/*
 * BLACK HOLE — identidade do jogador (perfil público e Minha conta).
 * Inclinação suave do cartão de identidade com o ponteiro. Só CSSOM
 * (element.style.setProperty), nada inline (CSP). Desligado em dispositivos sem ponteiro fino (toque).
 */
(function(){
  "use strict";
  var root=document.documentElement;
  var fine=window.matchMedia&&window.matchMedia("(hover:hover) and (pointer:fine)").matches;
  if(!fine)return;
  var MAX=6; // graus máximos de inclinação

  function off(){return false;}

  var cards=document.querySelectorAll("[data-id-tilt]");
  for(var i=0;i<cards.length;i++)(function(el){
    var raf=0,nx=0,ny=0;
    function apply(){
      raf=0;
      if(off()){el.style.setProperty("--id-tilt-x","0deg");el.style.setProperty("--id-tilt-y","0deg");return;}
      el.style.setProperty("--id-tilt-x",(ny*-MAX).toFixed(2)+"deg");
      el.style.setProperty("--id-tilt-y",(nx*MAX).toFixed(2)+"deg");
    }
    function queue(){if(!raf)raf=window.requestAnimationFrame(apply);}
    el.addEventListener("pointermove",function(e){
      if(off())return;
      var r=el.getBoundingClientRect();
      if(!r.width||!r.height)return;
      nx=((e.clientX-r.left)/r.width)*2-1;
      ny=((e.clientY-r.top)/r.height)*2-1;
      queue();
    });
    el.addEventListener("pointerleave",function(){nx=0;ny=0;queue();});
  })(cards[i]);
})();
/* Compartilhar o próprio perfil: janela com QR Code (para lives) ou link. */
(function(){
  "use strict";
  var dialog=document.querySelector("[data-share]");
  if(!dialog)return;
  var path=dialog.getAttribute("data-share-path")||"";
  if(path.charAt(0)!=="/"||path.charAt(1)==="/")return;
  var url=window.location.origin+path;
  var link=dialog.querySelector("[data-share-link]");
  var note=dialog.querySelector("[data-share-note]");
  var image=dialog.querySelector("[data-share-qr]");
  var tabs=dialog.querySelectorAll("[data-share-tab]");
  var panels=dialog.querySelectorAll("[data-share-panel]");
  var timer=0;
  if(link)link.value=url;
  function say(text){
    if(!note)return;
    note.textContent=text;
    window.clearTimeout(timer);
    timer=window.setTimeout(function(){note.textContent="";},2400);
  }
  function show(name){
    for(var i=0;i<tabs.length;i++)tabs[i].setAttribute("aria-pressed",tabs[i].getAttribute("data-share-tab")===name?"true":"false");
    for(var j=0;j<panels.length;j++)panels[j].hidden=panels[j].getAttribute("data-share-panel")!==name;
    if(name==="qr"&&image&&!image.getAttribute("src"))image.setAttribute("src",image.getAttribute("data-src"));
    if(name==="link"&&link){link.focus();link.select();}
  }
  for(var k=0;k<tabs.length;k++)(function(tab){
    tab.addEventListener("click",function(){show(tab.getAttribute("data-share-tab"));});
  })(tabs[k]);
  if(link)link.addEventListener("focus",function(){link.select();});
  var copy=dialog.querySelector("[data-share-copy]");
  if(copy)copy.addEventListener("click",function(){
    if(navigator.clipboard&&navigator.clipboard.writeText)
      navigator.clipboard.writeText(url).then(function(){say("Link copiado");},function(){if(link){link.focus();link.select();}say("Selecione e copie o link");});
    else{if(link){link.focus();link.select();}say("Selecione e copie o link");}
  });
})();

/* Barra do nível de jogador no Meu perfil (o CSP não deixa style="" no HTML). */
(function(){
  "use strict";
  [].forEach.call(document.querySelectorAll("[data-plv] [data-pct]"),function(bar){
    var pct=Math.max(0,Math.min(100,Number(bar.getAttribute("data-pct"))||0));
    bar.style.width=pct+"%";
  });
})();
