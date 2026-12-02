/*
 * Central do campeonato (dono, 2026-12-02): troca de abas e de quedas. Sem script, tudo aparece
 * empilhado (o CSS só esconde com .is-js). A aba aberta fica no endereço (#quedas etc.).
 */
(function(){
  "use strict";
  var root=document.querySelector("[data-cc]");
  if(!root)return;
  root.classList.add("is-js");
  var tabs=[].slice.call(root.querySelectorAll("[data-cc-tab]"));
  var panels=[].slice.call(root.querySelectorAll("[data-cc-panel]"));
  function show(id,push){
    if(!panels.some(function(p){return p.getAttribute("data-cc-panel")===id;}))id=panels[0].getAttribute("data-cc-panel");
    tabs.forEach(function(t){t.setAttribute("aria-selected",t.getAttribute("data-cc-tab")===id?"true":"false");});
    panels.forEach(function(p){if(p.getAttribute("data-cc-panel")===id)p.removeAttribute("data-cc-hide");else p.setAttribute("data-cc-hide","");});
    if(push&&history.replaceState)history.replaceState(null,"","#"+id);
  }
  tabs.forEach(function(t){
    t.addEventListener("click",function(e){e.preventDefault();show(t.getAttribute("data-cc-tab"),true);});
    t.addEventListener("keydown",function(e){
      var i=tabs.indexOf(t),j=e.key==="ArrowRight"?i+1:e.key==="ArrowLeft"?i-1:-1;
      if(j<0||j>=tabs.length)return;
      e.preventDefault();tabs[j].focus();show(tabs[j].getAttribute("data-cc-tab"),true);
    });
  });
  show((location.hash||"").slice(1),false);

  var chips=[].slice.call(root.querySelectorAll("[data-cc-round]"));
  var panes=[].slice.call(root.querySelectorAll("[data-cc-round-pane]"));
  chips.forEach(function(chip){
    chip.addEventListener("click",function(){
      var n=chip.getAttribute("data-cc-round");
      chips.forEach(function(c){c.setAttribute("aria-selected",c===chip?"true":"false");});
      panes.forEach(function(p){if(p.getAttribute("data-cc-round-pane")===n)p.removeAttribute("data-cc-hide");else p.setAttribute("data-cc-hide","");});
    });
  });
})();
