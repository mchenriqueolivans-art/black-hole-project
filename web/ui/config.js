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
