/*
 * BLACK HOLE — painel de configuração do perfil (Minha conta).
 * (1) Contador de caracteres da bio.
 * (2) Salvar via fetch: feedback inline (um erro NÃO descarta o que foi digitado)
 *     e atualização do cartão + Ficha Profissional sem recarregar a página.
 * Degradação graciosa: sem fetch/FormData, o <form> envia normal (POST + redirect).
 * Só CSSOM/DOM, nada inline — compatível com a CSP (script-src 'self').
 */
(function(){
  "use strict";
  var doc=document;

  // (1) Contador da bio
  var charInput=doc.querySelector("[data-char-input]");
  var charCount=doc.querySelector("[data-char-count]");
  if(charInput&&charCount){
    var max=Number(charInput.getAttribute("maxlength"))||240;
    var updCount=function(){charCount.textContent=charInput.value.length+"/"+max;};
    charInput.addEventListener("input",updCount); updCount();
  }

  var form=doc.querySelector("[data-config-form]");
  if(!form||!window.fetch||!window.FormData||!window.URLSearchParams)return; // sem suporte: form normal

  var msg=form.querySelector("[data-config-msg]");
  var dialog=form.closest("dialog");
  var saveBtn=form.querySelector('[type="submit"]');
  var busy=false, hideTimer=0;

  function showMsg(text,kind){
    if(!msg)return;
    msg.textContent=text;
    msg.setAttribute("data-state",kind);
    msg.hidden=false;
  }
  function hideMsg(){ if(msg){msg.hidden=true;msg.removeAttribute("data-state");} }
  function esc(s){var d=doc.createElement("div");d.textContent=(s==null?"":String(s));return d.innerHTML;}
  function val(name){var el=form.elements[name];return el?String(el.value||"").trim():"";}
  function checked(name){var el=form.elements[name];return !!(el&&el.checked);}
  function setDd(key,html){var dd=doc.querySelector('[data-fp="'+key+'"]');if(dd)dd.innerHTML=html;}
  function textOrEmpty(v){return v?('<b class="bh-num">'+esc(v)+'</b>'):'<span class="bh-id-empty">Não informado</span>';}
  function ageFrom(iso){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(iso||""))return null;
    var p=iso.split("-"),y=+p[0],m=+p[1],d=+p[2],now=new Date(),age=now.getFullYear()-y;
    if((now.getMonth()+1)<m||((now.getMonth()+1)===m&&now.getDate()<d))age--;
    return (age>=0&&age<120)?age:null;
  }

  // Setup: o bloco da ficha vem pronto do servidor (ícones inclusos); busca e troca só ele.
  function refreshSetup(){
    var current=doc.querySelector("[data-fp-setup]");
    if(!current||!window.DOMParser)return;
    fetch(window.location.pathname,{credentials:"same-origin",cache:"no-store"}).then(function(r){return r.ok?r.text():"";}).then(function(html){
      if(!html)return;
      var fresh=new DOMParser().parseFromString(html,"text/html").querySelector("[data-fp-setup]");
      var old=doc.querySelector("[data-fp-setup]");
      if(fresh&&old)old.replaceWith(doc.importNode(fresh,true));
    }).catch(function(){});
  }
  // Ao marcar um ícone do setup, o cursor já vai para o campo do modelo.
  form.addEventListener("change",function(e){
    var key=e.target&&e.target.getAttribute&&e.target.getAttribute("data-setup-toggle");
    if(!key||!e.target.checked)return;
    var input=form.elements["setup_"+key];
    if(input&&input.focus)input.focus();
  });

  // Atualiza o que está visível a partir dos valores do form (pós-salvar).
  function reflect(){
    var age=ageFrom(val("birthdate"));
    setDd("idade", age===null?'<span class="bh-id-empty">Não informada</span>':('<b class="bh-num">'+age+'</b> anos'));
    setDd("device", textOrEmpty(val("device")));
    setDd("country", textOrEmpty(val("country")));
    setDd("state", textOrEmpty(val("state")));
    var roles=doc.querySelector("[data-fp-roles]");
    if(roles){
      var html="";
      if(checked("creator"))html+='<span class="bh-fp-badge" data-role="creator">Criador de conteúdo</span>';
      if(checked("pro"))html+='<span class="bh-fp-badge" data-role="pro">Jogador profissional</span>';
      roles.innerHTML=html;
    }
    refreshSetup();
    var noGuild=doc.querySelector("[data-id-noguild]");
    if(noGuild)noGuild.setAttribute("data-lfg",checked("lfg")?"1":"0");
    var bioEl=doc.querySelector("[data-fp-bio]");
    if(bioEl){
      var b=val("bio");
      if(b){bioEl.textContent=b;bioEl.classList.remove("bh-muted");}
      else{bioEl.textContent=bioEl.getAttribute("data-bio-prompt")||"";bioEl.classList.add("bh-muted");}
    }
  }

  // Highlights: a grade é montada no servidor (miniaturas, plataforma); depois de salvar,
  // troca só essa seção pela versão nova da página, sem recarregar tudo.
  function refreshHighlights(){
    var current=doc.querySelector("[data-hl-section]");
    if(!current||!window.DOMParser)return;
    fetch(location.pathname,{credentials:"same-origin",cache:"no-store"}).then(function(r){
      return r.ok?r.text():null;
    }).then(function(html){
      if(!html)return;
      var fresh=new DOMParser().parseFromString(html,"text/html").querySelector("[data-hl-section]");
      if(fresh)current.replaceWith(doc.importNode(fresh,true));
    }).catch(function(){});
  }

  form.addEventListener("submit",function(e){
    if(busy){e.preventDefault();return;}
    var body;
    try{ body=new URLSearchParams(new FormData(form)).toString(); }
    catch(_){ return; } // sem como serializar: deixa o <form> enviar normal (POST+redirect)
    e.preventDefault();
    busy=true; hideMsg(); if(hideTimer){clearTimeout(hideTimer);hideTimer=0;}
    if(saveBtn)saveBtn.setAttribute("disabled","");
    fetch(form.getAttribute("action")||"/perfil/ficha",{
      method:"POST",
      headers:{"Content-Type":"application/x-www-form-urlencoded; charset=UTF-8","X-Requested-With":"fetch"},
      body:body,
      credentials:"same-origin"
    }).then(function(r){
      return r.json().then(function(d){return {ok:r.ok,data:d};},function(){return {ok:r.ok,data:null};});
    }).then(function(res){
      busy=false; if(saveBtn)saveBtn.removeAttribute("disabled");
      var data=res.data;
      if(res.ok&&data&&data.ok){
        try{reflect();}catch(_){}
        refreshHighlights();
        showMsg("Salvo ✓","ok");
        hideTimer=setTimeout(function(){
          hideMsg();
          if(dialog&&typeof dialog.close==="function"&&dialog.open)dialog.close();
        },1100);
      }else{
        showMsg((data&&data.error)||"Não foi possível salvar. Confira os campos.","error");
      }
    }).catch(function(){
      busy=false; if(saveBtn)saveBtn.removeAttribute("disabled");
      showMsg("Erro de conexão. Tente de novo.","error");
    });
  });
})();

