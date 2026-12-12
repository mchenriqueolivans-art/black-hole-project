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
      if(r.value==="pix"||r.value==="cartao"||r.value==="cartao-asaas"){
        form.action="/loja/comprar";btn.disabled=false;
        if(label)label.textContent=r.value==="cartao-asaas"?"Continuar no Asaas":"Continuar no Mercado Pago";
        if(lack)lack.hidden=true;
      }else{
        form.action="/loja/carteira";btn.disabled=walletOff;
        if(label)label.textContent=walletLabel;
        if(lack)lack.hidden=false;
      }
    });
  });
  form.addEventListener("submit",function(){btn.disabled=true;btn.classList.add("is-busy");});
})();
