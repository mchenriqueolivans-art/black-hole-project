/*
 * BLACK HOLE — aba Afiliados (/afiliados): olhinho que esconde o saldo (lembrado neste
 * navegador), copiar o link de convite e a largura das barras de nível (o CSP do site não
 * deixa style="" no HTML, então a largura vem daqui).
 */
(function(){
  "use strict";
  var root=document.querySelector("[data-aff]");
  if(!root)return;
  var KEY="bh-aff-hide-money";
  var eye=root.querySelector("[data-aff-eye]");
  function apply(hidden){
    root.classList.toggle("is-money-hidden",hidden);
    if(eye){
      eye.setAttribute("aria-pressed",hidden?"true":"false");
      var label=hidden?"Mostrar saldo":"Esconder saldo";
      eye.setAttribute("aria-label",label);eye.title=label;
    }
  }
  var hidden=false;
  try{hidden=localStorage.getItem(KEY)==="1";}catch(e){}
  apply(hidden);
  if(eye)eye.addEventListener("click",function(){
    hidden=!hidden;apply(hidden);
    try{localStorage.setItem(KEY,hidden?"1":"0");}catch(e){}
  });

  [].forEach.call(root.querySelectorAll("[data-pct]"),function(bar){
    var pct=Math.max(0,Math.min(100,Number(bar.getAttribute("data-pct"))||0));
    bar.style.width=pct+"%";
  });

  var copy=root.querySelector("[data-aff-copy]"),input=root.querySelector("[data-aff-link]");
  // Sem PUBLIC_BASE_URL (teste local), o servidor manda só "/c/CODIGO": completa com o endereço aberto.
  if(input&&input.value.charAt(0)==="/")input.value=location.origin+input.value;
  if(copy&&input)copy.addEventListener("click",function(){
    var label=copy.querySelector("span");
    function done(text){if(label){label.textContent=text;setTimeout(function(){label.textContent="Copiar";},1800);}}
    function manual(){input.focus();input.select();done("Use Ctrl+C");}
    try{
      if(navigator.clipboard&&window.isSecureContext)navigator.clipboard.writeText(input.value).then(function(){done("Copiado!");},manual);
      else{input.focus();input.select();if(document.execCommand("copy"))done("Copiado!");else manual();}
    }catch(e){manual();}
  });
})();
