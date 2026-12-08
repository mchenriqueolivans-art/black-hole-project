/*
 * Loja · Pacotes e caixas — DEMONSTRAÇÃO (dono, 2026-12-07). Nada é cobrado nem salvo.
 * Abrir: a maleta é sugada por um buraco negro (o tema do site) → roleta com "tic" a cada item que passa na linha →
 * o buraco negro implode e solta o prêmio com flash, onda de choque e faíscas na cor da raridade.
 * Som feito na hora com Web Audio (sem arquivo): sucção grave, tic da roleta, estouro e acorde do prêmio
 * (quanto mais rara, mais notas). Botão "Som" liga/desliga e o site lembra.
 * Quando virar de verdade, o sorteio passa para o servidor e esta tela só anima até o item que ele mandar.
 */
(function(){
  "use strict";
  var root=document.querySelector("[data-bx-root]"),modal=document.querySelector("[data-bx-modal]");
  if(!root||!modal||typeof modal.showModal!=="function")return;
  var D;try{D=JSON.parse(root.querySelector("[data-bx-data]").textContent);}catch(e){return;}
  var $=function(s){return modal.querySelector(s);};
  var scene=$("[data-bx-scene]"),title=$("[data-bx-title]"),sub=$("[data-bx-sub]"),grid=$("[data-bx-grid]"),legend=$("[data-bx-legend]");
  var list=$("[data-bx-list]"),reel=$("[data-bx-reel]"),track=$("[data-bx-track]"),win=$("[data-bx-win]"),winTile=$("[data-bx-wintile]"),winR=$("[data-bx-winr]");
  var go=$("[data-bx-go]"),goLabel=$("[data-bx-golabel]"),parts=$("[data-bx-parts]"),sndBtn=$("[data-bx-sound]");
  var tpl=$("[data-bx-tiles]").content;
  var box=null,state="idle",timers=[],raf=0;
  var RANK={c:0,r:1,e:2,l:3,x:4};

  /* ---------- som ---------- */
  var on=true;try{on=localStorage.getItem("bh-caixa-som")!=="0";}catch(e){}
  var ac=null,master=null,echo=null;
  function audio(){
    if(!on)return null;
    if(!ac){
      var AC=window.AudioContext||window.webkitAudioContext;if(!AC)return null;
      ac=new AC();master=ac.createGain();master.gain.value=.55;master.connect(ac.destination);
      // eco curto para dar "espaço" ao acorde
      echo=ac.createDelay();echo.delayTime.value=.19;var fb=ac.createGain();fb.gain.value=.32;var wet=ac.createGain();wet.gain.value=.35;
      echo.connect(fb);fb.connect(echo);echo.connect(wet);wet.connect(master);
    }
    if(ac.state==="suspended")ac.resume();
    return ac;
  }
  function env(g,t,a,peak,d){g.gain.setValueAtTime(0.0001,t);g.gain.exponentialRampToValueAtTime(peak,t+a);g.gain.exponentialRampToValueAtTime(0.0001,t+a+d);}
  function tone(type,f0,f1,t,a,peak,d,toEcho){
    var o=ac.createOscillator(),g=ac.createGain();o.type=type;o.frequency.setValueAtTime(f0,t);if(f1)o.frequency.exponentialRampToValueAtTime(f1,t+a+d);
    env(g,t,a,peak,d);o.connect(g);g.connect(master);if(toEcho)g.connect(echo);o.start(t);o.stop(t+a+d+.05);
  }
  var noiseBuf=null;
  function noise(t,dur,f0,f1,peak,q){
    if(!noiseBuf){noiseBuf=ac.createBuffer(1,ac.sampleRate*2,ac.sampleRate);var d=noiseBuf.getChannelData(0);for(var i=0;i<d.length;i++)d[i]=Math.random()*2-1;}
    var s=ac.createBufferSource(),f=ac.createBiquadFilter(),g=ac.createGain();s.buffer=noiseBuf;f.type="bandpass";f.Q.value=q||1.2;
    f.frequency.setValueAtTime(f0,t);f.frequency.exponentialRampToValueAtTime(f1,t+dur);
    g.gain.setValueAtTime(0.0001,t);g.gain.exponentialRampToValueAtTime(peak,t+dur*.7);g.gain.exponentialRampToValueAtTime(0.0001,t+dur);
    s.connect(f);f.connect(g);g.connect(master);s.start(t);s.stop(t+dur+.05);
  }
  var S={
    suck:function(){if(!audio())return;var t=ac.currentTime;noise(t,1.25,300,3200,.5,1.6);tone("sine",160,38,t,.05,.6,1.2);tone("sawtooth",80,30,t+.1,.4,.06,.8);},
    tick:function(){if(!audio())return;var t=ac.currentTime,f=1500+Math.random()*250;tone("square",f,f*.6,t,.002,.12,.035);tone("sine",3200,0,t,.001,.05,.02);},
    boom:function(r){if(!audio())return;var t=ac.currentTime;tone("sine",110,28,t,.005,.9,.7);noise(t,.5,4000,300,.45,.8);if(RANK[r]>=3)tone("sine",55,22,t,.01,.8,1.4);},
    chord:function(r){if(!audio())return;var t=ac.currentTime+.06;
      var notes=[523.25,659.25,783.99,1046.5,1318.5,1567.98],n=2+RANK[r];
      for(var i=0;i<n&&i<notes.length;i++){tone("triangle",notes[i],0,t+i*.085,.01,.22,1.3,true);tone("sine",notes[i]*2,0,t+i*.085,.01,.05,.9,true);}
      if(RANK[r]>=4){for(var k=0;k<10;k++)tone("sine",2000+Math.random()*2400,0,t+.4+k*.05,.005,.05,.25,true);}
    }
  };
  function paintSnd(){sndBtn.setAttribute("aria-pressed",on?"true":"false");sndBtn.textContent=on?"Som ligado":"Som desligado";}
  paintSnd();
  sndBtn.addEventListener("click",function(){on=!on;try{localStorage.setItem("bh-caixa-som",on?"1":"0");}catch(e){}paintSnd();if(on)audio();});

  /* ---------- telas ---------- */
  function clear(){timers.forEach(clearTimeout);timers=[];cancelAnimationFrame(raf);}
  function later(ms,fn){timers.push(setTimeout(fn,ms));}
  function tile(i){return tpl.querySelector('[data-it="'+i+'"]').cloneNode(true);}
  function items(b){var out=[];D.pool.forEach(function(it,i){if(b.odds[it.r])out.push(i);});return out;}
  function pick(b){
    var rs=Object.keys(b.odds),tot=0,r,i;rs.forEach(function(k){tot+=b.odds[k];});
    var x=Math.random()*tot;for(i=0;i<rs.length;i++){x-=b.odds[rs[i]];if(x<0){r=rs[i];break;}}r=r||rs[rs.length-1];
    var its=items(b).filter(function(j){return D.pool[j].r===r;});return its[Math.floor(Math.random()*its.length)];
  }
  function view(v){
    state=v;scene.setAttribute("data-state",v);
    list.hidden=v!=="idle";reel.hidden=v!=="spin";win.hidden=v!=="won";
    go.disabled=v==="spin"||v==="suck";
    title.textContent=v==="suck"?"Abrindo…":v==="spin"?"Girando…":v==="won"?"Você ganhou!":"Abrir airdrop";
    goLabel.textContent=(v==="won"?"Abrir outro · ":"Abrir airdrop · ")+box.price;
  }
  function show(id){
    box=D.boxes.filter(function(b){return b.id===id;})[0];if(!box)return;clear();
    scene.className="bh-cs-scene bh-bx--"+id;scene.removeAttribute("data-rar");
    [].forEach.call(modal.querySelectorAll("[data-bx-crate]"),function(el){el.hidden=el.getAttribute("data-bx-crate")!==id;});
    sub.innerHTML="";sub.appendChild(document.createTextNode("Abrir "));var b=document.createElement("b");b.textContent="Airdrop "+box.name;sub.appendChild(b);
    grid.innerHTML="";items(box).forEach(function(i){grid.appendChild(tile(i));});
    legend.innerHTML="";Object.keys(box.odds).forEach(function(r){var s=document.createElement("span");s.className="bh-cs-lg bh-it-r-"+r;s.textContent=D.rar[r].name+" "+box.odds[r]+"%";legend.appendChild(s);});
    view("idle");
  }
  function burst(r){
    parts.innerHTML="";var n=RANK[r]>=3?42:26;
    for(var i=0;i<n;i++){
      var p=document.createElement("i"),a=Math.random()*Math.PI*2,d=140+Math.random()*(RANK[r]>=3?420:260);
      p.style.setProperty("--dx",(Math.cos(a)*d).toFixed(0)+"px");p.style.setProperty("--dy",(Math.sin(a)*d).toFixed(0)+"px");
      p.style.setProperty("--s",(.4+Math.random()*1.1).toFixed(2));p.style.setProperty("--t",(.7+Math.random()*.8).toFixed(2)+"s");
      parts.appendChild(p);
    }
  }
  function spin(){
    if(!box||state==="spin"||state==="suck")return;clear();
    audio();
    var won=pick(box),N=50,STOP=42;
    scene.removeAttribute("data-rar");
    view("suck");S.suck();
    later(1300,function(){
      track.innerHTML="";track.classList.remove("is-run");track.style.transform="translateX(0)";
      for(var k=0;k<N;k++){var t=tile(k===STOP?won:pick(box));if(k===STOP)t.classList.add("is-win");track.appendChild(t);}
      view("spin");
      requestAnimationFrame(function(){requestAnimationFrame(function(){
        var w=track.children[0].getBoundingClientRect().width+12,center=reel.getBoundingClientRect().width/2;
        var target=center-(STOP*w+w/2)+(Math.random()-.5)*w*.6;
        track.classList.add("is-run");track.style.transform="translateX("+target+"px)";
        var last=-1;
        (function loop(){
          var x=new DOMMatrixReadOnly(getComputedStyle(track).transform).m41;
          var idx=Math.floor((center-x)/w);if(idx!==last){if(last!==-1)S.tick();last=idx;}
          raf=requestAnimationFrame(loop);
        })();
      });});
      later(6300,function(){
        cancelAnimationFrame(raf);
        var r=D.pool[won].r;
        scene.setAttribute("data-rar",r);
        winTile.innerHTML="";var t=tile(won);t.classList.add("is-big");winTile.appendChild(t);
        winR.textContent=D.rar[r].name;winR.className="bh-cs-win-r bh-it-r-"+r;
        burst(r);view("won");S.boom(r);S.chord(r);
        scene.classList.remove("is-fx");void scene.offsetWidth;scene.classList.add("is-fx");
      });
    });
  }

  /* ---------- fundos animados da abertura (TESTE, dono 2026-12-08: "faça os 10 para eu testar") ----------
   * Escolhe no seletor "Fundo (teste)"; o site lembra (bh-cs-fundo). Camadas montadas aqui pelo CSSOM (CSP sem style inline).
   * As cores seguem a raridade aberta (--c/--hi). Depois de escolher, fica só o fundo vencedor e o seletor sai. */
  var fxBox=$("[data-bx-fx]"),fSel=$("[data-bx-fundo]");
  function mk(cls,vars,parent){var el=document.createElement("i");el.className=cls;if(vars)Object.keys(vars).forEach(function(k){el.style.setProperty(k,vars[k]);});(parent||fxBox).appendChild(el);return el;}
  function rn(a,b){return a+Math.random()*(b-a);}
  function stars(n){for(var i=0;i<n;i++)mk("bh-fx-st",{left:rn(0,100).toFixed(1)+"%",top:rn(0,75).toFixed(1)+"%","--z":rn(1,2.6).toFixed(1)+"px","animation-delay":"-"+rn(0,4).toFixed(1)+"s","animation-duration":rn(2,5).toFixed(1)+"s"});}
  var BUILD={
    1:function(){stars(90);var c=mk("bh-fx-ctr");mk("bh-fx-halo",null,c);var d=mk("bh-fx-disk",null,c);mk("",null,d);mk("bh-fx-ring",null,c);mk("bh-fx-core",null,c);},
    2:function(){mk("bh-fx-glow");var c=mk("bh-fx-ctr"),cols=["#fff","#c4b5fd","var(--hi)","#a5f3fc"];
      for(var i=0;i<180;i++)mk("bh-fx-ln",{"--a":rn(0,360).toFixed(0)+"deg","--lc":cols[i%4],"animation-delay":"-"+rn(0,1.6).toFixed(2)+"s","animation-duration":rn(.9,1.8).toFixed(2)+"s"},c);},
    3:function(){stars(80);mk("bh-fx-au bh-fx-a3");mk("bh-fx-au bh-fx-a1");mk("bh-fx-au bh-fx-a2");},
    4:function(){mk("bh-fx-sky");stars(50);mk("bh-fx-sun");var f=mk("bh-fx-fl");mk("bh-fx-gr",null,f);mk("bh-fx-hz");},
    5:function(){mk("bh-fx-sk5");stars(120);for(var i=0;i<34;i++)mk("bh-fx-mt",{left:rn(10,130).toFixed(0)+"%",top:rn(-30,30).toFixed(0)+"%",width:rn(120,260).toFixed(0)+"px","animation-delay":"-"+rn(0,4).toFixed(1)+"s","animation-duration":rn(1.6,3.4).toFixed(1)+"s"});},
    6:function(){stars(40);mk("bh-fx-nb");for(var i=0;i<150;i++){var z=rn(2,7).toFixed(1)+"px";mk("bh-fx-du",{left:rn(0,100).toFixed(1)+"%","--x":rn(-80,80).toFixed(0)+"px",width:z,height:z,"animation-delay":"-"+rn(0,8).toFixed(1)+"s","animation-duration":rn(5,10).toFixed(1)+"s"});}},
    7:function(){for(var i=1;i<=4;i++)mk("bh-fx-bm bh-fx-b"+i);mk("bh-fx-flr");mk("bh-fx-fog");mk("bh-fx-fog bh-fx-fog2");},
    8:function(){mk("bh-fx-hx");stars(40);var c=mk("bh-fx-ctr");mk("bh-fx-ob",null,c);mk("bh-fx-ob bh-fx-ob2",null,c);for(var i=0;i<5;i++)mk("bh-fx-rg",{"animation-delay":"-"+(i*.6).toFixed(1)+"s"},c);},
    9:function(){mk("bh-fx-sk9");for(var i=0;i<12;i++)mk("bh-fx-cd",{left:rn(-10,90).toFixed(0)+"%",width:rn(220,480).toFixed(0)+"px",height:rn(90,160).toFixed(0)+"px",opacity:rn(.25,.6).toFixed(2),"animation-delay":"-"+rn(0,5).toFixed(1)+"s","animation-duration":rn(3,6).toFixed(1)+"s"});
      for(var j=0;j<40;j++)mk("bh-fx-sl",{left:rn(0,100).toFixed(1)+"%",height:rn(80,200).toFixed(0)+"px","animation-delay":"-"+rn(0,1).toFixed(2)+"s"});},
    10:function(){stars(110);var g=mk("bh-fx-gx");mk("bh-fx-gx1",null,g);mk("bh-fx-gx2",null,g);mk("bh-fx-cg");}
  };
  // centro do efeito = onde está o airdrop
  function center(){var cr=modal.querySelector("[data-bx-crate]:not([hidden])"),sr=scene.getBoundingClientRect();if(!cr||!sr.width)return;
    var r=cr.getBoundingClientRect();if(!r.width)return;scene.style.setProperty("--fx",(r.left+r.width/2-sr.left).toFixed(0)+"px");scene.style.setProperty("--fy",(r.top+r.height*.62-sr.top).toFixed(0)+"px");}
  function fundo(n){n=String(n);if(!BUILD[n])n="0";fxBox.innerHTML="";scene.setAttribute("data-fundo",n);if(fSel.value!==n)fSel.value=n;if(BUILD[n])BUILD[n]();
    try{localStorage.setItem("bh-cs-fundo",n);}catch(e){}requestAnimationFrame(center);}
  var fIni="1";try{fIni=localStorage.getItem("bh-cs-fundo")||"1";}catch(e){}
  fSel.addEventListener("change",function(){fundo(fSel.value);});
  window.addEventListener("resize",function(){if(modal.open)center();});
  var _show=show;show=function(id){_show(id);scene.setAttribute("data-fundo",fSel.value||fIni);if(!fxBox.firstChild&&fIni!=="0")fundo(fIni);requestAnimationFrame(center);};
  // vitrine: clicar num airdrop de baixo mostra em cima o que pode vir e as chances
  root.addEventListener("click",function(e){
    var all=e.target.closest("[data-ad-all]");
    if(all){var hero=all.closest("[data-ad-hero]"),open=!hero.classList.contains("is-all");hero.classList.toggle("is-all",open);
      all.setAttribute("aria-expanded",open?"true":"false");all.textContent=open?"Mostrar só os principais":"Ver todos os itens ("+hero.querySelectorAll(".bh-adh-it").length+")";return;}
    var pk=e.target.closest("[data-ad-pick]");if(!pk)return;var id=pk.getAttribute("data-ad-pick");
    [].forEach.call(root.querySelectorAll("[data-ad-pick]"),function(x){x.setAttribute("aria-pressed",x===pk?"true":"false");});
    [].forEach.call(root.querySelectorAll("[data-ad-hero]"),function(x){x.hidden=x.getAttribute("data-ad-hero")!==id;});
  });
  root.addEventListener("click",function(e){var b=e.target.closest("[data-bx-open]");if(!b)return;show(b.getAttribute("data-bx-open"));if(!modal.open)modal.showModal();});
  go.addEventListener("click",spin);
  modal.addEventListener("click",function(e){if(e.target.closest("[data-bx-close]")){clear();modal.close();}});
  modal.addEventListener("close",clear);
})();
