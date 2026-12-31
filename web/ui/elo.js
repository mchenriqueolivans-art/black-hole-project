/* Subida de elo (dono, 30 Dez 2026): quando o rank sobe, a tela inteira comemora uma vez.
 * O servidor manda em <meta name="bh-elo"> o rank atual e o último comemorado (data-visto). Logo antes de comemorar, a
 * página pergunta ao servidor, que só diz sim uma vez por conta: duas abas, ou launcher e navegador, não repetem.
 * Só existe o filme de cada rank (dono, 31 Dez 2026: "quero manter a nova"). Sem o filme pronto não aparece nada e não
 * conta como visto: tenta de novo na próxima página. Nomes e ordem iguais aos de src/rank.js (há teste). */
(function(){
  "use strict";
  var RANKS=[["sem","Sem classificação","170,178,189"],["ferro","Ferro","185,188,198"],["bronze","Bronze","221,160,121"],["prata","Prata","230,237,244"],["esmeralda","Esmeralda","79,224,180"],["diamante","Diamante","180,140,255"],["imortal","Vazio","255,92,147"],["radiante","Antimatéria","243,200,113"]];
  // Ranks com filme próprio (Dreamina, 30 Dez 2026): quando o emblema assenta e quando a tela fecha.
  // O som sai do próprio filme, em sons/elo-<rank>.wav.
  var FILMES={ferro:{pronto:4350,fim:9000},bronze:{pronto:4350,fim:9000},prata:{pronto:4350,fim:9000},esmeralda:{pronto:4350,fim:9000},diamante:{pronto:4350,fim:9000},imortal:{pronto:4350,fim:9000},radiante:{pronto:4350,fim:10500}};
  var meta=document.querySelector('meta[name="bh-elo"]'),me=document.querySelector('meta[name="bh-me"]');if(!meta||!me||!Element.prototype.animate)return;
  var nivel=Number(meta.content),antes=meta.getAttribute("data-visto");
  if(!RANKS[nivel]||antes===String(nivel))return;
  // Conta ainda sem registro no servidor: vale o que este navegador tinha guardado.
  if(!antes)try{antes=localStorage.getItem("bh-elo-"+me.content);}catch(e){antes=null;}
  var csrf=document.querySelector('meta[name="bh-csrf"]');
  var pergunta=function(){return fetch("/api/me/elo",{method:"POST",credentials:"same-origin",keepalive:true,headers:{"Content-Type":"application/json","X-CSRF-Token":csrf?csrf.content:""},body:JSON.stringify({nivel:nivel})})
    .then(function(r){return r.ok?r.json():{};}).then(function(d){return d.mostra===true;}).catch(function(){return false;});};
  if(antes===null||!(nivel>Number(antes))||!RANKS[antes]){pergunta();return;}
  // Sala aberta ou partida rolando: não tampa a tela. Fica para a próxima página.
  var di=document.querySelector("[data-di-tela]"),tela=di?di.getAttribute("data-di-tela"):"";
  if(tela==="sala"||tela==="valendo")return;
  // Primeiro a pessoa vê que venceu; depois, que subiu.
  var espera=tela==="resultado"?3400:700;
  var css=document.createElement("link");css.rel="stylesheet";css.href="/elo.css";document.head.appendChild(css);
  var quando=function(){if(document.hidden){document.addEventListener("visibilitychange",quando,{once:true});return;}setTimeout(function(){if(document.hidden)quando();else pergunta().then(function(sim){if(sim)mostra(filme);});},espera);};
  var filme=document.createElement("video");filme.muted=true;filme.playsInline=true;filme.preload="auto";
  filme.addEventListener("canplaythrough",quando,{once:true});filme.src="/media/subida-"+RANKS[nivel][0]+".mp4";filme.load();

  function mostra(video){
    var F=FILMES[RANKS[nivel][0]],para=RANKS[nivel],cor=para[2];
    var el=function(t,c,p){var e=document.createElement(t);e.className=c;(p||caixa).appendChild(e);return e;};
    var caixa=document.createElement("div");caixa.className="bh-subiu sb-filme";caixa.setAttribute("role","dialog");caixa.setAttribute("aria-label","Você subiu para "+para[1]);caixa.style.setProperty("--elo",cor);
    var cv=el("canvas","sb-c"),tela=el("div","sb-v");tela.appendChild(video);
    var txt=el("div","sb-t",tela),sub=el("p","",txt),nome=el("h2","",txt);sub.textContent="Você subiu de elo";nome.setAttribute("aria-label",para[1]);
    var letras=para[1].split("").map(function(x){var s=el("span","",nome);s.textContent=x;s.setAttribute("aria-hidden","true");return s;});
    var pula=el("button","sb-x");pula.type="button";pula.textContent="Continuar";
    document.body.appendChild(caixa);
    var foco=document.activeElement;pula.focus({preventScroll:true});
    if(window.BHSom)window.BHSom.toca("elo-"+para[0]);
    video.play().catch(function(){video.currentTime=5.9;});
    var FORTE="cubic-bezier(.16,1,.3,1)";
    var an=function(e,q,d,em,ez){return e.animate(q,{duration:d,delay:em||0,easing:ez||FORTE,fill:"both"});};
    an(sub,[{opacity:0,transform:"translateY(14px)"},{opacity:1,transform:"none"}],500,F.pronto);
    letras.forEach(function(s,n){an(s,[{opacity:0,transform:"translateY(-46px) scale(2.3)"},{opacity:1,transform:"none"}],520,F.pronto+80+n*48);});
    an(pula,[{opacity:0},{opacity:1}],500,F.pronto+900);

    // Fagulhas subindo na cor do rank, depois que o emblema assenta.
    var x=cv.getContext("2d"),W,H,t0=performance.now(),ult=t0,vivo=true,P=[],A=Math.random;
    var tam=function(){W=cv.width=innerWidth;H=cv.height=innerHeight;};tam();addEventListener("resize",tam);
    var pinta=function(agora){
      if(!vivo)return;var t=agora-t0,dt=Math.min(40,agora-ult)/16.7;ult=agora;x.clearRect(0,0,W,H);x.globalCompositeOperation="lighter";
      if(t>F.pronto&&t<F.fim-1500&&P.length<70&&A()<.5)P.push({x:W/2+(A()-.5)*W*.8,y:H+6,vx:(A()-.5)*.6,vy:-1.4-A()*2.2,s:1+A()*2.4,m:.004+A()*.004,v:1});
      P=P.filter(function(p){
        p.v-=p.m*dt;if(p.v<=0)return false;p.x+=p.vx*dt;p.y+=p.vy*dt;x.globalAlpha=p.v;x.fillStyle="rgb("+cor+")";x.save();x.translate(p.x,p.y);x.rotate(.785);x.fillRect(-p.s/2,-p.s/2,p.s,p.s);x.restore();return true;});
      x.globalAlpha=1;requestAnimationFrame(pinta);};
    requestAnimationFrame(pinta);

    var saindo=false,fecha=function(){if(saindo)return;saindo=true;removeEventListener("keydown",tecla,true);
      caixa.animate([{opacity:1},{opacity:0}],{duration:380,fill:"both"}).onfinish=function(){vivo=false;removeEventListener("resize",tam);caixa.remove();if(foco&&foco.focus)foco.focus({preventScroll:true});};};
    var tecla=function(e){if(e.key==="Escape"){e.preventDefault();fecha();}};
    addEventListener("keydown",tecla,true);caixa.addEventListener("click",fecha);setTimeout(fecha,F.fim);
  }
})();
