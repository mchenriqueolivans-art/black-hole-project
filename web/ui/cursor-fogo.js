/*
 * Loja — fogo no cursor. O cursor em si é a pena em chamas do P3ninha (imagem, no
 * shop.css): o navegador cuida dele, então o clique continua preciso e sem atraso.
 * Este script só desenha o que se mexe em volta: brasas subindo da pena e uma faísca
 * no ponto exato do clique. Um <canvas> fixo por cima da página, que não recebe clique.
 * Só com mouse (em tela de toque não faz nada). Para de desenhar quando não há brasas.
 */
(function(){
  "use strict";
  var root=document.querySelector(".bh-shop");
  if(!root||!window.requestAnimationFrame||!window.matchMedia||!window.matchMedia("(pointer:fine)").matches)return;
  var canvas=document.createElement("canvas");
  canvas.className="bh-shop-embers";canvas.setAttribute("aria-hidden","true");
  root.appendChild(canvas);
  var ctx=canvas.getContext("2d");
  if(!ctx)return;
  var dpr=1,W=0,H=0,parts=[],running=false,inside=false,mx=0,my=0,last=0,idle=0;
  // Cores das chamas da pena: fogo em cima, verde/azul/roxo embaixo.
  var FIRE=[[255,196,84],[255,138,48],[255,84,40]],COOL=[[90,255,150],[70,200,255],[176,110,255]];
  function resize(){
    dpr=Math.min(window.devicePixelRatio||1,2);W=window.innerWidth;H=window.innerHeight;
    canvas.width=Math.round(W*dpr);canvas.height=Math.round(H*dpr);
    ctx.setTransform(dpr,0,0,dpr,0,0);
  }
  function spawn(n,burst){
    for(var i=0;i<n&&parts.length<160;i++){
      var hot=Math.random()<.72,pal=hot?FIRE:COOL,c=pal[(Math.random()*pal.length)|0];
      // A pena fica acima e à direita da ponta (o ponto de clique).
      var ox=burst?0:4+Math.random()*20,oy=burst?0:-(6+Math.random()*24);
      var ang=burst?Math.random()*Math.PI*2:-Math.PI/2+(Math.random()-.5)*1.1,sp=burst?40+Math.random()*90:18+Math.random()*46;
      parts.push({x:mx+ox,y:my+oy,vx:Math.cos(ang)*sp+(burst?0:8),vy:Math.sin(ang)*sp,life:0,max:.5+Math.random()*.7,r:1+Math.random()*2.2,c:c});
    }
  }
  function frame(now){
    var dt=Math.min(.05,(now-last)/1000||0);last=now;
    ctx.clearRect(0,0,W,H);
    ctx.globalCompositeOperation="lighter";
    // Brasa parada na pena: mesmo sem mexer o mouse, o fogo continua vivo.
    if(inside){idle+=dt;if(idle>.09){idle=0;spawn(1,false);}}
    for(var i=parts.length-1;i>=0;i--){
      var p=parts[i];p.life+=dt;
      if(p.life>=p.max){parts.splice(i,1);continue;}
      p.vy-=34*dt;p.vx*=1-1.6*dt;p.x+=p.vx*dt;p.y+=p.vy*dt;
      var k=1-p.life/p.max,a=k*k;
      ctx.fillStyle="rgba("+p.c[0]+","+p.c[1]+","+p.c[2]+","+(a*.9).toFixed(3)+")";
      ctx.beginPath();ctx.arc(p.x,p.y,p.r*(.5+k),0,6.283);ctx.fill();
      ctx.fillStyle="rgba("+p.c[0]+","+p.c[1]+","+p.c[2]+","+(a*.18).toFixed(3)+")";
      ctx.beginPath();ctx.arc(p.x,p.y,p.r*3.2,0,6.283);ctx.fill();
    }
    // Faísca no ponto exato do clique (a ponta da pena).
    if(inside){
      var pulse=.6+.4*Math.sin(now/140);
      ctx.fillStyle="rgba(255,236,170,"+(.85*pulse).toFixed(3)+")";ctx.beginPath();ctx.arc(mx,my,1.7,0,6.283);ctx.fill();
      ctx.fillStyle="rgba(255,150,60,"+(.28*pulse).toFixed(3)+")";ctx.beginPath();ctx.arc(mx,my,6,0,6.283);ctx.fill();
    }
    if(parts.length||inside)window.requestAnimationFrame(frame);
    else{running=false;ctx.clearRect(0,0,W,H);}
  }
  function start(){if(!running){running=true;last=performance.now();window.requestAnimationFrame(frame);}}
  // O fogo só existe onde o cursor é a pena: do topo até antes da seção "Loja".
  var ZONE=".bh-shop-ticker,.bh-shop-hero,.bh-shop-section:not(#loja)";
  function inZone(target){return !!(target&&target.closest&&target.closest(ZONE));}
  resize();
  window.addEventListener("resize",resize);
  window.addEventListener("pointermove",function(event){
    if(event.pointerType&&event.pointerType!=="mouse")return;
    if(!inZone(event.target)){inside=false;return;}
    var dx=event.clientX-mx,dy=event.clientY-my;mx=event.clientX;my=event.clientY;inside=true;
    spawn(Math.min(3,1+((Math.abs(dx)+Math.abs(dy))/26|0)),false);start();
  },{passive:true});
  window.addEventListener("pointerdown",function(event){
    if(event.pointerType&&event.pointerType!=="mouse")return;
    if(!inZone(event.target))return;
    mx=event.clientX;my=event.clientY;spawn(14,true);start();
  },{passive:true});
  document.addEventListener("pointerleave",function(){inside=false;});
  window.addEventListener("blur",function(){inside=false;});
  document.addEventListener("visibilitychange",function(){if(document.hidden)inside=false;});
})();