/*
 * Configurações em abas com menu na esquerda (dono, 2026-12-06: "transformar em botões reais",
 * "só aparece cada parte ao clicar no botão", "sidebar com os botões no lado esquerdo").
 * Monta o layout em cima do HTML da página corrida: sem JS, a página continua inteira e rolável.
 * Campos escondidos continuam no formulário (são enviados); campo inválido abre a aba dele.
 */
(function(){
  "use strict";
  var doc=document,root=doc.querySelector(".bh-set"),nav=root&&root.querySelector(".bh-set-nav");
  if(!nav||!root.classList||!doc.documentElement.closest)return;
  var wrap=nav.parentNode,form=wrap.querySelector(".bh-set-form");
  var P='<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
  var ICONS={
    sobre:'<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    atuacao:'<path d="M12 3l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.3 6.8 19l1-5.8L3.6 9.1l5.8-.8z"/>',
    setup:'<rect x="6" y="3" width="12" height="18" rx="6"/><path d="M12 7v4"/>',
    redes:'<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 10.5l6.8-4M8.6 13.5l6.8 4"/>',
    highlights:'<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 9.5v5l4.5-2.5z"/>',
    time:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    links:'<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    carreira:'<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>',
    compartilhar:'<path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/>',
    conta:'<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'
  };
  var tabs=[];
  [].slice.call(nav.querySelectorAll('a[href^="#"]')).forEach(function(a){
    var id=a.getAttribute("href").slice(1),head=doc.getElementById(id);
    if(!head)return;
    var inForm=Boolean(form&&head.parentNode===form),els=[];
    if(inForm){
      // Grupo do formulário: do título até o próximo título (ou até a mensagem/botão Salvar, que ficam sempre).
      for(var n=head;n;n=n.nextElementSibling){
        if(n!==head&&n.matches(".bh-set-h,[data-config-msg],.bh-set-save,datalist"))break;
        els.push(n);
      }
    }else els.push(head.closest(".bh-set-sec")||head);
    var label=a.textContent;a.textContent="";
    if(ICONS[id])a.insertAdjacentHTML("afterbegin",P+ICONS[id]+"</svg>");
    var span=doc.createElement("span");span.textContent=label;a.appendChild(span);
    tabs.push({id:id,link:a,els:els,inForm:inForm});
  });
  if(tabs.length<2)return;

  // Redes + Página de links numa aba só (dono, 2026-12-06: "Redes e página de links serão 1 só").
  // Ordem: endereço e QR → redes sociais (formulário do perfil, botão Salvar alterações) → visitas, botões extras e cor.
  // Cada bloco continua salvando no seu próprio formulário; só muda o lugar na tela.
  var byId=function(id){return tabs.filter(function(x){return x.id===id;})[0];};
  var tRedes=byId("redes"),tLinks=byId("links");
  if(form&&tRedes&&tLinks&&tRedes.inForm&&!tLinks.inForm){
    var linksSec=tLinks.els[0],grid=linksSec.querySelector(".bh-ph-links-grid"),extra=null;
    if(grid&&grid.children.length>1){
      extra=doc.createElement("section");extra.className="bh-set-sec bh-set-links-extra";
      var grid2=doc.createElement("div");grid2.className=grid.className;
      while(grid.children.length>1)grid2.appendChild(grid.children[1]);
      extra.appendChild(grid2);
    }
    form.parentNode.insertBefore(linksSec,form);
    if(extra)form.parentNode.insertBefore(extra,form.nextSibling);
    tRedes.els[0].classList.add("bh-set-subh");
    tLinks.els=[linksSec].concat(tRedes.els,extra?[extra]:[]);
    tLinks.inForm=true;
    var lh=linksSec.querySelector(".bh-set-h h2"),lp=linksSec.querySelector(".bh-set-h p"),ls=tLinks.link.querySelector("span");
    if(lh)lh.textContent="Redes e links";
    if(lp)lp.textContent="Seu endereço com QR Code, suas redes e os botões extras. Tudo aparece no seu perfil e na sua página de links.";
    if(ls)ls.textContent="Redes e links";
    tRedes.link.parentNode.removeChild(tRedes.link);
    tabs.splice(tabs.indexOf(tRedes),1);
  }

  // Layout: menu (aside) na esquerda, conteúdo na direita.
  var layout=doc.createElement("div"),side=doc.createElement("aside"),main=doc.createElement("div");
  layout.className="bh-set-layout";side.className="bh-set-side";main.className="bh-set-main";
  side.setAttribute("aria-label","Categorias das configurações");
  wrap.insertBefore(layout,nav);
  side.appendChild(nav);
  while(layout.nextSibling)main.appendChild(layout.nextSibling);
  layout.appendChild(side);layout.appendChild(main);
  root.classList.add("is-tabs");

  // Carreira mais clara (dono, 2026-12-06: "dá pra entender nada"): cada jogo vira um cartão com a capa
  // oficial do jogo, o apelido em destaque e ID · plataforma · região tirados do próprio formulário.
  var careerHead=doc.getElementById("carreira"),careerText=careerHead&&careerHead.querySelector("p");
  if(careerText)careerText.textContent="Cada jogo que você joga vira um cartão com o seu apelido, ID e plataforma. Isso aparece no seu perfil.";
  [].slice.call(root.querySelectorAll(".bh-career-item")).forEach(function(item){
    var f=item.querySelector(".bh-career-form"),head=item.querySelector(".bh-career-item-head");
    if(!f||!head)return;
    var val=function(n){
      var el=f.querySelector('[name="'+n+'"]');if(!el)return "";
      if(el.tagName==="SELECT")return el.value&&el.selectedIndex>=0?el.options[el.selectedIndex].text:"";
      return String(el.value||"").trim();
    };
    var game=val("game");
    if(/^[a-z0-9-]{2,40}$/.test(game)){
      var cover=doc.createElement("img");
      cover.className="bh-career-cover";cover.src="/images/jogo-"+game+"-chip.webp";cover.alt="";cover.width=64;cover.height=64;cover.loading="lazy";
      cover.onerror=function(){if(cover.parentNode)cover.parentNode.removeChild(cover);};
      head.insertBefore(cover,head.firstChild);
    }
    var box=head.querySelector("div"),meta=[val("ingame_id")?"ID "+val("ingame_id"):"",val("platform"),val("region")].filter(Boolean);
    if(box){
      var m=doc.createElement("small");m.className="bh-career-meta";
      m.textContent=meta.length?meta.join(" · "):"Sem ID nem plataforma ainda";
      box.appendChild(m);
    }
  });

  // Atuação em cartões (dono, 2026-12-06: "ajuste o resto das configurações"): cada selo ganha uma linha explicando.
  var ATUA={creator:"Mostra o selo de criador de conteúdo no seu perfil.",pro:"Mostra o selo de jogador profissional no seu perfil.",lfg:"Avisa às guildas que você procura um time."};
  [].slice.call(root.querySelectorAll(".bh-set-form .bh-check")).forEach(function(label){
    var input=label.querySelector("input"),span=label.querySelector("span");
    if(!input||!span||!ATUA[input.name])return;
    var box=doc.createElement("span"),small=doc.createElement("small");
    box.className="bh-check-txt";small.textContent=ATUA[input.name];
    label.insertBefore(box,span);box.appendChild(span);box.appendChild(small);
  });

  var current=null;
  function tabOf(el){
    for(var i=0;i<tabs.length;i++)for(var j=0;j<tabs[i].els.length;j++)
      if(tabs[i].els[j]===el||tabs[i].els[j].contains(el))return tabs[i];
    return null;
  }
  function show(t){
    t=t||tabs[0];current=t;
    tabs.forEach(function(x){
      var on=x===t;
      x.els.forEach(function(el){el.classList.toggle("bh-set-off",!on);});
      if(on)x.link.setAttribute("aria-current","true");else x.link.removeAttribute("aria-current");
    });
    if(form)form.classList.toggle("bh-set-off",!t.inForm);
  }
  function fromHash(){
    var h="";try{h=decodeURIComponent(location.hash.slice(1));}catch(e){}
    var el=h&&doc.getElementById(h);
    return el?tabOf(el):null;
  }
  var start=fromHash();
  show(start);
  if(start)setTimeout(function(){layout.scrollIntoView({block:"start"});},0);

  nav.addEventListener("click",function(e){
    var a=e.target.closest('a[href^="#"]');if(!a)return;
    e.preventDefault();
    var t=tabs.filter(function(x){return x.link===a;})[0];if(!t)return;
    show(t);
    try{history.replaceState(null,"","#"+t.id);}catch(err){}
    if(layout.getBoundingClientRect().top<0)layout.scrollIntoView({block:"start",behavior:"smooth"});
    if(a.scrollIntoView&&nav.scrollWidth>nav.clientWidth)a.scrollIntoView({inline:"center",block:"nearest",behavior:"smooth"});
  });
  window.addEventListener("hashchange",function(){var t=fromHash();if(t)show(t);});
  // Campo inválido numa aba escondida: abre a aba dele e mostra o aviso.
  if(form)form.addEventListener("invalid",function(e){
    var t=tabOf(e.target);
    if(t&&t!==current){show(t);setTimeout(function(){if(e.target.reportValidity)e.target.reportValidity();},0);}
  },true);
})();

