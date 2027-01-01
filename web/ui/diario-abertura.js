/* Abertura do Diário (dono, 31 Dez 2026): o filme toca uma vez por jogador, em tela cheia, na primeira entrada na aba do launcher.
 * No site e no celular não aparece. "Pular", Esc ou o fim do filme levam à Diária; "Ver abertura" toca de novo.
 * Respeita o som desligado no menu do perfil. Vem antes de ui/diario.js: enquanto toca, aquela tela não recarrega. */
(function(){
  "use strict";
  var el=document.querySelector("[data-di-abertura]");if(!el||!(window.chrome&&window.chrome.webview)||!matchMedia("(min-width:821px)").matches)return;
  var eu=document.querySelector('meta[name="bh-me"]'),CHAVE="bh-di-abertura-1-"+(eu?eu.content:""),ver=el.querySelector("[data-di-rever]");
  var le=function(k){try{return localStorage.getItem(k);}catch(e){return "1";}};
  function toca(){
    if(el.dataset.abertura)return;el.dataset.abertura="1";var fundo=el.querySelector("[data-di-filme]");if(fundo)fundo.pause();
    var foco=document.activeElement,cx=document.createElement("div"),v=document.createElement("video"),b=document.createElement("button"),saindo=false,andou=false;
    cx.className="di-abre";cx.setAttribute("role","dialog");cx.setAttribute("aria-modal","true");cx.setAttribute("aria-label","Abertura do Diário");
    v.playsInline=true;v.disablePictureInPicture=true;v.preload="auto";v.muted=le("bh-som")==="0";
    b.type="button";b.textContent="Pular";cx.append(v,b);el.appendChild(cx);b.focus({preventScroll:true});
    var roda=function(){if(saindo||!v.paused||document.hidden)return;v.play().catch(function(){if(!andou)fecha();});};
    var para=function(){if(andou)v.pause();},some=function(){if(document.hidden)para();else roda();};
    var tecla=function(e){if(e.key==="Escape"){e.preventDefault();fecha();}else if(e.key==="Tab"){e.preventDefault();b.focus();}};
    function fecha(){
      if(saindo)return;saindo=true;clearTimeout(limite);
      removeEventListener("keydown",tecla,true);removeEventListener("blur",para);removeEventListener("focus",roda);document.removeEventListener("visibilitychange",some);
      cx.removeAttribute("role");cx.removeAttribute("aria-modal");
      var de=v.volume,t0=performance.now(),i=setInterval(function(){v.volume=Math.max(0,de*(1-(performance.now()-t0)/600));},30);
      delete el.dataset.abertura;el.dispatchEvent(new Event("di-abertura-fim"));
      cx.classList.add("sai");setTimeout(function(){clearInterval(i);v.pause();v.removeAttribute("src");v.load();cx.remove();if(foco&&foco.focus)foco.focus({preventScroll:true});},620);
    }
    // Internet lenta ou filme que não abre: não prende ninguém na tela preta, e tenta de novo na próxima entrada.
    var limite=setTimeout(function(){if(!andou)fecha();},6000);
    v.addEventListener("playing",function(){if(andou)return;andou=true;clearTimeout(limite);cx.classList.add("anda");try{localStorage.setItem(CHAVE,"1");}catch(e){}});
    v.addEventListener("ended",fecha);v.addEventListener("error",function(){if(!saindo)fecha();});
    b.addEventListener("click",fecha);addEventListener("keydown",tecla,true);
    // Foi para outra janela ou outra aba do launcher: para na hora; volta de onde estava.
    addEventListener("blur",para);addEventListener("focus",roda);cx.addEventListener("pointermove",roda);document.addEventListener("visibilitychange",some);
    v.src=el.getAttribute("data-di-abertura");roda();
  }
  if(ver){ver.hidden=false;ver.addEventListener("click",toca);}
  // Toca mesmo com as animações do Windows desligadas (muito jogador desliga pelo FPS), como o filme de subida: tem o Pular.
  // Subida de elo esperando para aparecer: ela vem primeiro, a abertura fica para a próxima entrada.
  var elo=document.querySelector('meta[name="bh-elo"]'),visto=elo&&elo.getAttribute("data-visto");
  if(le(CHAVE)||(visto&&Number(elo.content)>Number(visto))||el.querySelector(".aviso"))return;
  toca();
})();
