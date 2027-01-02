/*
 * BLACK HOLE — home conduzida pela rolagem.
 *
 * Um laço só (requestAnimationFrame) lê a posição da página e:
 *  1. conduz o buraco negro fixo: cada [data-scene] vira um ou dois pontos de
 *     passagem (posição, tamanho, energia, inclinação, brilho) e o script
 *     interpola entre eles conforme a rolagem. O resultado vai para
 *     container.voidStage, que o motion/void-hole.js lê a cada quadro;
 *  2. herói preso em três tempos: o texto sobe e some; a frase aparece dentro da
 *     sombra; o buraco negro sobe e o bloco "o que você encontra" entra item a item;
 *  3. três perfis (cena presa, só em tela larga): um por vez + trilho;
 *  4. manifesto: as palavras acendem conforme passam pela tela;
 *  5. faixa dos jogos: anda sozinha e acelera com a velocidade da rolagem;
 *  6. números: contam uma vez ao entrar na tela.
 * Só CSSOM (element.style), nada inline — compatível com a CSP.
 * Sem este script a página continua inteira e legível (ver home.css).
 */
(function(){
  "use strict";
  var root=document.querySelector("[data-home]");
  if(!root||!("requestAnimationFrame" in window))return;
  var hole=root.querySelector("[data-home-hole]");
  /* Modo leve: celular e tablet (dono, 30 Dez 2026: "muito lagado no celular"). O buraco negro é um vídeo curto em
     loop, gravado da mesma cena do computador; só anda e muda de tamanho (transform). Sem poeira, sem desfoque, e o
     laço dorme quando a pessoa para de rolar. */
  var nova=window.BHNova||null;   // página nova do computador (ui/home-nova.js): cenas do buraco negro e ritmo do herói
  var palco=root.querySelector("[data-home-void]");
  var leve=!!palco&&window.matchMedia("(max-width:899px),(hover:none) and (pointer:coarse)").matches;
  var VID={w:627,h:317,cx:.5,cy:.49,r:66.04};   // tamanho no CSS; centro e raio da sombra dentro do vídeo
  if(leve)root.classList.add("is-leve");
  var clamp=function(v,a,b){return Math.min(b===undefined?1:b,Math.max(a===undefined?0:a,v));};
  var lerp=function(a,b,t){return a+(b-a)*t;};
  var smooth=function(t){return t*t*(3-2*t);};

  /* Pontos de passagem do buraco negro. x,y = centro (fração da janela);
     r = raio da sombra (fração do menor lado); e = energia; t = inclinação;
     d = brilho. "from/to" = começo e fim de uma cena presa. */
  var WIDE={
    // herói: à direita -> toma a tela (boas-vindas no centro) -> sobe para o topo
    hero:{path:[[0,{x:.7,y:.5,r:.15,e:0,t:0,d:1}],[.3,{x:.5,y:.5,r:.4,e:.5,t:.34,d:.92}],
      [.5,{x:.5,y:.5,r:.43,e:.62,t:.34,d:.92}],[.74,{x:.5,y:.2,r:.085,e:.3,t:.2,d:1}],[1,{x:.5,y:.2,r:.085,e:.2,t:.2,d:1}]]},
    // depois acompanha o conteúdo, alternando os lados
    story:{from:{x:.2,y:.5,r:.18,e:.3,t:.12,d:1},to:{x:.23,y:.54,r:.16,e:.12,t:.02,d:1}},
    // luas (Hermes e Hidra, layout 9 "Capítulos", 2026-12-05): desliza para a esquerda enquanto as luas passam
    luas:{from:{x:.2,y:.52,r:.17,e:.15,t:.14,d:1},to:{x:.03,y:.52,r:.15,e:.08,t:.14,d:.9}},
    manifesto:{from:{x:.82,y:.5,r:.15,e:.05,t:.2,d:.95}},
    calm:{from:{x:.17,y:.52,r:.15,e:.05,t:.16,d:.85}},
    // fim da página (dono, 2026-12-08): abaixo do FAQ o buraco negro vem para o meio e mostra "Continue explorando"
    end:{from:{x:.5,y:.5,r:.2,e:.2,t:.16,d:1}},
    finale:{from:{x:.5,y:1.0,r:.3,e:.45,t:.04,d:1}}
  };
  var NARROW={
    // mergulho: o anel inteiro cabe na tela, no meio do espaço abaixo do cabeçalho; depois sobe e o texto vem logo abaixo dele
    hero:{path:[[0,{x:.5,y:.28,r:.17,e:0,t:0,d:1}],[.3,{x:.5,y:.54,r:.44,e:.5,t:.3,d:.92}],
      [.5,{x:.5,y:.54,r:.45,e:.62,t:.3,d:.92}],[.72,{x:.5,y:.2,r:.1,e:.3,t:.2,d:1}],[1,{x:.5,y:.2,r:.1,e:.2,t:.2,d:1}]]},
    story:{from:{x:.84,y:.14,r:.12,e:.1,t:.2,d:.7}},
    luas:{from:{x:.5,y:.12,r:.1,e:.1,t:.2,d:.8},to:{x:.5,y:.08,r:.09,e:.05,t:.2,d:.6}},
    manifesto:{from:{x:.16,y:.16,r:.11,e:0,t:.25,d:.6}},
    calm:{from:{x:.84,y:.14,r:.1,e:0,t:.3,d:.55}},
    end:{from:{x:.5,y:.44,r:.31,e:.2,t:.2,d:1}},
    finale:{from:{x:.5,y:1.0,r:.36,e:.45,t:.04,d:1}}
  };

  var holeCta=root.querySelector("[data-hole-cta]");
  var hero=root.querySelector('[data-scene="hero"]');
  var heroCopy=root.querySelector("[data-hero-copy]");
  var heroInside=root.querySelector("[data-hero-inside]");
  var heroCue=root.querySelector("[data-hero-cue]");
  var heroWelcome=root.querySelector("[data-hero-welcome]");
  var finds=heroWelcome?[].slice.call(heroWelcome.querySelectorAll("[data-find]")):[];
  var story=root.querySelector('[data-scene="story"]');
  var steps=story?[].slice.call(story.querySelectorAll("[data-step]")):[];
  var rail=story&&story.querySelector("[data-rail]");
  var fill=nova?null:root.querySelector("[data-fill]");
  var track=root.querySelector("[data-marquee] .bh-home-marquee-track");
  var words=[],keys=[],wide=true,vh=1;
  // Medidas da página (topo/altura no documento), refeitas em build() — 2026-12-01.
  var geo={hero:null,story:null,fill:null,docH:0,group:0};
  var titles=[].slice.call(root.querySelectorAll("[data-chars]"));
  // "BLACK HOLE" dentro do anel, letra por letra e em duas linhas (só celular; o bloco inteiro é aria-hidden).
  var letras=null,noAnel=false,nome=heroInside&&heroInside.querySelector("strong");
  if(leve&&nome&&window.innerWidth<900){
    letras=[];var palavras=nome.textContent.trim().split(/\s+/);nome.textContent="";
    palavras.forEach(function(p,l){
      var linha=document.createElement("span");linha.className="ln";
      p.split("").forEach(function(ch,i){
        var s=document.createElement("i");s.textContent=ch;
        s.style.setProperty("--dx",(((p.length-1)/2-i)*.5).toFixed(2)+"em");s.style.setProperty("--dy",(l?-.5:.5)+"em");
        s.style.setProperty("--i",String(Math.abs((p.length-1)/2-i)+l*2));
        linha.appendChild(s);letras.push(s);
      });
      nome.appendChild(linha);
    });
  }
  var stage=null,lastY=window.scrollY,vel=0,marqueeX=0,stepOn=-2,wordsOn=-1,last=0;

  // Manifesto: cada palavra vira um <span>; o texto inteiro continua no aria-label.
  if(fill){
    var text=fill.textContent.replace(/\s+/g," ").trim();
    fill.setAttribute("aria-label",text);
    fill.textContent="";
    text.split(" ").forEach(function(word,i){
      if(i)fill.appendChild(document.createTextNode(" "));
      var span=document.createElement("span");
      span.className="w";span.setAttribute("aria-hidden","true");span.textContent=word;
      fill.appendChild(span);words.push(span);
    });
  }

  /* Poeira: camada nítida de partículas em órbita (canvas 2D na resolução do
     aparelho) por cima do buraco negro. Segue o mesmo palco; com energia alta os
     traços esticam e as estrelas caem para dentro, cobrindo a tela no mergulho. */
  var dust=root.querySelector("[data-home-dust]");
  var dctx=!leve&&dust&&dust.getContext?dust.getContext("2d"):null;
  var dustWide=null;   // layout (largo/estreito) das partículas sorteadas
  var TAU=Math.PI*2,parts=[],falls=[],dw=1,dh=1,ddpr=1;
  var TONES=["255,255,255","226,216,255","178,150,255","132,78,240"];
  function dustBuild(){
    if(!dctx)return;
    ddpr=Math.min(window.devicePixelRatio||1,1.25);   // modo economia sempre (dono, 20 Dez 2026)
    dw=dust.clientWidth||1;dh=dust.clientHeight||1;
    dust.width=Math.round(dw*ddpr);dust.height=Math.round(dh*ddpr);
    // As partículas guardam só raio/ângulo (em unidades da sombra) e são
    // projetadas pelo palco a cada quadro: um canvas de outro tamanho continua
    // coberto. Só sorteia de novo quando muda o layout (quantidade diferente).
    if(parts.length&&dustWide===wide)return;
    dustWide=wide;
    // Modo economia sempre (dono, 20 Dez 2026): a quantidade leve vale para todo computador.
    var lv=.55;
    var n=Math.round((wide?1300:480)*lv),i,u;
    parts=[];falls=[];
    for(i=0;i<n;i++){
      u=Math.pow(Math.random(),1.75);
      var r=1.2+u*3.1;
      parts.push({a:Math.random()*TAU,r:r,w:.55/Math.pow(r,1.5),z:(Math.random()-.5)*.07,
        b:.3+Math.random()*.7,c:u<.2?0:u<.5?1:u<.8?2:3});
    }
    for(i=0;i<Math.round((wide?170:70)*lv);i++)falls.push({g:Math.random()*TAU,d:Math.random(),z:Math.random()});
  }
  function dustDraw(dt){
    // Limpa em pixels do canvas: com escala 125% a largura cai em meio pixel e a última coluna nunca apagava (linha branca).
    dctx.setTransform(1,0,0,1,0,0);dctx.clearRect(0,0,dust.width,dust.height);
    dctx.setTransform(ddpr,0,0,ddpr,0,0);
    if(!stage)return;
    var cx=stage.x*dw,cy=stage.y*dh,R=stage.r*Math.min(dw,dh),e=stage.e;
    var squash=.2+stage.t*.5,roll=.13,cr=Math.cos(roll),sr=Math.sin(roll);
    var spin=(1+1.5*e)*dt*1.9,trail=.035+.09*e,i,p,k;
    var soft=clamp(1.5-stage.r*2.6,.3,1);            // perto demais: poeira discreta
    var paths=[];
    for(i=0;i<8;i++)paths.push(new Path2D());
    for(i=0;i<parts.length;i++){
      p=parts[i];
      p.a+=p.w*spin;
      var ca=Math.cos(p.a),sa=Math.sin(p.a),x0=ca*p.r,y0=sa*p.r*squash+p.z*p.r;
      if(sa<0&&x0*x0+y0*y0<1.06)continue;            // atrás da sombra
      var a1=p.a-Math.min(.1,p.w*trail*8),x1=Math.cos(a1)*p.r,y1=Math.sin(a1)*p.r*squash+p.z*p.r;
      // brilho Doppler: o lado que vem na direção de quem olha é mais forte
      var lum=p.b*(.55+.45*ca)*(sa<0?.6:1);
      k=p.c*2+(lum>.5?1:0);
      paths[k].moveTo(cx+(x0*cr-y0*sr)*R,cy+(x0*sr+y0*cr)*R);
      paths[k].lineTo(cx+(x1*cr-y1*sr)*R,cy+(x1*sr+y1*cr)*R);
    }
    dctx.globalCompositeOperation="lighter";
    dctx.lineCap="round";
    dctx.lineWidth=Math.max(.9,Math.min(1.9,R*.011));
    for(i=0;i<8;i++){
      dctx.strokeStyle="rgba("+TONES[i>>1]+","+((i&1?.78:.3)*soft).toFixed(3)+")";
      dctx.stroke(paths[i]);
    }
    // estrelas caindo para dentro: só aparecem com energia (mergulho, rolagem rápida)
    var warp=clamp((e-.25)/.4);
    if(warp>.01){
      var far=Math.hypot(dw,dh)*.62,sp=new Path2D();
      for(i=0;i<falls.length;i++){
        var s=falls[i];
        s.d-=dt*(.1+.5*e)*(.35+s.z)*(1.25-s.d);
        s.g+=dt*.22*e/Math.max(s.d,.2);
        if(s.d*far<R*1.08){s.d=.75+Math.random()*.35;s.g=Math.random()*TAU;}
        var rr=s.d*far,len=(14+70*s.z)*warp*(.3+s.d),cg=Math.cos(s.g),sg=Math.sin(s.g)*.8;
        sp.moveTo(cx+cg*rr,cy+sg*rr);sp.lineTo(cx+cg*(rr+len),cy+sg*(rr+len));
      }
      dctx.lineWidth=1.1;
      dctx.strokeStyle="rgba(226,216,255,"+(.5*warp).toFixed(3)+")";
      dctx.stroke(sp);
    }
    dctx.globalCompositeOperation="source-over";
    dust.style.opacity=stage.d.toFixed(3);
  }

  function docTop(el){return el.getBoundingClientRect().top+window.scrollY;}
  function measure(el){return el?{top:docTop(el),h:el.offsetHeight}:null;}
  function progress(g,y){ // 0 no começo da cena presa, 1 no fim (sem ler o layout)
    var top=g.top-y,span=g.h-vh;
    return span>0?clamp(-top/span):clamp(1-(top+g.h)/(g.h+vh));
  }

  function build(){
    // No celular a barra de endereço muda innerHeight no meio da rolagem; clientHeight fica parado.
    vh=(leve?document.documentElement.clientHeight:window.innerHeight)||1;
    wide=window.innerWidth>=900;
    var table=!wide?NARROW:nova?nova.cenas(WIDE):WIDE;
    keys=[];
    [].forEach.call(root.querySelectorAll("[data-scene]"),function(el){
      var spec=table[wide&&nova&&el.getAttribute("data-cena")||el.getAttribute("data-scene")];
      if(!spec)return;
      var top=docTop(el),h=el.offsetHeight;
      if(spec.path&&h>vh*1.2){
        var end=top+h-vh;
        spec.path.forEach(function(point){keys.push({y:Math.max(0,top*(1-point[0])+end*point[0]-(point[0]?0:top)),s:point[1]});});
      }else if(spec.to&&h>vh*1.2){
        keys.push({y:Math.max(0,top-vh*.15),s:spec.from});
        keys.push({y:top+h-vh,s:spec.to});
      }else{
        keys.push({y:Math.max(0,top+h/2-vh/2),s:spec.from});
      }
    });
    dustBuild();
    geo.hero=measure(hero);geo.story=measure(story);geo.fill=measure(fill);
    geo.docH=document.documentElement.scrollHeight;
    geo.group=track&&track.firstElementChild?track.firstElementChild.offsetWidth:0;
    keys.sort(function(a,b){return a.y-b.y;});
    if(keys.length)keys[0].y=0;
    stepOn=-2;
    if(leve&&track)track.style.setProperty("--volta","-"+geo.group+"px");   // a faixa anda por CSS
    acorda();
  }

  function target(y){
    if(!keys.length)return null;
    if(y<=keys[0].y)return keys[0].s;
    for(var i=1;i<keys.length;i++){
      if(y<=keys[i].y){
        var a=keys[i-1],b=keys[i],k=smooth(clamp((y-a.y)/Math.max(1,b.y-a.y)));
        return {x:lerp(a.s.x,b.s.x,k),y:lerp(a.s.y,b.s.y,k),r:lerp(a.s.r,b.s.r,k),
          e:lerp(a.s.e,b.s.e,k),t:lerp(a.s.t,b.s.t,k),d:lerp(a.s.d,b.s.d,k)};
      }
    }
    return keys[keys.length-1].s;
  }

  // Só escreve no estilo quando o valor muda: parado, o laço não força o navegador a refazer nada.
  function st(el,k,v){var c=el.__bhSt||(el.__bhSt={});if(c[k]!==v){c[k]=v;el.style[k]=v;}}
  var ligado=false;
  function acorda(){if(leve&&!ligado){ligado=true;last=0;requestAnimationFrame(frame);}}
  // Launcher parado (dono, 2 Jan 2027): poeira e palco a 24 quadros/s; rolando, tudo volta inteiro.
  var LH=/\bBlackHoleLauncher\/\d/.test(navigator.userAgent),rolou=0;
  if(LH)["scroll","wheel","touchmove","keydown"].forEach(function(ev){window.addEventListener(ev,function(){rolou=performance.now();},{passive:true});});
  // Launcher parado no topo (dono, 2 Jan 2027: "trocar por vídeo"): o buraco negro vira o vídeo gravado da cena e a
  // animação ao vivo e a poeira param de desenhar; rolou, a animação de verdade volta na hora.
  var lhv=null,calmo=false;
  function lhVideo(){
    if(!LH||leve||!palco||lhv)return;
    var v=document.createElement("video");
    v.muted=true;v.loop=true;v.playsInline=true;v.setAttribute("muted","");v.setAttribute("aria-hidden","true");
    v.tabIndex=-1;v.disablePictureInPicture=true;v.preload="auto";
    v.addEventListener("playing",function(){v.classList.add("is-on");},{once:true});
    v.src=palco.getAttribute("data-video");palco.appendChild(v);lhv=v;
    var toca=function(){var q=v.play();if(q&&q.catch)q.catch(function(){});};
    toca();
    document.addEventListener("visibilitychange",function(){if(document.hidden)v.pause();else toca();});
    root.classList.add("is-lhv");
  }
  function frame(now){
    if(!leve)requestAnimationFrame(frame);
    var quieto=LH&&now-rolou>1500;
    var cv=quieto&&lhv&&lhv.classList.contains("is-on")&&window.scrollY<vh*.15&&!document.body.classList.contains("is-diving");
    if(cv!==calmo){calmo=cv;root.classList.toggle("is-calmo",cv);if(hole)hole.voidCalmo=cv;if(cv){last=0;}}
    if(quieto&&last&&now-last<(calmo?250:1000/24-2))return;
    var dt=Math.min(.1,last?(now-last)/1000:0);last=now;
    var y=window.scrollY;
    vel=lerp(vel,y-lastY,.25);lastY=y;

    // 1. buraco negro
    var goal=target(y);
    if(goal&&hole){
      if(!stage)stage={x:goal.x,y:goal.y,r:goal.r,e:goal.e,t:goal.t,d:goal.d};
      var k=1-Math.exp(-dt*7);
      stage.x=lerp(stage.x,goal.x,k);stage.y=lerp(stage.y,goal.y,k);stage.r=lerp(stage.r,goal.r,k);
      stage.e=lerp(stage.e,goal.e+Math.min(.6,Math.abs(vel)*.012),k);
      stage.t=lerp(stage.t,goal.t,k);stage.d=lerp(stage.d,goal.d,k);
      hole.voidStage={x:stage.x,y:stage.y,r:stage.r,energy:stage.e,tilt:stage.t};
      st(hole,"opacity",stage.d.toFixed(3));
      if(leve||lhv){
        var kv=stage.r*Math.min(window.innerWidth,vh)/VID.r;
        st(palco,"transform","translate3d("+(stage.x*window.innerWidth-VID.w*VID.cx*kv).toFixed(1)+"px,"+(stage.y*vh-VID.h*VID.cy*kv).toFixed(1)+"px,0) scale("+kv.toFixed(4)+")");
      }
      if(dctx&&!calmo)dustDraw(dt);
      // "Continue explorando": fica no centro do buraco negro e só aparece no fim da página.
      if(holeCta){
        var rest=geo.docH-(y+vh);
        var show=wide||leve?clamp(1-rest/(vh*.28)):0;
        if(show>0){
          var size=stage.r*Math.min(window.innerWidth,vh)*1.62;
          st(holeCta,"left",(stage.x*window.innerWidth).toFixed(1)+"px");
          st(holeCta,"top",(stage.y*vh).toFixed(1)+"px");
          st(holeCta,"width",size.toFixed(1)+"px");
          st(holeCta,"height",size.toFixed(1)+"px");
          st(holeCta,"fontSize",Math.max(leve?13:10,size*.066).toFixed(1)+"px");
        }
        st(holeCta,"opacity",show.toFixed(3));
        st(holeCta,"visibility",show>0?"visible":"hidden");
        st(holeCta,"pointerEvents",show>.6?"auto":"none");
      }
    }

    // 2. herói
    if(hero&&geo.hero&&heroCopy){
      var p=progress(geo.hero,y);if(wide&&nova)p=nova.progresso(p);
      var c=clamp(p/.18);
      st(heroCopy,"transform","translate3d(0,"+(-80*c).toFixed(1)+"px,0)");
      st(heroCopy,"opacity",(1-c).toFixed(3));
      if(!leve)st(heroCopy,"filter",c>.01?"blur("+(c*8).toFixed(1)+"px)":"");
      st(heroCopy,"pointerEvents",c>.5?"none":"");
      st(heroCopy,"visibility",c>=1?"hidden":"");
      if(heroInside&&letras&&!wide){
        // Celular: as letras saem do centro do buraco negro (a animação é do CSS, .is-in); indo embora, o texto passa pela câmera.
        var sai=clamp((p-.5)/.09),dentro=p>.2&&p<.6;
        if(dentro!==noAnel){noAnel=dentro;heroInside.classList.toggle("is-in",dentro);}
        st(heroInside,"opacity",dentro?(1-sai).toFixed(3):"0");
        st(heroInside,"transform","scale("+(1+sai*.35).toFixed(3)+")");
      }else if(heroInside){
        var enter=clamp((p-.23)/.09),leave=1-clamp((p-.5)/.07),ins=enter*leave;
        st(heroInside,"opacity",ins.toFixed(3));
        st(heroInside,"transform","scale("+(.86+clamp((p-.23)/.34)*.2).toFixed(3)+")");
        if(!leve)st(heroInside,"filter",ins<.99?"blur("+((1-ins)*8).toFixed(1)+"px)":"");
      }
      // Celular: a dica de rolar acompanha o mergulho e só sai quando chega "O que você encontra aqui".
      if(heroCue)st(heroCue,"opacity",(1-(leve&&!wide?clamp((p-.56)/.08):clamp(p/.06))).toFixed(3));
      if(heroWelcome){
        var wv=clamp((p-.66)/.12);
        st(heroWelcome,"opacity",wv.toFixed(3));
        st(heroWelcome,"transform","translate3d(0,"+((1-wv)*46).toFixed(1)+"px,0)");
        st(heroWelcome,"pointerEvents",wv>.6?"auto":"none");
        st(heroWelcome,"visibility",wv<=0?"hidden":"visible");
        for(var f=0;f<finds.length;f++){
          var fk=clamp((p-.7-f*.03)/.1);
          st(finds[f],"opacity",fk.toFixed(3));
          st(finds[f],"transform","translate3d(0,"+((1-fk)*28).toFixed(1)+"px,0)");
        }
      }
    }

    // 3. três perfis
    if(story&&geo.story&&steps.length&&wide){
      var sp=progress(geo.story,y),n=steps.length,idx=Math.min(n-1,Math.floor(sp*n));
      if(idx!==stepOn){
        stepOn=idx;
        steps.forEach(function(s,i){s.classList.toggle("is-on",i===idx);s.classList.toggle("is-past",i<idx);});
      }
      if(rail)rail.style.setProperty("--rail",((idx+clamp(sp*n-idx))/n).toFixed(4));
    }

    // 4. manifesto
    if(fill&&geo.fill&&words.length){
      var fr={top:geo.fill.top-y,height:geo.fill.h};
      // Começa vazio; as palavras acendem conforme a pessoa rola e, depois de acesas,
      // não apagam mais (pedido do dono, 2026-11-20) — nem voltando a página.
      var fp=clamp((vh*.86-fr.top)/(fr.height+vh*.3));
      var head=Math.max(wordsOn,Math.round(fp*words.length));
      if(head!==wordsOn){
        wordsOn=head;
        for(var i=0;i<words.length;i++)words[i].classList.toggle("on",i<head);
      }
    }


    // 5. faixa dos jogos
    if(track&&!leve){
      var group=geo.group;
      if(group){
        marqueeX-=(.45+Math.min(Math.abs(vel),60)*.14)*(dt*60||1);
        if(marqueeX<=-group)marqueeX+=group;
        st(track,"transform","translate3d("+marqueeX.toFixed(1)+"px,0,0)");
      }
    }
    if(leve){
      if(hole&&hole.aoMover)hole.aoMover();       // luas em órbita: mesmo quadro, sem outro laço
      var falta=goal&&stage?Math.abs(goal.x-stage.x)+Math.abs(goal.y-stage.y)+Math.abs(goal.r-stage.r)+Math.abs(goal.d-stage.d):0;
      if(dt&&falta<.0015&&Math.abs(vel)<.05)ligado=false;
      else requestAnimationFrame(frame);
    }
  }

  // Títulos [data-chars]: entram letra por letra ao aparecer (o texto fica no aria-label).
  if(!leve&&!nova)titles.forEach(function(el){      // no celular o título entra inteiro, sem uma camada por letra
    var text=el.textContent.replace(/[ ]+/g," ").trim(),n=0;
    el.setAttribute("aria-label",text);el.textContent="";
    text.split(" ").forEach(function(word,i){
      if(i)el.appendChild(document.createTextNode(" "));
      var w=document.createElement("span");w.className="cw";w.setAttribute("aria-hidden","true");
      word.split("").forEach(function(ch){
        var s=document.createElement("span");s.className="ch";s.textContent=ch;
        s.style.setProperty("--i",String(n++));w.appendChild(s);
      });
      el.appendChild(w);
    });
  });

  /* Celular (dono, 31 Dez 2026). Frases do manifesto: as palavras aparecem devagar, uma a uma, quando a frase entra na
     tela, e ficam. A ordem vai em --i; o tempo é do CSS. */
  var frases=leve?[].slice.call(root.querySelectorAll("[data-frases] p")):[];
  frases.forEach(function(p){
    var n=0;
    (function anda(no){
      [].slice.call(no.childNodes).forEach(function(f){
        if(f.nodeType===1)return anda(f);
        if(f.nodeType!==3)return;
        var pedacos=document.createDocumentFragment();
        f.textContent.split(/(\s+)/).forEach(function(t){
          if(!t.trim()){if(t)pedacos.appendChild(document.createTextNode(" "));return;}
          var w=document.createElement("i");w.textContent=t;w.style.setProperty("--i",String(n++));pedacos.appendChild(w);
        });
        no.replaceChild(pedacos,f);
      });
    })(p);
  });
  if(frases.length&&"IntersectionObserver" in window){
    var fio=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){e.target.classList.add("is-on");fio.unobserve(e.target);}});},{rootMargin:"0px 0px -18% 0px",threshold:.2});
    frases.forEach(function(p){fio.observe(p);});
  }else frases.forEach(function(p){p.classList.add("is-on");});

  // títulos letra por letra: entram quando chegam a 85% da altura da janela
  if("IntersectionObserver" in window){
    var tio=new IntersectionObserver(function(entries){
      entries.forEach(function(entry){if(entry.isIntersecting){entry.target.classList.add("in");tio.unobserve(entry.target);}});
    },{rootMargin:leve?"0px 0px -4% 0px":"0px 0px -15% 0px"});   // no celular o título não deixa um buraco esperando
    titles.forEach(function(el){tio.observe(el);});
  }else titles.forEach(function(el){el.classList.add("in");});

  // 6. números
  var counters=[].slice.call(root.querySelectorAll("[data-count]"));
  function countUp(el){
    var end=parseInt(el.getAttribute("data-count"),10)||0,t0=performance.now(),ms=900;
    if(end<=0)return;
    (function tick(now){
      var k=clamp((now-t0)/ms);
      el.textContent=String(Math.round(end*(1-Math.pow(1-k,3))));
      if(k<1)requestAnimationFrame(tick);
    })(t0);
  }
  if(counters.length&&"IntersectionObserver" in window){
    var io=new IntersectionObserver(function(entries){
      entries.forEach(function(entry){
        if(!entry.isIntersecting)return;
        io.unobserve(entry.target);countUp(entry.target);
      });
    },{threshold:.6});
    counters.forEach(function(el){io.observe(el);});
  }

  // "Conheça a BLACK HOLE": em vez de pular para longe (e perder o mergulho), rola
  // devagar só até o momento em que o buraco negro toma a tela e para ali.
  var dive=root.querySelector("[data-hero-dive]");
  if(dive&&hero){
    dive.addEventListener("click",function(event){
      if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
      event.preventDefault();event.stopPropagation();
      var goal=docTop(hero)+Math.max(0,hero.offsetHeight-vh)*(nova?nova.rolagem(.4):.4);
      var lenis=window.BHMotion&&window.BHMotion.lenis;
      if(lenis&&lenis.scrollTo)lenis.scrollTo(goal,{duration:2.2});
      else window.scrollTo({top:goal,behavior:"smooth"});
    });
  }

  // O vídeo só vem depois da página pronta; com economia de dados (ou se o aparelho não deixar tocar) fica a foto.
  function video(){
    var rede=navigator.connection||{};
    if(!leve||palco.querySelector("video")||rede.saveData||/2g/.test(rede.effectiveType||""))return;
    var v=document.createElement("video");
    v.muted=true;v.loop=true;v.playsInline=true;v.setAttribute("muted","");v.setAttribute("playsinline","");
    v.setAttribute("aria-hidden","true");v.tabIndex=-1;v.disablePictureInPicture=true;v.preload="auto";
    v.addEventListener("playing",function(){v.classList.add("is-on");},{once:true});
    v.src=palco.getAttribute("data-video");palco.appendChild(v);
    var toca=function(){var p=v.play();if(p&&p.catch)p.catch(function(){});};
    toca();
    document.addEventListener("visibilitychange",function(){if(document.hidden)v.pause();else toca();});
    window.addEventListener("pageshow",toca);
    // Economia de bateria do iPhone: só toca depois do primeiro toque.
    window.addEventListener("touchend",function(){if(v.paused)toca();},{once:true,passive:true});
  }

  // A dica de rolar também responde ao toque.
  if(leve&&heroCue&&dive)heroCue.addEventListener("click",function(){dive.click();});

  root.classList.add("is-live");
  build();
  if(LH&&!leve){if(document.readyState==="complete")lhVideo();else window.addEventListener("load",lhVideo);}
  if(leve){
    window.addEventListener("scroll",acorda,{passive:true});
    if(document.readyState==="complete")video();else window.addEventListener("load",video);
  }
  // Celular: a barra de endereço some/volta e dispara resize só na altura. O
  // refresh do motor (ScrollTrigger) só roda quando a largura muda ou a altura
  // muda de verdade (mais de 160px); os pontos de passagem são sempre refeitos.
  var timer=0,refW=window.innerWidth,refH=window.innerHeight;
  function rebuild(){
    clearTimeout(timer);
    timer=setTimeout(function(){
      build();
      var w=window.innerWidth,h=window.innerHeight;
      if(w!==refW||Math.abs(h-refH)>160){
        refW=w;refH=h;
        if(window.BHMotion)window.BHMotion.refresh();
      }
    },120);
  }
  window.addEventListener("resize",function(){
    // Celular: a barra de endereço some e volta no meio da rolagem; isso não refaz as contas.
    if(leve&&window.innerWidth===refW&&Math.abs(window.innerHeight-refH)<160)return;
    rebuild();
  });
  if(window.ResizeObserver)new ResizeObserver(function(){if(Math.abs(document.documentElement.scrollHeight-geo.docH)>2)rebuild();}).observe(document.body);
  window.addEventListener("load",build);
  if(document.fonts&&document.fonts.ready)document.fonts.ready.then(build);
  if(leve)acorda();else requestAnimationFrame(frame);
})();
