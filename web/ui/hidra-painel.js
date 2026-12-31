/*
 * Hidra AC — painel ao vivo (/admin/hidra): recarrega a cada 10 s para a staff ver quem está
 * protegido agora. Não recarrega enquanto a pessoa mexe num campo ou com a aba escondida.
 * O seletor de campeonato envia sozinho ao trocar.
 *
 * Aba Telas (dono, 2026-12-03: "a tela deve abrir em tela cheia; veremos várias telas de vários jogadores,
 * deixe mais bonito e animado"): em vez de recarregar a página, busca a lista nova e troca só os prints que
 * mudaram (com um brilho rápido). Clicar numa tela abre em tela cheia; setas trocam de jogador; Esc fecha.
 */
(function(){
  "use strict";
  Array.prototype.forEach.call(document.querySelectorAll("[data-hidra-autosubmit]"),function(select){
    select.addEventListener("change",function(){if(select.form&&select.value!=="")select.form.submit();});
  });
  var busy=false;
  document.addEventListener("focusin",function(e){busy=/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName);});
  document.addEventListener("focusout",function(){busy=false;});

  // Controles do Ao vivo (dono, 2026-12-04): a busca filtra a lista de jogadores enquanto digita.
  Array.prototype.forEach.call(document.querySelectorAll("[data-hd-filter]"),function(input){
    var list=document.getElementById(input.getAttribute("data-hd-filter"));
    if(!list)return;
    input.addEventListener("input",function(){
      var q=input.value.trim().toLowerCase();
      Array.prototype.forEach.call(list.options,function(o){
        if(!o.value)return;
        var show=!q||o.textContent.toLowerCase().indexOf(q)>=0;
        o.hidden=!show;o.disabled=!show;
      });
      list.size=q?Math.min(8,Math.max(2,Array.prototype.filter.call(list.options,function(o){return !o.hidden;}).length)):0;
    });
  });
  // Não recarrega com um controle em uso: confirmação aberta, motivo ou busca digitados.
  function holding(){
    if(document.querySelector(".bh-hd-ctl details[open]"))return true;
    return Array.prototype.some.call(document.querySelectorAll(".bh-hd-ctl input[name='motivo'],.bh-hd-ctl input[name='confirmar'],.bh-hd-ctl [data-hd-filter]"),function(i){return i.value!=="";});
  }

  // O aviso "feito" aparece uma vez: some do endereço para não voltar a cada recarga de 10 s.
  if(/[?&]feito=/.test(location.search)&&window.history&&history.replaceState){
    var u=new URL(location.href);u.searchParams.delete("feito");history.replaceState(null,"",u.pathname+u.search+u.hash);
  }
  var wall=document.querySelector(".bh-hd-screens");
  if(!wall){
    setInterval(function(){
      if(busy||document.hidden||holding())return;
      document.cookie="bh_auto=1;path=/;max-age=2;samesite=lax"; // recarga automática não conta como uso do painel
      window.location.reload();
    },10000);
    return;
  }

  // ---- páginas de 12 telas, passam sozinhas a cada 30 s (dono, 2026-12-03) -------------------------------
  // O tempo é a própria animação da barrinha: quando ela termina, vai para a próxima página. Pausar = parar a barra.
  var PER=12,page=0,pager=null,bar=null,label=null,dots=null,pauseBtn=null,userPaused=false,hover=false;
  function pages(){return Math.max(1,Math.ceil(cards().length/PER));}
  function setPaused(){
    if(!bar)return;
    var stop=userPaused||hover||(viewer&&!viewer.hidden)||document.hidden;
    bar.style.animationPlayState=stop?"paused":"running";
    pager.setAttribute("data-paused",stop?"1":"0");
  }
  function restartBar(){if(!bar)return;bar.classList.remove("is-run");void bar.offsetWidth;bar.classList.add("is-run");setPaused();}
  function applyPage(animate){
    var list=cards(),n=pages();
    if(page>=n)page=n-1;
    list.forEach(function(c,i){
      var on=Math.floor(i/PER)===page;
      c.hidden=!on;
      if(on&&animate){c.style.setProperty("--i",String(i%PER));c.classList.remove("is-arriving");void c.offsetWidth;c.classList.add("is-arriving");}
    });
    fillRow();
    if(!pager)return;
    pager.hidden=n<2;
    var from=page*PER+1,to=Math.min(list.length,(page+1)*PER);
    label.textContent="Telas "+from+"–"+to+" de "+list.length;
    dots.textContent="";
    for(var p=0;p<n;p++){(function(p){var d=el("button","bh-hd-pager-dot");d.type="button";d.setAttribute("aria-label","Página "+(p+1));if(p===page)d.setAttribute("aria-current","true");
      d.addEventListener("click",function(){goPage(p);});dots.appendChild(d);})(p);}
    if(animate)restartBar();
  }
  function goPage(p){var n=pages();page=((p%n)+n)%n;applyPage(true);}
  function buildPager(){
    pager=el("div","bh-hd-pager");
    var prev=button("bh-hd-pager-btn","Página anterior","‹"),next=button("bh-hd-pager-btn","Próxima página","›");
    var mid=el("div","bh-hd-pager-mid");label=el("b","bh-hd-pager-label");dots=el("span","bh-hd-pager-dots");
    var track=el("span","bh-hd-pager-track");bar=el("i","bh-hd-pager-bar");track.appendChild(bar);
    mid.appendChild(label);mid.appendChild(dots);mid.appendChild(track);
    pauseBtn=button("bh-hd-pager-pause","Pausar a troca automática","⏸ Pausar");
    pager.appendChild(prev);pager.appendChild(mid);pager.appendChild(pauseBtn);pager.appendChild(next);
    wall.parentNode.insertBefore(pager,wall);
    prev.addEventListener("click",function(){goPage(page-1);});
    next.addEventListener("click",function(){goPage(page+1);});
    pauseBtn.addEventListener("click",function(){
      userPaused=!userPaused;
      pauseBtn.textContent=userPaused?"▶ Continuar":"⏸ Pausar";
      pauseBtn.setAttribute("aria-label",userPaused?"Continuar a troca automática":"Pausar a troca automática");
      setPaused();
    });
    bar.addEventListener("animationend",function(){goPage(page+1);});
    wall.addEventListener("mouseenter",function(){hover=true;setPaused();});
    wall.addEventListener("mouseleave",function(){hover=false;setPaused();});
    document.addEventListener("visibilitychange",setPaused);
    document.addEventListener("keydown",function(e){
      if(viewer&&!viewer.hidden)return;
      if(/^(INPUT|SELECT|TEXTAREA)$/.test((e.target&&e.target.tagName)||""))return;
      if(e.key==="ArrowRight"&&pages()>1){e.preventDefault();goPage(page+1);}
      else if(e.key==="ArrowLeft"&&pages()>1){e.preventDefault();goPage(page-1);}
    });
  }

  // ---- tela cheia ----------------------------------------------------------------------------------------
  var viewer=null,current=null,wentFull=false;
  function cards(){return Array.prototype.slice.call(wall.querySelectorAll(".bh-hd-screen"));}
  // Telas desligadas (dono, 2026-12-04): ficam no fim e só completam a 1ª fileira; o resto some.
  function fillRow(){
    var blanks=Array.prototype.slice.call(wall.querySelectorAll(".bh-hd-blank"));if(!blanks.length)return;
    blanks.forEach(function(b){b.hidden=false;wall.appendChild(b);});
    var first=null;for(var k=0;k<wall.children.length;k++){if(!wall.children[k].hidden){first=wall.children[k];break;}}
    if(!first)return;var top=first.offsetTop;
    blanks.forEach(function(b){if(b.offsetTop>top+4)b.hidden=true;});
  }
  window.addEventListener("resize",function(){fillRow();});
  function el(tag,cls,text){var e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;}
  function button(cls,label,text){var b=el("button",cls,text);b.type="button";b.setAttribute("aria-label",label);b.title=label;return b;}
  function build(){
    viewer=el("div","bh-hd-viewer");viewer.setAttribute("role","dialog");viewer.setAttribute("aria-modal","true");viewer.setAttribute("aria-label","Tela do jogador");viewer.hidden=true;
    var stage=el("div","bh-hd-viewer-stage");var img=el("img");img.alt="";stage.appendChild(img);viewer.appendChild(stage);
    var bar=el("div","bh-hd-viewer-bar");
    var who=el("div","bh-hd-viewer-who");who.appendChild(el("span","bh-hd-dot"));var name=el("a","bh-hd-viewer-name");who.appendChild(name);who.appendChild(el("small","bh-hd-viewer-meta"));bar.appendChild(who);
    var nav=el("div","bh-hd-viewer-nav");
    var prev=button("bh-hd-viewer-btn","Jogador anterior (seta esquerda)","‹"),count=el("span","bh-hd-viewer-count"),next=button("bh-hd-viewer-btn","Próximo jogador (seta direita)","›");
    var close=button("bh-hd-viewer-btn is-close","Fechar (Esc)","✕");
    nav.appendChild(prev);nav.appendChild(count);nav.appendChild(next);nav.appendChild(close);bar.appendChild(nav);viewer.appendChild(bar);
    prev.addEventListener("click",function(){step(-1);});
    next.addEventListener("click",function(){step(1);});
    close.addEventListener("click",hide);
    stage.addEventListener("click",function(e){if(e.target===stage)hide();});
    document.body.appendChild(viewer);
  }
  function fill(card,animate){
    if(!viewer)build();
    var list=cards(),i=list.indexOf(card);if(i<0)return;
    current=card.getAttribute("data-player");
    if(Math.floor(i/PER)!==page){page=Math.floor(i/PER);applyPage(false);} // ao fechar, a grade está na página dele
    var src=card.querySelector(".bh-hd-screen-img img"),link=card.querySelector(".bh-hd-screen-info a"),meta=card.querySelector(".bh-hd-screen-info small");
    var img=viewer.querySelector(".bh-hd-viewer-stage img");
    if(img.getAttribute("src")!==src.getAttribute("src")){
      img.src=src.getAttribute("src");
      if(animate){img.classList.remove("is-in");void img.offsetWidth;img.classList.add("is-in");}
    }
    img.alt=src.alt;
    viewer.querySelector(".bh-hd-dot").setAttribute("data-on",card.getAttribute("data-on"));
    var name=viewer.querySelector(".bh-hd-viewer-name");name.textContent=link?link.textContent:"";name.href=link?link.getAttribute("href"):"#";
    viewer.querySelector(".bh-hd-viewer-meta").textContent=(card.getAttribute("data-on")==="1"?"Ao vivo · ":"Sem sinal · ")+(meta?meta.textContent:"");
    viewer.querySelector(".bh-hd-viewer-count").textContent=(i+1)+" / "+list.length;
    var many=list.length>1;
    Array.prototype.forEach.call(viewer.querySelectorAll(".bh-hd-viewer-nav .bh-hd-viewer-btn:not(.is-close)"),function(b){b.disabled=!many;});
  }
  function show(card){
    fill(card,true);
    viewer.hidden=false;document.documentElement.classList.add("bh-hd-viewing");setPaused();
    viewer.querySelector(".is-close").focus();
    wentFull=false;
    if(viewer.requestFullscreen&&!document.fullscreenElement){
      viewer.requestFullscreen().then(function(){wentFull=true;}).catch(function(){});
    }
  }
  function hide(){
    if(!viewer||viewer.hidden)return;
    viewer.hidden=true;current=null;document.documentElement.classList.remove("bh-hd-viewing");setPaused();
    if(document.fullscreenElement&&document.exitFullscreen)document.exitFullscreen().catch(function(){});
  }
  function step(d){
    var list=cards();if(list.length<2)return;
    var i=list.findIndex(function(c){return c.getAttribute("data-player")===current;});
    fill(list[(i+d+list.length)%list.length],true);
  }
  wall.addEventListener("click",function(e){
    var a=e.target.closest("[data-hd-open]");if(!a)return;
    if(e.ctrlKey||e.metaKey||e.shiftKey||e.button===1)return; // Ctrl+clique continua abrindo em outra aba.
    e.preventDefault();show(a.closest(".bh-hd-screen"));
  });
  document.addEventListener("keydown",function(e){
    if(!viewer||viewer.hidden)return;
    if(e.key==="Escape"){e.preventDefault();hide();}
    else if(e.key==="ArrowRight"){e.preventDefault();step(1);}
    else if(e.key==="ArrowLeft"){e.preventDefault();step(-1);}
  });
  // Saiu da tela cheia pelo navegador (Esc/F11): fecha o visualizador junto.
  document.addEventListener("fullscreenchange",function(){if(wentFull&&!document.fullscreenElement){wentFull=false;hide();}});

  // ---- atualização sem recarregar ------------------------------------------------------------------------
  function refresh(){
    if(busy||document.hidden)return;
    fetch(window.location.href,{credentials:"same-origin",headers:{"Accept":"text/html"}}).then(function(r){return r.ok?r.text():null;}).then(function(html){
      if(!html)return;
      var doc=new DOMParser().parseFromString(html,"text/html");
      var fresh=doc.querySelector(".bh-hd-screens");if(!fresh)return;
      var old={};cards().forEach(function(c){old[c.getAttribute("data-player")]=c;});
      var order=[];
      Array.prototype.forEach.call(fresh.querySelectorAll(".bh-hd-screen"),function(n){
        var id=n.getAttribute("data-player"),have=old[id];
        if(!have){n.classList.add("is-arriving");order.push(n);return;}
        delete old[id];
        if(have.getAttribute("data-shot")!==n.getAttribute("data-shot")){
          // Print novo: carrega antes e só então troca, com um brilho na borda.
          var pre=new Image(),src=n.querySelector(".bh-hd-screen-img img").getAttribute("src");
          pre.onload=function(){
            have.querySelector(".bh-hd-screen-img").innerHTML=n.querySelector(".bh-hd-screen-img").innerHTML;
            have.setAttribute("data-shot",n.getAttribute("data-shot"));
            have.classList.remove("is-fresh");void have.offsetWidth;have.classList.add("is-fresh");
            if(current===id)fill(have,true);
          };
          pre.src=src;
        }
        have.setAttribute("data-on",n.getAttribute("data-on"));
        have.querySelector(".bh-hd-screen-info").innerHTML=n.querySelector(".bh-hd-screen-info").innerHTML;
        var live=have.querySelector(".bh-hd-live"),liveNew=n.querySelector(".bh-hd-live");
        if(live&&!liveNew)live.remove();
        else if(!live&&liveNew)have.querySelector(".bh-hd-screen-img").appendChild(liveNew.cloneNode(true));
        order.push(have);
      });
      Object.keys(old).forEach(function(k){if(old[k].getAttribute("data-player")!==current)old[k].remove();else order.push(old[k]);});
      order.forEach(function(c){wall.appendChild(c);});
      applyPage(false);
      if(current){var c=cards().filter(function(x){return x.getAttribute("data-player")===current;})[0];if(c)fill(c,false);}
    }).catch(function(){});
  }
  buildPager();applyPage(false);restartBar();
  setInterval(refresh,10000);
})();
