/* Página "Conhecer o site" no computador (dono, 31 Dez 2026: "vai ficar assim por enquanto", escolhida por ele no painel).
   Roda antes de ui/home-scroll.js e entrega a ele três coisas: as cenas do buraco negro, o ritmo do herói (quanto rola em
   cada trecho) e os títulos inteiros. Também cuida da frase que sai do buraco negro e dos produtos entrando no launcher.
   Celular e tablet de toque nem passam daqui. Só CSSOM (element.style), nada inline: compatível com a CSP. */
(function(){
  "use strict";
  var home=document.querySelector("[data-home]");if(!home||!window.matchMedia||!("IntersectionObserver" in window))return;
  // A mesma condição de web/home-nova.css. Mudou de lado (janela encolhida), a página se refaz inteira.
  var mq=window.matchMedia("(min-width:900px) and (hover:hover),(min-width:900px) and (pointer:fine)");
  if(mq.addEventListener)mq.addEventListener("change",function(){location.reload();});
  if(!mq.matches)return;
  var q=function(s){return home.querySelector(s);},qa=function(s){return [].slice.call(home.querySelectorAll(s));};
  var clamp=function(v){return Math.min(1,Math.max(0,v));},liso=function(t){return t*t*(3-2*t);};
  var hero=q(".bh-home-hero"),dentro=q("[data-hero-inside]"),luas=q("[data-luas]"),pino=q(".bh-luas-pin");

  /* Herói: abertura, mergulho e cartões, cada um com a sua rolagem (em telas). MARCO = o progresso que o home-scroll conhece. */
  var ROLA=[.18,.8,.5],soma=ROLA[0]+ROLA[1]+ROLA[2],TRECHO=[0,ROLA[0]/soma,(ROLA[0]+ROLA[1])/soma,1],MARCO=[0,.18,.62,1];
  function mapa(v,de,para){for(var i=1;i<4;i++)if(v<=de[i])return para[i-1]+(para[i]-para[i-1])*((v-de[i-1])/(de[i]-de[i-1]));return para[3];}
  var fixa=function(p){return {from:p,to:p};};
  var BHNova=window.BHNova={
    progresso:function(v){return mapa(v,TRECHO,MARCO);},
    rolagem:function(v){return mapa(v,MARCO,TRECHO);},
    cenas:function(W){
      var o={},k;for(k in W)o[k]=W[k];
      var abre={x:.5,y:.33,r:.15,e:0,t:.06,d:1},topo={x:.5,y:.31,r:.135,e:.2,t:.12,d:1};
      o.hero={path:W.hero.path.map(function(pt,i){return [BHNova.rolagem(pt[0]),i===0?abre:i>2?topo:pt[1]];})};
      var baixa=window.innerHeight<760,jy=baixa?.2:.22,jr=baixa?.075:.095;   // tela baixa: não encosta no título
      o.jeitos={from:{x:.5,y:jy,r:jr,e:.2,t:.16,d:1},to:{x:.5,y:jy,r:jr,e:.15,t:.16,d:1}};
      o.produtos={from:{x:.17,y:.57,r:.17,e:.25,t:.18,d:1},to:{x:.17,y:.57,r:.17,e:.12,t:.18,d:1}};
      o.frase=fixa({x:.5,y:.13,r:.08,e:.15,t:.12,d:.9});
      o.numeros={from:{x:.5,y:.5,r:.34,e:.05,t:.5,d:.24}};
      o.perguntas={from:{x:.5,y:-.3,r:.12,e:0,t:.2,d:.6}};
      o.fim={from:{x:.5,y:.45,r:.29,e:.25,t:.18,d:1}};
      return o;
    }
  };

  // Letras da frase: saem do centro do buraco negro (a direção de cada uma vem do HTML).
  qa(".bh-nv-ln i").forEach(function(i){i.style.setProperty("--dx",i.getAttribute("data-dx")+"em");i.style.setProperty("--dy",i.getAttribute("data-dy")+"em");i.style.setProperty("--i",i.getAttribute("data-i"));});
  // O que aparece devagar ao chegar na tela.
  var io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){e.target.classList.add("bh-nv-visto");io.unobserve(e.target);}});},{rootMargin:"0px 0px -8% 0px"});
  qa(".bh-nv-titulo,.bh-home-story h2,.bh-home-step,.bh-home-frases p,.bh-home-stats").forEach(function(a){io.observe(a);});

  /* Produtos entrando no launcher: cada um gira em volta do buraco negro e voa para o seu atalho. */
  luas.classList.add("is-on");
  var LUAS=qa(".bh-nv-lua"),APPS=qa(".bh-nv-app"),vaga=[],geo={},feito=-1;
  function mede(){
    var b=pino.getBoundingClientRect(),y=window.scrollY,hr=hero.getBoundingClientRect(),lr=luas.getBoundingClientRect();
    geo={w:window.innerWidth,h:window.innerHeight,hero:hr.top+y,heroH:hr.height,luas:lr.top+y,luasH:lr.height};
    vaga=APPS.map(function(a){var r=a.querySelector("span").getBoundingClientRect();return {x:r.left-b.left+r.width/2,y:r.top-b.top+r.height/2,s:r.width};});
    feito=-1;ultimo=null;
  }
  function launcher(p){
    if(p===feito)return;feito=p;
    var W=geo.w,H=geo.h,cx=W*.17,cy=H*.57,lado=Math.min(W,H),rx=Math.min(W*.15,lado*.36),ry=H*.24;
    LUAS.forEach(function(l,i){
      var t=liso(clamp((p-(.06+.14*i))/.15)),a=(i*90-60+p*150)*Math.PI/180,ox=cx+rx*Math.cos(a),oy=cy+ry*Math.sin(a),s=.1*lado*(.92+.16*Math.sin(a)),v=vaga[i];
      var x=ox+(v.x-ox)*t,y=oy+(v.y-oy)*t-Math.sin(t*Math.PI)*H*.13;s+=(v.s-s)*t;
      APPS[i].classList.toggle("bh-nv-on",t>.97);
      l.style.transform="translate3d("+(x-60).toFixed(1)+"px,"+(y-60).toFixed(1)+"px,0) scale("+(s/120).toFixed(4)+")";l.lastElementChild.style.opacity=(1-clamp(t*5)).toFixed(2);
    });
    luas.classList.toggle("bh-nv-atalhos",p>.68);luas.classList.toggle("bh-nv-fecho",p>.8);
  }
  var ultimo=null;
  function quadro(){
    requestAnimationFrame(quadro);
    var y=window.scrollY;if(y===ultimo||!geo.h)return;ultimo=y;
    var p=BHNova.progresso(clamp((y-geo.hero)/((geo.heroH-geo.h)||1)));
    dentro.classList.toggle("bh-nv-in",p>.21);dentro.classList.toggle("bh-nv-foi",p>.54);
    if(y+geo.h>geo.luas-50&&y<geo.luas+geo.luasH+50)launcher(clamp((y-geo.luas)/((geo.luasH-geo.h)||1)));
  }
  function refaz(){mede();}
  window.addEventListener("resize",refaz);window.addEventListener("load",refaz);
  if(document.fonts&&document.fonts.ready)document.fonts.ready.then(refaz);
  if(window.ResizeObserver)new ResizeObserver(refaz).observe(document.body);
  requestAnimationFrame(function(){mede();quadro();});
})();
