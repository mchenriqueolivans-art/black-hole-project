/*
 * BLACK HOLE — interações básicas da interface (Plano Mestre, Fase 4)
 * A CSP do site não permite JavaScript inline (onclick="..."); todo
 * comportamento é ligado por atributos data-*.
 *
 *   <button data-bh-open="id-do-dialog">       abre um <dialog class="bh-modal">
 *   <button data-bh-close>                      fecha o dialog em que está
 *   <button data-bh-toast="Texto" data-tone="ok|error">   mostra um aviso
 *   window.BHUI.toast("Texto", {tone:"ok", duration:5000})
 *   <button data-bh-copy="texto ou /caminho" data-bh-copy-ok="Copiado!">   copia o texto (um caminho
 *       que começa com "/" vira o endereço completo do site) e mostra um aviso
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
  function openLayer(){return document.querySelector("dialog.bh-modal[open]")||document.body;}
  function toastHost(){
    var host=document.querySelector(".bh-toasts");
    // Com um modal aberto, o resto da página fica por trás dele: o aviso vai para dentro do modal.
    var layer=openLayer();
    if(host&&host.parentNode!==layer)layer.appendChild(host);
    if(!host){
      host=document.createElement("div");
      host.className="bh-toasts";
      // Região viva: leitores de tela anunciam o aviso sem tirar o foco.
      host.setAttribute("role","status");
      host.setAttribute("aria-live","polite");
      layer.appendChild(host);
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
  // Copiar texto (data-bh-copy). Sem contexto seguro (http), cai no textarea fora da tela.
  function copyFallback(text){
    var area=document.createElement("textarea");
    area.value=text;area.setAttribute("readonly","");
    area.className="bh-visually-hidden";
    openLayer().appendChild(area);
    area.select();
    var ok=false;
    try{ok=document.execCommand("copy");}catch(e){ok=false;}
    area.remove();
    return ok;
  }
  function copyText(value,okText){
    var text=String(value||"");
    if(text.charAt(0)==="/"&&text.charAt(1)!=="/"){try{text=new URL(text,location.origin).href;}catch(e){}}
    var done=function(){toast(okText||"Copiado!",{tone:"ok"});};
    var fail=function(){toast("Não deu para copiar. Selecione e copie com Ctrl+C.");};
    var legacy=function(){if(copyFallback(text))done();else fail();};
    if(window.isSecureContext&&navigator.clipboard&&navigator.clipboard.writeText){
      navigator.clipboard.writeText(text).then(done,legacy);
    }else legacy();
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
    var copier=target.closest("[data-bh-copy]");
    if(copier){event.preventDefault();copyText(copier.getAttribute("data-bh-copy")||"",copier.getAttribute("data-bh-copy-ok"));return;}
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
  // 12 Dez 2026: foto do Discord que a pessoa trocou vira o avatar padr\u00e3o; anexo do Discord expirado some
  // (o lugar mostra o fundo do cart\u00e3o em vez do \u00edcone de imagem quebrada).
  var DISCORD_AVATAR=/^https:\/\/cdn\.discordapp\.com\/(?:avatars|guilds\/\d+\/users\/\d+\/avatars)\//;
  var DISCORD_ATTACHMENT=/^https:\/\/(?:cdn\.discordapp\.com|media\.discordapp\.net)\/attachments\//;
  var DEFAULT_AVATAR="https://cdn.discordapp.com/embed/avatars/0.png";
  function dropBroken(img){img.hidden=true;}
  function onBroken(img){
    var src=img.currentSrc||img.src||"";
    if(DISCORD_AVATAR.test(src)&&!img.dataset.bhAvatarSwap){img.dataset.bhAvatarSwap="1";img.src=DEFAULT_AVATAR;return;}
    if(img.hasAttribute("data-bh-img-fallback")||DISCORD_ATTACHMENT.test(src)||img.dataset.bhAvatarSwap)dropBroken(img);
  }
  document.addEventListener("error",function(event){
    var el=event.target;
    if(el instanceof HTMLImageElement)onBroken(el);
  },true);
  document.querySelectorAll("img").forEach(function(img){
    if(img.complete&&!img.naturalWidth&&img.getAttribute("src"))onBroken(img);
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
  /*
   * Confirmações no MEIO da tela (dono, 2026-12-03: "todo painel de limpar, sair ou remover alguém deve
   * ser no meio da tela"). Três jeitos de usar:
   *   BHUI.confirm("Texto",{ok:"Sim, excluir",title:"Excluir time"}).then(sim=>...)   (troca o confirm() do navegador)
   *   <form data-bh-confirm="Remover Fulano?" data-bh-confirm-ok="Remover">           (pergunta antes de enviar)
   *   <details data-bh-center><summary>Limpar…</summary><form>…</form></details>     (o painel abre centralizado)
   * Tudo usa <dialog> com showModal: fica por cima de tudo e não depende de rolar a página.
   */
  function mk(tag,cls,text){var n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=String(text);return n;}
  function makeDialog(title,danger){
    var dlg=mk("dialog","bh-confirm");
    if(danger)dlg.setAttribute("data-tone","danger");
    var card=mk("div","bh-confirm-card");
    var head=mk("div","bh-confirm-head");
    var h=mk("h2","bh-confirm-title",title||"Confirmar");
    var x=mk("button","bh-confirm-x","×");x.type="button";x.setAttribute("aria-label","Fechar");
    x.addEventListener("click",function(){dlg.close();});
    head.appendChild(h);head.appendChild(x);card.appendChild(head);dlg.appendChild(card);
    // Clique no fundo escuro fecha.
    dlg.addEventListener("click",function(ev){if(ev.target===dlg)dlg.close();});
    document.body.appendChild(dlg);
    return {dlg:dlg,card:card};
  }
  function confirmBox(text,options){
    options=options||{};
    return new Promise(function(resolve){
      if(typeof HTMLDialogElement!=="function"){resolve(window.confirm(text));return;}
      var danger=options.danger!==false;
      var m=makeDialog(options.title||"Tem certeza?",danger);
      m.card.appendChild(mk("p","bh-confirm-text",text));
      var row=mk("div","bh-confirm-actions");
      var no=mk("button","bh-btn",options.cancel||"Cancelar");no.type="button";no.setAttribute("data-variant","ghost");
      var yes=mk("button","bh-btn",options.ok||"Confirmar");yes.type="button";yes.setAttribute("data-variant",danger?"danger":"primary");
      row.appendChild(no);row.appendChild(yes);m.card.appendChild(row);
      var answer=false;
      no.addEventListener("click",function(){m.dlg.close();});
      yes.addEventListener("click",function(){answer=true;m.dlg.close();});
      m.dlg.addEventListener("close",function(){m.dlg.remove();resolve(answer);});
      m.dlg.showModal();
      yes.focus();
    });
  }
  // <form data-bh-confirm>: segura o envio, pergunta no meio da tela e só então envia (com o mesmo botão).
  document.addEventListener("submit",function(event){
    var form=event.target;
    if(!(form instanceof HTMLFormElement)||!form.hasAttribute("data-bh-confirm"))return;
    if(form.__bhConfirmed){form.__bhConfirmed=false;return;}
    event.preventDefault();
    event.stopImmediatePropagation();
    var by=event.submitter&&event.submitter.form===form?event.submitter:null;
    confirmBox(form.getAttribute("data-bh-confirm"),{ok:form.getAttribute("data-bh-confirm-ok")||"Confirmar",title:form.getAttribute("data-bh-confirm-title")||undefined}).then(function(yes){
      if(!yes)return;
      form.__bhConfirmed=true;
      if(typeof form.requestSubmit==="function")form.requestSubmit(by||undefined);else{form.__bhConfirmed=false;form.submit();}
    });
  },true);
  // <details data-bh-center>: ao abrir, o conteúdo vai para uma janela no meio da tela; ao fechar, volta.
  document.addEventListener("toggle",function(event){
    var box=event.target;
    if(!(box instanceof HTMLDetailsElement)||!box.open||!box.hasAttribute("data-bh-center")||box.__bhDialog)return;
    if(typeof HTMLDialogElement!=="function")return;
    var summary=box.querySelector(":scope > summary");
    var title=(box.getAttribute("data-bh-center")||(summary?summary.textContent:"")||"Confirmar").replace(/[….\s]+$/,"").trim();
    var m=makeDialog(title,true);
    var moved=[].slice.call(box.childNodes).filter(function(n){return n!==summary;});
    var body=mk("div","bh-confirm-body");
    moved.forEach(function(n){body.appendChild(n);});
    m.card.appendChild(body);
    var row=mk("div","bh-confirm-actions is-stack");
    var no=mk("button","bh-btn","Cancelar");no.type="button";no.setAttribute("data-variant","ghost");
    no.addEventListener("click",function(){m.dlg.close();});
    row.appendChild(no);m.card.appendChild(row);
    box.__bhDialog=m.dlg;
    m.dlg.addEventListener("close",function(){
      moved.forEach(function(n){box.appendChild(n);});
      m.dlg.remove();
      box.__bhDialog=null;
      box.open=false;
      if(summary)summary.focus();
    });
    m.dlg.showModal();
    var first=body.querySelector("input:not([type=hidden]),textarea,select");
    if(first)first.focus();
  },true);
  // <a data-bh-back> (P7, tela de erro do painel): volta para a tela anterior do histórico,
  // mantendo o que o navegador guardar. Sem histórico (aba nova), o link segue normalmente.
  document.addEventListener("click",function(event){
    if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    var link=event.target&&event.target.closest?event.target.closest("a[data-bh-back]"):null;
    if(!link||window.history.length<=1)return;
    event.preventDefault();
    window.history.back();
  });
  // Aviso do painel (.bh-adm-flash, vem de ?ok=<código>&n=<queda>): vale só para a ação que
  // acabou de acontecer. Tira ok e n do endereço sem recarregar, para F5, "Voltar" e o botão
  // voltar do navegador não mostrarem de novo um aviso que já não vale.
  if(document.querySelector(".bh-adm-flash")){
    try{
      var u=new URL(location.href);
      if(u.searchParams.has("ok")){
        u.searchParams.delete("ok");u.searchParams.delete("n");
        history.replaceState(history.state,"",u.pathname+(u.search||"")+u.hash);
      }
    }catch(_){}
  }
  // Página devolvida pelo cache de voltar/avançar (bfcache) ainda tem o aviso antigo: some com ele.
  window.addEventListener("pageshow",function(e){
    if(!e.persisted)return;
    var olds=document.querySelectorAll(".bh-adm-flash");
    for(var i=0;i<olds.length;i++)if(olds[i].parentNode)olds[i].parentNode.removeChild(olds[i]);
  });
  window.BHUI={toast:toast,confirm:confirmBox};
})();

