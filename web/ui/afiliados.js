/*
 * BLACK HOLE — aba Afiliados (/afiliados). Dock embaixo (Painel · Hermes & Hidra · Convite · Movimentações, 2026-12-06):
 * troca de seção pelo endereço (#hh…) sem recarregar; sem JS todas as seções aparecem uma embaixo da outra.
 * Também: olhinho do saldo (lembrado neste navegador), copiar links, mensagem pronta e a mensagem padrão salva.
 * O CSP do site não deixa style="" no HTML: a largura das barras vem daqui.
 */
(function(){
  "use strict";
  var root=document.querySelector("[data-aff]");
  if(!root)return;
  var KEY="bh-saldo",MSG="bh-aff-msg-hh";
  function load(k){try{return localStorage.getItem(k);}catch(e){return null;}}
  function save(k,v){try{if(v==null)localStorage.removeItem(k);else localStorage.setItem(k,v);}catch(e){}}

  /* seções + dock */
  var panels=root.querySelectorAll("[data-aff-panel]"),tabs=root.querySelectorAll("[data-aff-tab]");
  var ids=[].map.call(panels,function(p){return p.id;});
  root.classList.add("is-tabbed");
  function show(id,scroll){
    var start=root.getAttribute("data-aff-start")||"painel";
    if(ids.indexOf(id)<0)id=ids.indexOf(start)>=0?start:ids.indexOf("painel")<0?ids[0]:"painel";
    // Só a cor muda de uma aba para a outra (dono, 2 Jan 2027): o brilho do fundo acompanha o cartão.
    [].forEach.call(panels,function(p){p.hidden=p.id!==id;if(p.id===id)root.setAttribute("data-cor",p.getAttribute("data-cor")||"ouro");});
    [].forEach.call(tabs,function(t){var on=t.getAttribute("data-aff-tab")===id;t.classList.toggle("is-on",on);if(on)t.setAttribute("aria-current","true");else t.removeAttribute("aria-current");});
    if(scroll)window.scrollTo(0,0);
  }
  // #carteira fica dentro do Painel.
  function fromHash(){var h=location.hash.slice(1);return h==="carteira"?"painel":h;}
  show(fromHash(),false);
  // Abrir /afiliados#sec n\u00e3o desce a p\u00e1gina at\u00e9 o painel: fica no topo (dono, 16 Dez 2026).
  if(location.hash){window.scrollTo(0,0);requestAnimationFrame(function(){window.scrollTo(0,0);});}
  [].forEach.call(root.querySelectorAll("[data-aff-tab],[data-aff-tab-link]"),function(t){
    t.addEventListener("click",function(ev){
      ev.preventDefault();
      var id=t.getAttribute("data-aff-tab")||t.getAttribute("data-aff-tab-link");
      try{history.replaceState(null,"","#"+id);}catch(e){}
      show(id,true);
    });
  });
  window.addEventListener("hashchange",function(){show(fromHash(),false);});

  /* olhinho do saldo */
  var eye=root.querySelector("[data-aff-eye]");
  function apply(hidden){
    root.classList.toggle("is-money-hidden",hidden);
    if(eye){
      eye.setAttribute("aria-pressed",hidden?"true":"false");
      var label=hidden?"Mostrar saldo":"Esconder saldo";
      eye.setAttribute("aria-label",label);eye.title=label;
    }
  }
  // Mesma escolha do olho da carteira (ui/carteira.js): vale em todas as páginas até apertar de novo.
  var hidden=load(KEY)==="0";
  apply(hidden);
  function grava(h){hidden=h;apply(h);save(KEY,h?"0":"1");document.dispatchEvent(new CustomEvent("bh:olho",{detail:{ver:!h}}));}
  document.addEventListener("bh:olho",function(e){if(e.detail&&e.detail.ver===hidden){hidden=!e.detail.ver;apply(hidden);}});
  if(eye)eye.addEventListener("click",function(){grava(!hidden);});
  var hideDefault=root.querySelector("[data-aff-hide-default]");
  if(hideDefault){
    hideDefault.checked=hidden;
    hideDefault.addEventListener("change",function(){grava(hideDefault.checked);});
  }

  [].forEach.call(root.querySelectorAll("[data-pct]"),function(bar){
    var pct=Math.max(0,Math.min(100,Number(bar.getAttribute("data-pct"))||0));
    bar.style.width=pct+"%";
  });

  /* copiar */
  function copyText(text,done){
    try{
      if(navigator.clipboard&&window.isSecureContext){navigator.clipboard.writeText(text).then(function(){done(true);},function(){done(false);});return;}
      var ta=document.createElement("textarea");ta.value=text;ta.setAttribute("readonly","");ta.className="bh-visually-hidden";
      document.body.appendChild(ta);ta.select();var ok=document.execCommand("copy");ta.remove();done(ok);
    }catch(e){done(false);}
  }
  [].forEach.call(root.querySelectorAll("[data-aff-link]"),function(input){
    // Sem PUBLIC_BASE_URL (teste local), o servidor manda só "/c/…": completa com o endereço aberto.
    if(input.value.charAt(0)==="/")input.value=location.origin+input.value;
  });
  // Crie sua bio: a prévia do celular troca de cor junto com a escolha (antes de salvar).
  var phone=root.querySelector("[data-hxb-phone]");
  if(phone)[].forEach.call(root.querySelectorAll("input[name=accent]"),function(r){r.addEventListener("change",function(){if(r.checked)phone.setAttribute("data-accent",r.value);});});
  [].forEach.call(root.querySelectorAll("[data-aff-copy]"),function(btn){
    var input=document.getElementById(btn.getAttribute("data-aff-copy"));
    if(!input)return;
    btn.addEventListener("click",function(){
      var label=btn.querySelector("span");
      var original=label?label.textContent:"Copiar";
      copyText(input.value,function(ok){
        if(!ok){input.focus();input.select();}
        if(label){label.textContent=ok?"Copiado!":"Use Ctrl+C";setTimeout(function(){label.textContent=original;},1800);}
      });
    });
  });

  /* mensagem pronta (a do Hermes & Hidra pode ser trocada na própria aba) */
  var hhLink=document.getElementById("aff-hh-link"),custom=root.querySelector("[data-aff-default-msg]");
  function message(kind){
    var base=root.querySelector('[data-aff-text="'+kind+'"]');
    var t=base?base.value:"";
    if(kind==="hh"){
      var mine=load(MSG);
      if(mine)t=mine;
      if(hhLink&&t.indexOf(hhLink.value)<0)t=t.replace(/\s*$/,"")+" "+hhLink.value;
    }
    return t;
  }
  function refreshWa(){
    var wa=root.querySelector('[data-aff-wa="hh"]');
    if(wa)wa.href="https://wa.me/?text="+encodeURIComponent(message("hh"));
  }
  if(custom){
    var mine=load(MSG);
    if(mine)custom.value=mine;
    custom.addEventListener("input",function(){
      var v=custom.value.trim();
      save(MSG,v?v.slice(0,300):null);refreshWa();
    });
  }
  refreshWa();
  [].forEach.call(root.querySelectorAll("[data-aff-msg]"),function(btn){
    btn.addEventListener("click",function(){
      var label=btn.querySelector("span"),old=label?label.textContent:"";
      copyText(message(btn.getAttribute("data-aff-msg")),function(ok){
        if(label){label.textContent=ok?"Mensagem copiada!":"Não deu para copiar";setTimeout(function(){label.textContent=old;},2000);}
      });
    });
  });

  /* filtro das movimentações e QR do convite */
  var chips=root.querySelectorAll("[data-aff-filter]");
  [].forEach.call(chips,function(chip){
    chip.addEventListener("click",function(){
      var f=chip.getAttribute("data-aff-filter");
      [].forEach.call(chips,function(c){var on=c===chip;c.classList.toggle("is-on",on);c.setAttribute("aria-pressed",on?"true":"false");});
      [].forEach.call(root.querySelectorAll("[data-aff-ev]"),function(row){row.hidden=!(f==="todos"||row.getAttribute("data-aff-ev")===f);});
    });
  });
  var qr=root.querySelector("[data-aff-qr]");
  var open=root.querySelector('[data-bh-open="aff-qr"]');
  if(qr&&open)open.addEventListener("click",function(){if(!qr.getAttribute("src"))qr.setAttribute("src",qr.getAttribute("data-src"));});
  // Boas-vindas do afiliado do Hermes (dono, 2026-12-07): abre sozinha depois de aceitar os termos.
  // Volta do login pela tela de afiliados do HIDRA: os termos j\u00e1 abrem (13 Dez 2026).
  var auto=document.querySelector("[data-aff-autoopen]"),autoDlg=auto&&document.getElementById(auto.getAttribute("data-aff-autoopen"));
  if(autoDlg&&typeof autoDlg.showModal==="function"){try{autoDlg.showModal();}catch(e){}}
  var welcome=document.querySelector("[data-aff-welcome]");
  if(welcome&&typeof welcome.showModal==="function"){
    try{welcome.showModal();}catch(e){}
    try{history.replaceState(null,"",location.pathname+"#hh");}catch(e){}
  }
})();
