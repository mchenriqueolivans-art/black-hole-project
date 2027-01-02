/*
 * BLACK HOLE — vitrine circular de jogos (/jogos). Pedido do dono (2026-11-23):
 * "um círculo: ao passar o scroll, roda os jogos como se fosse uma vitrine de cartas de vidro".
 *
 * As cartas ficam sobre um arco em 3D. A rolagem da página gira o arco: cada jogo
 * passa pela frente, um de cada vez. Serve para qualquer quantidade de jogos.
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
  var PER=170;        // pixels de rolagem para trocar de jogo
  var pos=0,front=-1,live=false,radius=600,raf=0;
  var clamp=function(v,a,b){return Math.max(a,Math.min(b,v));};
  var wide=function(){return window.innerWidth>=900&&window.innerHeight>=560;};

  // A placa do título (.bh-gs-head h1 b) tem a cor do jogo da frente; na grade do celular, a do primeiro, que é o destaque.
  function cor(el){
    var card=el.querySelector(".bh-gc"),rgb=card?getComputedStyle(card).getPropertyValue("--gc").trim():"";
    if(rgb)root.style.setProperty("--gt",rgb);
    return rgb;
  }
  function measure(){
    // Largura da carta sem o giro. getBoundingClientRect() mede a carta JÁ girada: de lado ela fica fininha, o arco encolhia
    // ao mudar o tamanho da janela e as cartas se atravessavam (dono, 1 Jan 2027).
    var card=slots[0].offsetWidth||280;
    radius=card*1.95;
  }
  function setLive(on){
    if(on===live)return;
    live=on;
    root.classList.toggle("is-live",on);
    // A rolagem que gira a vitrine é a ÚNICA rolagem da página (dono, 2026-11-24): a vitrine
    // começa no topo do documento (o cabeçalho fixo fica por cima) e o rodapé some, então rolar
    // não "sobe um pouco" antes do primeiro jogo nem "desce" depois do último.
    document.documentElement.classList.toggle("bh-gs-lock",on);
    if(on){
      fit();
      measure();
    }else{
      root.style.height="";root.style.marginTop="";root.style.marginBottom="";
      slots.forEach(function(el){el._d=undefined;el._far=undefined;el.classList.remove("is-far");el.style.transform="";el.style.opacity="";el.style.zIndex="";el.style.pointerEvents="";el.classList.remove("is-front");});
      front=-1;cor(slots[0]);
    }
  }
  function fit(){
    root.style.marginTop="";root.style.marginBottom="";
    root.style.height="calc(100vh + "+((n-1)*PER)+"px)";
    var top=root.getBoundingClientRect().top+window.scrollY;
    root.style.marginTop=(-top)+"px";
    // o que sobrar depois da vitrine (respiro do fim da página) também sai da conta
    var extra=document.documentElement.scrollHeight-(root.getBoundingClientRect().bottom+window.scrollY);
    if(extra>0)root.style.marginBottom=(-extra)+"px";
  }
  function goal(){
    var top=root.getBoundingClientRect().top;
    return clamp(-top/PER,0,n-1);
  }
  function paint(){
    for(var i=0;i<n;i++){
      var d=i-pos,a=clamp(d*STEP,-118,118),rad=a*Math.PI/180;
      var x=Math.sin(rad)*radius,z=(Math.cos(rad)-1)*radius;
      var near=Math.abs(d);
      var el=slots[i];
      if(el._d===d)continue;el._d=d;
      el.style.transform="translate3d("+x.toFixed(1)+"px,0,"+z.toFixed(1)+"px) rotateY("+(-a).toFixed(2)+"deg) scale("+(1-Math.min(.16,near*.08)).toFixed(3)+")";
      el.style.opacity=clamp(1.08-near*.3,0,1).toFixed(3);
      el.style.zIndex=String(100-Math.round(near*10));
      el.style.pointerEvents=near<2.4?"auto":"none";
      // carta invisível (atrás do arco) sai da composição
      var far=near>=3.5;
      if(el._far!==far){el._far=far;el.classList.toggle("is-far",far);}
    }
    var f=clamp(Math.round(pos),0,n-1);
    if(f!==front){
      if(front>=0)slots[front].classList.remove("is-front");
      slots[f].classList.add("is-front");
      front=f;
      if(counter)counter.textContent=String(f+1).padStart(2,"0")+" / "+String(n).padStart(2,"0");
      if(title)title.textContent=slots[f].getAttribute("data-name")||"";
      // A luz atrás do palco e o nome embaixo acompanham a cor do jogo da frente.
      var rgb=cor(slots[f]);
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
    // Segue a rolagem quase na hora (dono, 2026-12-02: "tira o delay"); antes era .14 e arrastava.
    pos+=(g-pos)*.38;
    if(Math.abs(g-pos)<.004)pos=g;
    paint();
    if(pos!==g)raf=requestAnimationFrame(frame);
  }
  function kick(){if(live&&!raf)raf=requestAnimationFrame(frame);}
  function goTo(i){
    var y=root.getBoundingClientRect().top+window.scrollY+i*PER;
    window.scrollTo({top:y,behavior:"smooth"});
  }

  // Clique numa carta que não está na frente traz ela para a frente em vez de abrir.
  // "Na frente" é a carta mais perto de onde a rolagem PAROU (não a do meio da animação):
  // antes, clicar logo depois de rolar caía na carta errada e só girava, sem abrir (dono, 2026-12-01).
  slots.forEach(function(el,i){
    el.addEventListener("click",function(event){
      if(!live)return;
      var target=clamp(Math.round(goal()),0,n-1);
      if(i===target)return;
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
    if(event.key==="ArrowRight"){event.preventDefault();goTo(clamp(front+1,0,n-1));}
    else if(event.key==="ArrowLeft"){event.preventDefault();goTo(clamp(front-1,0,n-1));}
  });

  // Quando a rolagem para entre dois jogos, a vitrine assenta no mais próximo: sempre fica
  // UMA carta de frente, inteira e clicável.
  var settle=0;
  var html=document.documentElement,rolling=false;
  window.addEventListener("scroll",function(){
    kick();
    if(!rolling){rolling=true;html.classList.add("bh-gs-rolling");}
    clearTimeout(settle);
    settle=setTimeout(function(){
      rolling=false;html.classList.remove("bh-gs-rolling");
      if(!live)return;
      var g=goal(),r=Math.round(g);
      if(Math.abs(g-r)>.02)goTo(r);
    },120);
  },{passive:true});
  window.addEventListener("resize",function(){setLive(wide());if(live){fit();measure();slots.forEach(function(el){el._d=undefined;});pos=goal();paint();}});
  setLive(wide());if(!live)cor(slots[0]);
  // A vitrine abre com o SEGUNDO jogo na frente (pedido do dono, 2026-11-23): assim já aparece uma
  // carta de cada lado. A página nasce rolada até ele; rolar para cima traz o primeiro jogo.
  // Só vale quando a pessoa chega no topo (recarregar no meio da página mantém onde ela estava).
  if(live&&window.scrollY<4){
    var startAt=Math.min(1,n-1);
    window.scrollTo(0,root.getBoundingClientRect().top+window.scrollY+startAt*PER);
  }
  if(live){pos=goal();paint();}
})();
