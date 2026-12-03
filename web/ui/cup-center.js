/*
 * Central do campeonato (dono, 2026-12-03): escolher a queda (padrão: todas) troca a tabela e o
 * MVP; abrir um time fecha o outro. Sem script, as quedas aparecem empilhadas (o CSS só esconde
 * com .is-js). A queda escolhida fica no endereço (#queda-3).
 */
(function(){
  "use strict";
  var root=document.querySelector("[data-cc]");
  if(!root)return;
  root.classList.add("is-js");
  var tabs=[].slice.call(root.querySelectorAll("[data-cc-q]"));
  var views=[].slice.call(root.querySelectorAll("[data-cc-view]"));
  var mvps=[].slice.call(root.querySelectorAll("[data-cc-mvp]"));
  function has(id){return views.some(function(v){return v.getAttribute("data-cc-view")===id;});}
  function toggle(list,attr,id){list.forEach(function(el){if(el.getAttribute(attr)===id)el.removeAttribute("data-cc-hide");else el.setAttribute("data-cc-hide","");});}
  function show(id,push){
    if(!has(id))id="all";
    tabs.forEach(function(t){t.setAttribute("aria-selected",t.getAttribute("data-cc-q")===id?"true":"false");});
    toggle(views,"data-cc-view",id);
    toggle(mvps,"data-cc-mvp",id);
    if(push&&history.replaceState)history.replaceState(null,"",id==="all"?location.pathname+location.search:"#queda-"+id);
  }
  tabs.forEach(function(t){
    t.addEventListener("click",function(){show(t.getAttribute("data-cc-q"),true);});
    t.addEventListener("keydown",function(e){
      var i=tabs.indexOf(t),j=e.key==="ArrowRight"?i+1:e.key==="ArrowLeft"?i-1:-1;
      if(j<0||j>=tabs.length)return;
      e.preventDefault();tabs[j].focus();show(tabs[j].getAttribute("data-cc-q"),true);
    });
  });
  var m=/^#queda-(\d+)$/.exec(location.hash||"");
  show(m?m[1]:"all",false);

  // Um time aberto por vez (o atributo name do <details> já faz isso nos navegadores novos).
  root.addEventListener("toggle",function(e){
    var d=e.target;
    if(!d||!d.matches||!d.matches("[data-cc-row]")||!d.open)return;
    var box=d.parentNode;
    [].forEach.call(box.querySelectorAll("[data-cc-row][open]"),function(o){if(o!==d)o.open=false;});
  },true);
})();
