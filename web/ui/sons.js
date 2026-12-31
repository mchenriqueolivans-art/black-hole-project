/* Sons da interface (dono, 30 Dez 2026): passar o mouse num botão, clicar e trocar de aba. Sem música.
 * Os arquivos ficam em web/sons e só baixam no primeiro uso. window.BHSom.toca("elo-ferro") serve às outras telas.
 * Desligar: botão no rodapé do site; no launcher, no menu do perfil (os dois guardam em localStorage "bh-som"). */
(function(){
  "use strict";
  var ctx=null,sons={},ultimo=0,tocou=new WeakMap(),passando=null,AC=window.AudioContext||window.webkitAudioContext;
  var ligado=function(){try{return localStorage.getItem("bh-som")!=="0";}catch(e){return true;}};
  function abre(){if(!ctx&&AC)try{ctx=new AC();}catch(e){}return ctx;}
  function carrega(n){
    if(!sons[n])sons[n]=fetch("/sons/"+n+".wav").then(function(r){if(!r.ok)throw 0;return r.arrayBuffer();}).then(function(b){return ctx.decodeAudioData(b);}).catch(function(){delete sons[n];return null;});
    return sons[n];
  }
  function toca(n){
    if(!ligado()||!abre())return;
    // O navegador só libera som depois do primeiro clique: até lá fica quieto, sem acumular.
    if(ctx.state!=="running")ctx.resume().catch(function(){});
    var pedido=Date.now();
    carrega(n).then(function(b){if(!b||ctx.state!=="running"||(n==="passa"&&Date.now()-pedido>250))return;var s=ctx.createBufferSource();s.buffer=b;s.connect(ctx.destination);
      if(n==="passa"){if(passando)try{passando.stop();}catch(e){}passando=s;}
      s.start();});
  }
  var BOTAO="a[href],button,summary,[role=button],[role=tab],select,input[type=submit],input[type=button],label:has(input[type=checkbox],input[type=radio])";
  var ABA="nav a,nav summary,[role=tab],[aria-current]";
  var acha=function(e){var b=e.target&&e.target.closest?e.target.closest(BOTAO):null;return b&&!b.disabled&&b.getAttribute("aria-disabled")!=="true"?b:null;};
  document.addEventListener("pointerover",function(e){
    if(e.pointerType&&e.pointerType!=="mouse")return;
    // Cada botão soa uma vez e fica quieto por 4 s: vai e vem do mouse não repete o som (dono, 31 Dez 2026).
    var b=acha(e),agora=Date.now();if(!b)return;
    var antes=tocou.get(b)||0;tocou.set(b,agora);
    if(agora-antes<4000||agora-ultimo<120)return;ultimo=agora;toca("passa");
  },{passive:true});
  document.addEventListener("pointerdown",function(e){if(e.button)return;var b=acha(e);if(b)toca(b.matches(ABA)?"aba":"clica");},{passive:true});
  window.BHSom={toca:toca};
  // Botão do rodapé. Dentro do launcher quem manda é o menu do perfil dele.
  Array.prototype.forEach.call(document.querySelectorAll("[data-bh-som]"),function(b){
    if(window.chrome&&window.chrome.webview)return;
    var pinta=function(){b.textContent=ligado()?"Desligar sons":"Ligar sons";};
    b.hidden=!AC;pinta();
    b.addEventListener("click",function(){try{localStorage.setItem("bh-som",ligado()?"0":"1");}catch(e){}pinta();toca("aba");});
  });
})();
