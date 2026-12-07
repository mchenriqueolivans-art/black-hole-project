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
  var walletLabel=label?label.textContent:"",walletOff=btn.disabled;
  [].forEach.call(root.querySelectorAll('input[name="metodo"]'),function(r){
    r.addEventListener("change",function(){
      [].forEach.call(root.querySelectorAll(".bh-co-method"),function(m){m.classList.toggle("is-on",m.contains(r));});
      var lack=root.querySelector(".bh-co-lack");
      if(r.value==="pix"||r.value==="cartao"){
        form.action="/loja/comprar";btn.disabled=false;
        if(label)label.textContent="Continuar no Mercado Pago";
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