/*
 * Economia de processamento (dono, 2026-12-03: "não ficar pesado no PC do pessoal").
 * Nada some e o site continua animando sempre; só deixa de gastar onde ninguém vê:
 *  1. Animação infinita (brilhos, giros, pulsos) que saiu da tela fica parada e volta
 *     do mesmo ponto quando a pessoa rola até ela. Quem pausa é o atributo
 *     [data-bh-off] (CSS em ui.css), então o hover/pausa próprios de cada tela seguem valendo.
 *  2. PC fraco (até 4 núcleos, até 4 GB, economia de dados ou quadros lentos medidos no
 *     próprio navegador) ganha html.bh-lite: o vidro perde só o desfoque do fundo, que é
 *     o efeito mais caro para a placa de v\u00eddeo. Cores, anima\u00e7\u00f5es e fun\u00e7\u00f5es ficam iguais.
 *  3. PC forte (dono, 14 Dez 2026: "se o PC for bom, arrocha no gr\u00e1fico"): 8+ n\u00facleos, 8 GB+, mouse e tela
 *     grande ganham html.bh-max: buraco negro em resolu\u00e7\u00e3o cheia e mais part\u00edculas. Se a medi\u00e7\u00e3o de
 *     quadros mostrar que n\u00e3o aguenta, o bh-max sai e o site lembra por 7 dias.
 */
