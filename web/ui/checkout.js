/*
 * BLACK HOLE — checkout (/loja/checkout). Troca a forma de pagamento: Carteira manda para /loja/carteira, Pix (quando o
 * Mercado Pago estiver ligado) para /loja/comprar. Sem JS fica a carteira, que já vem marcada.
 */
(function(){
  "use strict";
  var root=document.querySelector("[data-co]");
  if(!root)return;
  var form=document.getElementById("bh-co-pay");
  var btn=root.querySelector("[data-co-submit]"),label=root.querySelector("[data-co-label]");
  if(!form||!btn)return;
  // O rótulo e a trava da carteira vêm do servidor (o Pix pode ser o padrão ao abrir).
  var walletLabel=btn.getAttribute("data-wallet-label")||(label?label.textContent:""),walletOff=btn.hasAttribute("data-wallet-off");
  [].forEach.call(root.querySelectorAll('input[name="metodo"]'),function(r){
    r.addEventListener("change",function(){
      [].forEach.call(root.querySelectorAll(".bh-co-method"),function(m){m.classList.toggle("is-on",m.contains(r));});
      var lack=root.querySelector(".bh-co-lack"),cpf=root.querySelector("[data-co-cpf]"),cpfIn=cpf&&cpf.querySelector("input");
      if(cpf){cpf.hidden=r.value!=="cartao-asaas";if(cpfIn)cpfIn.required=r.value==="cartao-asaas";}
      if(r.value==="pix"||r.value==="cartao"||r.value==="cartao-asaas"||r.value==="cartao-stripe"){
        form.action="/loja/comprar";btn.disabled=false;
        if(label)label.textContent=r.value==="cartao-asaas"?"Continuar no Asaas":r.value==="cartao-stripe"?"Continue to Stripe":"Continuar no Mercado Pago";
        if(lack)lack.hidden=true;
      }else{
        form.action="/loja/carteira";btn.disabled=walletOff;
        if(label)label.textContent=walletLabel;
        if(lack)lack.hidden=false;
      }
    });
  });
  // Chave Brasil x International (dono, 2026-12-19): troca na hora, sem recarregar; sem JS os links recarregam a p\u00e1gina.
  [].forEach.call(root.querySelectorAll("[data-co-go]"),function(a){
    a.addEventListener("click",function(e){
      e.preventDefault();var go=a.getAttribute("data-co-go");
      [].forEach.call(root.querySelectorAll("[data-co-go]"),function(o){if(o===a)o.setAttribute("aria-current","true");else o.removeAttribute("aria-current");});
      [].forEach.call(root.querySelectorAll("[data-co-region]"),function(g){g.hidden=g.getAttribute("data-co-region")!==go;});
      var reg=root.querySelector("[data-co-reg]");if(reg)reg.value=go;
      var box=root.querySelector('.bh-ct-methods[data-co-region="'+go+'"]'),pick=box&&(box.querySelector("input:checked")||box.querySelector('input[value="pix"]:not([disabled])')||box.querySelector("input:not([disabled])"));
      if(pick){pick.checked=true;pick.dispatchEvent(new Event("change"));}
      try{var url=new URL(location.href);url.searchParams.set("regiao",go);history.replaceState(null,"",url);}catch(_){}
    });
  });
  // Passo a passo (dono, 2026-12-19): 1 Plano, 2 Pagamento, 3 Resumo. Um passo por vez, sem recarregar.
  var steps=root.querySelectorAll("[data-co-step]");
  if(steps.length){
    root.classList.add("is-steps");
    [].forEach.call(root.querySelectorAll(".bh-dp-steps,.bh-dp-nav,.bh-dp-paywith"),function(el){el.hidden=false;});
    var payWith=root.querySelector("[data-co-paywith]");
    var show=function(n,scroll){
      n=Math.min(3,Math.max(1,Number(n)||1));
      [].forEach.call(steps,function(p){p.classList.toggle("is-active",Number(p.getAttribute("data-co-step"))===n);});
      [].forEach.call(root.querySelectorAll("[data-co-mark]"),function(m){var k=Number(m.getAttribute("data-co-mark"));m.classList.toggle("is-on",k===n);m.classList.toggle("is-done",k<n);});
      if(payWith){var on=root.querySelector(".bh-ct-methods:not([hidden]) input:checked"),lab=on&&on.closest(".bh-co-method"),b=lab&&lab.querySelector("b");payWith.textContent=b?b.textContent:"\u2014";}
      try{var url=new URL(location.href);url.searchParams.set("passo",String(n));history.replaceState(null,"",url);}catch(_){}
      if(scroll)window.scrollTo(0,0);
    };
    [].forEach.call(root.querySelectorAll("[data-co-to]"),function(b){b.addEventListener("click",function(){show(b.getAttribute("data-co-to"),true);});});
    var first=1;try{first=new URL(location.href).searchParams.get("passo")||1;}catch(_){}
    show(first,false);
  }
  // CPF do cartão Asaas (dono, 2026-12-12): máscara e conferência dos dígitos na hora, sem sair da página.
  var cpfBox=root.querySelector("[data-co-cpf]"),cpfIn=cpfBox&&cpfBox.querySelector("input"),cpfMsg=cpfBox&&cpfBox.querySelector("small");
  var cpfHelp=cpfMsg?cpfMsg.textContent:"";
  function cpfOk(d){
    if(!/^\d{11}$/.test(d)||/^(\d)\1{10}$/.test(d))return false;
    function dv(n){var s=0;for(var i=0;i<n;i++)s+=Number(d[i])*(n+1-i);var r=(s*10)%11;return r===10?0:r;}
    return dv(9)===Number(d[9])&&dv(10)===Number(d[10]);
  }
  function cpfShow(bad,text){if(!cpfBox)return;cpfBox.classList.toggle("is-bad",bad);if(cpfMsg)cpfMsg.textContent=text||cpfHelp;if(cpfIn)cpfIn.setAttribute("aria-invalid",bad?"true":"false");}
  if(cpfIn){
    cpfIn.addEventListener("input",function(){
      var d=cpfIn.value.replace(/\D/g,"").slice(0,11),v=d;
      if(d.length>9)v=d.slice(0,3)+"."+d.slice(3,6)+"."+d.slice(6,9)+"-"+d.slice(9);
      else if(d.length>6)v=d.slice(0,3)+"."+d.slice(3,6)+"."+d.slice(6);
      else if(d.length>3)v=d.slice(0,3)+"."+d.slice(3);
      cpfIn.value=v;
      if(d.length===11)cpfShow(!cpfOk(d),cpfOk(d)?"CPF conferido.":"Esse CPF não existe. Confira os números.");else cpfShow(false);
    });
  }
  form.addEventListener("submit",function(e){
    var m=root.querySelector('input[name="metodo"]:checked');
    if(cpfIn&&m&&m.value==="cartao-asaas"&&!cpfOk(cpfIn.value.replace(/\D/g,""))){
      e.preventDefault();cpfShow(true,"Esse CPF não existe. Confira os números.");cpfIn.focus();return;
    }
    btn.disabled=true;btn.classList.add("is-busy");
  });
})();
