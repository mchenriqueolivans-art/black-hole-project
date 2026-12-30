/* Subida de elo (dono, 30 Dez 2026): quando o rank sobe, a tela inteira comemora uma vez.
 * O servidor manda o rank atual em <meta name="bh-elo">; o último visto fica neste navegador, por conta.
 * Nomes e ordem iguais aos de src/rank.js (há teste). O estouro cai em 1,4 s, junto com o som sons/elo.wav. */
(function(){
  "use strict";
  var RANKS=[["sem","Sem classificação","170,178,189"],["ferro","Ferro","185,188,198"],["bronze","Bronze","221,160,121"],["prata","Prata","230,237,244"],["esmeralda","Esmeralda","79,224,180"],["diamante","Diamante","180,140,255"],["imortal","Imortal","255,92,147"],["radiante","Radiante","243,200,113"]];
  var ESTOURO=1400,FIM=6200;
  var meta=document.querySelector('meta[name="bh-elo"]'),me=document.querySelector('meta[name="bh-me"]');if(!meta||!me||!Element.prototype.animate)return;
  var nivel=Number(meta.content),chave="bh-elo-"+me.content,antes=null;
  try{antes=localStorage.getItem(chave);}catch(e){return;}
  var guarda=function(){try{localStorage.setItem(chave,String(nivel));}catch(e){}};
  if(antes===null||!(nivel>Number(antes))||!RANKS[nivel]||!RANKS[antes]){guarda();return;}
  // Sala aberta ou partida rolando: não tampa a tela. Fica para a próxima página.
  var di=document.querySelector("[data-di-tela]"),tela=di?di.getAttribute("data-di-tela"):"";
  if(tela==="sala"||tela==="valendo")return;
  // Primeiro a pessoa vê que venceu; depois, que subiu.
  var espera=tela==="resultado"?3400:700;
  var css=document.createElement("link");css.rel="stylesheet";css.href="/elo.css";document.head.appendChild(css);
  [antes,nivel].forEach(function(n){new Image().src="/images/rank-"+RANKS[n][0]+".webp";});
  var quando=function(){if(document.hidden){document.addEventListener("visibilitychange",quando,{once:true});return;}setTimeout(function(){if(document.hidden)quando();else mostra();},espera);};
  quando();

  function mostra(){
    guarda();
    var de=RANKS[antes],para=RANKS[nivel],cor=para[2],calmo=matchMedia("(prefers-reduced-motion:reduce)").matches;
    var el=function(t,c,p){var e=document.createElement(t);e.className=c;(p||caixa).appendChild(e);return e;};
    var caixa=document.createElement("div");caixa.className="bh-subiu";caixa.setAttribute("role","dialog");caixa.setAttribute("aria-label","Você subiu para "+para[1]);caixa.style.setProperty("--elo",cor);
    var cv=el("canvas","sb-c"),palco=el("div","sb-p");
    var velho=el("img","sb-i",palco),onda=el("i","sb-o",palco),onda2=el("i","sb-o",palco),novo=el("img","sb-i",palco);
    velho.src="/images/rank-"+de[0]+".webp";novo.src="/images/rank-"+para[0]+".webp";velho.alt=novo.alt="";
    var txt=el("div","sb-t"),sub=el("p","",txt),nome=el("h2","",txt);sub.textContent="Você subiu de elo";nome.setAttribute("aria-label",para[1]);
    var letras=para[1].split("").map(function(x){var s=el("span","",nome);s.textContent=x;s.setAttribute("aria-hidden","true");return s;});
    var luz=el("i","sb-l"),pula=el("button","sb-x");pula.type="button";pula.textContent="Continuar";
    document.body.appendChild(caixa);
    var foco=document.activeElement;pula.focus({preventScroll:true});
    if(window.BHSom)window.BHSom.toca("elo");
    var FORTE="cubic-bezier(.16,1,.3,1)";
    var an=function(e,q,d,em,ez){return e.animate(q,{duration:d,delay:em||0,easing:ez||FORTE,fill:"both"});};
    an(caixa,[{opacity:0},{opacity:1}],280);
    // O elo antigo carrega, treme cada vez mais e estoura.
    var tremor=[];for(var i=0;i<=28;i++){var k=i/28,a=calmo?0:k*k*11;tremor.push({offset:k,opacity:i?1:0,filter:"brightness("+(1+k*k*(calmo?.8:2.2))+") drop-shadow(0 0 "+(6+k*34)+"px rgba("+cor+","+(.2+k*.7)+"))",
      transform:"translate("+(i%2?a:-a)+"px,"+(i%3?-a*.5:a*.6)+"px) scale("+(.82+.18*Math.min(1,k*4)+k*k*.16)+")"});}
    an(velho,tremor,ESTOURO,0,"linear");
    an(velho,[{opacity:1,visibility:"visible"},{opacity:0,visibility:"hidden"}],90,ESTOURO).onfinish=function(){velho.remove();};
    an(luz,[{opacity:0},{opacity:calmo?.25:.95,offset:.12},{opacity:0}],calmo?900:620,ESTOURO-40,"ease-out");
    an(novo,calmo?[{opacity:0,transform:"scale(1.05)"},{opacity:1,transform:"scale(1.3)"}]:[{opacity:0,transform:"scale(4.2) rotate(-14deg)",filter:"brightness(4)"},{opacity:1,offset:.25,transform:"scale(1.16) rotate(2deg)",filter:"brightness(2.4)"},{offset:.45,transform:"scale(1.38) rotate(0)"},{opacity:1,transform:"scale(1.3) rotate(0)",filter:"brightness(1)"}],900,ESTOURO);
    [onda,onda2].forEach(function(o,n){an(o,[{opacity:.95,transform:"scale(.2)"},{opacity:0,transform:"scale("+(n?7:4.4)+")"}],n?1500:950,ESTOURO+n*90,"cubic-bezier(.1,.8,.3,1)");});
    if(!calmo)an(palco,[0,16,-13,10,-7,4,-2,0].map(function(v,n){return{transform:"translate("+v+"px,"+(n%2?-v:v)*.7+"px)"};}),480,ESTOURO,"linear");
    an(sub,[{opacity:0,transform:"translateY(14px)"},{opacity:1,transform:"none"}],500,ESTOURO+260);
    letras.forEach(function(s,n){an(s,calmo?[{opacity:0},{opacity:1}]:[{opacity:0,transform:"translateY(-46px) scale(2.3)"},{opacity:1,transform:"none"}],520,ESTOURO+340+n*48);});
    an(pula,[{opacity:0},{opacity:1}],500,ESTOURO+1500);

    // Fundo: a energia entra no elo antigo, estoura em faíscas e os raios giram atrás do novo.
    var x=cv.getContext("2d"),W,H,cx,cy,t0=performance.now(),ult=t0,vivo=true,P=[],solto=false,A=Math.random;
    var tam=function(){W=cv.width=innerWidth;H=cv.height=innerHeight;var r=palco.getBoundingClientRect();cx=r.left+r.width/2;cy=r.top+r.height/2;};tam();addEventListener("resize",tam);
    var pinta=function(agora){
      if(!vivo)return;var t=agora-t0,dt=Math.min(40,agora-ult)/16.7;ult=agora;x.clearRect(0,0,W,H);x.globalCompositeOperation="lighter";
      if(t<ESTOURO-120&&P.length<150)for(var i=0;i<3;i++){var g=A()*6.283,d=260+A()*420;P.push({x:cx+Math.cos(g)*d,y:cy+Math.sin(g)*d,s:1+A()*2.2,v:1});}
      if(t>=ESTOURO&&!solto){solto=true;P=[];for(var j=0;j<(calmo?70:190);j++){var h=A()*6.283,f=(calmo?.35:1)*(3+Math.pow(A(),2)*22);P.push({x:cx,y:cy,vx:Math.cos(h)*f,vy:Math.sin(h)*f-1.5,s:1.4+A()*4.2,v:1,m:.006+A()*.013,b:A()<.3});}}
      if(solto){var q=Math.min(1,(t-ESTOURO)/500),R=Math.max(W,H)*.62*q,som=Math.max(0,1-(t-ESTOURO)/(FIM-ESTOURO)*.45);
        for(var r=0;r<14;r++){var an0=r/14*6.283+t/(calmo?16000:5200),la=.07+.05*Math.sin(r*2.4),gr=x.createRadialGradient(cx,cy,40,cx,cy,R+41);gr.addColorStop(0,"rgba("+cor+","+(.34*som)+")");gr.addColorStop(1,"rgba("+cor+",0)");x.fillStyle=gr;x.beginPath();x.moveTo(cx,cy);x.lineTo(cx+Math.cos(an0-la)*R,cy+Math.sin(an0-la)*R);x.lineTo(cx+Math.cos(an0+la)*R,cy+Math.sin(an0+la)*R);x.fill();}
        if(P.length<90&&t<FIM-900)P.push({x:cx+(A()-.5)*W*.7,y:H+6,vx:(A()-.5)*.6,vy:-1.6-A()*2.4,s:1+A()*2.6,v:1,m:.004+A()*.004,l:1});}
      P=P.filter(function(p){
        if(!solto){var dx=cx-p.x,dy=cy-p.y,D=Math.hypot(dx,dy);if(D<36)return false;var u=(2+t/170)*dt;p.x+=dx/D*u+dy/D*u*.35;p.y+=dy/D*u-dx/D*u*.35;x.globalAlpha=Math.min(1,(700-D)/420);x.strokeStyle="rgb("+cor+")";x.lineWidth=p.s;x.beginPath();x.moveTo(p.x,p.y);x.lineTo(p.x-dx/D*u*3,p.y-dy/D*u*3);x.stroke();return true;}
        p.v-=p.m*dt;if(p.v<=0)return false;if(!p.l){p.vx*=Math.pow(.955,dt);p.vy=p.vy*Math.pow(.955,dt)+.09*dt;}p.x+=p.vx*dt;p.y+=p.vy*dt;x.globalAlpha=p.v;x.fillStyle=p.b?"#fff":"rgb("+cor+")";x.save();x.translate(p.x,p.y);x.rotate(.785);x.fillRect(-p.s/2,-p.s/2,p.s,p.s);x.restore();return true;});
      x.globalAlpha=1;requestAnimationFrame(pinta);};
    requestAnimationFrame(pinta);

    var fecha=function(){if(!vivo||caixa.dataset.sai)return;caixa.dataset.sai="1";removeEventListener("keydown",tecla,true);
      caixa.animate([{opacity:1},{opacity:0}],{duration:380,fill:"both"}).onfinish=function(){vivo=false;removeEventListener("resize",tam);caixa.remove();if(foco&&foco.focus)foco.focus({preventScroll:true});};};
    var tecla=function(e){if(e.key==="Escape"){e.preventDefault();fecha();}};
    addEventListener("keydown",tecla,true);caixa.addEventListener("click",fecha);setTimeout(fecha,FIM);
  }
})();
