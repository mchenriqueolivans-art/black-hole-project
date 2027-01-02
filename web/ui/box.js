/*
 * Meu perfil › Boxes: pede a Box ao servidor e anima até o prêmio que ele mandou. Nada é sorteado aqui.
 * O prêmio já está na conta quando a animação começa: pular, fechar ou cair a internet no meio não perde nada.
 * A fita para no meio do item (sem parar "quase" no prêmio do lado) e só mostra o que essa Box tem.
 */
(function(){
  "use strict";
  var root=document.querySelector("[data-box-root]");if(!root)return;
  [].forEach.call(root.querySelectorAll("[data-p]"),function(i){i.style.width=Math.max(0,Math.min(100,Number(i.getAttribute("data-p"))||0))+"%";});
  root.addEventListener("click",function(e){
    var pk=e.target.closest("[data-ad-pick]");if(!pk)return;var id=pk.getAttribute("data-ad-pick");
    [].forEach.call(root.querySelectorAll("[data-ad-pick]"),function(x){x.setAttribute("aria-pressed",x===pk?"true":"false");});
    [].forEach.call(root.querySelectorAll("[data-ad-hero]"),function(x){x.hidden=x.getAttribute("data-ad-hero")!==id;});
  });
  var erro=root.querySelector("[data-bx-erro]"),modal=root.querySelector("[data-bx-modal]");
  if(!modal||typeof modal.showModal!=="function")return;
  if(erro.hasAttribute("data-abrir")){erro.close();erro.showModal();history.replaceState(null,"",location.pathname);}
  function falha(msg){erro.querySelector("[data-bx-erromsg]").textContent=msg;if(!erro.open)erro.showModal();}
  var D;try{D=JSON.parse(root.querySelector("[data-bx-data]").textContent);}catch(e){return;}
  var $=function(s){return modal.querySelector(s);};
  var scene=$("[data-bx-scene]"),title=$("[data-bx-title]"),sub=$("[data-bx-sub]"),reel=$("[data-bx-reel]"),track=$("[data-bx-track]"),
    win=$("[data-bx-win]"),winTile=$("[data-bx-wintile]"),onde=$("[data-bx-onde]"),mais=$("[data-bx-mais]"),link=$("[data-bx-link]"),
    pular=$("[data-bx-pular]"),fechar=$("[data-bx-close]"),parts=$("[data-bx-parts]"),sndBtn=$("[data-bx-sound]"),fx=$("[data-bx-fx]"),tampa=$("[data-bx-tampa]"),tpl=$("[data-bx-tiles]").content;
  var calmo=matchMedia("(prefers-reduced-motion:reduce)").matches;
  var RANK={c:0,r:1,e:2,l:3,x:4},timers=[],raf=0,anim=null,tamp=null,vez=0,premio=null,csrf="",ocupado=false,mudou=false;
  var fila={};[].forEach.call(root.querySelectorAll("[data-box-abrir]"),function(f){csrf=f.querySelector("[name=csrf]").value;});

  /* som feito na hora (Web Audio), o mesmo da loja */
  var on=true;try{on=localStorage.getItem("bh-caixa-som")!=="0";}catch(e){}
  var ac=null,master=null,echo=null,noiseBuf=null;
  function audio(){
    if(!on)return null;
    if(!ac){
      var AC=window.AudioContext||window.webkitAudioContext;if(!AC)return null;
      ac=new AC();master=ac.createGain();master.gain.value=.5;master.connect(ac.destination);
      echo=ac.createDelay();echo.delayTime.value=.19;var fb=ac.createGain();fb.gain.value=.32;var wet=ac.createGain();wet.gain.value=.35;
      echo.connect(fb);fb.connect(echo);echo.connect(wet);wet.connect(master);
    }
    if(ac.state==="suspended")ac.resume();
    return ac;
  }
  function tone(type,f0,f1,t,a,peak,d,eco){
    var o=ac.createOscillator(),g=ac.createGain();o.type=type;o.frequency.setValueAtTime(f0,t);if(f1)o.frequency.exponentialRampToValueAtTime(f1,t+a+d);
    g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(peak,t+a);g.gain.exponentialRampToValueAtTime(.0001,t+a+d);
    o.connect(g);g.connect(master);if(eco)g.connect(echo);o.start(t);o.stop(t+a+d+.05);
  }
  function noise(t,dur,f0,f1,peak,q){
    if(!noiseBuf){noiseBuf=ac.createBuffer(1,ac.sampleRate*2,ac.sampleRate);var d=noiseBuf.getChannelData(0);for(var i=0;i<d.length;i++)d[i]=Math.random()*2-1;}
    var s=ac.createBufferSource(),f=ac.createBiquadFilter(),g=ac.createGain();s.buffer=noiseBuf;f.type="bandpass";f.Q.value=q;
    f.frequency.setValueAtTime(f0,t);f.frequency.exponentialRampToValueAtTime(f1,t+dur);
    g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(peak,t+dur*.7);g.gain.exponentialRampToValueAtTime(.0001,t+dur);
    s.connect(f);f.connect(g);g.connect(master);s.start(t);s.stop(t+dur+.05);
  }
  var S={
    suck:function(){if(!audio())return;var t=ac.currentTime;noise(t,1.1,300,3200,.4,1.6);tone("sine",160,38,t,.05,.6,1.2);},
    trava:function(){if(!audio())return;var t=ac.currentTime;noise(t,.07,2600,900,.5,1.2);tone("square",240,90,t,.002,.28,.07);tone("sine",1900,1200,t,.001,.1,.05);},
    tampa:function(){if(!audio())return;var t=ac.currentTime;noise(t,.75,240,1900,.28,1.1);tone("sine",70,150,t,.12,.5,.7);tone("triangle",392,784,t+.25,.2,.14,.9,true);},
    tick:function(){if(!audio())return;var t=ac.currentTime,f=1500+Math.random()*250;tone("square",f,f*.6,t,.002,.1,.035);tone("sine",3200,0,t,.001,.05,.02);},
    boom:function(n){if(!audio())return;var t=ac.currentTime;tone("sine",110,28,t,.005,.9,.7);noise(t,.5,4000,300,.45,.8);if(n>=3)tone("sine",55,22,t,.01,.8,1.4);
      var notas=[523.25,659.25,783.99,1046.5,1318.5,1567.98],q=2+n;t+=.06;
      for(var i=0;i<q&&i<notas.length;i++){tone("triangle",notas[i],0,t+i*.085,.01,.22,1.3,true);tone("sine",notas[i]*2,0,t+i*.085,.01,.05,.9,true);}
      if(n>=4)for(var k=0;k<10;k++)tone("sine",2000+Math.random()*2400,0,t+.4+k*.05,.005,.05,.25,true);}
  };
  function somTexto(){sndBtn.setAttribute("aria-pressed",on?"true":"false");sndBtn.textContent=on?"Som ligado":"Som desligado";}
  somTexto();
  sndBtn.addEventListener("click",function(){on=!on;try{localStorage.setItem("bh-caixa-som",on?"1":"0");}catch(e){}somTexto();if(ac&&!on)ac.suspend();else audio();});

  function limpa(){timers.forEach(clearTimeout);timers=[];cancelAnimationFrame(raf);if(anim){anim.cancel();anim=null;}if(tamp){tamp.cancel();tamp=null;}vez++;}
  function depois(ms,fn){timers.push(setTimeout(fn,ms));}
  function peca(k){var t=tpl.querySelector('[data-it="'+k+'"]');return t?t.cloneNode(true):document.createElement("div");}
  function estado(v){
    scene.setAttribute("data-state",v);win.hidden=v!=="won";if(v!=="spin")reel.hidden=true;
    title.textContent=v==="won"?"É seu!":"Abrindo";pular.hidden=v==="won";fechar.hidden=v!=="won";
  }
  function fundo(){
    if(fx.firstChild)return;
    function mk(cls,vars){var el=document.createElement("i");el.className=cls;Object.keys(vars||{}).forEach(function(k){el.style.setProperty(k,vars[k]);});fx.appendChild(el);}
    function rn(a,b){return a+Math.random()*(b-a);}
    mk("bh-fx-sky");
    for(var j=0;j<(calmo?16:34);j++)mk("bh-fx-rain",{left:rn(0,100).toFixed(1)+"%",opacity:rn(.25,.8).toFixed(2),"animation-delay":"-"+rn(0,9).toFixed(2)+"s","animation-duration":rn(5,10).toFixed(2)+"s"});
  }
  function faiscas(n){
    parts.textContent="";for(var i=0;i<(n>=3?42:26);i++){
      var p=document.createElement("i"),a=Math.random()*Math.PI*2,d=140+Math.random()*(n>=3?420:260);
      p.style.setProperty("--dx",(Math.cos(a)*d).toFixed(0)+"px");p.style.setProperty("--dy",(Math.sin(a)*d).toFixed(0)+"px");
      p.style.setProperty("--s",(.4+Math.random()*1.1).toFixed(2));p.style.setProperty("--t",(.7+Math.random()*.8).toFixed(2)+"s");parts.appendChild(p);
    }
  }
  function ganhou(){
    limpa();
    var n=RANK[premio.nivel]||0,t=peca(premio.chave);
    scene.setAttribute("data-rar",premio.nivel);winTile.textContent="";winTile.appendChild(t);
    onde.textContent=premio.texto;link.hidden=!premio.botao;link.textContent=premio.botao||"";link.href=premio.href;
    var resto=(fila[premio.raridade]||[]).length;mais.hidden=!resto;mais.textContent="Abrir outra";
    scene.classList.remove("is-open","is-aberta","is-treme");estado("won");
    faiscas(n);S.boom(n);scene.classList.remove("is-fx");void scene.offsetWidth;scene.classList.add("is-fx");
    (resto?mais:fechar).focus();
  }
  function estoura(){cancelAnimationFrame(raf);scene.classList.add("is-open");S.suck();depois(700,ganhou);}
  /* a tampa: 14 quadros numa fita só; destrava as duas travas, treme e abre */
  function abreTampa(fim){
    estado("caixa");
    depois(350,S.trava);depois(620,S.trava);depois(800,function(){scene.classList.add("is-treme");});
    depois(1350,function(){
      scene.classList.remove("is-treme");scene.classList.add("is-aberta");S.tampa();
      tamp=tampa.animate([{backgroundPositionX:"0%"},{backgroundPositionX:"100%"}],{duration:820,easing:"steps(13,end)",fill:"forwards"});
    });
    depois(2300,fim);
  }
  /* espera a fita da tampa chegar; internet lenta não trava a abertura */
  function carrega(r,fim){
    var im=new Image(),feito=false,minha=vez;function ok(){if(feito)return;feito=true;if(minha===vez)fim();}
    im.onload=im.onerror=ok;im.src=getComputedStyle(tampa).backgroundImage.replace(/^url\(["']?|["']?\)$/g,"");setTimeout(ok,4000);
  }
  function gira(){
    var fita=D[premio.raridade].fita;
    if(fita.length<2){depois(300,estoura);return;}          // prêmio único: nada para girar
    var N=46,STOP=40;track.textContent="";track.style.transform="translateX(0)";
    for(var k=0;k<N;k++)track.appendChild(peca(k===STOP?premio.chave:fita[k%fita.length]));
    estado("spin");reel.hidden=false;
    requestAnimationFrame(function(){requestAnimationFrame(function(){
      var w=track.children[0].getBoundingClientRect().width+12,meio=reel.getBoundingClientRect().width/2,T=6800;
      var alvo=meio-(STOP*w+(w-12)/2);
      anim=track.animate([{transform:"translateX(0)",easing:"cubic-bezier(.2,1,.6,1)"},{transform:"translateX("+alvo+"px)"}],{duration:T,fill:"forwards"});
      depois(T+350,estoura);
      var ult=-1;(function passa(){
        var i=Math.floor((meio-new DOMMatrixReadOnly(getComputedStyle(track).transform).m41)/w);
        if(i!==ult){if(ult!==-1)S.tick();ult=i;}raf=requestAnimationFrame(passa);
      })();
    });});
  }
  function abrir(raridade){
    var ids=fila[raridade];if(ocupado||!ids||!ids.length)return;
    ocupado=true;audio();
    fetch(location.pathname,{method:"POST",credentials:"same-origin",headers:{"Accept":"application/json","Content-Type":"application/x-www-form-urlencoded"},
      body:new URLSearchParams({csrf:csrf,box:ids[0]}).toString()}).then(function(r){
        return r.json().catch(function(){throw new Error("O site não respondeu direito. Recarregue a página e tente de novo.");}).then(function(j){if(!r.ok||!j.ok)throw new Error(j.error||"Não deu para abrir a Box agora.");return j;});
      }).then(function(j){
        ids.shift();mudou=true;premio=j;limpa();
        scene.className="bh-cs-scene bh-bx--"+raridade;scene.removeAttribute("data-rar");
        sub.textContent="Box "+D[raridade].nome;mais.hidden=true;link.hidden=true;fundo();
        estado("caixa");if(!modal.open)modal.showModal();pular.focus();
        carrega(raridade,function(){abreTampa(gira);});
      }).catch(function(e){falha(e instanceof TypeError?"Sem conexão com o site. Confira a internet e tente de novo.":e.message);}).then(function(){ocupado=false;});
  }
  root.addEventListener("submit",function(e){
    var f=e.target.closest("[data-box-abrir]");if(!f)return;e.preventDefault();abrir(f.closest("[data-ad-hero]").getAttribute("data-ad-hero"));
  });
  [].forEach.call(root.querySelectorAll("[data-box-abrir]"),function(f){fila[f.closest("[data-ad-hero]").getAttribute("data-ad-hero")]=f.getAttribute("data-ids").split(",");});
  mais.addEventListener("click",function(){abrir(premio.raridade);});
  pular.addEventListener("click",ganhou);
  fechar.addEventListener("click",function(){modal.close();});
  modal.addEventListener("cancel",function(e){if(!pular.hidden){e.preventDefault();ganhou();}});
  modal.addEventListener("close",function(){limpa();if(mudou)location.href=location.pathname;});   // atualiza as listas com o prêmio novo
})();
