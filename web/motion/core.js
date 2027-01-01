/*
 * BLACK HOLE — motor de animação (Plano Mestre, Fase 4)
 *
 * Script clássico (sem import): usa os globais gsap, ScrollTrigger e Lenis
 * carregados antes dele. GSAP + ScrollTrigger só vêm em páginas com
 * [data-reveal]; sem eles, fica só a rolagem suave do Lenis e a página
 * funciona inteira sem revelações.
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
  // Decisão do dono (2026-11-19): animações SEMPRE ligadas, sem opção de reduzir
  // (nem pelo aviso do sistema, nem por botão). Apaga a escolha antiga
  // "bh-reduce" que navegadores tenham salvo quando o botão existia.
  try{localStorage.removeItem("bh-reduce");}catch(e){}
  var hasGsap=typeof window.gsap!=="undefined"&&typeof window.ScrollTrigger!=="undefined";
  // "reduced" fica no objeto só por compatibilidade: é sempre false.
  var api=window.BHMotion={reduced:false,enabled:false,lenis:null,refresh:function(){},onFrame:function(){return function(){};}};
  // ---- scroll suave ------------------------------------------------------
  // Com GSAP, o Lenis anda no relógio dele (ligado mais abaixo); sem GSAP
  // (página sem [data-reveal]), o próprio Lenis roda o requestAnimationFrame.
  var lenis=null;
  // No toque (celular e tablet) quem rola é o próprio aparelho: o Lenis escuta touchmove sem "passive" e
  // obriga o navegador a esperar o script a cada movimento do dedo (dono, 30 Dez 2026: "muito lagado no celular").
  var toque=!!(window.matchMedia&&window.matchMedia("(hover:none) and (pointer:coarse)").matches);
  if(typeof window.Lenis==="function"||toque){
    if(!toque)lenis=api.lenis=new window.Lenis({lerp:.1,smoothWheel:true,syncTouch:false,autoRaf:!hasGsap,prevent:function(n){return n.nodeName==="DIALOG";}});
    // Janelas (dialog) têm rolagem própria: a rolagem suave da página não deve capturá-la.
    // Vale também para janela que nasce ou se refaz depois (31 Dez 2026: no lobby a lista de amigos perdia a marca e não rolava).
    // Âncoras internas (#jogos) usam o scroll suave em vez do salto do navegador.
    document.addEventListener("click",function(event){
      var link=event.target.closest&&event.target.closest('a[href^="#"]');
      if(!link||link.getAttribute("href").length<2)return;
      // Abas da p\u00e1gina (ex.: barra de /afiliados) trocam o painel sem rolar (dono, 16 Dez 2026).
      if(link.hasAttribute("data-aff-tab")||link.hasAttribute("data-aff-tab-link"))return;
      var target=document.querySelector(link.getAttribute("href"));
      if(!target)return;
      event.preventDefault();
      // Dentro de uma janela (dialog) quem rola é a janela, não a página.
      var box=link.closest("dialog");
      if(box&&box.contains(target)){
        box.scrollTo({top:target.getBoundingClientRect().top-box.getBoundingClientRect().top+box.scrollTop-12,behavior:"smooth"});
        return;
      }
      if(lenis)lenis.scrollTo(target,{offset:-72});
      else window.scrollTo({top:target.getBoundingClientRect().top+window.scrollY-72,behavior:"smooth"});
      target.setAttribute("tabindex","-1");
      target.focus({preventScroll:true});
    });
  }
  if(!hasGsap)return;

  var gsap=window.gsap,ScrollTrigger=window.ScrollTrigger;
  gsap.registerPlugin(ScrollTrigger);
  gsap.defaults({ease:"expo.out",duration:.9});
  api.enabled=true;
  // A partir daqui o CSS pode esconder [data-reveal]: há quem os revele.
  root.classList.add("bh-motion");
  if(lenis){
    lenis.on("scroll",ScrollTrigger.update);
    gsap.ticker.add(function(time){lenis.raf(time*1000);});
    gsap.ticker.lagSmoothing(0);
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
