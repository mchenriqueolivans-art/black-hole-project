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

  // Troca sozinho a cada 5 s (dono, 4 Dez 2026). Para de vez quando a pessoa escolhe algo no destaque;
  // pausa com o mouse ou o foco dentro dele e com a aba escondida.
  var userPicked=false,paused=false,timer=null;
  function current(){var i=0;tabs.forEach(function(t,k){if(t.getAttribute("aria-selected")==="true")i=k;});return i;}
  function tick(){if(userPicked||paused||document.hidden||tabs.length<2)return;show(tabs[(current()+1)%tabs.length].getAttribute("data-st-show"));}
  function stop(){userPicked=true;if(timer){clearInterval(timer);timer=null;}}
  if(tabs.length>1)timer=setInterval(tick,5000);
  root.addEventListener("pointerenter",function(){paused=true;});
  root.addEventListener("pointerleave",function(){paused=false;});
  root.addEventListener("focusin",function(){paused=true;});
  root.addEventListener("focusout",function(){paused=false;});
  root.addEventListener("click",function(e){if(e.isTrusted)stop();});
  root.addEventListener("change",stop);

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

  // Copiar e-mail do contato (anúncio e Contrate-nos): avisa "Copiado!" por 1,6 s.
  document.addEventListener("click",function(e){
    var b=e.target.closest&&e.target.closest("[data-ad-copy]");
    if(!b)return;
    var text=b.getAttribute("data-ad-copy");
    function ok(){b.setAttribute("data-copied","");setTimeout(function(){b.removeAttribute("data-copied");},1600);}
    function old(){var t=document.createElement("textarea");t.value=text;t.setAttribute("readonly","");t.className="bh-ad-copy-tmp";document.body.appendChild(t);t.select();try{document.execCommand("copy");ok();}catch(_){}t.remove();}
    if(navigator.clipboard&&window.isSecureContext)navigator.clipboard.writeText(text).then(ok,old);else old();
  });

  // Contrate-nos (Hidra): o painel flutuante fecha ao clicar fora ou com Esc.
  var hire=root.querySelector("[data-hd-hire]");
  if(hire){
    document.addEventListener("click",function(e){if(hire.open&&!hire.contains(e.target))hire.open=false;});
    document.addEventListener("keydown",function(e){if(e.key==="Escape"&&hire.open){hire.open=false;hire.querySelector("summary").focus();}});
  }

  // Cores (Preto/Branco) nos destaques de roupa e acessório: só marca a escolhida.
  root.addEventListener("click",function(e){
    var c=e.target.closest&&e.target.closest(".bh-st-colors span");
    if(!c)return;
    [].forEach.call(c.parentNode.children,function(x){x.classList.toggle("is-on",x===c);});
  });
})();
