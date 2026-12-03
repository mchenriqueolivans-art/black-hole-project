/* Chave de mata-mata: a organização clica no time que venceu para avançar (2026-12-01). */
(function(){
  "use strict";
  var root=document.querySelector(".bh-ch[data-tournament]");
  var csrfMeta=document.querySelector('meta[name="bh-csrf"]');
  if(!root||!csrfMeta)return;
  var tid=root.getAttribute("data-tournament");
  function pick(node){
    var name=(node.querySelector("b")||{}).textContent||"este time";
    var ask=window.BHUI&&window.BHUI.confirm?window.BHUI.confirm("Marcar "+name+" como vencedor deste jogo?",{title:"Vencedor do jogo",ok:"Sim, venceu",danger:false}):Promise.resolve(window.confirm("Marcar "+name+" como vencedor deste jogo?"));
    ask.then(function(yes){if(yes)send(node);});
  }
  function send(node){
    fetch("/api/torneios/"+tid+"/chave",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json","Accept":"application/json","X-CSRF-Token":csrfMeta.getAttribute("content")},
      body:JSON.stringify({rodada:Number(node.getAttribute("data-round")),jogo:Number(node.getAttribute("data-slot")),vencedor:Number(node.getAttribute("data-pick"))})})
      .then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error(j.message);return j;});})
      .then(function(){location.reload();}).catch(function(e){window.alert(e.message||"Não foi possível salvar.");});
  }
  root.addEventListener("click",function(ev){var n=ev.target.closest("[data-pick]");if(n)pick(n);});
  root.addEventListener("keydown",function(ev){var n=ev.target.closest&&ev.target.closest("[data-pick]");if(n&&(ev.key==="Enter"||ev.key===" ")){ev.preventDefault();pick(n);}});
})();
