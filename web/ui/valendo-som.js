/* Sons da Partida Valendo, escolhidos pelo dono (30 Dez 2026): clique Tático, partida encontrada Futurista, partida
   começando Sinos (contagem 3, 2, 1) e a música de fundo Clima de LoL a 40%. Os arquivos ficam em web/sons e o endereço
   vem da página ([data-pv-sons]). Os ícones de música e de som abrem uma barrinha de volume de 0 a 100 (dono, 1 Jan 2027);
   0 é mudo. A música começa em 40, o volume que ele escolheu, e os sons em 100. Tudo fica lembrado aqui. */
(function(){
  "use strict";
  // v = volume de 0 a 100; antes = o último acima de 0, para o botão de ligar de novo. Quem já tinha desligado continua em 0.
  var tipo=function(k,padrao){
    var t={k:k,v:padrao,antes:padrao};
    try{var n=localStorage.getItem(k+"-vol");if(n!==null&&n!==""&&Number(n)>=0&&Number(n)<=100)t.v=Math.round(Number(n));else if(localStorage.getItem(k)==="0")t.v=0;}catch(e){}
    if(t.v)t.antes=t.v;return t;
  };
  var ONDE="bh-pv-musica-onde",som=tipo("bh-pv-som",100),mus=tipo("bh-pv-musica",40);
  var ac=null,saida=null,prontos={},de=document.querySelector("[data-pv-sons]"),AC=window.AudioContext||window.webkitAudioContext,OAC=window.OfflineAudioContext||window.webkitOfflineAudioContext;
  /** Baixa e deixa pronto (uma vez). Se falhar, tenta de novo na próxima. */
  function pega(nome){
    if(!prontos[nome])prontos[nome]=fetch(de.getAttribute("data-"+nome)).then(function(r){if(!r.ok)throw 0;return r.arrayBuffer();})
      .then(function(b){return new OAC(nome==="fundo"?2:1,1,44100).decodeAudioData(b);}).catch(function(){prontos[nome]=null;return null;});
    return prontos[nome];
  }
  function abre(){if(!ac&&de&&AC&&OAC)try{ac=new AC();}catch(e){}return ac;}
  /** Toca. longe=true (aba escondida) repete para dar tempo de voltar. pronto(tocou) avisa quando o som começou, ou que
   *  não vai tocar (mudo, navegador sem permissão, internet lenta): quem espera por ele nunca fica preso. */
  function toca(nome,longe,pronto){
    var fim=false,diz=function(ok){if(fim)return false;fim=true;if(pronto)pronto(ok);return true;};
    if(!som.v||!abre()){diz(false);return;}
    var c=ac;setTimeout(function(){diz(false);},pronto?800:1500);
    Promise.all([pega(nome),c.state==="running"?0:c.resume()]).then(function(r){
      if(!r[0]||!som.v){diz(false);return;}
      if(!diz(true))return;   // demorou demais: fora de hora é pior que sem som
      if(!saida){saida=c.createGain();saida.gain.value=som.v/100;saida.connect(c.destination);}
      var b=r[0],i,vezes=longe?(nome==="achou"?3:2):1,s;
      for(i=0;i<vezes;i++){s=c.createBufferSource();s.buffer=b;s.connect(saida);s.start(c.currentTime+i*(b.duration+.4));}
      if(nome!=="clique"){calma=c.currentTime+b.duration*.8;nivel();}
    },function(){diz(false);});
  }
  /* Música de fundo. O arquivo tem 0,1 s de sobra de cada lado, então a volta (17,5 s) nunca passa pela borda do mp3.
   * Só com o site na tela: minimizou, trocou de aba ou abriu outro programa (o jogo) na frente, pausa; voltou, continua de onde
   * parou (dono, 1 Jan 2027). Os avisos de partida encontrada e de partida começando tocam mesmo de fora: servem para chamar. */
  var INI=.1,VOLTA=17.5,CHEIO=.865,fd=null,calma=0;   // CHEIO: volume 100; em 40 dá o .346 que ele escolheu
  // Com mouse, a janela sem foco conta como fora da tela: com o jogo por cima, o navegador nem sempre diz que a aba sumiu.
  var MOUSE=window.matchMedia&&matchMedia("(hover:hover) and (pointer:fine)").matches,longe=function(){return document.hidden||(MOUSE&&!document.hasFocus());};
  function nivel(rapido){
    if(!fd||!fd.g)return;
    var t=ac.currentTime,g=fd.g.gain,VOL=CHEIO*mus.v/100;g.cancelScheduledValues(t);g.setTargetAtTime(t<calma?VOL*.3:VOL,t,t<calma?.08:rapido===true?.04:.6);if(t<calma)g.setTargetAtTime(VOL,calma,.6);
  }
  function musica(){
    if(!mus.v||fd||longe()||!abre())return;
    var c=ac,eu=fd={},onde=0;
    try{onde=Number(sessionStorage.getItem(ONDE))%VOLTA||0;}catch(e){}
    Promise.all([pega("fundo"),c.state==="running"?0:c.resume()]).then(function(r){
      if(fd!==eu)return;
      if(!r[0]){fd=null;return;}
      var s=c.createBufferSource(),g=c.createGain();s.buffer=r[0];s.loop=true;s.loopStart=INI;s.loopEnd=INI+VOLTA;g.gain.value=0;s.connect(g);g.connect(c.destination);s.start(0,INI+onde);
      eu.s=s;eu.g=g;eu.t0=c.currentTime-onde;nivel();
    },function(){if(fd===eu)fd=null;});
  }
  function guarda(){if(fd&&fd.s)try{sessionStorage.setItem(ONDE,String((ac.currentTime-fd.t0)%VOLTA));}catch(e){}}
  function semMusica(){
    if(!fd)return;guarda();
    var v=fd;fd=null;if(!v.s)return;
    v.g.gain.cancelScheduledValues(ac.currentTime);v.g.gain.setTargetAtTime(0,ac.currentTime,.12);v.s.stop(ac.currentTime+.8);
  }
  function pinta(){
    [["[data-pv-som]",som,"Sons"],["[data-pv-mus]",mus,"Música"]].forEach(function(x){
      [].forEach.call(document.querySelectorAll(x[0]),function(b){var t=x[2]+": volume "+x[1].v;b.setAttribute("aria-haspopup","true");b.removeAttribute("aria-pressed");b.setAttribute("aria-label",t);b.title=t;b.classList.toggle("is-off",!x[1].v);});});
  }
  /* A barrinha. Fica fora da tela da partida (no body), então a atualização automática não a fecha no meio do ajuste. */
  var caixa=null,dono=null,atual=null;
  function el(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e;}
  function volume(t,v){
    t.v=Math.min(100,Math.max(0,Math.round(v)));if(t.v)t.antes=t.v;
    try{localStorage.setItem(t.k+"-vol",String(t.v));localStorage.setItem(t.k,t.v?"1":"0");}catch(e){}
    if(t===som){if(saida)saida.gain.value=t.v/100;}
    else if(!t.v)semMusica();else if(fd)nivel(true);else musica();
    pinta();mostra();
  }
  function mostra(){
    if(!caixa||!atual)return;
    caixa.barra.value=atual.v;caixa.barra.style.setProperty("--v",atual.v+"%");caixa.barra.setAttribute("aria-valuetext",atual.v?String(atual.v):"mudo");caixa.num.textContent=atual.v;
    caixa.liga.textContent=atual.v?"Deixar mudo":"Ligar de novo";
  }
  function lugar(){
    if(!caixa||caixa.hidden)return;
    var b=dono&&dono.isConnected?dono:document.querySelector(atual===som?"[data-pv-som]":"[data-pv-mus]");if(!b){fecha();return;}
    dono=b;var r=b.getBoundingClientRect(),w=caixa.offsetWidth;caixa.style.top=(r.bottom+10)+"px";caixa.style.left=Math.max(12,Math.min(r.right-w,document.documentElement.clientWidth-w-12))+"px";
  }
  function fecha(volta){if(!caixa||caixa.hidden)return;caixa.hidden=true;if(dono){dono.setAttribute("aria-expanded","false");if(volta&&dono.isConnected)dono.focus({preventScroll:true});}dono=atual=null;}
  function abreCaixa(b,t){
    if(caixa&&!caixa.hidden&&atual===t){fecha();return;}
    fecha();
    if(!caixa){
      caixa=el("div","bh-vol");caixa.hidden=true;caixa.setAttribute("role","group");
      var topo=el("p");caixa.nome=topo.appendChild(el("b"));caixa.num=topo.appendChild(el("output"));caixa.appendChild(topo);
      caixa.barra=caixa.appendChild(el("input"));caixa.barra.type="range";caixa.barra.min=0;caixa.barra.max=100;caixa.barra.step=1;
      caixa.liga=caixa.appendChild(el("button"));caixa.liga.type="button";
      caixa.barra.addEventListener("input",function(){volume(atual,Number(caixa.barra.value));});
      caixa.barra.addEventListener("change",function(){if(atual===som)toca("clique");});   // ouve como ficou
      caixa.liga.addEventListener("click",function(){volume(atual,atual.v?0:atual.antes);});
      document.body.appendChild(caixa);
    }
    atual=t;dono=b;caixa.nome.textContent=t===som?"Sons":"Música";caixa.setAttribute("aria-label",t===som?"Volume dos sons":"Volume da música");caixa.barra.setAttribute("aria-label",t===som?"Volume dos sons":"Volume da música");
    caixa.hidden=false;b.setAttribute("aria-expanded","true");mostra();lugar();caixa.barra.focus({preventScroll:true});
  }
  document.addEventListener("pointerdown",function(e){if(caixa&&!caixa.hidden&&!caixa.contains(e.target)&&!(e.target.closest&&e.target.closest("[data-pv-som],[data-pv-mus]")))fecha();},true);
  // Esc fecha a barrinha e mais nada: sem isto ele também voltaria a página.
  window.addEventListener("keydown",function(e){if(e.key==="Escape"&&caixa&&!caixa.hidden){e.preventDefault();e.stopImmediatePropagation();fecha(true);}},true);
  window.addEventListener("resize",lugar);window.addEventListener("scroll",lugar,{passive:true});document.addEventListener("bh:tela",function(){fecha();});
  // O navegador só libera som depois que a pessoa mexe na página: a música espera o primeiro toque.
  ["pointerup","keydown"].forEach(function(n){document.addEventListener(n,function(e){if(!e.isTrusted||!mus.v)return;musica();if(ac&&ac.state==="suspended")ac.resume();},true);});
  // Clique em qualquer coisa clicável das telas da Partida Valendo.
  document.addEventListener("click",function(e){
    if(!e.isTrusted)return;
    var a=e.target&&e.target.closest?e.target.closest("button,a[href],summary,label.bh-cs-opt"):null;if(!a||a.disabled)return;
    if(a.hasAttribute("data-pv-som"))abreCaixa(a,som);
    if(a.hasAttribute("data-pv-mus"))abreCaixa(a,mus);
    toca("clique");
  },true);
  var olha=function(){if(longe())semMusica();else musica();};
  document.addEventListener("visibilitychange",olha);window.addEventListener("focus",olha);
  window.addEventListener("blur",function(){setTimeout(olha,0);});   // clicar num quadro dentro da página também dá blur, mas o foco continua aqui
  window.addEventListener("pagehide",guarda);
  window.BHSom={toca:toca,pinta:pinta};
  pinta();
  if(som.v&&de&&AC&&OAC)["clique","achou","comeca"].forEach(pega);
  musica();
})();
