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

/* Histórico de convidados (filtro), mensagem pronta para Discord/Instagram e QR do convite. */
(function(){
  "use strict";
  var root=document.querySelector("[data-aff]");
  if(!root)return;
  var chips=root.querySelectorAll("[data-aff-filter]");
  [].forEach.call(chips,function(chip){
    chip.addEventListener("click",function(){
      var f=chip.getAttribute("data-aff-filter");
      [].forEach.call(chips,function(c){var on=c===chip;c.classList.toggle("is-on",on);c.setAttribute("aria-pressed",on?"true":"false");});
      [].forEach.call(root.querySelectorAll("[data-aff-guest]"),function(row){row.hidden=!(f==="todos"||row.getAttribute("data-aff-guest")===f);});
    });
  });
  var text=root.querySelector("[data-aff-text]"),input=root.querySelector("[data-aff-link]");
  function message(){
    var t=text?text.value:"";
    if(input&&t.indexOf(input.value)<0){t=t.replace(/\S*\/c\/[A-Z0-9]+/,input.value);}
    return t;
  }
  [].forEach.call(root.querySelectorAll("[data-aff-msg]"),function(btn){
    btn.addEventListener("click",function(){
      var label=btn.querySelector("span"),old=label?label.textContent:"";
      function done(t){if(label){label.textContent=t;setTimeout(function(){label.textContent=old;},2000);}}
      var msg=message();
      try{
        if(navigator.clipboard&&window.isSecureContext)navigator.clipboard.writeText(msg).then(function(){done("Mensagem copiada!");},function(){done("Não deu para copiar");});
        else{var ta=document.createElement("textarea");ta.value=msg;ta.setAttribute("readonly","");ta.className="bh-visually-hidden";document.body.appendChild(ta);ta.select();var ok=document.execCommand("copy");ta.remove();done(ok?"Mensagem copiada!":"Não deu para copiar");}
      }catch(e){done("Não deu para copiar");}
    });
  });
  var qr=root.querySelector("[data-aff-qr]");
  var open=root.querySelector('[data-bh-open="aff-qr"]');
  if(qr&&open)open.addEventListener("click",function(){if(!qr.getAttribute("src"))qr.setAttribute("src",qr.getAttribute("data-src"));});
})();
