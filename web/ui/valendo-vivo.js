/* Personagem com vento (escolhido pelo dono, 30 Dez 2026). O desenho original fica inteiro; só cabelo, faixa, bandeira,
   corrente e cordões balançam, e o corpo respira de leve. Para cada personagem há duas imagens pequenas, feitas do próprio
   desenho: valendo-vN.webp (à esquerda a parte que balança, à direita o que existe atrás dela) e valendo-vN-m.webp (quanto
   cada ponto se mexe; à direita, a camisa). Uma placa de vídeo desenha todos os cartões num lugar só, 30 vezes por segundo
   no máximo. Sem placa de vídeo, com a aba escondida, uma janela aberta ou as animações paradas, fica a imagem de sempre. */
(function(){
  "use strict";
  // [largura, altura, ombro, quadril, pescoço x, pescoço y, peito y, meia largura do tronco]
  var CORPO={1:[300,690,150,300,165,132,200,55],2:[270,690,135,340,130,110,185,62],3:[297,700,160,315,150,140,195,52],4:[290,700,145,300,145,118,190,55],5:[280,680,160,295,126,138,200,45]};
  var VERT="#version 300 es\nin vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";
  var FRAG=`#version 300 es
precision highp float;uniform sampler2D D,C,M;uniform vec2 T;uniform vec4 B;uniform vec3 K,Q;uniform float t,f;out vec4 O;
void main(){
  vec2 q=vec2(gl_FragCoord.x,K.z-gl_FragCoord.y)/K.x+vec2(0.,K.y),u=q/T;
  float w=texture(M,vec2(clamp(u.x,.004,.992)*.5,u.y)).r*f,cam=texture(M,vec2(.5+clamp(u.x,.008,.996)*.5,u.y)).r*f,r=.35*f;
  // respiração: sobe do quadril para cima, o peito abre, a cabeça vem um pouco depois; os pés não saem do chão
  float c=t*1.7952,a=.5-.5*cos(c+.35*sin(c)),b=.5-.5*cos(c-.5+.35*sin(c-.5)),cab=smoothstep(B.w+10.,B.w-16.,q.y),dx=q.x-Q.x;
  vec2 d=vec2(r*dx*.026*a*exp(-pow((q.y-Q.y)/48.,2.))*smoothstep(Q.z+46.,Q.z*.5,abs(dx))+r*3.6*sin(t*.85)*(1.-smoothstep(B.x-70.,T.y*.93,q.y)),-r*5.4*mix(a,b,cab)*smoothstep(B.y,B.x,q.y));
  float g=r*(.027*sin(t*.85-.9)+.010*sin(t*.37));vec2 h=q-B.zw;d+=cab*vec2(h.y*g,-h.x*g);
  // vento: rajadas que correm de cima para baixo
  float raj=.72+.28*sin(t*.6);vec2 v=raj*vec2(4.+8.5*sin(t*2.3-q.y*.05)+3.8*sin(t*4.1-q.y*.09+q.x*.04),1.8*sin(t*2.9-q.y*.06)-1.5);
  vec2 s=clamp((q-d-cam*v)/T,.001,.999);
  vec4 tras=texture(C,vec2(.5+clamp(s.x,.004,.996)*.5,s.y)),fr=texture(C,vec2(clamp((q.x-d.x-w*v.x)/T.x,.004,.996)*.5,(q.y-d.y-w*v.y)/T.y));
  vec3 e=texture(D,s).rgb;e=e*(1.-tras.a)+tras.rgb;O=vec4(e*(1.-fr.a)+fr.rgb,1.);
}`;
  var tela=null,gl=null,U={},morto=!window.OffscreenCanvas,figuras={},vivos=[],raf=0,ult=0,t0=performance.now();
  // Se o aparelho não dá conta, desenha menor e menos vezes; se nem assim, volta para a imagem parada.
  var NIVEL=[[1.5,31],[1,31],[.75,48]],nivel=0,conta=0,soma=0;
  function liga(){
    if(gl||morto)return !morto;
    try{
      tela=new OffscreenCanvas(8,8);gl=tela.getContext("webgl2",{alpha:false,antialias:false,powerPreference:"low-power",failIfMajorPerformanceCaveat:true});
      if(!gl)throw 0;
      var pr=gl.createProgram();[[gl.VERTEX_SHADER,VERT],[gl.FRAGMENT_SHADER,FRAG]].forEach(function(x){var s=gl.createShader(x[0]);gl.shaderSource(s,x[1]);gl.compileShader(s);gl.attachShader(pr,s);});
      gl.linkProgram(pr);if(!gl.getProgramParameter(pr,gl.LINK_STATUS))throw 0;gl.useProgram(pr);
      gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);var l=gl.getAttribLocation(pr,"p");gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,2,gl.FLOAT,false,0,0);
      ["T","B","K","Q","t","f"].forEach(function(n){U[n]=gl.getUniformLocation(pr,n);});["D","C","M"].forEach(function(n,i){gl.uniform1i(gl.getUniformLocation(pr,n),i);});
      tela.addEventListener("webglcontextlost",desiste);
    }catch(e){morto=true;gl=null;}
    return !morto;
  }
  function desiste(){morto=true;[].forEach.call(document.querySelectorAll("canvas.bh-lob-vivo"),function(x){x.remove();});vivos=[];}
  function figura(n,img){
    if(figuras[n])return figuras[n];
    var o=figuras[n]={t:[]},falta=3,pasta=img.src.replace(/valendo-p\d.*$/,"");
    [img.src,pasta+"valendo-v"+n+".webp",pasta+"valendo-v"+n+"-m.webp"].forEach(function(src,i){
      var im=new Image();im.onload=function(){
        if(morto)return;var x=gl.createTexture(),F=gl.TEXTURE_2D;gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(F,x);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,i===1);
        gl.texImage2D(F,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,im);if(!i)gl.generateMipmap(F);
        gl.texParameteri(F,gl.TEXTURE_MIN_FILTER,i?gl.LINEAR:gl.LINEAR_MIPMAP_LINEAR);gl.texParameteri(F,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(F,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
        o.t[i]=x;if(!--falta){o.ok=true;anda();}};
      im.src=src;});
    return o;
  }
  var fase=function(k){var n=0;for(var i=0;i<k.length;i++)n=(n*31+k.charCodeAt(i))>>>0;return n%97*.37;};   // cada jogador no seu ritmo, sempre o mesmo
  function acha(ja){
    if(document.documentElement.getAttribute("data-mov")==="off"){[].forEach.call(document.querySelectorAll("canvas.bh-lob-vivo"),function(x){x.remove();});vivos=[];return;}
    var imgs=document.querySelectorAll(".bh-lob-stage .bh-lob-card>img:not(.bh-lob-call-av)");if(!imgs.length||!liga()){vivos=[];return;}
    vivos=[].map.call(imgs,function(im){
      var m=/valendo-p([1-5])\./.exec(im.getAttribute("src")||""),c=im.parentNode,cv=c.querySelector("canvas.bh-lob-vivo");if(!m)return null;
      if(cv&&cv.previousElementSibling!==im){cv.remove();cv=null;}
      if(!cv){cv=document.createElement("canvas");cv.className="bh-lob-vivo";cv.setAttribute("aria-hidden","true");cv.setAttribute("data-pv-fixo","");im.after(cv);}
      return {c:c,cv:cv,n:+m[1],o:figura(+m[1],im),fase:fase(c.getAttribute("data-pv-k")||"")};}).filter(Boolean);
    if(ja===true)desenha(performance.now());anda();
  }
  function desenha(agora){
    if(morto)return;
    var dpr=Math.min(NIVEL[nivel][0],nivel>1?NIVEL[nivel][0]:window.devicePixelRatio||1);
    vivos.forEach(function(v){
      if(!v.o.ok||!v.c.isConnected)return;
      var w=v.c.clientWidth,h=v.c.clientHeight,W=Math.round(w*dpr),A=Math.round(h*dpr),g=CORPO[v.n];if(!W||!A)return;
      if(tela.width!==W||tela.height!==A){tela.width=W;tela.height=A;}
      if(!v.cv.desde)v.cv.desde=agora;
      var s=Math.max(w/g[0],h/g[1]),f=Math.min(1,(agora-v.cv.desde)/700);   // começa igual à imagem parada e o vento entra aos poucos
      gl.viewport(0,0,W,A);gl.uniform2f(U.T,g[0],g[1]);gl.uniform4f(U.B,g[2],g[3],g[4],g[5]);gl.uniform3f(U.Q,g[4],g[6],g[7]);gl.uniform3f(U.K,s*dpr,(g[1]*s-h)*.1/s,A);gl.uniform1f(U.t,(agora-t0)/1000+v.fase);gl.uniform1f(U.f,f*f*(3-2*f));
      v.o.t.forEach(function(x,i){gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,x);});gl.drawArrays(gl.TRIANGLES,0,3);
      if(v.cv.width!==W||v.cv.height!==A){v.cv.width=W;v.cv.height=A;}
      (v.cv.saida=v.cv.saida||v.cv.getContext("bitmaprenderer")).transferFromImageBitmap(tela.transferToImageBitmap());
    });
  }
  function anda(){if(!raf&&vivos.length&&!morto&&!document.hidden)raf=requestAnimationFrame(passo);}
  function passo(agora){
    raf=0;anda();
    if(agora-ult<NIVEL[nivel][1]||document.querySelector("dialog[open]"))return;
    var vao=agora-ult,a=performance.now();ult=agora;desenha(agora);
    if(vao>400)return;   // voltou de uma pausa: não conta
    soma+=Math.max((performance.now()-a)*2.2,vao>NIVEL[nivel][1]*1.9?vao*.7:0);
    if(++conta>=24){if(soma/conta>NIVEL[nivel][1]*.9){if(nivel<NIVEL.length-1)nivel++;else desiste();}conta=soma=0;}
  }
  document.addEventListener("visibilitychange",anda);
  window.BHVivo={acha:acha};
  acha();
})();
