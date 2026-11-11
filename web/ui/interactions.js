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
    document.querySelectorAll("details.bh-menu[open]").forEach(function(menu){
      if(!menu.contains(target))menu.open=false;
    });
  });
  document.addEventListener("keydown",function(event){
    if(event.key!=="Escape")return;
    document.querySelectorAll("details.bh-menu[open]").forEach(function(menu){
      menu.open=false;
      var summary=menu.querySelector("summary");
      if(summary)summary.focus();
    });
  });
  // Botão "Reduzir animações" (acessibilidade). As animações ficam LIGADAS por
  // padrão, ignorando o aviso do sistema; aqui a pessoa pode desligar e isso
  // fica salvo no navegador. Ao alternar, recarrega para o motor re-avaliar.
  function motionReduced(){try{return localStorage.getItem("bh-reduce")==="1";}catch(_){return false;}}
  function paintToggle(btn){
    var on=motionReduced();
    btn.setAttribute("aria-pressed",on?"true":"false");
    btn.textContent=on?"Ativar animações":"Reduzir animações";
  }
  document.querySelectorAll("[data-bh-motion-toggle]").forEach(paintToggle);
  document.addEventListener("click",function(event){
    var btn=event.target.closest&&event.target.closest("[data-bh-motion-toggle]");
    if(!btn)return;
    try{
      if(motionReduced())localStorage.removeItem("bh-reduce");
      else localStorage.setItem("bh-reduce","1");
    }catch(_){}
    paintToggle(btn);
    location.reload();
  });
  window.BHUI={toast:toast};
})();
