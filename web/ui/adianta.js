/* Troca de abas mais rápida (dono, 30 Dez 2026): pede as próximas abas antes do toque. Ver src/adianta.js. */
(function(){
  "use strict";
  var ABAS=["/","/campeonatos","/loja","/ranking"],VALE=50000,pedido={},baixado={};
  var rede=navigator.connection||{},poupa=rede.saveData||/2g/.test(rede.effectiveType||"");
  function pede(p){
    if(poupa||p===location.pathname+location.search||Date.now()-(pedido[p]||0)<(p==="/minha-conta"?4000:VALE))return Promise.resolve();
    pedido[p]=Date.now();
    return fetch(p,{credentials:"same-origin",redirect:"error",headers:{"X-BH-Adiantar":"1"}}).then(function(r){return r.text();}).then(arquivos).catch(function(){});
  }
  // Folhas, scripts e placas que a próxima aba usa e esta ainda não tem: ficam no aparelho para sempre (endereço com ?v).
  document.querySelectorAll('link[rel="stylesheet"],script[src]').forEach(function(e){baixado[e.getAttribute("href")||e.getAttribute("src")]=1;});
  function arquivos(html){
    (html.match(/\/[\w\/.-]+\.(?:css|js)\?v=\w+|\/images\/jogo-[\w-]+-(?:destaque|faixa)\.webp\?v=\w+/g)||[]).forEach(function(u){
      if(baixado[u])return;baixado[u]=1;
      if(/webp/.test(u))new Image().src=u;else fetch(u,{credentials:"same-origin",priority:"low"}).then(function(r){return r.text();}).catch(function(){});
    });
  }
  function aba(e){var a=e.target.closest&&e.target.closest("a[href]");return a&&a.origin===location.origin&&!a.target?a.pathname+a.search:"";}
  function pode(p,toque){return ABAS.indexOf(p)>=0||(toque&&p==="/minha-conta");}
  // Encostou o dedo ou passou o mouse numa aba: já pede.
  ["pointerdown","mouseover"].forEach(function(t){document.addEventListener(t,function(e){var p=aba(e);if(p&&pode(p,t==="pointerdown"))pede(p);},{passive:true,capture:true});});
  // Celular: com a página parada, deixa as outras abas da barra prontas e renova enquanto a tela estiver aberta.
  var barra=document.querySelector(".bh-barra");
  if(barra&&barra.offsetWidth){
    var prepara=function(){if(document.visibilityState==="visible")ABAS.reduce(function(f,p){return f.then(function(){return pede(p);});},Promise.resolve());};
    var voltas=0,todas=function(){prepara();if(++voltas<6)setTimeout(todas,VALE+2000);};
    // O ranking gravou outro jogo: as cópias antigas não valem mais, pede de novo.
    document.addEventListener("bh:renova",function(){pedido={};prepara();});
    window.addEventListener("load",function(){setTimeout(todas,700);});
    // O toque acende a aba na hora, sem esperar a página nova.
    barra.addEventListener("click",function(e){
      var a=e.target.closest("a");if(!a||e.defaultPrevented||e.button||e.metaKey||e.ctrlKey||e.shiftKey)return;
      var on=barra.querySelector("[aria-current]");if(on)on.removeAttribute("aria-current");a.setAttribute("aria-current","page");
    });
  }
  // Voltar não mostra uma cópia antiga (a conta pode ter mudado): recarrega, como já era.
  window.addEventListener("pageshow",function(e){if(e.persisted)location.reload();});
})();
