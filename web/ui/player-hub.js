/*
 * BLACK HOLE — perfil de jogador v2 (dono, 2026-12-05).
 * Abas (sem JS, as seções ficam empilhadas), limite de 3 na vitrine e nas funções, copiar link,
 * barras de progresso. O cartão em imagem vem do servidor. Só CSSOM e atributos: nada inline (CSP).
 */
(function(){
  "use strict";

  // ---------- Abas ----------
  var nav=document.querySelector("[data-ph-tabs]");
  if(nav){
    var tabs=Array.prototype.slice.call(nav.querySelectorAll("[data-ph-tab]"));
    var panels=Array.prototype.slice.call(document.querySelectorAll("[data-ph-panel]"));
    var ids=panels.map(function(p){return p.id;});
    var panelFor=function(hash){
      if(!hash)return null;
      if(ids.indexOf(hash)>=0)return hash;
      var el=document.getElementById(hash);
      var p=el&&el.closest?el.closest("[data-ph-panel]"):null;
      return p?p.id:null;
    };
    var show=function(id,focusTop){
      if(ids.indexOf(id)<0)id=ids[0];
      panels.forEach(function(p){
        var on=p.id===id;
        p.hidden=!on;
        p.classList.toggle("is-in",on);
      });
      tabs.forEach(function(t){
        var on=t.getAttribute("data-ph-tab")===id;
        if(on)t.setAttribute("aria-current","true");else t.removeAttribute("aria-current");
      });
      slide();
      grow(document.getElementById(id));
      if(focusTop){
        var panelEl=document.getElementById(id);
        var top=panelEl.getBoundingClientRect().top+window.pageYOffset-124;// 18px da animação de entrada + cabeçalho
        if(window.pageYOffset>top)window.scrollTo({top:top,behavior:"smooth"});
      }
    };
    var go=function(id,ev){
      if(ev)ev.preventDefault();
      show(id,true);
      try{history.replaceState(null,"","#"+id);}catch(e){}
    };
    tabs.forEach(function(t){t.addEventListener("click",function(ev){go(t.getAttribute("data-ph-tab"),ev);});});
    document.addEventListener("click",function(ev){
      var a=ev.target.closest&&ev.target.closest("[data-ph-go]");
      if(a)go(a.getAttribute("data-ph-go"),ev);
    });
    // Pílula de vidro que desliza até o item ativo (só CSSOM).
    var ind=nav.querySelector("[data-ph-ind]");
    var slide=function(){
      if(!ind)return;
      var cur=nav.querySelector('[aria-current="true"]');
      if(!cur){ind.classList.remove("is-on");return;}
      ind.style.setProperty("transform","translate("+cur.offsetLeft+"px,"+cur.offsetTop+"px)");
      ind.style.setProperty("width",cur.offsetWidth+"px");
      ind.style.setProperty("height",cur.offsetHeight+"px");
      ind.classList.add("is-on");
    };
    window.addEventListener("resize",slide);window.addEventListener("load",slide);
    var first=panelFor(location.hash.slice(1));
    show(first||ids[0],false);
    if(first&&location.hash.slice(1)!==first){
      var target=document.getElementById(location.hash.slice(1));
      if(target)setTimeout(function(){target.scrollIntoView({block:"start"});},60);
    }
    window.addEventListener("hashchange",function(){var id=panelFor(location.hash.slice(1));if(id)show(id,false);});
  }

  // ---------- Perfil remasterizado: voltar de um formulário salvo ----------
  // Depois de salvar, o servidor volta com #links, #ficha ou #conquistas: reabre onde a pessoa estava.
  (function(){
    var hash=location.hash.slice(1);
    var dlg={links:"hl-links",time:"hl-funcoes"}[hash];
    var d=dlg&&document.getElementById(dlg);
    if(d&&typeof d.showModal==="function"){setTimeout(function(){if(!d.open)d.showModal();grow(d);},120);return;}
    if(hash==="conquistas"){
      var det=document.getElementById("conquistas");
      if(det){det.open=true;grow(det);setTimeout(function(){det.scrollIntoView({block:"start"});},80);}
    }
  })();
  // Barras dentro de <details>/<dialog> só animam quando aparecem.
  document.addEventListener("toggle",function(ev){if(ev.target&&ev.target.open)grow(ev.target);},true);
  document.addEventListener("click",function(ev){
    var o=ev.target.closest&&ev.target.closest("[data-bh-open]");
    if(o)setTimeout(function(){grow(document.getElementById(o.getAttribute("data-bh-open")));},30);
  });

  // (2026-12-06) Sem reflexo seguindo o mouse: redesenhava a seção inteira a cada movimento.

  // Barras (progresso das conquistas e cliques por link): largura só via CSSOM.
  function grow(root){
    if(!root)return;
    var bars=root.querySelectorAll("[data-ph-w]");
    for(var i=0;i<bars.length;i++)(function(el){
      var w=Math.max(0,Math.min(100,Number(el.getAttribute("data-ph-w"))||0));
      el.style.setProperty("width","0%");
      requestAnimationFrame(function(){requestAnimationFrame(function(){el.style.setProperty("width",w+"%");});});
    })(bars[i]);
  }
  if(!nav)grow(document);

  // ---------- Limite de marcação (vitrine 3, funções 3) ----------
  document.addEventListener("change",function(ev){
    var box=ev.target;
    if(!box||!box.matches||!box.matches("input[type=checkbox][data-ph-max]"))return;
    var max=Number(box.getAttribute("data-ph-max"));
    if(!max)return;
    var form=box.form;
    var gk=box.getAttribute("data-ph-group");
    var group=form?form.querySelectorAll(gk?'input[type=checkbox][data-ph-group="'+gk+'"]':'input[type=checkbox][name="'+box.name+'"][data-ph-max]'):[];
    var on=0;for(var i=0;i<group.length;i++)if(group[i].checked)on++;
    for(var j=0;j<group.length;j++)if(!group[j].checked)group[j].disabled=on>=max;
  });
  (function initLimits(){
    var boxes=document.querySelectorAll("input[type=checkbox][data-ph-max]");
    var seen={};
    for(var i=0;i<boxes.length;i++){var b=boxes[i];var k=b.getAttribute("data-ph-group")||b.name;if(seen[k])continue;seen[k]=1;b.dispatchEvent(new Event("change",{bubbles:true}));}
  })();

  // ---------- Copiar link ----------
  document.addEventListener("click",function(ev){
    var btn=ev.target.closest&&ev.target.closest("[data-ph-copy]");
    if(!btn)return;
    var url=location.origin+btn.getAttribute("data-ph-copy");
    var done=function(){var old=btn.textContent;btn.textContent="Link copiado";setTimeout(function(){btn.textContent=old;},1800);};
    if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(url).then(done,function(){window.prompt("Copie o link:",url);});
    else window.prompt("Copie o link:",url);
  });

  // ---------- Overlay Live: o botão abre/fecha o painel com o link do OBS ----------
  document.addEventListener("click",function(ev){
    var btn=ev.target.closest&&ev.target.closest("[data-ph-ov-toggle]");
    if(!btn)return;
    var panel=document.getElementById(btn.getAttribute("aria-controls"));
    if(!panel)return;
    panel.hidden=!panel.hidden;
    btn.setAttribute("aria-expanded",String(!panel.hidden));
  });

  // (2026-12-06) O cartão do jogador agora vem pronto do servidor (/perfil/ID/cartao.png):
  // o mesmo desenho do site e do /perfil do bot. Nada de canvas aqui.
})();
