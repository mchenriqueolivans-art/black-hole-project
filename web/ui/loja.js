/*
 * Loja — filtro da vitrine de produtos (Tudo / Vestuário / Feminino / Acessórios / Kits).
 * Sem JavaScript todos os produtos aparecem.
 */
(function(){
  "use strict";
  var grid=document.querySelector("[data-shop-grid]");
  if(!grid)return;
  var buttons=Array.prototype.slice.call(document.querySelectorAll("[data-shop-filter]"));
  var cards=Array.prototype.slice.call(grid.querySelectorAll("[data-shop-cat]"));
  function apply(cat){
    buttons.forEach(function(b){b.setAttribute("aria-pressed",b.getAttribute("data-shop-filter")===cat?"true":"false");});
    cards.forEach(function(card){card.hidden=cat!=="tudo"&&card.getAttribute("data-shop-cat")!==cat;});
  }
  buttons.forEach(function(button){button.addEventListener("click",function(){apply(button.getAttribute("data-shop-filter"));});});
})();
