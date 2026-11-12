/*
 * Demonstração visual do ID de guilda. Não chama API e não altera dados.
 * A integração real será ligada ao servidor em uma etapa posterior.
 */
(function(){
  "use strict";
  function init(root){
    if(root.bhInviteDemo)return;
    var field=root.querySelector("[data-bh-code]");
    var success=root.querySelector("[data-invite-success]");
    var title=root.querySelector("[data-invite-title]");
    var description=root.querySelector("[data-invite-description]");
    if(!field)return;
    var timer=0;

    function verify(){
      if(timer)clearTimeout(timer);
      root.classList.remove("is-confirmed");
      root.classList.add("is-verifying");
      if(success)success.hidden=true;
      if(field.bhCode)field.bhCode.setState("checking","Verificando ID da guilda…");
      var reduced=document.documentElement.classList.contains("bh-reduce");
      timer=setTimeout(function(){
        timer=0;
        root.classList.remove("is-verifying");
        root.classList.add("is-confirmed");
        if(field.bhCode)field.bhCode.setState("ok","");
        if(success)success.hidden=false;
        if(title)title.textContent="Entrada confirmada";
        if(description)description.textContent="O ID da guilda foi reconhecido.";
        var active=document.activeElement;
        var belongsToCode=active&&typeof field.contains==="function"&&field.contains(active);
        if(belongsToCode&&typeof active.setSelectionRange==="function"){
          var end=String(active.value||"").length;
          active.setSelectionRange(end,end);
        }
        if(belongsToCode&&typeof active.blur==="function")active.blur();
      },reduced?120:900);
    }

    field.addEventListener("bh:code-complete",verify);
    root.bhInviteDemo={verify:verify};
  }
  function boot(){document.querySelectorAll("[data-guild-invite-demo]").forEach(init);}
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",boot);else boot();
})();
