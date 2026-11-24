/*
 * BLACK HOLE — vitrine circular de jogos (/jogos). Pedido do dono (2026-11-23):
 * "um círculo: ao passar o scroll, roda os jogos como se fosse uma vitrine de cartas de vidro".
 *
 * As cartas ficam sobre um arco em 3D. A rodinha do mouse (ou o arrastar, ou as setas)
 * gira o arco: cada jogo passa pela frente, um de cada vez. A PÁGINA NÃO ROLA (dono,
 * 2026-11-24): sem a "subidinha" no começo nem a "descida" depois do último jogo; o palco
 * ocupa a tela toda abaixo do cabeçalho. Serve para qualquer quantidade de jogos.
 * Sem JavaScript, em telas estreitas ou em navegador antigo, a página continua
 * sendo a grade simples de cartões (o CSS só muda quando a classe is-live entra).
 */
(function(){
  "use strict";
  var root=document.querySelector("[data-games-ring]");
  if(!root)return;
  var ring=root.querySelector("[data-ring]");
  var slots=[].slice.call(root.querySelectorAll("[data-ring-card]"));
  var counter=root.querySelector("[data-ring-count]");
  var title=root.querySelector("[data-ring-title]");
  var dots=[].slice.call(root.querySelectorAll("[data-ring-dot]"));
  var glow=root.querySelector(".bh-gs-glow");
  var n=slots.length;
  if(!ring||n<2)return;

  var STEP=34;        // graus entre uma carta e a próxima
  var pos=0,target=Math.min(1,n-1),front=-1,live=false,radius=600,raf=0;
  var html=document.documentElement;
  var clamp=function(v,a,b){return Math.max(a,Math.min(b,v));};
  var wide=function(){return window.innerWidth>=900&&window.innerHeight>=560;};

  function measure(){
    var card=slots[0].getBoundingClientRect().width||280;
    radius=card*1.95;
  }
  function setLive(on){
    if(on===live)return;
    live=on;
    root.classList.toggle("is-live",on);
    html.classList.toggle("bh-gs-lock",on);
    var lenis=window.BHMotion&&window.BHMotion.lenis;
    if(lenis){try{on?lenis.stop():lenis.start();}catch(e){}}
    if(on){
      window.scrollTo(0,0);
      fit();
      measure();
    }else{
      root.style.height="";
      slots.forEach(function(el){el.style.transform="";el.style.opacity="";el.style.zIndex="";el.style.pointerEvents="";el.classList.remove("is-front");});
      front=-1;
    }
  }
  // O palco ocupa exatamente a tela abaixo do cabeçalho: não sobra nada para rolar.
  function fit(){root.style.height=Math.max(0,window.innerHeight-root.getBoundingClientRect().top-window.scrollY)+"px";}
  function goal(){return target;}
  function paint(){
    for(var i=0;i<n;i++){
      var d=i-pos,a=clamp(d*STEP,-118,118),rad=a*Math.PI/180;
      var x=Math.sin(rad)*radius,z=(Math.cos(rad)-1)*radius;
      var near=Math.abs(d);
      var el=slots[i];
      el.style.transform="translate3d("+x.toFixed(1)+"px,0,"+z.toFixed(1)+"px) rotateY("+(-a).toFixed(2)+"deg) scale("+(1-Math.min(.16,near*.08)).toFixed(3)+")";
      el.style.opacity=clamp(1.08-near*.3,0,1).toFixed(3);
      el.style.zIndex=String(100-Math.round(near*10));
      el.style.pointerEvents=near<2.4?"auto":"none";
    }
    var f=clamp(Math.round(pos),0,n-1);
    if(f!==front){
      if(front>=0)slots[front].classList.remove("is-front");
      slots[f].classList.add("is-front");
      front=f;
      if(counter)counter.textContent=String(f+1).padStart(2,"0")+" / "+String(n).padStart(2,"0");
      if(title)title.textContent=slots[f].getAttribute("data-name")||"";
      // A luz atrás do palco e o nome embaixo acompanham a cor do jogo da frente.
      var card=slots[f].querySelector(".bh-gc");
      var rgb=card?getComputedStyle(card).getPropertyValue("--gc").trim():"";
      if(rgb){
        if(glow)glow.style.background="radial-gradient(closest-side,rgba("+rgb+",.4),rgba("+rgb+",.1) 55%,transparent 75%)";
        if(title)title.style.color="rgb("+rgb+")";
      }
      dots.forEach(function(dot,i){dot.setAttribute("aria-current",i===f?"true":"false");});
    }
  }
  function frame(){
    raf=0;
    if(!live)return;
    var g=goal();
    pos+=(g-pos)*.14;
    if(Math.abs(g-pos)<.001)pos=g;
    paint();
    if(pos!==g)raf=requestAnimationFrame(frame);
  }
  function kick(){if(live&&!raf)raf=requestAnimationFrame(frame);}
  function goTo(i){target=clamp(i,0,n-1);kick();}
  // Rodinha do mouse e touchpad: soma o movimento e troca um jogo por vez.
  var acc=0,lockUntil=0;
  window.addEventListener("wheel",function(event){
    if(!live||event.ctrlKey)return;
    if(event.target instanceof Element&&event.target.closest("dialog"))return;
    event.preventDefault();
    var now=Date.now();
    if(now<lockUntil){acc=0;return;}
    acc+=Math.abs(event.deltaY)>=Math.abs(event.deltaX)?event.deltaY:event.deltaX;
    if(Math.abs(acc)>=45){
      var next=clamp(target+(acc>0?1:-1),0,n-1);acc=0;
      if(next!==target){goTo(next);lockUntil=now+380;}
    }
  },{passive:false});
  // Arrastar o dedo (para cima/baixo ou para os lados) também gira.
  var tx=null,ty=null;
  root.addEventListener("touchstart",function(event){if(!live)return;var t=event.touches[0];tx=t.clientX;ty=t.clientY;},{passive:true});
  root.addEventListener("touchmove",function(event){if(live)event.preventDefault();},{passive:false});
  root.addEventListener("touchend",function(event){
    if(!live||tx===null)return;
    var t=event.changedTouches[0],dx=tx-t.clientX,dy=ty-t.clientY;tx=ty=null;
    var d=Math.abs(dy)>Math.abs(dx)?dy:dx;
    if(Math.abs(d)>40)goTo(target+(d>0?1:-1));
  });

  // Clique numa carta que não está na frente traz ela para a frente em vez de abrir.
  slots.forEach(function(el,i){
    el.addEventListener("click",function(event){
      if(!live||i===front)return;
      event.preventDefault();goTo(i);
    });
    var link=el.querySelector("a");
    if(link)link.addEventListener("focus",function(){if(live&&i!==front)goTo(i);});
  });
  dots.forEach(function(dot,i){dot.addEventListener("click",function(){if(live)goTo(i);});});
  window.addEventListener("keydown",function(event){
    if(!live||event.altKey||event.ctrlKey||event.metaKey)return;
    var tag=(event.target&&event.target.tagName)||"";
    if(/INPUT|TEXTAREA|SELECT/.test(tag))return;
    if(event.key==="ArrowRight"||event.key==="ArrowDown"||event.key==="PageDown"){event.preventDefault();goTo(target+1);}
    else if(event.key==="ArrowLeft"||event.key==="ArrowUp"||event.key==="PageUp"){event.preventDefault();goTo(target-1);}
    else if(event.key==="Home"){event.preventDefault();goTo(0);}
    else if(event.key==="End"){event.preventDefault();goTo(n-1);}
  });

  window.addEventListener("resize",function(){setLive(wide());if(live){fit();measure();paint();}});
  // Garantia: enquanto a vitrine gira, nada (nem a rolagem suave) tira a página do topo.
  window.addEventListener("scroll",function(){if(live&&window.scrollY!==0)window.scrollTo(0,0);},{passive:true});
  window.addEventListener("load",function(){var l=window.BHMotion&&window.BHMotion.lenis;if(live&&l){try{l.stop();}catch(e){}}});
  setLive(wide());
  // A vitrine abre com o SEGUNDO jogo na frente (pedido do dono, 2026-11-23): assim já aparece
  // uma carta de cada lado; girar para trás traz o primeiro jogo.
  if(live){pos=target;paint();}
})();
