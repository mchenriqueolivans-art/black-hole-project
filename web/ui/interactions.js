/*
 * BLACK HOLE — interações básicas da interface (Plano Mestre, Fase 4)
 * A CSP do site não permite JavaScript inline (onclick="..."); todo
 * comportamento é ligado por atributos data-*.
 *
 *   <button data-bh-open="id-do-dialog">       abre um <dialog class="bh-modal">
 *   <button data-bh-close>                      fecha o dialog em que está
 *   <button data-bh-toast="Texto" data-tone="ok|error">   mostra um aviso
 *   window.BHUI.toast("Texto", {tone:"ok", duration:5000})
 *   <details class="bh-menu">                   menu do celular fecha ao clicar fora/Esc
 *   <input data-game-search="#escopo">          busca de jogos: esconde, dentro do escopo,
 *       os [data-game-search-item] cujo data-game-search-name não combina com o texto
 *       (sem diferenciar acento/maiúscula) e mostra [data-game-search-empty] se nada sobrar.
 *   <ul data-scroll-selected>                   lista que rola para o lado abre no item atual
 *   <button data-carousel-prev="#id">           setas de carrossel: andam uma "página" (o que
 *   <button data-carousel-next="#id">           cabe na tela) e se apagam no começo e no fim
 */
(function(){
  "use strict";
  function toastHost(){
    var host=document.querySelector(".bh-toasts");
    if(!host){
      host=document.createElement("div");
      host.className="bh-toasts";
      // Região viva: leitores de tela anunciam o aviso sem tirar o foco.
      host.setAttribute("role","status");
      host.setAttribute("aria-live","polite");
      document.body.appendChild(host);
    }
    return host;
  }
  function toast(text,options){
    options=options||{};
    var item=document.createElement("div");
    item.className="bh-toast";
    if(options.tone)item.dataset.tone=options.tone;
    item.textContent=String(text);
    toastHost().appendChild(item);
    var remove=function(){
      item.classList.add("is-leaving");
      setTimeout(function(){item.remove();},360);
    };
    setTimeout(remove,options.duration||5000);
    item.addEventListener("click",remove);
    return item;
  }
  document.addEventListener("click",function(event){
    var target=event.target;
    if(!(target instanceof Element))return;
    var opener=target.closest("[data-bh-open]");
    if(opener){
      var dialog=document.getElementById(opener.getAttribute("data-bh-open"));
      if(dialog&&typeof dialog.showModal==="function"&&!dialog.open)dialog.showModal();
      return;
    }
    var closer=target.closest("[data-bh-close]");
    if(closer){
      var owner=closer.closest("dialog");
      if(owner)owner.close();
      return;
    }
    var toaster=target.closest("[data-bh-toast]");
    if(toaster){toast(toaster.getAttribute("data-bh-toast"),{tone:toaster.getAttribute("data-tone")});return;}
    // Clique no fundo escuro fecha o modal (o alvo é o próprio <dialog>).
    if(target instanceof HTMLDialogElement&&target.classList.contains("bh-modal"))target.close();
    document.querySelectorAll("details.bh-menu[open],details.bh-account[open]").forEach(function(menu){
      if(!menu.contains(target))menu.open=false;
    });
  });
  document.addEventListener("keydown",function(event){
    if(event.key!=="Escape")return;
    document.querySelectorAll("details.bh-menu[open],details.bh-account[open]").forEach(function(menu){
      menu.open=false;
      var summary=menu.querySelector("summary");
      if(summary)summary.focus();
    });
  });
  // Imagem que não carrega (ex.: logo de guilda apagada) some e deixa ver o que está por baixo.
  function dropBroken(img){img.hidden=true;}
  document.addEventListener("error",function(event){
    var el=event.target;
    if(el instanceof HTMLImageElement&&el.hasAttribute("data-bh-img-fallback"))dropBroken(el);
  },true);
  document.querySelectorAll("img[data-bh-img-fallback]").forEach(function(img){
    if(img.complete&&!img.naturalWidth)dropBroken(img);
  });
  // Busca de jogos: com muitos jogos, digitar o nome é mais rápido que procurar na lista.
  function fold(text){
    var t=String(text||"").toLowerCase();
    return t.normalize?t.normalize("NFD").replace(/[\u0300-\u036f]/g,""):t;
  }
  // Cartões com animação de entrada (data-reveal) ficam invisíveis até a rolagem chegar
  // neles. A busca muda o layout de lugar, então o cartão que aparece é revelado na hora.
  function showNow(item){
    if(!item.hasAttribute("data-reveal"))return;
    item.classList.add("is-revealed");
    if(window.gsap){window.gsap.killTweensOf(item);window.gsap.set(item,{opacity:1,y:0,clearProps:"transform,clipPath"});}
    else{item.style.opacity="";item.style.transform="";}
  }
  var refreshTimer=0;
  function refreshScroll(){
    clearTimeout(refreshTimer);
    refreshTimer=setTimeout(function(){if(window.ScrollTrigger)window.ScrollTrigger.refresh();},60);
  }
  function runGameSearch(input){
    var scope=document.querySelector(input.getAttribute("data-game-search"))||document;
    var raw=input.value.trim(),query=fold(raw),shown=0;
    scope.querySelectorAll("[data-game-search-item]").forEach(function(item){
      var match=!query||fold(item.getAttribute("data-game-search-name")).indexOf(query)!==-1;
      if(match&&item.hidden){
        // Reaparece com uma entrada suave (a classe é removida ao fim da animação).
        item.classList.remove("is-search-in");void item.offsetWidth;item.classList.add("is-search-in");
      }
      item.hidden=!match;
      if(match){showNow(item);if(item.hasAttribute("data-game-search-count"))shown++;}
    });
    var box=input.closest("[data-game-search-box]");
    if(box){
      box.classList.toggle("has-value",!!raw);
      var clear=box.querySelector("[data-game-search-clear]");if(clear)clear.hidden=!raw;
      var counter=box.querySelector("[data-game-search-total]");
      if(counter){
        var total=counter.getAttribute("data-game-search-total");
        var n=raw?shown:Number(total);
        counter.textContent=total===""&&!raw?"":raw?(total===""?n+(n===1?" jogo":" jogos"):n+" de "+total+" jogos"):n+(n===1?" jogo":" jogos");
        counter.classList.toggle("is-zero",!!raw&&!shown);
      }
    }
    var empty=scope.querySelector("[data-game-search-empty]");
    if(empty){
      empty.hidden=!raw||shown>0;
      var q=empty.querySelector("[data-game-search-query]");if(q)q.textContent=raw;
    }
    refreshScroll();
    var status=scope.querySelector("[data-game-search-status]");
    if(status)status.textContent=raw?(shown?shown+(shown===1?" jogo encontrado.":" jogos encontrados."):"Nenhum jogo encontrado."):"";
  }
  function clearGameSearch(from){
    var scope=from.closest("[data-game-search-box]")||from.closest("[id]");
    var input=scope&&scope.querySelector("input[data-game-search]");
    if(!input){
      // Botão do estado vazio: acha o campo cujo escopo contém o botão.
      document.querySelectorAll("input[data-game-search]").forEach(function(el){
        var s=document.querySelector(el.getAttribute("data-game-search"));if(s&&s.contains(from))input=el;
      });
    }
    if(!input)return;
    input.value="";runGameSearch(input);input.focus();
  }
  document.addEventListener("click",function(event){
    var t=event.target;
    var btn=t instanceof Element&&t.closest("[data-game-search-clear]");
    if(btn)clearGameSearch(btn);
  });
  document.addEventListener("animationend",function(event){
    var el=event.target;if(el instanceof Element&&el.classList.contains("is-search-in"))el.classList.remove("is-search-in");
  });
  document.addEventListener("input",function(event){
    var el=event.target;
    if(el instanceof HTMLInputElement&&el.hasAttribute("data-game-search"))runGameSearch(el);
  });
  document.addEventListener("keydown",function(event){
    var el=event.target;
    if(event.key==="Escape"&&el instanceof HTMLInputElement&&el.hasAttribute("data-game-search")&&el.value){
      el.value="";runGameSearch(el);event.stopPropagation();
    }
  },true);
  document.querySelectorAll("input[data-game-search]").forEach(function(el){if(el.value)runGameSearch(el);});
  // Lista que rola para o lado (celular): já abre mostrando o item escolhido, sem mexer na página.
  // Carrossel: as setas andam uma "página" por vez e ficam apagadas nas pontas.
  function carouselOf(btn){return document.querySelector(btn.getAttribute("data-carousel-prev")||btn.getAttribute("data-carousel-next"));}
  function updateArrows(track){
    if(!track||!track.id)return;
    var max=track.scrollWidth-track.clientWidth-2;
    document.querySelectorAll('[data-carousel-prev="#'+track.id+'"],[data-carousel-next="#'+track.id+'"]').forEach(function(btn){
      var prev=btn.hasAttribute("data-carousel-prev");
      btn.disabled=max<=0||(prev?track.scrollLeft<=2:track.scrollLeft>=max);
    });
  }
  document.addEventListener("click",function(event){
    var btn=event.target instanceof Element&&event.target.closest("[data-carousel-prev],[data-carousel-next]");
    if(!btn)return;
    var track=carouselOf(btn);if(!track)return;
    var dir=btn.hasAttribute("data-carousel-prev")?-1:1;
    track.scrollBy({left:dir*track.clientWidth*.92,behavior:"smooth"});
  });
  document.querySelectorAll("[data-carousel]").forEach(function(track){
    track.addEventListener("scroll",function(){updateArrows(track);},{passive:true});
    window.addEventListener("resize",function(){updateArrows(track);});
    track.addEventListener("input",function(){updateArrows(track);});
    setTimeout(function(){updateArrows(track);},0);
  });
  // A busca esconde cards e muda o tamanho da faixa: volta ao começo e reavalia as setas.
  document.addEventListener("input",function(event){
    var el=event.target;
    if(!(el instanceof HTMLInputElement)||!el.hasAttribute("data-game-search"))return;
    var scope=document.querySelector(el.getAttribute("data-game-search"));
    var track=scope&&scope.querySelector("[data-carousel]");
    if(track){track.scrollLeft=0;updateArrows(track);}
  });
  document.querySelectorAll("[data-scroll-selected]").forEach(function(box){
    var on=box.querySelector("[aria-current]");
    if(!on||box.scrollWidth<=box.clientWidth)return;
    var item=on.closest("li")||on;
    var left=item.getBoundingClientRect().left-box.getBoundingClientRect().left+box.scrollLeft;
    box.scrollLeft=Math.max(0,left-(box.clientWidth-item.offsetWidth)/2);
  });
  window.BHUI={toast:toast};
})();
