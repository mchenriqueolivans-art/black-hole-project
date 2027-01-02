/* Sons da interface (dono, 30 Dez 2026): passar o mouse num botão, clicar e trocar de aba. Sem música.
 * Os arquivos ficam em web/sons e só baixam no primeiro uso. window.BHSom.toca("elo-ferro") serve às outras telas.
 * O site tem os próprios arquivos (site-*); os lobbies da Partida Valendo ficam com os deles (dono, 31 Dez 2026). As placas de
 * módulos do jogo ([data-som-lobby]) usam os do lobby, com o clique Tático junto, iguais aos da Partida Valendo.
 * Desligar: botão no rodapé do site; no launcher, no menu do perfil (os dois guardam em localStorage "bh-som"). */
(function(){
  "use strict";
  var ctx=null,sons={},ultimo=0,sobre=null,px=-1,py=-1,passando=null,AC=window.AudioContext||window.webkitAudioContext;
  var ligado=function(){try{return localStorage.getItem("bh-som")!=="0";}catch(e){return true;}};
  // Nos lobbies, passar o mouse e clicar seguem a barrinha de Sons da Partida Valendo (0 a 100).
  var forca=function(){if(!lobby)return 1;try{var v=localStorage.getItem("bh-pv-som-vol");return v!==null&&v!==""?Math.min(100,Math.max(0,Number(v)||0))/100:localStorage.getItem("bh-pv-som")==="0"?0:1;}catch(e){return 1;}};
  function abre(){if(!ctx&&AC)try{ctx=new AC();}catch(e){}return ctx;}
  var lobby=!!document.querySelector("[data-pv-sons]"),DO_SITE=/^(passa|clica|aba)$/;
  var ENDERECO=function(n,doLobby){return n==="tatico"?"/sons/pv-clique.mp3":"/sons/"+(!doLobby&&DO_SITE.test(n)?"site-":"")+n+".wav";};
  function carrega(u){
    if(!sons[u])sons[u]=fetch(u).then(function(r){if(!r.ok)throw 0;return r.arrayBuffer();}).then(function(b){return ctx.decodeAudioData(b);}).catch(function(){delete sons[u];return null;});
    return sons[u];
  }
  function toca(n,doLobby){
    var vol=forca();if(!ligado()||!vol||!abre())return;
    // O navegador só libera som depois do primeiro clique: até lá fica quieto, sem acumular.
    if(ctx.state!=="running")ctx.resume().catch(function(){});
    var pedido=Date.now();
    carrega(ENDERECO(n,lobby||doLobby)).then(function(b){if(!b||ctx.state!=="running"||(n==="passa"&&Date.now()-pedido>250))return;var s=ctx.createBufferSource(),g=ctx.createGain();g.gain.value=vol;s.buffer=b;s.connect(g);g.connect(ctx.destination);
      if(n==="passa"){if(passando)try{passando.stop();}catch(e){}passando=s;}
      s.start();});
  }
  var BOTAO="a[href],button,summary,[role=button],[role=tab],select,input[type=submit],input[type=button],label:has(input[type=checkbox],input[type=radio])";
  var ABA="nav a,nav summary,[role=tab],[aria-current]";
  var acha=function(e){var b=e.target&&e.target.closest?e.target.closest(BOTAO):null;return b&&!b.disabled&&b.getAttribute("aria-disabled")!=="true"?b:null;};
  var lob=function(b){return !!b.closest("[data-som-lobby]");};
  document.addEventListener("pointerover",function(e){
    if(e.pointerType&&e.pointerType!=="mouse"||!document.hasFocus())return;   // outro programa na frente: passar o mouse por cima fica mudo
    // Soa toda vez que o mouse entra no botão (dono, 1 Jan 2027). Andar dentro do mesmo botão não repete, e a tela que se
    // atualiza embaixo do mouse parado também não.
    var b=acha(e),parado=e.clientX===px&&e.clientY===py;px=e.clientX;py=e.clientY;
    if(b===sobre)return;
    sobre=b;if(!b||parado)return;
    var agora=Date.now();if(agora-ultimo<60)return;ultimo=agora;toca("passa",lob(b));
  },{passive:true});
  document.addEventListener("pointerdown",function(e){if(e.button)return;var b=acha(e);if(b)toca(!lobby&&!lob(b)&&b.matches(ABA)?"aba":"clica",lob(b));},{passive:true});
  // Placa de módulo: o clique termina de soar antes de trocar de página (a troca cortava o som no meio).
  document.addEventListener("click",function(e){
    var a=e.target&&e.target.closest?e.target.closest("[data-som-lobby] a[href]"):null;
    if(!a||e.defaultPrevented||e.button||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||a.target||!ligado()||!ctx||ctx.state!=="running")return;
    e.preventDefault();toca("tatico",true);setTimeout(function(){location.href=a.href;},130);
  });
  if(document.querySelector("[data-som-lobby]"))document.addEventListener("pointermove",function(){if(ligado()&&abre())["/sons/passa.wav","/sons/clica.wav","/sons/pv-clique.mp3"].forEach(carrega);},{once:true,passive:true});
  window.BHSom={toca:toca};
  // Botão do rodapé. Dentro do launcher quem manda é o menu do perfil dele.
  Array.prototype.forEach.call(document.querySelectorAll("[data-bh-som]"),function(b){
    if(window.chrome&&window.chrome.webview)return;
    var pinta=function(){b.textContent=ligado()?"Desligar sons":"Ligar sons";};
    b.hidden=!AC;pinta();
    b.addEventListener("click",function(){try{localStorage.setItem("bh-som",ligado()?"0":"1");}catch(e){}pinta();toca("aba");});
  });
})();
