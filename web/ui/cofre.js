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
/*
 * Janela de senha dos saques (dono, 27 Dez 2026): o botão Pagar (ou Recusar...) abre a janela com o que vai acontecer,
 * pede a senha e só então envia. Cancelar, Esc ou clicar fora fecham sem mandar nada. Textos sempre com textContent.
 */
(function(){
  "use strict";
  var d=document.getElementById("cofre-saque");
  if(!d||typeof d.showModal!=="function")return;
  var f=d.querySelector("form"),peca=function(n){return d.querySelector('[data-cd="'+n+'"]');};
  function abre(b){
    var x;try{x=JSON.parse(b.getAttribute("data-cofre-saque"));}catch(e){return;}
    f.elements.id.value=x.id;f.elements.acao.value=x.acao;f.elements.senha.value="";f.elements.motivo.value="";
    peca("titulo").textContent=x.titulo;peca("texto").textContent=x.texto;
    var dl=peca("linhas");dl.textContent="";
    (x.linhas||[]).forEach(function(l){var w=document.createElement("div"),t=document.createElement("dt"),v=document.createElement("dd");t.textContent=l[0];v.textContent=l[1];w.appendChild(t);w.appendChild(v);dl.appendChild(w);});
    var cpf=peca("cpf");cpf.hidden=!x.cpf;cpf.querySelector("code").textContent=x.cpf||"";
    peca("motivo").hidden=!x.motivo;
    var ok=peca("confirma");ok.textContent=x.confirma||"Confirmar";ok.disabled=false;
    if(x.tom==="danger")ok.setAttribute("data-variant","danger");else ok.removeAttribute("data-variant");
    if(!d.open)d.showModal();
    f.elements.senha.focus();
  }
  document.addEventListener("click",function(e){
    var t=e.target;if(!t||!t.closest)return;
    var b=t.closest("[data-cofre-saque]");if(b){abre(b);return;}
    if(t===d||t.closest("[data-cofre-fecha]")){d.close();return;}
    var c=t.closest("[data-cofre-copiar]");
    if(c&&navigator.clipboard)navigator.clipboard.writeText(d.querySelector(".bh-cofre-cpf code").textContent.replace(/\D/g,"")).then(function(){c.textContent="Copiado!";setTimeout(function(){c.textContent="Copiar";},1600);},function(){});
  });
  f.addEventListener("submit",function(){peca("confirma").disabled=true;});
  d.addEventListener("close",function(){f.elements.senha.value="";});
  // 2º passo (depois de travar) ou senha errada: a janela desse saque volta aberta.
  var id=d.getAttribute("data-cofre-abre");
  if(id){
    var lista=document.querySelectorAll("[data-cofre-saque]");
    for(var i=0;i<lista.length;i++){var y;try{y=JSON.parse(lista[i].getAttribute("data-cofre-saque"));}catch(e){continue;}
      if(String(y.id)===id&&/^(iniciar|asaas|pagar|mercadopago)$/.test(y.acao)){abre(lista[i]);break;}}
    try{var u=new URL(location.href);["pagar","ok","erro"].forEach(function(k){u.searchParams.delete(k);});history.replaceState(null,"",u.pathname+u.search);}catch(e){}
  }
})();
