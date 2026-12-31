/* Página do Pix da carteira (29 Dez 2026): copiar o código, contar o tempo e confirmar sozinha. */
(function(){
  "use strict";
  var box=document.querySelector("[data-pix]");
  if(!box)return;
  var q=function(s){return box.querySelector(s);};
  var estado=box.getAttribute("data-pix-estado"),ate=Number(box.getAttribute("data-pix-ate"))||0,volta=box.getAttribute("data-pix-volta")||"/";
  var copiar=q("[data-pix-copiar]"),codigo=q("[data-pix-codigo]"),aviso=q("[data-pix-aviso]"),tempo=q("[data-pix-tempo]");

  if(copiar)copiar.addEventListener("click",function(){
    var ok=function(){copiar.textContent="Código copiado";setTimeout(function(){copiar.textContent="Copiar código";},2500);};
    var manual=function(){codigo.focus();codigo.select();try{if(document.execCommand("copy"))ok();}catch(e){}};
    if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(codigo.value).then(ok,manual);else manual();
  });
  function tela(titulo,texto){q("[data-pix-titulo]").textContent=titulo;q("[data-pix-sub]").textContent=texto;q("[data-pix-pagar]").textContent="";}
  function mudou(novo){
    if(novo===estado)return;
    estado=novo;box.setAttribute("data-pix-estado",novo);
    if(novo==="pago"){tela("Pix recebido","Pronto, seu pagamento caiu.");setTimeout(function(){location.replace(volta);},1800);}
    else if(novo==="analise")tela("Pix em análise","Recebemos o seu Pix e a equipe está conferindo.");
    else if(novo==="vencido")tela("Pix vencido","Não pague este código. Se você já pagou, espere: esta tela confirma sozinha.");
    else if(novo==="cancelado")tela("Pix cancelado","Este pagamento não vale mais.");
  }
  function relogio(){
    if(!tempo||estado!=="aberto")return;
    var s=Math.max(0,Math.round((ate-Date.now())/1000));
    tempo.textContent=String(Math.floor(s/60)).padStart(2,"0")+":"+String(s%60).padStart(2,"0");
  }
  relogio();setInterval(relogio,1000);
  function perguntar(){
    if(estado!=="aberto"&&estado!=="vencido")return;
    // Quem pagou no último segundo ainda é confirmado: segue perguntando por 10 minutos depois de vencer.
    if(ate&&Date.now()>ate+600000)return;
    fetch("/carteira/pix/"+box.getAttribute("data-pix")+"/status",{credentials:"same-origin",headers:{Accept:"application/json"}})
      .then(function(r){if(!r.ok)throw new Error();return r.json();})
      .then(function(j){if(aviso)aviso.textContent="Esperando o pagamento. Confirma sozinho.";if(j&&j.estado)mudou(j.estado);})
      .catch(function(){if(aviso)aviso.textContent="Sem internet agora. Tentando de novo.";})
      .then(function(){setTimeout(perguntar,document.hidden?15000:5000);});
  }
  setTimeout(perguntar,5000);
  document.addEventListener("visibilitychange",function(){if(!document.hidden)relogio();});
})();
