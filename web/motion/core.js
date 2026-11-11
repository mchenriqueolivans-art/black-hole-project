/*
 * BLACK HOLE — motor de animação (Plano Mestre, Fase 4)
 *
 * Script clássico (sem import): usa os globais gsap, ScrollTrigger e Lenis
 * carregados antes dele. Se alguma biblioteca faltar, ou se a pessoa pediu
 * menos movimento, a página funciona inteira sem animação.
 *
 * Uso no HTML:
 *   <div data-reveal>                 surge ao entrar na tela (sobe 24px)
 *   <div data-reveal="fade">          só opacidade
 *   <div data-reveal="mask">          revela de baixo para cima (recorte)
 *   <ul data-reveal-group>            revela os filhos em sequência
 *   data-reveal-delay="0.2"           atraso em segundos
 *
 * Regra da casa: movimento é exceção. Um momento orquestrado por tela vale
 * mais do que tudo entrando com fade.
 *
 * API: window.BHMotion = { reduced, enabled, lenis, refresh(), onFrame(fn) }
 */
(function(){
  "use strict";
  var root=document.documentElement;
  // Animações LIGADAS por padrão (não seguimos o prefers-reduced-motion do SO).
  // Só reduz quando a própria pessoa escolheu, salvo em localStorage.
  var reduced=false;
  try{reduced=localStorage.getItem("bh-reduce")==="1";}catch(e){}
  if(reduced)root.classList.add("bh-reduce");
  var hasGsap=typeof window.gsap!=="undefined"&&typeof window.ScrollTrigger!=="undefined";
  var api=window.BHMotion={reduced:reduced,enabled:false,lenis:null,refresh:function(){},onFrame:function(){return function(){};}};
  if(reduced||!hasGsap)return;

  var gsap=window.gsap,ScrollTrigger=window.ScrollTrigger;
  gsap.registerPlugin(ScrollTrigger);
  gsap.defaults({ease:"expo.out",duration:.9});
  api.enabled=true;
  // A partir daqui o CSS pode esconder [data-reveal]: há quem os revele.
  root.classList.add("bh-motion");

  // ---- scroll suave, no mesmo relógio do GSAP ----------------------------
  if(typeof window.Lenis==="function"){
    var lenis=api.lenis=new window.Lenis({lerp:.1,smoothWheel:true,syncTouch:false});
    lenis.on("scroll",ScrollTrigger.update);
    gsap.ticker.add(function(time){lenis.raf(time*1000);});
    gsap.ticker.lagSmoothing(0);
    // Âncoras internas (#jogos) usam o scroll suave em vez do salto do navegador.
    document.addEventListener("click",function(event){
      var link=event.target.closest&&event.target.closest('a[href^="#"]');
      if(!link||link.getAttribute("href").length<2)return;
      var target=document.querySelector(link.getAttribute("href"));
      if(!target)return;
      event.preventDefault();
      lenis.scrollTo(target,{offset:-72});
      target.setAttribute("tabindex","-1");
      target.focus({preventScroll:true});
    });
  }

  // ---- revelações --------------------------------------------------------
  var FROM={
    rise:{opacity:0,y:24},
    fade:{opacity:0},
    mask:{opacity:1,clipPath:"inset(100% 0 0 0)",y:16}
  };
  var TO={
    rise:{opacity:1,y:0},
    fade:{opacity:1},
    mask:{opacity:1,clipPath:"inset(0% 0 0 0)",y:0}
  };
  function reveal(element,kind,delay){
    var type=FROM[kind]?kind:"rise";
    gsap.set(element,FROM[type]);
    ScrollTrigger.create({
      trigger:element,start:"top 88%",once:true,
      onEnter:function(){
        gsap.to(element,Object.assign({delay:delay||0,clearProps:"transform,clipPath",
          onStart:function(){element.classList.add("is-revealed");}},TO[type]));
      }
    });
  }
  function setup(scope){
    (scope||document).querySelectorAll("[data-reveal-group]").forEach(function(group){
      Array.prototype.forEach.call(group.children,function(child,index){
        if(!child.hasAttribute("data-reveal"))child.setAttribute("data-reveal",group.getAttribute("data-reveal-group")||"rise");
        if(!child.hasAttribute("data-reveal-delay"))child.setAttribute("data-reveal-delay",String(Math.min(index,8)*.07));
      });
    });
    (scope||document).querySelectorAll("[data-reveal]:not([data-reveal-ready])").forEach(function(element){
      element.setAttribute("data-reveal-ready","");
      reveal(element,element.getAttribute("data-reveal"),parseFloat(element.getAttribute("data-reveal-delay"))||0);
    });
  }
  setup(document);
  api.setup=setup;
  api.refresh=function(){ScrollTrigger.refresh();};

  // ---- quadro a quadro para cenas (ex.: buraco negro da Fase 5) ----------
  // Para sozinho quando a aba fica oculta: o ticker do GSAP usa requestAnimationFrame.
  api.onFrame=function(callback){
    var tick=function(time,delta){callback(time,delta/1000);};
    gsap.ticker.add(tick);
    return function(){gsap.ticker.remove(tick);};
  };

  // Fontes e imagens mudam alturas depois do carregamento; recalcula os gatilhos.
  window.addEventListener("load",function(){ScrollTrigger.refresh();});
  if(document.fonts&&document.fonts.ready)document.fonts.ready.then(function(){ScrollTrigger.refresh();});
})();
