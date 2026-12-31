/* Sons da Partida Valendo, escolhidos pelo dono (30 Dez 2026): clique Tático, partida encontrada Futurista, partida
   começando Sinos (contagem 3, 2, 1) e a música de fundo Clima de LoL a 40%. Os arquivos ficam em web/sons e o endereço
   vem da página ([data-pv-sons]). Um botão desliga a música e outro os sons; os dois ficam lembrados aqui. */
(function(){
  "use strict";
  var lido=function(k){try{return localStorage.getItem(k)!=="0";}catch(e){return true;}},grava=function(k,v){try{localStorage.setItem(k,v?"1":"0");}catch(e){}};
  var SOM="bh-pv-som",MUS="bh-pv-musica",ONDE="bh-pv-musica-onde",som=lido(SOM),mus=lido(MUS);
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
    if(!som||!abre()){diz(false);return;}
    var c=ac;setTimeout(function(){diz(false);},pronto?800:1500);
    Promise.all([pega(nome),c.state==="running"?0:c.resume()]).then(function(r){
      if(!r[0]||!som){diz(false);return;}
      if(!diz(true))return;   // demorou demais: fora de hora é pior que sem som
      if(!saida){saida=c.createGain();saida.connect(c.destination);}
      var b=r[0],i,vezes=longe?(nome==="achou"?3:2):1,s;
      for(i=0;i<vezes;i++){s=c.createBufferSource();s.buffer=b;s.connect(saida);s.start(c.currentTime+i*(b.duration+.4));}
      if(nome!=="clique"){calma=c.currentTime+b.duration*.8;nivel();}
    },function(){diz(false);});
  }
  /* Música de fundo. O arquivo tem 0,1 s de sobra de cada lado, então a volta (17,5 s) nunca passa pela borda do mp3.
   * Só com a aba na frente; continua de onde parou ao trocar de página e abaixa enquanto toca um aviso. */
  var INI=.1,VOLTA=17.5,VOL=.346,fd=null,calma=0;
  function nivel(){
    if(!fd||!fd.g)return;
    var t=ac.currentTime,g=fd.g.gain;g.cancelScheduledValues(t);g.setTargetAtTime(t<calma?VOL*.3:VOL,t,t<calma?.08:.6);if(t<calma)g.setTargetAtTime(VOL,calma,.6);
  }
  function musica(){
    if(!mus||fd||document.hidden||!abre())return;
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
    [["[data-pv-som]",som,"Sons ligados","Sons desligados"],["[data-pv-mus]",mus,"Música ligada","Música desligada"]].forEach(function(x){
      [].forEach.call(document.querySelectorAll(x[0]),function(b){var t=x[1]?x[2]:x[3];b.setAttribute("aria-pressed",String(x[1]));b.setAttribute("aria-label",t);b.title=t;b.classList.toggle("is-off",!x[1]);});});
  }
  // O navegador só libera som depois que a pessoa mexe na página: a música espera o primeiro toque.
  ["pointerup","keydown"].forEach(function(n){document.addEventListener(n,function(e){if(!e.isTrusted||!mus)return;musica();if(ac&&ac.state==="suspended")ac.resume();},true);});
  // Clique em qualquer coisa clicável das telas da Partida Valendo.
  document.addEventListener("click",function(e){
    if(!e.isTrusted)return;
    var a=e.target&&e.target.closest?e.target.closest("button,a[href],summary,label.bh-cs-opt"):null;if(!a||a.disabled)return;
    if(a.hasAttribute("data-pv-som")){som=!som;grava(SOM,som);pinta();if(!som&&saida){saida.disconnect();saida=null;}}   // cala na hora
    if(a.hasAttribute("data-pv-mus")){mus=!mus;grava(MUS,mus);pinta();if(mus)musica();else semMusica();}
    toca("clique");
  },true);
  document.addEventListener("visibilitychange",function(){if(document.hidden)semMusica();else musica();});
  window.addEventListener("pagehide",guarda);
  window.BHSom={toca:toca,pinta:pinta};
  pinta();
  if(som&&de&&AC&&OAC)["clique","achou","comeca"].forEach(pega);
  musica();
})();
