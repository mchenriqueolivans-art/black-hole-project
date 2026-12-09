/*
 * BLACK HOLE — "Minhas guildas" em roda (dono, 2026-12-06): as cartas das guildas num arco
 * em 3D, igual à roda de jogos do /ranking. Setas, teclado (← →), arrastar e a roda do mouse
 * giram; clicar numa carta do lado traz ela para a frente. A cor do brilho e do título segue
 * o jogo da guilda da frente. Sem este script, as cartas ficam numa faixa que rola (CSS).
 */
(function(){
  "use strict";
  var stage=document.querySelector("[data-myg-ring]");
  if(!stage)return;
  var ring=stage.querySelector(".bh-myg-ring");
  var slots=[].slice.call(ring.children);
  if(!slots.length)return;
  var count=stage.querySelector("[data-myg-count]");
  var title=stage.querySelector("[data-myg-title]");
  var prev=stage.querySelector("[data-myg-prev]"),next=stage.querySelector("[data-myg-next]");
  var front=0,n=slots.length;
  // Layouts "uma por vez" (teste do dono, 2026-12-08): sem roda 3D, só troca a guilda da frente pelo seletor.
  if(stage.getAttribute("data-myg-mode")==="pick"){
    var picks=[].slice.call(stage.querySelectorAll("[data-myg-pick]"));
    var show=function(i){front=(i+n)%n;slots.forEach(function(li,k){li.classList.toggle("is-front",k===front);li.hidden=k!==front;});
      picks.forEach(function(b,k){b.setAttribute("aria-selected",k===front?"true":"false");});};
    picks.forEach(function(b){b.addEventListener("click",function(){show(Number(b.getAttribute("data-myg-pick")));});});
    stage.addEventListener("keydown",function(event){
      if(event.key==="ArrowLeft"||event.key==="ArrowUp"){show(front-1);event.preventDefault();}
      else if(event.key==="ArrowRight"||event.key==="ArrowDown"){show(front+1);event.preventDefault();}
    });
    stage.classList.add("is-pick");show(0);return;
  }
  stage.classList.add("is-ring");

  function paint(){
    var w=ring.clientWidth||300;
    var step=window.innerWidth<760?w*.6:w*.82;
    slots.forEach(function(li,i){
      var d=i-front;
      if(n>2){if(d>n/2)d-=n;if(d<-n/2)d+=n;}
      var ad=Math.abs(d),far=ad>1;
      li.style.transform="translateX("+(d*step).toFixed(1)+"px) translateZ("+(-ad*120)+"px) rotateY("+(-Math.max(-2,Math.min(2,d))*24)+"deg) scale("+(1-Math.min(ad,2)*.12).toFixed(2)+")";
      li.style.opacity=far?"0":"1";
      li.style.zIndex=String(10-ad);
      li.style.pointerEvents=far?"none":"auto";
      li.classList.toggle("is-front",d===0);
      li.classList.toggle("is-side",ad===1);
      li.setAttribute("aria-hidden",d===0?"false":"true");
      [].forEach.call(li.querySelectorAll("a"),function(a){a.tabIndex=d===0?0:-1;});
    });
    var cur=slots[front];
    if(count)count.textContent=String(front+1).padStart(2,"0")+" / "+String(n).padStart(2,"0");
    if(title)title.textContent=cur.getAttribute("data-name")||"";
    var rgb=getComputedStyle(cur).getPropertyValue("--gc").trim();
    if(rgb)stage.style.setProperty("--gc",rgb);
  }
  function go(step){if(n<2)return;front=(front+step+n)%n;paint();}
  if(prev)prev.addEventListener("click",function(){go(-1);});
  if(next)next.addEventListener("click",function(){go(1);});
  var swiped=false;
  ring.addEventListener("click",function(event){
    if(swiped){event.preventDefault();swiped=false;return;}
    var li=event.target instanceof Element&&event.target.closest(".bh-myg-slot");
    if(li&&!li.classList.contains("is-front")){event.preventDefault();front=slots.indexOf(li);paint();}
  });
  stage.addEventListener("keydown",function(event){
    if(event.key==="ArrowLeft"){go(-1);event.preventDefault();}
    else if(event.key==="ArrowRight"){go(1);event.preventDefault();}
  });
  var x0=null;
  ring.addEventListener("pointerdown",function(event){x0=event.clientX;swiped=false;});
  ring.addEventListener("pointerup",function(event){
    if(x0===null)return;
    var dx=event.clientX-x0;x0=null;
    if(Math.abs(dx)>40){swiped=true;go(dx<0?1:-1);setTimeout(function(){swiped=false;},350);}
  });
  ring.addEventListener("pointercancel",function(){x0=null;});
  ring.addEventListener("dragstart",function(event){event.preventDefault();});
  var acc=0,lock=0;
  ring.addEventListener("wheel",function(event){
    if(n<2||event.ctrlKey)return;
    var d=Math.abs(event.deltaY)>=Math.abs(event.deltaX)?event.deltaY:event.deltaX;
    if(!d)return;
    event.preventDefault();
    var now=Date.now();
    if(now<lock){acc=0;return;}
    acc+=event.deltaMode===1?d*33:d;
    if(Math.abs(acc)>=50){go(acc>0?1:-1);acc=0;lock=now+260;}
  },{passive:false});
  var t=0;
  window.addEventListener("resize",function(){cancelAnimationFrame(t);t=requestAnimationFrame(paint);});
  stage.classList.add("is-still");
  paint();
  requestAnimationFrame(function(){requestAnimationFrame(function(){stage.classList.remove("is-still");});});
})();
