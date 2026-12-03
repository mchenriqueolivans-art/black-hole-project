/*
 * Vitrine da loja (dono, 2026-12-03): os cartõezinhos embaixo do destaque trocam o produto (Hermes, Hidra AC,
 * Coleção, Mochila); as setas da Coleção passam pelos kits; escolher o plano do Hermes atualiza o botão Comprar.
 * Os cards de programa na grade levam ao destaque do programa. Sem script: só o primeiro destaque aparece.
 */
(function(){
  "use strict";
  var root=document.querySelector("[data-st]");
  if(!root)return;
  var tabs=[].slice.call(root.querySelectorAll("[data-st-show]"));
  var panes=[].slice.call(root.querySelectorAll("[data-st-pane]"));
  function show(id,focus){
    if(!panes.some(function(p){return p.getAttribute("data-st-pane")===id;}))return;
    panes.forEach(function(p){p.hidden=p.getAttribute("data-st-pane")!==id;});
    tabs.forEach(function(t){t.setAttribute("aria-selected",t.getAttribute("data-st-show")===id?"true":"false");});
    root.setAttribute("data-st-current",id);
    if(focus)root.scrollIntoView({behavior:"smooth",block:"start"});
  }
  tabs.forEach(function(t,i){
    t.addEventListener("click",function(){show(t.getAttribute("data-st-show"));});
    t.addEventListener("keydown",function(e){
      var j=e.key==="ArrowRight"?i+1:e.key==="ArrowLeft"?i-1:-1;
      if(j<0||j>=tabs.length)return;
      e.preventDefault();tabs[j].focus();show(tabs[j].getAttribute("data-st-show"));
    });
  });
  var first=tabs.filter(function(t){return t.getAttribute("aria-selected")==="true";})[0];
  if(first)root.setAttribute("data-st-current",first.getAttribute("data-st-show"));

  // Cards de programa na grade: abrem o destaque do programa.
  document.addEventListener("click",function(e){
    var a=e.target.closest&&e.target.closest("[data-st-goto]");
    if(!a)return;
    e.preventDefault();show(a.getAttribute("data-st-goto"),true);
  });

  // Coleção: setas passam pelos kits (dá a volta no fim).
  var gallery=root.querySelector("[data-st-gallery]");
  if(gallery){
    var kits=[].slice.call(gallery.querySelectorAll("[data-st-kit]")),count=gallery.querySelector("[data-st-count]");
    gallery.addEventListener("click",function(e){
      var b=e.target.closest&&e.target.closest("[data-st-kitstep]");
      if(!b)return;
      var now=0;kits.forEach(function(k,i){if(!k.hidden)now=i;});
      var next=(now+Number(b.getAttribute("data-st-kitstep"))+kits.length)%kits.length;
      kits.forEach(function(k,i){k.hidden=i!==next;});
      if(count)count.textContent=(next+1)+" de "+kits.length+" · "+kits[next].getAttribute("data-st-name");
    });
  }

  // Plano do Hermes: o botão Comprar mostra o plano e o preço escolhidos.
  var buy=root.querySelector("[data-st-buy]");
  if(buy&&!buy.disabled)root.addEventListener("change",function(e){
    var r=e.target;
    if(!r||r.name!=="slug")return;
    buy.textContent="Comprar "+r.getAttribute("data-plan")+" · "+r.getAttribute("data-price");
  });

  // Cores (Preto/Branco) nos destaques de roupa e acessório: só marca a escolhida.
  root.addEventListener("click",function(e){
    var c=e.target.closest&&e.target.closest(".bh-st-colors span");
    if(!c)return;
    [].forEach.call(c.parentNode.children,function(x){x.classList.toggle("is-on",x===c);});
  });
})();