(function(){
  "use strict";
  var root=document.documentElement;
  // ---- 2. PC fraco ----------------------------------------------------------
  var KEY="bh-lite-v1",nav=navigator;
  function lite(){root.classList.add("bh-lite");}
  try{
    var saved=localStorage.getItem(KEY);
    if(saved&&Date.now()-Number(saved)<7*864e5)lite();
  }catch(e){}
  if((nav.hardwareConcurrency&&nav.hardwareConcurrency<=4)||(nav.deviceMemory&&nav.deviceMemory<=4)||(nav.connection&&nav.connection.saveData))lite();
  // ---- 3. PC forte ------------------------------------------------------------
  var MAXKEY="bh-max-off-v1",maxOff=false;
  try{var off=localStorage.getItem(MAXKEY);maxOff=Boolean(off&&Date.now()-Number(off)<7*864e5);}catch(e){}
  var fine=window.matchMedia&&window.matchMedia("(pointer:fine)").matches;
  if(!maxOff&&!root.classList.contains("bh-lite")&&(nav.hardwareConcurrency||0)>=8&&(!nav.deviceMemory||nav.deviceMemory>=8)&&fine&&Math.min(screen.width,window.innerWidth)>=1024)
    root.classList.add("bh-max");
  if(!root.classList.contains("bh-lite")&&window.requestAnimationFrame){
    // Mede ~2 s de quadros depois de a página assentar; abaixo de ~35 quadros/s liga a economia
    // e lembra por 7 dias. Aba escondida não conta (o navegador segura os quadros).
    var n=0,sum=0,prev=0;
    var step=function(t){
      if(document.hidden){prev=0;return requestAnimationFrame(step);}
      if(prev){var d=t-prev;if(d<250){sum+=d;n++;}}
      prev=t;
      if(n<120)return requestAnimationFrame(step);
      if(sum/n>28.5){root.classList.remove("bh-max");lite();try{localStorage.setItem(KEY,String(Date.now()));}catch(e){}}
      // M\u00e1ximo que n\u00e3o segura ~50 quadros/s volta ao normal (na pr\u00f3xima p\u00e1gina) e lembra por 7 dias.
      else if(sum/n>20&&root.classList.contains("bh-max")){try{localStorage.setItem(MAXKEY,String(Date.now()));}catch(e){}}
    };
    setTimeout(function(){requestAnimationFrame(step);},1500);
  }
  // ---- 1. animação infinita fora da tela -----------------------------------
  if(!("IntersectionObserver" in window)||typeof document.getAnimations!=="function")return;
  var watched=typeof WeakSet==="function"?new WeakSet():null;
  if(!watched)return;
  var io=new IntersectionObserver(function(entries){
    entries.forEach(function(e){
      if(e.isIntersecting)e.target.removeAttribute("data-bh-off");
      else e.target.setAttribute("data-bh-off","");
    });
  },{rootMargin:"160px 0px"});
  function scan(){
    var list;try{list=document.getAnimations();}catch(e){return;}
    for(var i=0;i<list.length;i++){
      var a=list[i],fx=a.effect,el=fx&&fx.target;
      if(!el||el.nodeType!==1||watched.has(el))continue;
      var t=fx.getTiming?fx.getTiming():null;
      if(!t||t.iterations!==Infinity)continue;
      // Fixo na tela (fundo, cursor, barra de aviso) está sempre visível: fica de fora.
      if(getComputedStyle(el).position==="fixed")continue;
      // Peças que entram e saem de uma caixa (meteoros, cristais do fundo do perfil): o que conta
      // é a caixa [data-bh-vista] estar na tela. Olhando a peça, ela parava presa fora da borda.
      var host=el.closest?el.closest("[data-bh-vista]"):null;
      if(host){if(!watched.has(host)){watched.add(host);io.observe(host);}watched.add(el);continue;}
      watched.add(el);io.observe(el);
    }
  }
  var timer=0;
  function later(){if(!timer)timer=setTimeout(function(){timer=0;scan();},600);}
  if(document.readyState==="complete")later();else window.addEventListener("load",later);
  setTimeout(scan,400);
  if("MutationObserver" in window)new MutationObserver(later).observe(document.body||root,{childList:true,subtree:true,attributes:true,attributeFilter:["class","hidden","open"]});
})();

