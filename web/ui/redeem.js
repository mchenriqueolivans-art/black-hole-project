/*
 * BLACK HOLE — resgate de código com a animação do vídeo R1 (Fase 10).
 * Liga o campo de código (ui/code-input.js) à API /api/me/redeem e mostra os
 * estados verificando -> válido / erro. A validação REAL é no servidor.
 * Sem JS, o <form> ainda posta para /resgatar (fallback no servidor).
 */
(function(){
  "use strict";
  var form=document.getElementById("bh-redeem");
  if(!form)return;
  var field=form.querySelector("[data-bh-code]");
  var csrf=form.getAttribute("data-csrf")||"";
  var busy=false;

  async function submit(code){
    if(busy)return;busy=true;
    if(field&&field.bhCode)field.bhCode.setState("checking","Verificando o código...");
    try{
      var res=await fetch("/api/me/redeem",{method:"POST",headers:{"Content-Type":"application/json","X-CSRF-Token":csrf},body:JSON.stringify({code:code})});
      var data=await res.json().catch(function(){return {};});
      if(res.ok&&data.ok){
        if(field&&field.bhCode)field.bhCode.setState("ok","Código válido. "+((data.product&&data.product.name)||"Otimizador")+" liberado!");
        if(window.BHUI)window.BHUI.toast("Código resgatado com sucesso.",{tone:"ok"});
      }else{
        if(field&&field.bhCode)field.bhCode.setState("error",(data&&data.message)||"Não foi possível resgatar.");
      }
    }catch(_){
      if(field&&field.bhCode)field.bhCode.setState("error","Falha de conexão. Tente de novo.");
    }finally{busy=false;}
  }

  // Resgata ao completar o código ou ao enviar o formulário.
  form.addEventListener("bh:code-complete",function(e){submit(e.detail.value);});
  form.addEventListener("submit",function(e){
    e.preventDefault();
    var plain=form.querySelector(".bh-code-plain")||form.querySelector('[name="code"]');
    if(plain&&plain.value)submit(plain.value);
  });
})();