/* ESC nas Configurações volta para o perfil (dono, 2026-12-06: "ao apertar ESC vai direto pro perfil").
   Não sai com janela ou menu aberto; dentro de um campo o 1º ESC só tira o cursor dele.
   Com mudança não salva, avisa; um 2º ESC em até 4 s sai mesmo assim. */
(function(){
  "use strict";
  var doc=document,back=doc.querySelector(".bh-set .bh-set-back");
  if(!back||!window.FormData||!window.URLSearchParams)return;
  var forms=[].slice.call(doc.querySelectorAll(".bh-set form"));
  function snap(f){try{return new URLSearchParams(new FormData(f)).toString();}catch(e){return "";}}
  var base=forms.map(snap),armed=0,timer=0,toast=null;
  // O formulário principal salva sem recarregar: depois do "Salvo ✓" o que está na tela vira a base.
  var msg=doc.querySelector("[data-config-msg]");
  if(msg&&window.MutationObserver)new MutationObserver(function(){
    if(msg.getAttribute("data-state")==="ok")base=forms.map(snap);
  }).observe(msg,{attributes:true,attributeFilter:["data-state"]});
  function dirty(){
    for(var i=0;i<forms.length;i++)if(forms[i].isConnected&&snap(forms[i])!==base[i])return true;
    return false;
  }
  function warn(){
    if(!toast){toast=doc.createElement("p");toast.className="bh-set-esc";toast.setAttribute("role","status");doc.body.appendChild(toast);}
    toast.textContent="Você tem mudanças sem salvar. Salve antes de sair, ou aperte Esc de novo para sair sem salvar.";
    toast.hidden=false;clearTimeout(timer);timer=setTimeout(function(){toast.hidden=true;},4000);
  }
  if(window.matchMedia&&matchMedia("(hover:hover) and (pointer:fine)").matches){
    var k=doc.createElement("kbd");k.className="bh-set-kbd";k.textContent="Esc";back.appendChild(k);
  }
  window.addEventListener("keydown",function(e){
    if(e.key!=="Escape"||e.defaultPrevented||e.isComposing||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
    if(doc.querySelector("dialog[open],details.bh-menu[open],details.bh-account[open]"))return;
    var a=doc.activeElement;
    if(a&&a!==doc.body&&(/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)||a.isContentEditable)){a.blur();return;}
    if(dirty()&&Date.now()-armed>4000){armed=Date.now();warn();return;}
    location.href=back.href;
  },true);
})();