/* Hidra AC (dono, 2026-12-04): a logo no topo recolhe o menu do lado para a esquerda e abre de novo; lembra a escolha. */
(function(){
  var btn=document.querySelector("[data-hd-side-toggle]"),shell=document.querySelector(".bh-adm-shell");
  if(!btn||!shell||!document.querySelector(".bh-adm-side"))return;
  function set(closed,save){
    shell.classList.toggle("is-side-closed",closed);btn.setAttribute("aria-expanded",closed?"false":"true");var t=closed?"Abrir o menu":"Recolher o menu";btn.setAttribute("aria-label","Hidra AC: "+t.toLowerCase());btn.setAttribute("title",t);
    if(save){document.cookie="bh_hd_side="+(closed?"fechado":"aberto")+";path=/;max-age=31536000;SameSite=Lax";try{localStorage.setItem("bh-hd-side",closed?"fechado":"aberto");}catch(e){}}
  }
  var saved="";try{saved=localStorage.getItem("bh-hd-side")||"";}catch(e){}
  if(saved==="fechado"&&!shell.classList.contains("is-side-closed")&&!/bh_hd_side=aberto/.test(document.cookie)){shell.classList.add("no-anim");set(true,true);requestAnimationFrame(function(){requestAnimationFrame(function(){shell.classList.remove("no-anim");});});}
  btn.addEventListener("click",function(){set(!shell.classList.contains("is-side-closed"),true);});
})();

