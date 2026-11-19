/*
 * Loja — filtro da vitrine de produtos (Tudo / Vestuário / Feminino / Acessórios / Kits).
 * Também troca a foto do produto pelas setas quando ele tem mais de um ângulo.
 * Sem JavaScript todos os produtos aparecem (com a primeira foto de cada um).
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
  // Setas do cartão: trocam entre as fotos do mesmo produto (dá a volta no fim).
  grid.addEventListener("click",function(event){
    var arrow=event.target.closest&&event.target.closest("[data-shop-step]");
    if(!arrow)return;
    var box=arrow.closest("[data-shop-gallery]");
    if(!box)return;
    var shots=Array.prototype.slice.call(box.querySelectorAll("[data-shop-shot]")),dots=box.querySelectorAll(".bh-shop-dots i");
    var now=0;shots.forEach(function(shot,i){if(!shot.hidden)now=i;});
    var next=(now+Number(arrow.getAttribute("data-shop-step"))+shots.length)%shots.length;
    shots.forEach(function(shot,i){shot.hidden=i!==next;});
    Array.prototype.forEach.call(dots,function(dot,i){dot.classList.toggle("is-on",i===next);});
  });
})();
