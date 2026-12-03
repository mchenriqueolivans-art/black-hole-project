/*
 * Cofre (dono, 2026-12-03): animação da porta. Ao enviar a senha, o volante gira e as trancas
 * recolhem; depois o formulário segue. Se a senha estiver certa, o painel abre com a porta
 * girando para fora (CSS .bh-cofre-intro). Sem senha preenchida, o navegador avisa e nada gira.
 */
(function(){
  "use strict";
  var stage=document.querySelector("[data-cofre-stage]");
  if(stage){
    stage.querySelectorAll("form[data-cofre-open]").forEach(function(form){
      form.addEventListener("submit",function(event){
        if(form.__bhGo)return;
        event.preventDefault();
        if(form.reportValidity&&!form.reportValidity())return;
        form.__bhGo=true;
        stage.classList.remove("is-error");
        stage.classList.add("is-opening");
        var button=form.querySelector("button[type=submit]");
        if(button)button.disabled=true;
        window.setTimeout(function(){HTMLFormElement.prototype.submit.call(form);},950);
      });
    });
  }
  // Depois de abrir: a porta sai da frente e some.
  var intro=document.querySelector(".bh-cofre-intro");
  if(intro){
    window.setTimeout(function(){intro.classList.add("is-gone");},2300);
    window.setTimeout(function(){if(intro.parentNode)intro.parentNode.removeChild(intro);},3100);
  }
})();
