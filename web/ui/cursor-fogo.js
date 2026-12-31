/*
 * Loja — raio roxo no cursor (dono, 2026-12-03; antes era a pena em chamas do P3ninha).
 * O cursor em si é a imagem do raio (shop.css): o navegador cuida dele, então o clique
 * continua preciso e sem atraso. Este script só desenha o que se mexe em volta: faíscas
 * elétricas soltando do raio e uma descarga ramificada no ponto exato do clique.
 * Um <canvas> fixo por cima da página, que não recebe clique. Só com mouse (em tela de
 * toque não faz nada). Para de desenhar quando não há faísca.
 * (O nome do arquivo ficou o mesmo para não mexer na lista de arquivos do servidor.)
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
  var dpr=1,W=0,H=0,parts=[],bolts=[],running=false,inside=false,mx=0,my=0,last=0,idle=0;
  // Roxos do site e um branco elétrico.
  var PAL=[[167,139,250],[196,181,253],[124,58,237],[233,225,255]];
  function resize(){
    dpr=Math.min(window.devicePixelRatio||1,2);W=window.innerWidth;H=window.innerHeight;
    canvas.width=Math.round(W*dpr);canvas.height=Math.round(H*dpr);
    ctx.setTransform(dpr,0,0,dpr,0,0);
  }
  // Em pixels do canvas: na escala 125% a última coluna podia ficar sem apagar.
  function limpa(){ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,canvas.width,canvas.height);ctx.setTransform(dpr,0,0,dpr,0,0);}
  function spawn(n){
    for(var i=0;i<n&&parts.length<180;i++){
      var c=PAL[(Math.random()*PAL.length)|0];
      // O raio fica acima e à direita da ponta (o ponto de clique).
      var ang=Math.random()*Math.PI*2,sp=30+Math.random()*90;
      parts.push({x:mx+6+Math.random()*16,y:my-6-Math.random()*22,vx:Math.cos(ang)*sp,vy:Math.sin(ang)*sp,life:0,max:.35+Math.random()*.45,len:7+Math.random()*10,c:c});
    }
  }
  // Descarga do clique: alguns raios em zigue-zague saindo do ponto, com galhos.
  function zap(x,y){
    for(var k=0;k<6;k++){
      var a=Math.random()*Math.PI*2,len=34+Math.random()*46,pts=[[x,y]],px=x,py=y,steps=6;
      for(var s=1;s<=steps;s++){
        var d=len/steps,j=(Math.random()-.5)*14;
        px+=Math.cos(a)*d-Math.sin(a)*j*.5;py+=Math.sin(a)*d+Math.cos(a)*j*.5;pts.push([px,py]);
      }
      bolts.push({pts:pts,life:0,max:.22+Math.random()*.12});
      if(bolts.length>30)bolts.shift();
    }
  }
  function line(pts,width,color){
    ctx.lineWidth=width;ctx.strokeStyle=color;ctx.beginPath();ctx.moveTo(pts[0][0],pts[0][1]);
    for(var i=1;i<pts.length;i++)ctx.lineTo(pts[i][0],pts[i][1]);
    ctx.stroke();
  }
  function frame(now){
    var dt=Math.min(.05,(now-last)/1000||0);last=now;
    limpa();
    ctx.globalCompositeOperation="lighter";ctx.lineCap="round";ctx.lineJoin="round";
    // Mesmo parado, o raio solta uma faísca de vez em quando.
    if(inside){idle+=dt;if(idle>.07){idle=0;spawn(2);}}
    for(var i=parts.length-1;i>=0;i--){
      var p=parts[i];p.life+=dt;
      if(p.life>=p.max){parts.splice(i,1);continue;}
      p.vx*=1-3*dt;p.vy*=1-3*dt;p.x+=p.vx*dt;p.y+=p.vy*dt;
      var k=1-p.life/p.max,c=p.c;
      // Faísca = traço curto que quebra no meio (cara de eletricidade).
      var dir=Math.atan2(p.vy,p.vx),h=p.len*(.4+k*.6),mxp=p.x-Math.cos(dir)*h*.5+(Math.random()-.5)*3,myp=p.y-Math.sin(dir)*h*.5+(Math.random()-.5)*3;
      var pts=[[p.x,p.y],[mxp,myp],[p.x-Math.cos(dir)*h,p.y-Math.sin(dir)*h]];
      line(pts,4.5,"rgba("+c[0]+","+c[1]+","+c[2]+","+(k*.3).toFixed(3)+")");
      line(pts,1.5,"rgba("+c[0]+","+c[1]+","+c[2]+","+(k*.95).toFixed(3)+")");
    }
    for(var b=bolts.length-1;b>=0;b--){
      var z=bolts[b];z.life+=dt;
      if(z.life>=z.max){bolts.splice(b,1);continue;}
      var q=1-z.life/z.max;
      line(z.pts,5,"rgba(124,58,237,"+(q*.35).toFixed(3)+")");
      line(z.pts,2,"rgba(196,181,253,"+(q*.85).toFixed(3)+")");
      line(z.pts,.8,"rgba(255,255,255,"+q.toFixed(3)+")");
    }
    // Brilho no ponto exato do clique.
    if(inside){
      var pulse=.6+.4*Math.sin(now/90);
      ctx.fillStyle="rgba(233,225,255,"+(.9*pulse).toFixed(3)+")";ctx.beginPath();ctx.arc(mx,my,1.6,0,6.283);ctx.fill();
      ctx.fillStyle="rgba(167,139,250,"+(.3*pulse).toFixed(3)+")";ctx.beginPath();ctx.arc(mx,my,6,0,6.283);ctx.fill();
    }
    if(parts.length||bolts.length||inside)window.requestAnimationFrame(frame);
    else{running=false;limpa();}
  }
  function start(){if(!running){running=true;last=performance.now();window.requestAnimationFrame(frame);}}
  // O efeito vale na loja inteira (o cursor é o raio em toda a página).
  var ZONE=".bh-shop";
  function inZone(target){return !!(target&&target.closest&&target.closest(ZONE));}
  resize();
  window.addEventListener("resize",resize);
  window.addEventListener("pointermove",function(event){
    if(event.pointerType&&event.pointerType!=="mouse")return;
    if(!inZone(event.target)){inside=false;return;}
    var dx=event.clientX-mx,dy=event.clientY-my;mx=event.clientX;my=event.clientY;inside=true;
    spawn(Math.min(6,2+((Math.abs(dx)+Math.abs(dy))/18|0)));start();
  },{passive:true});
  window.addEventListener("pointerdown",function(event){
    if(event.pointerType&&event.pointerType!=="mouse")return;
    if(!inZone(event.target))return;
    mx=event.clientX;my=event.clientY;zap(mx,my);spawn(8);start();
  },{passive:true});
  document.addEventListener("pointerleave",function(){inside=false;});
  window.addEventListener("blur",function(){inside=false;});
  document.addEventListener("visibilitychange",function(){if(document.hidden)inside=false;});
})();