/* Esc em qualquer página leva ao perfil (dono, 2026-12-06: "no site global ao apertar esc em qualquer
   lugar leva pro perfil"). Só para quem está logado. O Esc continua fechando primeiro o que estiver
   aberto (janela, menu, chat, carteira, painel): nesses casos não sai. Num campo, o 1º Esc só tira o
   cursor dele. Com mudança não salva num formulário, avisa; um 2º Esc em até 4 s sai mesmo assim.
   Não vale no jogo ao vivo (/sala), no overlay, na inscrição nem no /admin. */
(function(){
  "use strict";
  var doc=document,PERFIL="/minha-conta",path=location.pathname;
  if(!doc.querySelector('a[href="'+PERFIL+'"]'))return; // visitante: não tem perfil para abrir
  if(path===PERFIL||/^\/(sala|overlay|inscricao|admin)(\/|$)/.test(path))return;
  var BUSY='dialog[open],details.bh-menu[open],details.bh-account[open],details[data-hd-hire][open],[aria-expanded="true"],[aria-modal="true"]:not([hidden])';
  var NOT_TEXT=/^(checkbox|radio|button|submit|reset|range|file|color|image)$/;
  var base=new WeakMap(),busy=false,field=null,armed=0,timer=0,toast=null,going=false;
  function snap(f){try{return new URLSearchParams(new FormData(f)).toString();}catch(e){return null;}}
  function post(f){return String(f.method||"").toLowerCase()==="post";}
  function mark(){[].forEach.call(doc.forms,function(f){if(post(f))base.set(f,snap(f));});}
  function dirty(){
    for(var i=0;i<doc.forms.length;i++){var f=doc.forms[i];if(post(f)&&base.has(f)&&snap(f)!==base.get(f))return true;}
    return false;
  }
  if(!window.FormData||!window.URLSearchParams)dirty=function(){return false;};
  else if(doc.readyState==="complete")mark();else window.addEventListener("load",mark);
  doc.addEventListener("submit",function(){setTimeout(mark,0);},true); // salvou: o que está na tela vira a base
  function say(text,ms){
    if(!toast){toast=doc.createElement("p");toast.className="bh-esc-toast";toast.setAttribute("role","status");doc.body.appendChild(toast);}
    toast.textContent=text;toast.hidden=false;clearTimeout(timer);if(ms)timer=setTimeout(function(){toast.hidden=true;},ms);
  }
  // Dica "Esc" no "Voltar ao meu perfil" das Configurações (só com mouse).
  var back=doc.querySelector(".bh-set-back");
  if(back&&window.matchMedia&&matchMedia("(hover:hover) and (pointer:fine)").matches){
    var k=doc.createElement("kbd");k.className="bh-set-kbd";k.textContent="Esc";back.appendChild(k);
  }
  // Antes dos outros: anota se havia algo aberto ou um campo em uso (eles fecham no mesmo Esc).
  // Já indo para o perfil: segura os outros Esc. No Chrome, Esc durante o carregamento PARA a página,
  // e o perfil abria cortado pela metade (dono, 2026-12-06: "levou a um perfil bugado").
  window.addEventListener("keydown",function(e){
    if(e.key!=="Escape")return;
    if(going){e.preventDefault();e.stopImmediatePropagation();return;}
    var a=doc.activeElement;
    busy=!!doc.querySelector(BUSY);
    field=a&&((a.tagName==="INPUT"&&!NOT_TEXT.test(a.type))||a.tagName==="TEXTAREA"||a.tagName==="SELECT"||a.isContentEditable)?a:null;
  },true);
  window.addEventListener("keydown",function(e){
    if(e.key!=="Escape"||e.repeat||e.defaultPrevented||e.isComposing||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||busy)return;
    if(field){if(doc.activeElement===field)field.blur();return;}
    if(dirty()&&Date.now()-armed>4000){armed=Date.now();say("Você tem mudanças sem salvar. Salve antes de sair, ou aperte Esc de novo para ir ao perfil.",4000);return;}
    going=true;e.preventDefault();say("Abrindo seu perfil…",0);
    location.href=PERFIL;
  });
  // Voltou pelo botão do navegador (página guardada na memória): o Esc volta a funcionar.
  window.addEventListener("pageshow",function(e){if(e.persisted){going=false;if(toast)toast.hidden=true;}});
})();
